// The real App already owns and verifies Auth. This port only exposes that
// document's exact SDK session to the retained account-bound controllers.
import {authClient,authGate} from '../../../src/lib/auth-client.ts'
import {documentAccount} from '../../../src/lib/native-document.ts'
import {supabase as dataClient} from '../../../src/lib/supabase.ts'
import type {Session} from '@supabase/supabase-js'

const initial:Promise<unknown>[]=[]
const reads=new Set(['roadmap_suggestions','roadmap_study_sessions','roadmap_tasks',
 'akatsuki_vocab','akatsuki_task_tags','akatsuki_places','akatsuki_where_now','akatsuki_visits_recent'])
const rpcs=new Set(['ga_roadmap_answer_local_suggestion','ga_roadmap_receive_suggestion_event',
 'ga_roadmap_ack_consumer_event','ga_roadmap_consumer_status',
 'ga_roadmap_publication_read','ga_roadmap_publication_write'])

export function assertSuggestionAccount(){
 documentAccount.assertActive(true)
 const d=documentAccount.snapshot(),a=authGate.snapshot()
 if(a.status!=='verified'||!a.owner||a.owner!==d.owner)throw Error('Reload to use the verified suggestion account. Saved answers were kept.')
 return documentAccount.capture(true)
}

async function getSession(){
 const lease=assertSuggestionAccount()
 const result=await authClient.auth.getSession()
 lease.assert()
 const session=result.data.session
 if(result.error||!session||session.user.is_anonymous||session.user.id!==documentAccount.snapshot().owner||
  'Bearer '+session.access_token!==lease.header)throw Error('The original verified suggestion account is unavailable. Saved work was kept.')
 return result
}

function onAuthStateChange(callback:(event:string,session:Session|null)=>void){
 let live=true,retired=false
 const stop=documentAccount.subscribe(()=>{
  if(live&&!documentAccount.active()&&!retired){retired=true;callback('SIGNED_OUT',null)}
 })
 // Run after the copied module finishes initializing its own controller.
 // No new Auth session, token, owner or browser storage record is created.
 const ready=Promise.resolve().then(getSession).then(({data})=>{
  if(live&&!retired){assertSuggestionAccount();callback('INITIAL_SESSION',data.session)}
 })
 initial.push(ready)
 void ready.catch(()=>{/* The explicit startup reports the failed binding. */})
 return {data:{subscription:{unsubscribe(){live=false;stop()}}}}
}

export async function verifiedSuggestionBindings(){
 await Promise.all(initial)
 assertSuggestionAccount()
}

export const suggestionClient={
 auth:{getSession,onAuthStateChange},
 from(table:string){
  assertSuggestionAccount()
  if(!reads.has(table))throw Error('This shared read is outside suggestion qualification.')
  const builder=dataClient.from(table)
  return new Proxy(builder,{get(target,key,receiver){
   if(['insert','update','upsert','delete'].includes(String(key)))return ()=>{
    throw Error('Direct suggestion and shared writes remain paused. Use the reviewed operation.')
   }
   const value=Reflect.get(target,key,receiver)
   return typeof value==='function'?value.bind(target):value
  }})
 },
 rpc(name:string,args:Record<string,unknown>={}){
  assertSuggestionAccount()
  if(!rpcs.has(name))throw Error('This operation is outside suggestion qualification. Original work was kept.')
  return dataClient.rpc(name,args)
 },
}
