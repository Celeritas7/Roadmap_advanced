// Checked stream inside the actual native document. No second Auth lookup.
// Canonical rows remain separate from the reversible Plan-only projection.
import {useSyncExternalStore,useLayoutEffect} from 'react'
import {documentAccount,fixtureOrigin,fixtureOwner} from '../../src/lib/native-document.ts'
import {useStore} from '../../src/store/useStore.ts'
import type {TaskRow} from '../../src/types.ts'
import {createCandidateAccountLifecycle,type CandidateLease} from '../client/account-lifecycle.ts'
import {createReviewedStreamClient,type StreamStep} from '../stream-compatibility/client.ts'
import {parseMinimumSnapshot,selectMinimumTasks} from '../minimum-enabled/task-view.mjs'
import {beginNativeReview,nativeReviewHeld} from './native-hold.ts'
type Snapshot=ReturnType<typeof parseMinimumSnapshot>
type Mode='all'|'linked'
type View=Readonly<{held:boolean;busy:boolean;mode:Mode;message:string;ready:boolean;version:number;total:number;shown:number}>
const account=createCandidateAccountLifecycle({online:()=>documentAccount.active()&&navigator.onLine!==false})
let snapshot:Snapshot|null=null,canonical:TaskRow[]|null=null,projection:TaskRow[]|null=null
let renderedVersion=-1,renderedRoot:HTMLElement|null=null,version=0,busy=false,mode:Mode='all',applying=false
let message='Review Weekly Focus mirrors without deleting or merging any records.'
let view:View=Object.freeze({held:false,busy:false,mode:'all',message,ready:false,version,total:0,shown:0})
const listeners=new Set<()=>void>()
const observe=()=>view
const subscribe=(f:()=>void)=>{listeners.add(f);return()=>{listeners.delete(f)}}
const queuePrefix='rm-a5b-reviewed-stream:rm-mirror-v1:'
const ownerQueue=()=>Object.keys(localStorage).filter(k=>k.startsWith(queuePrefix+fixtureOwner+':'))
function currentProjection(){
 if(!snapshot||useStore.getState().tree!==canonical)return null
 return mode==='all'?canonical:projection
}
function publish(){
 const rows=currentProjection(),held=nativeReviewHeld()&&documentAccount.active()
 view=Object.freeze({held,busy,mode:rows?mode:'all',message,ready:held&&!!rows&&account.snapshot().canWrite,
  version,total:rows?canonical!.length:0,shown:rows?.length??0})
 for(const f of listeners)f()
}
function invalidate(reason:string){
 snapshot=null;canonical=null;projection=null;renderedVersion=-1;mode='all';version++
 account.invalidate(reason)
}
account.subscribe(publish)
useStore.subscribe((s,prev)=>{
 if(!applying&&s.tree!==prev.tree&&nativeReviewHeld()){invalidate('native-tree-changed');message='Task view changed. Refresh before continuing.';publish()}
})
documentAccount.subscribe(()=>{
 if(!documentAccount.active()){
  snapshot=null;canonical=null;projection=null;renderedVersion=-1;renderedRoot=null;version++
  account.observeSession(null,'SIGNED_OUT');busy=false;message='Account retired. Saved work remains unchanged.';publish()
 }
})
const toNative=(rows:readonly unknown[]):TaskRow[]=>rows.map(value=>{
 const {user_id:_,...row}=value as TaskRow&{user_id:string}
 return {...row,tags:[...row.tags]}
})
async function request(name:string,args:Record<string,unknown>,lease:CandidateLease,write:boolean){
 const read=name==='ga_roadmap_minimum_snapshot'||name==='ga_roadmap_stream_next'
 if(read?Object.keys(args).length!==0:!['ga_roadmap_receive_task_event','ga_roadmap_ack_task_event'].includes(name)||
  Object.keys(args).length!==1||!Number.isSafeInteger(args.p_seq)||Number(args.p_seq)<=0)throw Error('Unsupported reviewed route.')
 if(!nativeReviewHeld())throw Error('Enter mirror review first.')
 const doc=documentAccount.capture(true)
 account.assert(lease,write)
 if(doc.header!==account.authorization(lease))throw Error('Original credential changed.')
 const response=await fetch(fixtureOrigin+'/rpc/'+name,{method:'POST',credentials:'omit',redirect:'error',
  headers:{'Content-Type':'application/json',Authorization:doc.header},body:JSON.stringify(args),
  signal:AbortSignal.any([doc.signal,lease.signal,AbortSignal.timeout(15000)])})
 const text=await response.text()
 doc.assert();account.assert(lease,write)
 if(new TextEncoder().encode(text).length>4*1024*1024)throw Error('Complete readback not confirmed.')
 const body=JSON.parse(text)
 return response.ok?{data:body,error:null}:{data:null,error:{code:typeof body?.code==='string'?body.code:'HTTP_ERROR',message:'Checked request not confirmed.'}}
}
// ACK proof requires the exact task row to be present in the actual rendered
// Plan in All records mode. Its ancestors come from the same complete readback.
// No off-plan, hidden or outdated row can be silently acknowledged.
function currentRows():readonly TaskRow[]{
 if(!documentAccount.active()||mode!=='all'||renderedVersion!==version||!renderedRoot?.isConnected||!currentProjection()||!canonical)return []
 const byId=new Map(canonical.map(r=>[r.id,r])),ids=new Set<string>()
 for(const el of renderedRoot.querySelectorAll<HTMLElement>('[data-task]')){
  const id=el.dataset.task,row=id?byId.get(id):undefined
  if(!row||row.kind!=='task'||el.querySelector('.jtitle')?.textContent!==row.title)continue
  const checkbox=el.querySelector('button.jck')
  if(!checkbox||checkbox.getAttribute('aria-pressed')!==String(row.done))continue
  let p:TaskRow|undefined=row
  while(p&&!ids.has(p.id)){ids.add(p.id);p=p.parent_id?byId.get(p.parent_id):undefined}
 }
 return canonical.filter(r=>ids.has(r.id))
}
const stream=createReviewedStreamClient({account,storage:localStorage,currentRows,
 rpc:{rpc:(name,args)=>request(name,args,account.capture(true),true)},
 exclusive:async(owner,work)=>{
  if(!navigator.locks)throw Error('Safe browser coordination is unavailable.')
  return navigator.locks.request('rm-a5c-minimum:'+owner,work)
 }})
function enter(){
 documentAccount.assertActive(true)
 if(nativeReviewHeld())return
 beginNativeReview()
 account.observeSession({access_token:documentAccount.token(),user:{id:fixtureOwner,is_anonymous:false}})
 message='Native edits are paused. Refresh the complete task view.'
 publish()
}
async function refresh(){
 documentAccount.assertActive(true)
 if(!nativeReviewHeld()||busy)throw Error('Enter mirror review and finish the current operation.')
 busy=true;publish()
 try{
  const lease=account.beginRead(),reply=await request('ga_roadmap_minimum_snapshot',{},lease,false)
  if(reply.error)throw Error('Complete readback not confirmed.')
  const next=parseMinimumSnapshot(reply.data,fixtureOwner)
  account.assert(lease);documentAccount.assertActive(true)
  const full=toNative(next.tasks),filtered=toNative(selectMinimumTasks(next,'linked'))
  // Force All records while an original receive is still waiting for ACK.
  if(ownerQueue().length)mode='all'
  snapshot=next;canonical=full;projection=filtered;version++;renderedVersion=-1
  applying=true
  try{useStore.setState({tree:full,error:null})}finally{applying=false}
  if(useStore.getState().tree!==full)throw Error('Readback was not committed to this account.')
  account.markReady(lease);message='Current complete task view loaded.'
 }catch(error){
  if(documentAccount.active()){invalidate('readback-unconfirmed');message='Refresh required. Saved deliveries remain unchanged.'}
  throw error
 }finally{busy=false;publish()}
}
async function step():Promise<StreamStep>{
 documentAccount.assertActive(true)
 if(busy||!view.ready||mode!=='all'||renderedVersion!==version)throw Error('Refresh and show All records before continuing.')
 busy=true;publish()
 try{
  const result=await stream.step()
  documentAccount.assertActive(true)
  if(result.status==='refresh'){invalidate('visible-readback-required');message='Receive saved. Refresh to show the exact task before confirmation.'}
  else if(result.status==='confirmed'){invalidate('acknowledged-view-needs-refresh');message='Delivery confirmed. Refresh the current task view.'}
  else message='No reviewed delivery is waiting.'
  return result
 }catch(error){
  if(documentAccount.active()){invalidate('delivery-unconfirmed');message='Delivery was not confirmed. Original saved work remains.'}
  throw error
 }finally{busy=false;publish()}
}
function select(next:Mode){
 if(busy||!view.ready||!currentProjection())throw Error('Refresh before choosing a view.')
 if(next==='linked'&&ownerQueue().length)throw Error('Show All records until the saved delivery is confirmed.')
 mode=next;version++;renderedVersion=-1;publish()
}
export function useReviewView(){return useSyncExternalStore(subscribe,observe,observe)}
export function useReviewedPlanRows(){
 const canonicalTree=useStore(s=>s.tree)
 const state=useReviewView()
 return state.held?currentProjection()??canonicalTree:canonicalTree
}
export function useRenderedReview(root:React.RefObject<HTMLElement|null>){
 const state=useReviewView()
 const tree=useStore(s=>s.tree)
 useLayoutEffect(()=>{
  if(state.held&&currentProjection()&&root.current){
   renderedVersion=state.version;renderedRoot=root.current
   return ()=>{renderedVersion=-1;renderedRoot=null}
  }
 },[state.held,state.version,tree,root])
}
export const reviewControl=Object.freeze({enter,refresh,step,select,snapshot:observe,ownerQueue,
 rendered:()=>renderedVersion===version&&!!renderedRoot?.isConnected})
