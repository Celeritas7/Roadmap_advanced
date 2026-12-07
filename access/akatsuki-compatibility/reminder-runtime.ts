// The existing reminder entry point now shares the immutable document lease.
// No second Auth lookup, feed, push, scheduling or task mutation.
import {useSyncExternalStore} from 'react'
import {documentAccount,fixtureOwner} from '../../src/lib/native-document.ts'
import {supabase} from '../../src/lib/supabase.ts'
import {useStore} from '../../src/store/useStore.ts'
import type {TaskRow} from '../../src/types.ts'
import {nativeReviewHeld,nativeRequest} from '../minimum-app-stream/native-hold.ts'
import {sameRow} from '../checked-actions-ui/evidence.ts'
import {parseContext,contextCurrent,reminderOrigin,parseReminderStatus,type Origin,type ReminderStatus} from './context.ts'
type View=Readonly<{id:string|null;title:string;busy:boolean;origin:Origin|null;status:ReminderStatus|null;message:string}>
const empty:View=Object.freeze({id:null,title:'',busy:false,origin:null,status:null,message:''})
let view=empty,ticket=0
let timer:number|undefined
const listeners=new Set<()=>void>()
function publish(next:View){view=Object.freeze(next);for(const f of listeners)f()}
function close(){ticket++;if(timer!==undefined)window.clearTimeout(timer);timer=undefined;publish(empty)}
documentAccount.subscribe(()=>{if(!documentAccount.active())close()})
useStore.subscribe((s,p)=>{if(s.tree!==p.tree&&view.id)close()})
function ready(){return documentAccount.active()&&documentAccount.snapshot().status==='ready'&&navigator.onLine!==false&&!nativeReviewHeld()}
export async function openTaskReminder(task:TaskRow){
 if(!ready())throw Error('Sign in and refresh Roadmap before checking reminders.')
 // The Plan renderer wraps the canonical row with an empty children array.
 // Compare the entire task row after removing that presentation-only field.
 const {children,...rendered}=task as TaskRow&{children?:unknown}
 const rows=useStore.getState().tree,original=rows.find(t=>t.id===task.id)
 if(!original||!sameRow(original,rendered)||(children!==undefined&&(!Array.isArray(children)||children.length!==0))){
  close();publish({...empty,id:task.id,title:task.title,message:'The task changed. Refresh before checking reminders.'});return
 }
 close()
 const n=++ticket,started=Date.now(),lease=documentAccount.capture(true),end=nativeRequest()
 const assert=()=>{
  lease.assert()
  if(n!==ticket||!ready()||useStore.getState().tree!==rows||Date.now()-started>=30000||Date.now()<started)
   throw Error('The reminder context changed. Reopen to refresh.')
 }
 publish({...empty,id:task.id,title:task.title,busy:true,message:'Checking the exact source reminder…'})
 try{
  const response=await supabase.rpc('ga_roadmap_action_context',{p_task_id:task.id})
  assert();if(response.error)throw Error('The task source is not confirmed. No reminder was changed.')
  const context=parseContext(response.data,fixtureOwner,original,started,Date.now())
  const origin=reminderOrigin(context)
  const result=await supabase.from('akatsuki_task_status').select('id,user_id,source_app,source_task_id,status,last_result,next_show_at')
   .eq('user_id',fixtureOwner).eq('source_app',origin.app).eq('source_task_id',origin.id).limit(2)
  assert()
  if(result.error||!contextCurrent(context,fixtureOwner,useStore.getState().tree.find(t=>t.id===task.id),Date.now()))throw Error('Reminder status unavailable. No reminder was changed.')
  const status=parseReminderStatus(result.data,fixtureOwner,origin)
  publish({id:task.id,title:task.title,busy:false,origin,status,message:'Reminder status is separate from checklist completion.'})
  timer=window.setTimeout(()=>{if(n===ticket)publish({...view,origin:null,status:null,message:'Status expired. Refresh before relying on it.'})},Math.max(0,30000-(Date.now()-started)))
 }catch(e){
  if(n===ticket&&documentAccount.active())publish({...empty,id:task.id,title:task.title,message:e instanceof Error?e.message:'Reminder status unavailable.'})
 }finally{end()}
}
export const reminderView=Object.freeze({snapshot:()=>view,subscribe(f:()=>void){listeners.add(f);return()=>{listeners.delete(f)}},close,
 async refresh(){const row=useStore.getState().tree.find(t=>t.id===view.id);if(!row)throw Error('Task no longer available.');await openTaskReminder(row)}})
export function useReminderView(){return useSyncExternalStore(reminderView.subscribe,reminderView.snapshot,reminderView.snapshot)}
