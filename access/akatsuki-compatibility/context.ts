import type {TaskRow} from '../../src/types.ts'
import {sameRow} from '../checked-actions-ui/evidence.ts'
type Address=Readonly<{board_id:string;item_key:string;sub_id:string}>
export type Suggestion=Readonly<{id:string;title:string;say:string;until:string;answer:null|'start'}>
export type Context=Readonly<{owner:string;task:TaskRow;baseSeq:number|null;address:Address|null;suggestions:readonly Suggestion[];started:number}>
export type Origin=Readonly<{app:'rm'|'wf';id:string}>
export type ReminderStatus=Readonly<{status:string;lastResult:string|null;nextShow:string|null}>
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)
const keys=(v:unknown,k:string[]):v is Record<string,unknown>=>obj(v)&&Object.keys(v).sort().join('|')===[...k].sort().join('|')
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v)
const bytes=(v:string)=>new TextEncoder().encode(v).length
const bounded=(v:unknown,n:number):v is string=>typeof v==='string'&&!!v.trim()&&bytes(v)<=n
const stamp=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v))
const bad=()=>Error('Exact task, suggestion or reminder context could not be confirmed.')
const mirror=(t:TaskRow)=>t.tags.some(x=>['wf','wf-orphan','orphaned'].includes(x))
function addr(v:unknown):Address{
 if(!keys(v,['board_id','item_key','sub_id'])||!bounded(v.board_id,500)||v.board_id==='rm'||!bounded(v.item_key,1000)||!bounded(v.sub_id,500))throw bad()
 return Object.freeze({board_id:v.board_id,item_key:v.item_key,sub_id:v.sub_id})
}
export function parseContext(raw:unknown,owner:string,task:TaskRow,started:number,now:number):Context{
 if(!uuid(owner)||!uuid(task.id)||task.kind!=='task'||!Number.isFinite(started)||now<started||now-started>=30000||
  !keys(raw,['protocol','owner_id','task','base_seq','address','suggestions'])||raw.protocol!=='rm-a5c-action-context-v1'||raw.owner_id!==owner||
  !sameRow(raw.task,task)||!Array.isArray(raw.suggestions)||raw.suggestions.length>50)throw bad()
 const a=raw.address===null?null:addr(raw.address),base=raw.base_seq
 if(mirror(task)){
  if(!task.tags.includes('wf')||task.tags.some(x=>['wf-orphan','orphaned'].includes(x))||!a||typeof base!=='number'||!Number.isSafeInteger(base)||base<=0)throw bad()
 }else if(a!==null||base!==null||raw.suggestions.length)throw bad()
 if((task.done||task.tags.includes('parked'))&&raw.suggestions.length)throw bad()
 const seen=new Set<string>(),suggestions=raw.suggestions.map(v=>{
  if(!keys(v,['id','title','say','until','answer'])||!bounded(v.id,200)||seen.has(v.id)||!bounded(v.title,4096)||!bounded(v.say,4096)||
   !stamp(v.until)||Date.parse(v.until)<=now||(v.answer!==null&&v.answer!=='start'))throw bad()
  seen.add(v.id);return Object.freeze({id:v.id,title:v.title,say:v.say,until:v.until,answer:v.answer}) as Suggestion
 })
 const copy=structuredClone(task);Object.freeze(copy.tags);Object.freeze(copy)
 return Object.freeze({owner,task:copy,baseSeq:base as number|null,address:a,suggestions:Object.freeze(suggestions),started})
}
export function contextCurrent(c:Context,owner:string,task:TaskRow|undefined,now:number){
 return !!task&&c.owner===owner&&now>=c.started&&now-c.started<30000&&sameRow(c.task,task)
}
export function chooseSuggestion(c:Context,id:string|null,now:number){
 if(id===null)return null
 if(!c.suggestions.some(s=>s.id===id&&Date.parse(s.until)>now))throw bad()
 return id
}
export function reminderOrigin(c:Context):Origin{
 if(c.address){const a=c.address;return Object.freeze({app:'wf',id:JSON.stringify([a.board_id,a.item_key,a.sub_id])})}
 return Object.freeze({app:'rm',id:'task:'+c.task.id})
}
const statuses=new Set(['registered','scheduled','pending','snoozed','paused','waiting_for_conditions','waiting_for_arrival','completed','done','skipped','cancelled','triggered'])
export function parseReminderStatus(raw:unknown,owner:string,origin:Origin):ReminderStatus{
 if(!Array.isArray(raw)||raw.length>1)throw bad()
 if(!raw.length)return Object.freeze({status:'not scheduled',lastResult:null,nextShow:null})
 const r=raw[0]
 if(!keys(r,['id','user_id','source_app','source_task_id','status','last_result','next_show_at'])||!uuid(r.id)||r.user_id!==owner||
  r.source_app!==origin.app||r.source_task_id!==origin.id||typeof r.status!=='string'||!statuses.has(r.status)||
  (r.last_result!==null&&!['done','skipped','cancelled'].includes(String(r.last_result)))||
  (r.next_show_at!==null&&!stamp(r.next_show_at)))throw bad()
 return Object.freeze({status:r.status,lastResult:r.last_result as string|null,nextShow:r.next_show_at as string|null})
}
export function confirmReceipt(raw:unknown,expected:{owner:string;canonicalId:string;taskId:string;kind:string;seq:number|null},sid:string){
 if(!keys(raw,['protocol','owner_id','request_id','task_id','suggestion_id','kind','seq','outcome'])||raw.protocol!=='rm-a5c-suggestion-receipt-v1'||
  raw.owner_id!==expected.owner||raw.request_id!==expected.canonicalId||raw.task_id!==expected.taskId||raw.suggestion_id!==sid||
  raw.kind!==expected.kind||raw.seq!==expected.seq||!['recorded','previous-history-retained'].includes(String(raw.outcome)))throw bad()
 return raw.outcome as 'recorded'|'previous-history-retained'
}
