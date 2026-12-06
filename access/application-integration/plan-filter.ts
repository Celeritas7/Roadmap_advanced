// A normal Plan projection; never replace or mutate the canonical task store.
import type {TaskRow} from '../../src/types.ts'
import {parseMinimumSnapshot,selectMinimumTasks} from '../minimum-enabled/task-view.mjs'
import {canonical} from '../staging/mirror-contract.ts'
type Lease={owner:string;assert():void}
type View=Readonly<{mode:'all'|'linked';busy:boolean;message:string;rows:TaskRow[]|null;linked:TaskRow[]|null;expiresAt:number|null}>
type Options={getRows:()=>TaskRow[];available:()=>boolean;capture:()=>Lease;read:(lease:Lease)=>Promise<unknown>;now?:()=>number}
const allMessage='All records shown. No tasks are deleted.'
const mismatch=()=>Error('Current tasks differ from the complete mirror assessment. Refresh Roadmap before filtering.')
const same=(a:unknown,b:unknown)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b))
export function projectCurrentPlan(value:unknown,owner:string,rows:TaskRow[]):TaskRow[]{
 const snapshot=parseMinimumSnapshot(value,owner)
 if(snapshot.tasks.length!==rows.length)throw mismatch()
 const expected=new Map(snapshot.tasks.map((row:{id:string})=>[row.id,row]))
 const seen=new Set<string>()
 for(const row of rows){
  const full=expected.get(row.id)
  if(!full||seen.has(row.id))throw mismatch()
  seen.add(row.id)
  const {user_id,...task}=full as TaskRow&{user_id:string}
  const {user_id:localOwner,...local}=row as TaskRow&{user_id?:string}
  if(user_id!==owner||(localOwner!==undefined&&localOwner!==owner)||!same(task,local))throw mismatch()
 }
 const keep=new Set(selectMinimumTasks(snapshot,'linked').map((row:{id:string})=>row.id))
 return rows.filter(row=>keep.has(row.id))
}
export function createPlanFilter({getRows,available,capture,read,now=()=>Date.now()}:Options){
 let generation=0
 let view:View=Object.freeze({mode:'all',busy:false,message:allMessage,rows:null,linked:null,expiresAt:null})
 const listeners=new Set<()=>void>()
 const publish=(next:View)=>{view=Object.freeze(next);for(const f of listeners)f()}
 function all(message=allMessage){
  generation++
  publish({mode:'all',busy:false,message,rows:null,linked:null,expiresAt:null})
 }
 function expire(){
  if(view.expiresAt!==null&&now()>=view.expiresAt)all('Mirror assessment expired. All records shown; select Linked mirrors only to refresh.')
 }
 async function linked(){
  if(view.busy)return
  const ticket=++generation,rows=getRows(),started=now()
  publish({mode:'all',busy:true,message:'Checking current mirror links…',rows:null,linked:null,expiresAt:null})
  try{
   if(!available())throw Error('Mirror assessment needs the current signed-in account and an active connection.')
   const lease=capture(),value=await read(lease)
   if(ticket!==generation)return
   lease.assert()
   if(!available()||getRows()!==rows||now()<started||now()-started>=30000)throw mismatch()
   const selected=projectCurrentPlan(value,lease.owner,rows)
   lease.assert()
   if(ticket!==generation||getRows()!==rows||!available())return
   publish({mode:'linked',busy:false,message:'Showing ordinary tasks and confirmed linked mirrors. Other records are retained.',rows,linked:selected,expiresAt:started+30000})
  }catch(error){
   if(ticket!==generation)return
   all(error instanceof Error?error.message:'Mirror assessment unavailable. All records shown.')
  }
 }
 return Object.freeze({snapshot:()=>view,subscribe(f:()=>void){listeners.add(f);return()=>{listeners.delete(f)}},
  all,linked,expire,rows(current:TaskRow[]){
   return view.mode==='linked'&&view.rows===current&&view.linked&&view.expiresAt!==null&&now()<view.expiresAt&&available()?view.linked:current
  }})
}
