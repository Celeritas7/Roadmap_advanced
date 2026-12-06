// Candidate-only durable checked action transport. No automatic replay,
// legacy outbox migration, task writes or production integration.
import {bindCandidateRpc,type CandidateAccount,type CandidateRpcSource} from '../client/account-lifecycle.ts'
import {canonical} from '../staging/mirror-contract.ts'
import type {TaskRow} from '../../src/types.ts'
type Kind='task.done'|'task.skipped'
type Input={taskId:string;baseSeq:number;kind:Kind;suggestionId:string|null;reason:string|null}
type Saved=Readonly<Input&{version:1;owner:string;requestId:string}>
type State='prepared'|'pending'|'awaiting-projection'|'confirmed'|'superseded'|'unknown'|'stale'
export type ActionResult=Readonly<{owner:string;requestId:string;canonicalId:string;taskId:string;baseSeq:number;kind:Kind;
 state:State;seq:number|null;reply:{status:string;at:string}|null;task:TaskRow}>
const prefix='rm-checked-action-v1:'
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)
const keys=(x:unknown,expected:string[]):x is Record<string,unknown>=>object(x)&&Object.keys(x).sort().join('|')===[...expected].sort().join('|')
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x)
const positive=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0
const bytes=(x:string)=>new TextEncoder().encode(x).length
const stamp=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x
const rowStamp=(x:unknown)=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(x)&&Number.isFinite(Date.parse(x))
const same=(a:unknown,b:unknown)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b))
const refused=()=>Error('Action not confirmed. The original saved request was retained.')
function need(ok:unknown):asserts ok{if(!ok)throw refused()}
const validInput=(p:unknown):p is Input=>object(p)&&uuid(p.taskId)&&positive(p.baseSeq)&&
 ['task.done','task.skipped'].includes(String(p.kind))&&(p.suggestionId===null||typeof p.suggestionId==='string'&&p.suggestionId.trim().length>0&&bytes(p.suggestionId)<=200)&&
 (p.kind==='task.done'?p.reason===null:typeof p.reason==='string'&&p.reason.trim()===p.reason&&!!p.reason&&bytes(p.reason)<=500)
const exactInput=(p:Input):Input=>({taskId:p.taskId,baseSeq:p.baseSeq,kind:p.kind,suggestionId:p.suggestionId,reason:p.reason})
function parse(raw:string,owner:string,taskId:string):Saved{
 need(bytes(raw)<=4096)
 const p:unknown=JSON.parse(raw)
 need(keys(p,['version','owner','requestId','taskId','baseSeq','kind','suggestionId','reason'])&&p.version===1&&p.owner===owner&&uuid(p.requestId)&&p.taskId===taskId&&validInput(p))
 return Object.freeze({...exactInput(p),version:1,owner,requestId:p.requestId as string})
}
function effect(p:Saved,reply:unknown){
 need(keys(reply,['protocol','owner_id','requested_id','request_id','task_id','base_seq','effect'])&&reply.protocol==='rm-a5c-action-v1'&&reply.owner_id===p.owner&&
  reply.requested_id===p.requestId&&uuid(reply.request_id)&&reply.task_id===p.taskId&&reply.base_seq===p.baseSeq)
 const e=reply.effect
 need(keys(e,['from_app','to_app','kind','src_addr','src_clock','payload','idempotency_key'])&&e.from_app==='rm'&&e.to_app==='wf'&&e.kind===p.kind&&e.src_clock===null&&e.idempotency_key==='rm:checked:'+reply.request_id)
 const a=e.src_addr,v=e.payload
 need(object(a)&&['board_id','item_key','sub_id'].every(k=>typeof a[k]==='string'&&!!String(a[k]).trim())&&
  typeof a.item_key==='string'&&/^(app|study|office):.+/.test(a.item_key)&&bytes(JSON.stringify(a))<=4096)
 need(object(v)&&stamp(v.at)&&same(v,{board_id:a.board_id,item_key:a.item_key,sub_id:a.sub_id,at:v.at,suggestion_id:p.suggestionId,...(p.kind==='task.skipped'?{reason:p.reason}:{})}))
 return {canonicalId:reply.request_id,effect:structuredClone(e)}
}
const taskKeys=['id','parent_id','title','done','kind','position','expanded','tags','streak','streak_day','created_at','updated_at']
function checkedStatus(p:Saved,id:string,value:unknown):ActionResult{
 need(keys(value,['protocol','owner_id','request_id','task_id','base_seq','kind','seq','reply','state','task'])&&
  value.protocol==='rm-a5c-action-v1'&&value.owner_id===p.owner&&value.request_id===id&&value.task_id===p.taskId&&value.base_seq===p.baseSeq&&value.kind===p.kind&&
  ['prepared','pending','awaiting-projection','confirmed','superseded','unknown','stale'].includes(String(value.state)))
 const state=value.state as State,seq=value.seq,r=value.reply,t=value.task
 need(state==='prepared'?seq===null&&r===null:positive(seq)&&seq>p.baseSeq)
 need(['prepared','pending'].includes(state)?r===null:keys(r,['status','at'])&&stamp(r.at)&&
  (state==='unknown'||state==='stale'?r.status===state:['applied','already'].includes(String(r.status))))
 need(keys(t,taskKeys)&&t.id===p.taskId&&(t.parent_id===null||uuid(t.parent_id))&&t.kind==='task'&&typeof t.title==='string'&&
  typeof t.done==='boolean'&&typeof t.expanded==='boolean'&&Number.isSafeInteger(t.position)&&
  Number.isSafeInteger(t.streak)&&Number(t.streak)>=0&&(t.streak_day===null||typeof t.streak_day==='string'&&/^\d{4}-\d\d-\d\d$/.test(t.streak_day))&&
  Array.isArray(t.tags)&&t.tags.every(x=>typeof x==='string')&&t.tags.includes('wf')&&rowStamp(t.created_at)&&rowStamp(t.updated_at))
 if(state==='confirmed')need(!t.tags.includes('orphaned')&&!t.tags.includes('wf-orphan')&&(p.kind==='task.done'?t.done===true:t.tags.includes('parked')))
 const task=structuredClone(t) as TaskRow
 Object.freeze(task.tags);Object.freeze(task)
 const reply=r===null?null:Object.freeze({...r as {status:string;at:string}})
 return Object.freeze({owner:p.owner,requestId:p.requestId,canonicalId:id,taskId:p.taskId,baseSeq:p.baseSeq,kind:p.kind,state,seq:seq as number|null,reply,task})
}
export function createCheckedActions({account,client,storage,uuid:makeId,exclusive,assertTarget,acceptCurrent}:{
 account:CandidateAccount;client:CandidateRpcSource;storage:Storage;uuid:()=>string;
 exclusive:<T>(owner:string,work:()=>Promise<T>)=>Promise<T>;
 assertTarget:(input:Input,owner:string)=>void;
 // A current, independently read and rendered task must match the returned
 // row before a terminal attempt is removed. This callback must not write.
 acceptCurrent:(result:ActionResult)=>boolean
}){
 const rpc=bindCandidateRpc(client,account)
 const key=(owner:string,taskId:string)=>prefix+owner+':'+taskId
 const saved=(owner:string,taskId:string)=>{const raw=storage.getItem(key(owner,taskId));return raw===null?null:{raw,p:parse(raw,owner,taskId)}}
 const capture=()=>account.capture(true)
 function pending(){
  const lease=capture(),out:Saved[]=[]
  for(let i=0;i<storage.length;i++){
   const k=storage.key(i),start=prefix+lease.owner+':'
   if(!k?.startsWith(start))continue
   const taskId=k.slice(start.length);need(uuid(taskId))
   const p=saved(lease.owner,taskId);if(p)out.push(p.p)
  }
  account.assert(lease,true);return out
 }
 async function save(input:Input){
  need(validInput(input));const data=exactInput(input),lease=capture()
  return exclusive(lease.owner,async()=>{
   account.assert(lease,true)
   const old=saved(lease.owner,data.taskId)
   if(old){need(same(exactInput(old.p),data));return old.p}
   assertTarget(data,lease.owner);account.assert(lease,true)
   const p={...data,version:1 as const,owner:lease.owner,requestId:makeId()}
   const raw=JSON.stringify(p),validated=parse(raw,lease.owner,data.taskId)
   storage.setItem(key(lease.owner,data.taskId),raw)
   need(storage.getItem(key(lease.owner,data.taskId))===raw)
   return validated
  })
 }
 async function run(taskId:string,allowPublish=false):Promise<ActionResult>{
  need(uuid(taskId));const lease=capture()
  return exclusive(lease.owner,async()=>{
   account.assert(lease,true)
   const attempt=saved(lease.owner,taskId);need(attempt)
   const {raw,p}=attempt,k=key(lease.owner,taskId)
   const current=()=>{account.assert(lease,true);need(storage.getItem(k)===raw)}
   try{
    current()
    const prepared=await rpc.rpc('ga_roadmap_prepare_action',{p_task_id:p.taskId,p_request_id:p.requestId,p_base_seq:p.baseSeq,
     p_kind:p.kind,p_suggestion_id:p.suggestionId,p_reason:p.reason})
    current();need(!prepared.error)
    const e=effect(p,prepared.data)
    const read=async()=>{
     current();const status=await rpc.rpc('ga_roadmap_action_status',{p_request_id:e.canonicalId});current();need(!status.error)
     return checkedStatus(p,e.canonicalId,status.data)
    }
    let result=await read()
    if(result.state==='prepared'&&allowPublish){
     current()
     const sent=await rpc.rpc('akatsuki_publish',{p:e.effect})
     current();need(!sent.error)
     const ack=Array.isArray(sent.data)?sent.data.length===1?sent.data[0]:null:sent.data
     need(object(ack)&&positive(ack.seq)&&ack.seq>p.baseSeq&&['pending','skipped','closed'].includes(String(ack.status))&&ack.code!=='AK201')
     result=await read();need(result.seq===ack.seq)
    }
    current()
    if(['confirmed','superseded','unknown','stale'].includes(result.state)&&acceptCurrent(result)===true){
     current();storage.removeItem(k);need(storage.getItem(k)===null)
    }
    return result
   }catch(error){if(account.isCurrent(lease))account.invalidate('checked-action-unconfirmed');throw error}
  })
 }
 return Object.freeze({pending,save,run})
}
