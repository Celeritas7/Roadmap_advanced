// The existing durable mirror controller and current-account RPC binding are
// reused. No automatic replay, no old queue deletion, no optimistic tree writes.
import {createMirrors,canonical,normalizeMirror,type MirrorEvent,type MirrorResult} from '../staging/mirror-contract.ts'
import type {CandidateAccount,CandidateLease} from '../client/account-lifecycle.ts'
type Rpc={rpc:(name:string,args:Record<string,unknown>)=>Promise<{data:unknown;error:{message?:string;code?:string}|null}>}
type Options={account:CandidateAccount;rpc:Rpc;storage:Storage;
 exclusive:<T>(owner:string,work:()=>Promise<T>)=>Promise<T>;
 currentRows:()=>readonly unknown[]}
export type StreamStep={status:'idle'|'refresh'|'confirmed';seq?:number;taskId?:string}
const prefix='rm-a5b-reviewed-stream:'
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x)
const same=(a:unknown,b:unknown)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b))
const refused=()=>Error('Mirror review could not be confirmed. Original saved work remains unchanged.')
function namespace(storage:Storage):Storage{
 const names=()=>Array.from({length:storage.length},(_,i)=>storage.key(i)).filter((k):k is string=>!!k&&k.startsWith(prefix))
 return {
  get length(){return names().length},
  key:i=>names()[i]?.slice(prefix.length)??null,
  getItem:k=>storage.getItem(prefix+k),setItem:(k,v)=>storage.setItem(prefix+k,v),
  removeItem:k=>storage.removeItem(prefix+k),clear:()=>{for(const k of names())storage.removeItem(k)},
 }
}
function queue(value:unknown,owner:string):{event:MirrorEvent|null;taskId:string|null}{
 if(!object(value)||Object.keys(value).length!==6||value.protocol!=='rm-a5b-stream-v1'
  ||value.owner_id!==owner||value.productionQualified!==false
  ||!['prospective-event','established-source'].includes(String(value.scope))
  ||(value.task_id!==null&&!uuid(value.task_id))
  ||(value.scope==='established-source'&&!uuid(value.task_id)))throw refused()
 if(value.event_text===null)return {event:null,taskId:value.task_id as string|null}
 if(typeof value.event_text!=='string'||new TextEncoder().encode(value.event_text).length>22000)throw refused()
 // Skip quoted strings while checking JSON number tokens. The old controller
 // represents sequences as safe integers; do not silently round opaque numeric
 // source fields. Exact non-integer/oversized numbers need a reviewed transport.
 const tokens=value.event_text.match(/"(?:\\[\s\S]|[^"\\])*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/g)??[]
 if(tokens.some(t=>t[0]!=='"'&&(!/^-?(?:0|[1-9]\d*)$/.test(t)||!Number.isSafeInteger(Number(t)))))throw refused()
 return {event:normalizeMirror(JSON.parse(value.event_text)),taskId:value.task_id as string|null}
}
function visible(result:MirrorResult,owner:string,rows:readonly unknown[]){
 if(!result.taskId||result.suppressed||!result.tasks.some(t=>t.id===result.taskId))return false
 return result.tasks.every(expected=>{
  const matches=rows.filter(r=>object(r)&&r.id===expected.id)
  if(matches.length!==1||!object(matches[0]))return false
  const {user_id,...actual}=matches[0]
  return (user_id===undefined||user_id===owner)&&same(actual,expected)
 })
}
export function createReviewedStreamClient({account,rpc,storage,exclusive,currentRows}:Options){
 let lease:CandidateLease|null=null,running=false
 const current=()=>{if(!lease)throw refused();account.assert(lease,true);return lease}
 const checked:Rpc={rpc:async(name,args)=>{
  current()
  const result=await rpc.rpc(name,args)
  current();return result
 }}
 const mirrors=createMirrors({client:checked,storage:namespace(storage)})
 async function step():Promise<StreamStep>{
  if(running)throw Error('Wait for the current mirror review.')
  const actor=account.capture(true);running=true
  try{
   return await exclusive(actor.owner,async()=>{
    account.assert(actor,true);lease=actor;mirrors.bind(actor.owner)
    // Keep older controller bytes separate. Never silently claim or discard a
    // legacy pending delivery, even if the source has a matching title.
    for(let i=0;i<storage.length;i++){
     if(storage.key(i)?.startsWith('rm-mirror-v1:'+actor.owner+':'))throw Error('An older mirror delivery needs review first.')
    }
    const saved=mirrors.list()
    if(saved.length>1)throw refused()
    let original=saved[0],expected:string|null=null
    if(!original){
     const reply=await checked.rpc('ga_roadmap_stream_next',{})
     if(reply.error)throw refused()
     const next=queue(reply.data,actor.owner)
     if(!next.event)return {status:'idle'}
     expected=next.taskId
     original=mirrors.prepare(next.event)
     if(mirrors.list().length!==1||!same(mirrors.list()[0],original))throw refused()
    }
    const result=await mirrors.run(original)
    current()
    if(!result.taskId||result.suppressed||(expected!==null&&result.taskId!==expected))throw refused()
    if(!visible(result,actor.owner,currentRows())){
     account.invalidate('mirror-readback-required')
     return {status:'refresh',seq:original.event.seq,taskId:result.taskId}
    }
    await mirrors.confirm(result)
    current()
    if(!visible(result,actor.owner,currentRows()))throw refused()
    mirrors.acknowledge(result)
    return {status:'confirmed',seq:original.event.seq,taskId:result.taskId}
   })
  }catch(error){
   if(account.isCurrent(actor))account.invalidate('mirror-delivery-unconfirmed')
   throw error
  }finally{lease=null;running=false}
 }
 return Object.freeze({step})
}
