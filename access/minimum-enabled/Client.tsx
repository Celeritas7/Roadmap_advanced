// Isolated signed delivery / recovery UI. Native task editing stays unavailable.
import React from 'react'
import {createRoot} from 'react-dom/client'
import {createCandidateAccountLifecycle,type CandidateLease} from '../client/account-lifecycle.ts'
import {createReviewedStreamClient} from '../stream-compatibility/client.ts'
import {parseMinimumSnapshot,selectMinimumTasks} from './task-view.mjs'
import {JourneyView} from '../../src/features/plan/JourneyView.tsx'
import {PlanFolders} from '../../src/features/plan/PlanFolders.tsx'
import {useStore} from '../../src/store/useStore.ts'
import type {TaskRow} from '../../src/types.ts'

type Config={origin:string;owner:string;token:string}
type Snapshot=ReturnType<typeof parseMinimumSnapshot>
const sessionKey='rm-a5c-minimum-session',queuePrefix='rm-a5b-reviewed-stream:'
const isId=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
const raw=sessionStorage.getItem(sessionKey)
if(!raw)throw Error('A disposable fixture session is required.')
let config=JSON.parse(raw) as Config
const endpoint=new URL(config.origin)
if(endpoint.protocol!=='http:'||endpoint.hostname!=='127.0.0.1'||!endpoint.port||endpoint.pathname!=='/'||endpoint.search||endpoint.hash||endpoint.username||endpoint.password||
 !isId(config.owner)||typeof config.token!=='string'||!config.token||config.token.length>16384)throw Error('Only a signed loopback fixture is supported.')
const origin=endpoint.origin
const account=createCandidateAccountLifecycle({online:()=>navigator.onLine!==false})
let snapshot:Snapshot|null=null,mode:'all'|'linked'='all',busy=false,message='Refresh the current task view.'
const queue=()=>Object.fromEntries(Object.keys(localStorage).filter(k=>k.startsWith(queuePrefix)).sort().map(k=>[k,localStorage.getItem(k)]))
function publish(){
 const view=account.snapshot(),sameOwner=snapshot?.owner_id===account.owner()
 if(!sameOwner||view.status==='reload-required'||view.status==='signed-out')snapshot=null
 const effective=view.canWrite?mode:'all'
 const rows=snapshot?selectMinimumTasks(snapshot,effective):[]
 useStore.setState({tree:Array.from(rows) as TaskRow[],message,busy,mode:effective,ready:view.canWrite,total:snapshot?.tasks.length??0,owner:account.owner(),status:view.status})
}
account.subscribe(publish)
account.observeSession({access_token:config.token,user:{id:config.owner,is_anonymous:false}})
function route(name:string,args:Record<string,unknown>){
 if(['ga_roadmap_minimum_snapshot','ga_roadmap_stream_next'].includes(name)){if(Object.keys(args).length)throw Error('Unexpected read arguments.');return}
 const keys=Object.keys(args)
 if(!['ga_roadmap_receive_task_event','ga_roadmap_ack_task_event'].includes(name)||keys.length!==1||keys[0]!=='p_seq'||!Number.isSafeInteger(args.p_seq)||Number(args.p_seq)<=0)throw Error('Unsupported recovery operation.')
}
async function request(name:string,args:Record<string,unknown>,lease:CandidateLease,write:boolean){
 route(name,args);account.assert(lease,write)
 const response=await fetch(origin+'/rpc/'+name,{method:'POST',credentials:'omit',redirect:'error',
  headers:{'Content-Type':'application/json',Authorization:account.authorization(lease)},body:JSON.stringify(args),signal:AbortSignal.any([lease.signal,AbortSignal.timeout(15000)])})
 const text=await response.text();account.assert(lease,write)
 if(new TextEncoder().encode(text).length>4*1024*1024)throw Error('The complete task view could not be confirmed.')
 const body=JSON.parse(text)
 return response.ok?{data:body,error:null}:{data:null,error:{code:typeof body?.code==='string'?body.code:'HTTP_ERROR',message:typeof body?.message==='string'?body.message:'Request not confirmed.'}}
}
const stream=createReviewedStreamClient({account,storage:localStorage,
 rpc:{rpc:(name,args)=>request(name,args,account.capture(true),true)},
 exclusive:async(owner,work)=>{
  if(!navigator.locks)throw Error('This browser cannot safely coordinate saved deliveries.')
  return navigator.locks.request('rm-a5c-minimum:'+owner,work)
 },
 currentRows:()=>useStore.getState().tree,
})
async function refresh(){
 if(busy)throw Error('Wait for the current recovery operation.')
 busy=true;publish()
 try{
  const lease=account.beginRead(),reply=await request('ga_roadmap_minimum_snapshot',{},lease,false)
  if(reply.error)throw Object.assign(Error('The current task view could not be confirmed.'),{code:reply.error.code})
  const next=parseMinimumSnapshot(reply.data,lease.owner);account.assert(lease)
  snapshot=next
  // A pending receive must be visible before the separate explicit ACK action.
  if(Object.keys(queue()).some(k=>k.startsWith(queuePrefix+'rm-mirror-v1:'+lease.owner+':')))mode='all'
  account.markReady(lease);message='Current task view loaded.'
 }catch(error){account.invalidate('task-view-unconfirmed');message='Task view needs refresh. Saved deliveries remain unchanged.';throw error}
 finally{busy=false;publish()}
}
async function step(){
 if(busy)throw Error('Wait for the current recovery operation.')
 busy=true;publish()
 try{
  const result=await stream.step()
  if(result.status==='refresh')message='Receive saved. Refresh the task view before confirming.'
  else if(result.status==='confirmed'){account.invalidate('acknowledged-view-needs-refresh');message='Delivery confirmed. Refresh the task view.'}
  else message='No reviewed delivery is waiting.'
  return result
 }catch(error){
  message=(error as {code?:string})?.code==='PT409'?'Review required. The original saved delivery remains.':'Delivery was not confirmed. The original saved delivery remains.'
  throw error
 }finally{busy=false;publish()}
}
function select(modeValue:'all'|'linked'){
 if(busy||!account.snapshot().canWrite)throw Error('Refresh before changing the mirror view.')
 mode=modeValue;publish()
}
function changeOwner(owner:string,token:string){
 if(!isId(owner)||typeof token!=='string'||!token||token.length>16384)throw Error('Invalid fixture session.')
 config={...config,owner,token};sessionStorage.setItem(sessionKey,JSON.stringify(config))
 account.observeSession({access_token:token,user:{id:owner,is_anonymous:false}},'SIGNED_IN')
 message='Account changed. Reload to load that account’s task view.';publish()
}
window.addEventListener('offline',()=>{account.invalidate('offline');message='Offline. Saved deliveries remain available after reconnecting.';publish()})
window.addEventListener('online',()=>{account.invalidate('reconnected');message='Connection restored. Refresh before continuing.';publish()})
const expiry=setInterval(()=>account.expire(),250)
window.addEventListener('pagehide',()=>clearInterval(expiry),{once:true})
function Client(){
 const state=useStore()
 return <main>
  <h1>Mirror delivery and recovery preview</h1>
  <p>Review saved deliveries and choose which task records to show. Task editing is paused in this preview.</p>
  <section aria-label="Delivery controls">
   <button disabled={state.busy||state.status==='offline'||state.status==='reload-required'} onClick={()=>void refresh().catch(()=>{})}>Refresh task view</button>
   <button disabled={state.busy||!state.ready} onClick={()=>void step().catch(()=>{})}>Synchronize / confirm saved event</button>
   <p role="status">{state.message}</p><span data-testid="account-status">{state.status}</span>
  </section>
  <section aria-label="Mirror view">
   <button disabled={state.busy||!state.ready} aria-pressed={state.mode==='all'} onClick={()=>select('all')}>All records</button>
   <button disabled={state.busy||!state.ready} aria-pressed={state.mode==='linked'} onClick={()=>select('linked')}>Linked mirrors only</button>
   <p data-testid="view-count">{state.tree.length} of {state.total} records shown. {state.total-state.tree.length} records remain available in All records.</p>
  </section>
  <section aria-label="Normal Plan folder counts"><div inert><PlanFolders /></div></section>
  <section aria-label="DX task plan"><h2>DX Engineer</h2><div inert><JourneyView projectId="dx" /></div></section>
 </main>
}
declare global{interface Window{minimumFixture:{refresh:typeof refresh;step:typeof step;changeOwner:typeof changeOwner;queue:typeof queue;account:()=>ReturnType<typeof account.snapshot>;canonical:()=>unknown[];displayed:()=>TaskRow[];ready:boolean}}}
window.minimumFixture={refresh,step,changeOwner,queue,account:account.snapshot,canonical:()=>snapshot?Array.from(snapshot.tasks):[],displayed:()=>useStore.getState().tree,ready:true}
createRoot(document.getElementById('root')!).render(<Client />)
// Initial read is permitted. Reload and reconnect never send or ACK a delivery.
void refresh().catch(()=>{})
