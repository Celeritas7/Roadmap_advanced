// Actual copied App integration. Only the owned disposable signed endpoint is
// accepted. The production SDK/auth/deployment source remains untouched.
import {useSyncExternalStore} from 'react'
import {documentAccount,fixtureOrigin,fixtureOwner} from '../../src/lib/native-document.ts'
import {useStore} from '../../src/store/useStore.ts'
import {createCandidateAccountLifecycle,type CandidateRpcSource} from '../client/account-lifecycle.ts'
import {createCheckedActions,type ActionResult} from '../checked-actions/client.ts'
import {nativeRequest,nativeReviewHeld} from '../minimum-app-stream/native-hold.ts'
import {actionSelection} from './selection.ts'
import {buildEvidence,currentEvidence,canStart,sameRow,assertNoOlderWork,type ActionEvidence} from './evidence.ts'

const account=createCandidateAccountLifecycle({online:()=>documentAccount.active()&&navigator.onLine!==false&&!nativeReviewHeld()})
account.observeSession({access_token:documentAccount.token(),user:{id:fixtureOwner,is_anonymous:false}})
const queuePrefix='rm-checked-action-v1:'+fixtureOwner+':'
const taskIdPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const routes=new Set(['ga_roadmap_minimum_snapshot','ga_roadmap_prepare_action','ga_roadmap_action_status','akatsuki_publish'])
const available=()=>documentAccount.active()&&documentAccount.snapshot().status==='ready'&&navigator.onLine!==false&&!nativeReviewHeld()
let evidence:ActionEvidence|null=null
let proof:{evidence:ActionEvidence;node:HTMLElement}|null=null
let timeout:number|undefined
let lastId:string|null=null,message='Select a Weekly Focus task to review its next action.'
let working=false
type View=Readonly<{taskId:string|null;busy:boolean;evidence:ActionEvidence|null;message:string;savedIds:readonly string[];eligible:boolean}>
function savedIds(){
 if(!documentAccount.active())return []
 const ids:string[]=[]
 for(let i=0;i<localStorage.length;i++){
  const k=localStorage.key(i)
  if(k?.startsWith(queuePrefix)&&taskIdPattern.test(k.slice(queuePrefix.length)))ids.push(k.slice(queuePrefix.length))
 }
 return ids.sort()
}
function fresh(){
 account.expire()
 return available()&&account.snapshot().canWrite&&currentEvidence(evidence,fixtureOwner,useStore.getState().tree,actionSelection.snapshot().taskId,Date.now())
}
let view:View=Object.freeze({taskId:null,busy:false,evidence:null,message,savedIds:[],eligible:false})
const listeners=new Set<()=>void>()
const subscribe=(f:()=>void)=>{listeners.add(f);return()=>{listeners.delete(f)}}
function publish(){
 const selected=actionSelection.snapshot()
 let ids:string[]=[]
 try{ids=savedIds()}catch{message='Saved action storage is unavailable. Nothing was removed.'}
 view=Object.freeze({taskId:selected.taskId,busy:selected.busy,evidence,message,savedIds:ids,eligible:available()&&!!evidence&&canStart(evidence)})
 for(const f of listeners)f()
}
function clear(reason:string,notice:string){
 if(timeout!==undefined)window.clearTimeout(timeout)
 timeout=undefined;evidence=null;proof=null;message=notice
 account.invalidate(reason)
}
actionSelection.subscribe(()=>{
 const id=actionSelection.snapshot().taskId
 if(id!==lastId){
  lastId=id;clear('target-changed',id?'Refresh the exact task evidence before acting.':'Select a Weekly Focus task to review its next action.')
 }
 publish()
})
useStore.subscribe((s,prev)=>{
 if(s.tree!==prev.tree&&evidence){clear('tree-changed','Tasks changed. Refresh the task evidence; saved requests are retained.');publish()}
})
documentAccount.subscribe(()=>{
 if(!documentAccount.active()){
  clear('document-retired','Account or connection changed. Saved requests are retained.')
  account.observeSession(null,'SIGNED_OUT');actionSelection.retire()
 }
 publish()
})
window.addEventListener('storage',e=>{
 if(e.key===null||e.key.startsWith(queuePrefix)){if(evidence)clear('saved-work-changed','Saved work changed in another window. Refresh before acting.');publish()}
})
async function request(name:string,args:Record<string,unknown>,header:string,signal:AbortSignal){
 if(!working||!available()||!routes.has(name))throw Error('Checked action transport is held.')
 // Recheck at the actual publication boundary, including after a lock wait
 // or a prepare/status round trip. Never borrow stale evidence or old work.
 if(name==='akatsuki_publish'){
  if(!fresh()||!canStart(evidence))throw Error('Current mirror evidence changed. Refresh before sending.')
  assertNoOlderWork(localStorage,fixtureOwner)
 }
 const doc=documentAccount.capture(true)
 if(doc.header!==header)throw Error('Original document credential changed.')
 const response=await fetch(fixtureOrigin+'/rpc/'+name,{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',
  headers:{'Content-Type':'application/json',Authorization:header},body:JSON.stringify(args),
  signal:AbortSignal.any([doc.signal,signal,AbortSignal.timeout(15000)])})
 const text=await response.text()
 doc.assert()
 if(!working||!available()||signal.aborted||new TextEncoder().encode(text).length>4*1024*1024)throw Error('Checked response is no longer current.')
 // A denied or lost HTTP response is uncertainty, not evidence of a
 // credential change. Throw before the controller's subsequent lease check
 // can mask that distinction. Its existing catch still retires the lease.
 const unconfirmed=()=>Error(name==='ga_roadmap_minimum_snapshot'?'Current mirror assessment unavailable.':'Action not confirmed. Any saved requests were retained.')
 if(!response.ok)throw unconfirmed()
 let body:unknown
 try{body=JSON.parse(text)}catch{throw unconfirmed()}
 return {data:body,error:null}
}
// The existing checked controller still binds the original account lease,
// Authorization header and abort signal. No other app code gets this adapter.
const client:CandidateRpcSource={rpc(name,args){
 let header='',signal:AbortSignal|null=null
 const builder:ReturnType<CandidateRpcSource['rpc']>={
  setHeader(k,v){if(k.toLowerCase()!=='authorization')throw Error('Unexpected checked request header.');header=v;return builder},
  abortSignal(s){signal=s;return builder},
  then(onfulfilled,onrejected){
   const result=signal?request(name,args,header,signal):Promise.reject(Error('Missing checked request signal.'))
   return result.then(onfulfilled,onrejected)
  }
 }
 return builder
}}
function acceptCurrent(result:ActionResult){
 if(!fresh()||!evidence||!proof||proof.evidence!==evidence||!proof.node.isConnected)return false
 const node=proof.node,task=evidence.task
 return result.owner===fixtureOwner&&result.taskId===task.id&&sameRow(result.task,task)&&
  node.dataset.taskId===task.id&&node.dataset.done===String(task.done)&&
  node.dataset.parked===String(task.tags.includes('parked'))&&
  node.querySelector('[data-action-title]')?.textContent===task.title
}
const actions=createCheckedActions({account,client,storage:localStorage,uuid:()=>crypto.randomUUID(),
 exclusive:async(owner,work)=>{
  if(!navigator.locks)throw Error('Safe browser coordination is unavailable.')
  return navigator.locks.request('rm-a5c-minimum:'+owner,work)
 },
 assertTarget:(input,owner)=>{
  if(!fresh()||!evidence||!canStart(evidence)||input.taskId!==evidence.task.id||input.baseSeq!==evidence.baseSeq||owner!==fixtureOwner)
   throw Error('Current mirror evidence changed. Refresh before sending.')
  assertNoOlderWork(localStorage,owner)
 },
 acceptCurrent,
})
async function operation(work:()=>Promise<void>){
 if(!available())throw Error('Reload the current Roadmap document before acting.')
 actionSelection.begin()
 let end:(()=>void)|undefined
 try{
  end=nativeRequest();working=true
  await work()
 }catch(error){
  if(documentAccount.active()){clear('action-unconfirmed',error instanceof Error?error.message:'Action not confirmed. Saved work is retained.');publish()}
  throw error
 }finally{working=false;end?.();actionSelection.end();publish()}
}
async function refresh(){
 return operation(async()=>{
  clear('new-read','Checking the current complete task view…');publish()
  const id=actionSelection.snapshot().taskId!,rows=useStore.getState().tree,started=Date.now()
  const lease=account.beginRead(),reply=await request('ga_roadmap_minimum_snapshot',{},account.authorization(lease),lease.signal)
  if(reply.error)throw Error('Current mirror assessment unavailable.')
  account.assert(lease)
  if(!available()||useStore.getState().tree!==rows||actionSelection.snapshot().taskId!==id||Date.now()-started>=30000)
   throw Error('Current tasks changed. Refresh Roadmap before acting.')
  const next=buildEvidence(reply.data,fixtureOwner,rows,id,started)
  account.markReady(lease);evidence=next
  message=canStart(next)?'Current mirror evidence loaded. Choose an action.':'Current task loaded. A new send is held; saved requests can be checked.'
  timeout=window.setTimeout(()=>{clear('expired','Task evidence expired. Refresh before acting.');publish()},Math.max(0,30000-(Date.now()-started)))
  publish()
 })
}
function requireEvidence(){
 if(!fresh()||!evidence)throw Error('Refresh current task evidence before acting.')
 return evidence
}
async function submit(kind:'task.done'|'task.skipped',reason:string|null){
 return operation(async()=>{
  const e=requireEvidence()
  if(!canStart(e)||e.baseSeq===null)throw Error('This task is not eligible for a new send.')
  assertNoOlderWork(localStorage,fixtureOwner)
  if(localStorage.getItem(queuePrefix+e.task.id)!==null)throw Error('A saved request already exists. Check or retry that original request.')
  await actions.save({taskId:e.task.id,baseSeq:e.baseSeq,kind,suggestionId:null,reason})
  requireEvidence()
  const result=await actions.run(e.task.id,true)
  showResult(result)
 })
}
async function check(retry=false){
 return operation(async()=>{
  const e=requireEvidence()
  const saved=actions.pending().find(p=>p.taskId===e.task.id)
  if(!saved)throw Error('No saved checked request for this task.')
  if(retry){
   if(!canStart(e)||saved.baseSeq!==e.baseSeq)throw Error('The original source changed. Check status without republishing.')
   assertNoOlderWork(localStorage,fixtureOwner)
  }
  showResult(await actions.run(e.task.id,retry))
 })
}
function showResult(result:ActionResult){
 if(!documentAccount.active())return
 const retained=localStorage.getItem(queuePrefix+result.taskId)!==null
 switch(result.state){
 case 'prepared':message='Request prepared. Retry the original send only when ready.';break
 case 'pending':message='Sent. Waiting for Weekly Focus. Your Roadmap task is unchanged.';break
 case 'awaiting-projection':message='Weekly Focus replied. Synchronize the reviewed mirror and refresh Roadmap before checking again.';break
 default:message=retained?'Server outcome: '+result.state+'. Current view is not confirmed; saved request retained.':'Checked outcome: '+result.state+'. Current view confirmed.'
 }
 publish()
}
export const actionControl=Object.freeze({
 open:actionSelection.open,close:actionSelection.close,refresh,submit,check,
 rendered(e:ActionEvidence,node:HTMLElement){
  if(e===evidence)proof={evidence:e,node}
  return ()=>{if(proof?.node===node)proof=null}
 },
})
publish()
export function useActionView(){return useSyncExternalStore(subscribe,()=>view,()=>view)}
