// RM-A4D2D: loaded only by the explicit recovery-hold fixture builder.
// This is an additional presentation/preflight guard. Database authorization
// and current owner locks remain authoritative for every checked request.
import {createRecoveryHolds,recoveryHoldFailure} from './recovery-hold-contract.ts'
import {accountRpc} from './account-rpc.ts'
import {supabase} from '../lib/supabase.ts'
import {useStore} from './useStore.ts'
import type {TaskRow} from '../types.ts'
import type {RpcClient} from './session-contract.ts'

type Json=Record<string,any>
type Surface='task-edit'|'structure'|'creation'|'session'|'reset'|'log'|'comparison'|'import'|'completion'|'mirror'|'study'|'answer'|'shared'|'publication'|'hub-outbox'
const object=(x:unknown):x is Json=>!!x&&typeof x==='object'&&!Array.isArray(x)
const id=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(x)
const retained='Review required. Original saved work and recovery evidence are retained.'
let graphOwner:string|null=null,graphEpoch=-1,message='',seen=false,previous:string|null=null,locked=false
export const recoveryHolds=createRecoveryHolds({client:accountRpc(supabase,()=>recoveryHolds.context(),c=>recoveryHolds.assertContext(c)),isOnline:()=>navigator.onLine})
export const recoveryHoldMessage=()=>message
export const recoveryAccountBlocked=()=>locked||graphOwner!==null&&(graphOwner!==recoveryHolds.context().owner||graphEpoch!==recoveryHolds.context().epoch)
export function setRecoveryHoldMessage(text:string){message=text;recoveryHolds.notify()}
function refuse(text=retained):never{setRecoveryHoldMessage(text);throw Error(text)}
function loopback(){if(!['127.0.0.1','localhost','[::1]'].includes(location.hostname))throw Error('Recovery staging is available only in its disposable local preview.')}
function currentGraph(){
 loopback();const c=recoveryHolds.context(),s=useStore.getState()
 recoveryHolds.assertContext(c)
 if(locked||!c.owner||graphOwner!==c.owner||graphEpoch!==c.epoch||s.loading)throw Error('Refresh current account tasks before reviewing recovery protection.')
 return s.tree
}
export function bindRecoveryTaskSnapshot(owner:string,tasks:TaskRow[]){
 const c=recoveryHolds.context();recoveryHolds.assertContext(c)
 if(locked||owner!==c.owner||!Array.isArray(tasks)||tasks.some(t=>!t||!id(t.id)||(t as TaskRow&{user_id?:string}).user_id!==undefined&&(t as TaskRow&{user_id?:string}).user_id!==owner))
  refuse('Task inventory does not belong to the current account.')
 graphOwner=owner;graphEpoch=c.epoch;recoveryHolds.invalidate('Task inventory refreshed. Refresh recovery protection.')
}
export async function refreshRecoveryHolds(){
 currentGraph();await recoveryHolds.refresh();recoveryHolds.assertIntent({targetIds:[],allowEmpty:true},currentGraph());setRecoveryHoldMessage('Protection refreshed. Preserved records remain read-only.')
}
export function recoveryTaskState(taskId:string){
 try{return recoveryHolds.stateFor(taskId,currentGraph())}
 catch{return {state:'evidence-unavailable',readOnly:true,label:'Read-only — protection unavailable',reason:retained}}
}
export const recoveryTaskReadOnly=(taskId:string)=>recoveryTaskState(taskId).readOnly
export function assertRecoveryTargets(targetIds:string[],includeDescendants=false,destinationIds:string[]=[]){
 try{return recoveryHolds.assertIntent({targetIds,includeDescendants,destinationIds,allowEmpty:targetIds.length===0},currentGraph())}
 catch(e){setRecoveryHoldMessage(e instanceof Error?e.message:retained);throw e}
}
export function recoveryHoldInventory(){
 try{
  const tree=currentGraph(),presentations=recoveryHolds.statesFor(tree),snap=recoveryHolds.snapshot()
  const ready=snap.status==='ready'&&[...presentations.values()].every(p=>p.state!=='evidence-unavailable')
  const records=tree.map(t=>({taskId:t.id,title:t.title,...presentations.get(t.id)!})).filter(t=>t.readOnly)
  return {records,ordinaryCount:ready?tree.filter(t=>t.kind==='task'&&!presentations.get(t.id)?.readOnly).length:0,protectedCount:records.length,evidenceReady:ready}
 }catch{return {records:[],ordinaryCount:0,protectedCount:0,evidenceReady:false}}
}
// Export only the current account's full inventory, including all protected
// rows. Read-only export never drops rows or modifies queue/history storage.
export function recoveryInventoryExport(){
 const tree=currentGraph();return {phase:'RM-A4D2D',productionQualified:false,owner:graphOwner,
  protection:recoveryHolds.snapshot(),tasks:structuredClone(tree)}
}
function one(value:unknown){if(!id(value))refuse('Exact task identity requires review.');return value}
function ids(value:unknown,field='id'){if(!Array.isArray(value))refuse();return value.map(t=>one(t?.[field]))}
function comparisonTargets(comparisonId:unknown,newTask?:unknown){
 const row=useStore.getState().comparisons.find(r=>r.id===comparisonId)
 if(!row&&newTask===undefined)refuse('Load the exact comparison and task before changing it.')
 const old=row?.task_id,newId=newTask===undefined?old:newTask
 if(old===null||newId===null)refuse('This comparison has no current task. Its history requires review.')
 return [...new Set([old,newId].filter(x=>x!==undefined).map(one))]
}
function creationTargets(payload:Json){
 if(payload.kind==='capture'){
  // Capture chooses folders server-side. Until the complete destination set
  // is known, require the full current graph to be ordinary.
  return assertRecoveryTargets(currentGraph().map(t=>t.id),true)
 }
 return assertRecoveryTargets(payload.parent_id===null?[]:[one(payload.parent_id)])
}
function structureTargets(payload:Json){
 const targetIds=ids(payload.tasks),newId=payload.folder?.id
 const destinations=(payload.tasks as Json[]).map(t=>t.parent_id).concat(payload.folder?[payload.folder.parent_id]:[])
  .filter(x=>x!==undefined&&x!==null&&x!==newId&&x!=='$new').map(one)
 // Include old parents as well as new ones; reordering may affect siblings.
 const tree=currentGraph();for(const taskId of targetIds){const p=tree.find(t=>t.id===taskId)?.parent_id;if(p)destinations.push(p)}
 return assertRecoveryTargets(targetIds,true,[...new Set(destinations)])
}
function publicationTargets(snapshot:Json,change:Json){
 const targets:string[]=[]
 if(snapshot.suggestion)targets.push(one(snapshot.suggestion.rm_task_id))
 if(snapshot.banner?.record?.value?.task&&!snapshot.suggestion)refuse('Existing suggestion identity requires review before publication.')
 if(change.op==='publish')targets.push(one(change.suggestion?.rm_task_id))
 return assertRecoveryTargets([...new Set(targets)])
}
function retainedCompletion(p:Json){
 if(!id(p.taskId)||p.owner!==recoveryHolds.context().owner||!id(p.requestId))refuse()
 const raw=localStorage.getItem('rm-completion-v1:'+p.owner+':'+p.taskId)
 if(!raw||JSON.stringify(JSON.parse(raw))!==JSON.stringify(p))refuse('Only the exact saved completion can be checked without publishing.')
}
function surfaceGuard(surface:Surface,method:string,args:any[]){
 const p=args[0],saved=method==='run',body=saved?p?.payload:p
 if(saved&&p?.owner!==undefined&&p.owner!==recoveryHolds.context().owner)refuse('Saved work belongs to another account.')
 switch(surface){
  case 'task-edit':return assertRecoveryTargets(ids(saved?p?.tasks:p))
  case 'reset':return assertRecoveryTargets(ids(saved?p?.tasks:p))
  case 'session':return assertRecoveryTargets([one(saved?p?.taskId:args[1])])
  case 'log':{const entry=saved?p?.entry:p;return assertRecoveryTargets(entry?.task_id===null||entry?.task_id===undefined?[]:[one(entry.task_id)])}
  case 'creation':return creationTargets(body)
  case 'structure':return structureTargets(body)
  case 'comparison':return assertRecoveryTargets(comparisonTargets(saved?p?.comparisonId:p))
  case 'import':return assertRecoveryTargets(comparisonTargets(p?.comparisonId,p?.taskId))
  case 'study':return assertRecoveryTargets([one(saved?p?.event?.taskId:p?.taskId)])
  case 'completion':{
   if(saved&&args[1]===false){
    retainedCompletion(p);const tree=currentGraph()
    // Current protected targets still refuse. Missing targets are checked only
    // by the existing retained-history RPC; it decides removed vs blocked.
    return assertRecoveryTargets(tree.some(t=>t.id===p.taskId)?[p.taskId]:[])
   }
   refuse('Completion publication is closed in this preservation preview. Check the saved reply without resending.')
  }
  case 'publication':return publicationTargets(saved?p.reviewed:p,saved?p.change:args[1])
  // Source-tag, incoming answer and arbitrary outbox references are not
  // guessed from local names/addresses. Their existing queues remain intact.
  case 'shared':case 'answer':case 'mirror':case 'hub-outbox':refuse('This source action requires reviewed identity and admission. '+retained)
 }
}

// Decorate the real existing contract instances in the copied application.
// The original validators, exact-intent storage, receipts and replay protocols
// remain in use. Denial happens before prepare can save a new request.
export function protectRecoveryContract<T extends object>(surface:Surface,contract:T):T{
 type Proof={args:any[];encoded:string;guard:ReturnType<typeof assertRecoveryTargets>}
 const wrapped=new Map<PropertyKey,unknown>(),receipts=new WeakMap<object,Proof>()
 const savedArgs=(args:any[])=>args.map(value=>typeof value==='function'?value:structuredClone(value))
 const checkReceipt=(result:Json)=>{
  const proof=receipts.get(result)
  if(!proof||JSON.stringify(result)!==proof.encoded)refuse('The exact checked result must remain available before confirming it.')
  recoveryHolds.assertContext(proof.guard.context)
  const tree=currentGraph(),live=new Set(tree.map(t=>t.id)),original=proof.args[0]
  if(surface==='structure'&&original.payload.kind==='delete'){
   const expected=ids(original.payload.tasks),deleted=result.deletedIds
   if(!Array.isArray(deleted)||deleted.length!==expected.length||new Set(deleted).size!==expected.length||deleted.some(value=>!expected.includes(value)))refuse()
   // The original contract still validates the exact receipt and saved bytes.
   // Only its confirmed deletion IDs may be absent after applying that result.
   if(proof.guard.targetIds.some(taskId=>!live.has(taskId)&&!deleted.includes(taskId)))refuse()
  }else surfaceGuard(surface,'run',proof.args)
  assertRecoveryTargets(proof.guard.targetIds.filter(taskId=>live.has(taskId)))
  if((surface==='creation'||surface==='structure')&&result.tasks?.length)assertRecoveryTargets(ids(result.tasks),true)
  if(surface==='log'&&result.entry?.task_id)assertRecoveryTargets([one(result.entry.task_id)])
  if(surface==='publication'&&result.current)publicationTargets(result.current,{op:'sync'})
 }
 return new Proxy(contract,{get(target,key,receiver){
  const fn=Reflect.get(target,key,receiver)
  if(typeof fn!=='function')return fn
  if(wrapped.has(key))return wrapped.get(key)
  let value:(...args:any[])=>any=fn as (...args:any[])=>any
  if(['discard','resolve','correctRejected','keepRejected'].includes(String(key)))value=()=>refuse()
  else if(['prepare','run','publish','flush'].includes(String(key))){
   value=(...args:any[])=>{
    if(surface==='publication'&&key==='prepare'){
     const original=args[2];args[2]=()=>{surfaceGuard(surface,'prepare',args);original?.()}
    }
    const invoke=()=>{surfaceGuard(surface,String(key),args);return fn.apply(target,args)}
    if(key==='run'||key==='publish'||key==='flush')return (async()=>{
     // Freeze data before the first await; callers cannot retarget an in-flight
     // request or the receipt guard by mutating their original intent object.
     const original=savedArgs(args)
     await refreshRecoveryHolds();const guard=surfaceGuard(surface,String(key),original)
     if(surface==='publication'){
      const beforeSend=original[1];original[1]=()=>{surfaceGuard(surface,'run',original);beforeSend?.()}
     }
     const result=await fn.apply(target,original)
     if(object(result))receipts.set(result,{args:savedArgs(original),guard,encoded:JSON.stringify(result)})
     return result
    })()
    return invoke()
   }
  }else if(key==='acknowledge'||key==='confirm'){
   value=(...args:any[])=>{
    const check=()=>checkReceipt(args[0])
    if(surface==='publication'&&key==='confirm'){
     // The copied publication contract awaits this inside its Web Lock, just
     // before archiving the exact request. A waiting lock is not stale consent.
     args[2]=async()=>{await refreshRecoveryHolds();check()}
    }
    if(key==='confirm')return (async()=>{await refreshRecoveryHolds();check();return fn.apply(target,args)})()
    check();return fn.apply(target,args)
   }
  }else if(key==='discover')value=async(...args:any[])=>{await refreshRecoveryHolds();return fn.apply(target,args)}
  wrapped.set(key,value);return value
 }})
}
function rpcGuard(surface:Surface,name:string,args:Json){
 switch(name){
  case 'ga_roadmap_edit_tasks':case 'ga_roadmap_reset_daily_tasks':return assertRecoveryTargets(ids(args.p_tasks))
  case 'roadmap_start_session':case 'ga_roadmap_set_daily_task':return assertRecoveryTargets([one(args.p_task_id)])
  case 'ga_roadmap_add_log':return assertRecoveryTargets(args.p_entry?.task_id?[one(args.p_entry.task_id)]:[])
  case 'ga_roadmap_create_tasks':return creationTargets(args.p_payload)
  case 'ga_roadmap_structure':return structureTargets(args.p_payload)
  case 'ga_roadmap_edit_comparison':return assertRecoveryTargets(comparisonTargets(args.p_comparison_id))
  case 'ga_roadmap_import_comparison':return assertRecoveryTargets(comparisonTargets(args.p_comparison_id,args.p_task_id))
  case 'ga_roadmap_prepare_done':return assertRecoveryTargets(currentGraph().some(t=>t.id===args.p_task_id)?[one(args.p_task_id)]:[])
  case 'ga_roadmap_reconcile_done':case 'ga_roadmap_done_recovery':case 'ga_roadmap_preview_import':case 'ga_roadmap_publication_read':case 'ga_roadmap_shared_read':return assertRecoveryTargets([])
  // Event/suggestion/shared IDs are checked by the server, but without a
  // complete reviewed local association no actionable request is sent here.
  case 'ga_roadmap_receive_study_event':case 'ga_roadmap_ack_consumer_event':if(surface==='study'){
   const saved=JSON.parse(localStorage.getItem('rm-study-report-v1:'+recoveryHolds.context().owner+':'+args.p_seq)||'null')
   if(!saved||saved.owner!==recoveryHolds.context().owner||saved.event?.seq!==args.p_seq)refuse('Exact saved study identity requires review.')
   return assertRecoveryTargets([one(saved.event.taskId)])
  }break
  case 'ga_roadmap_publication_write':if(surface==='publication'){
   const saved=JSON.parse(localStorage.getItem('rm-publication-v1:'+recoveryHolds.context().owner)||'null')?.active
   if(!saved||saved.owner!==recoveryHolds.context().owner||saved.requestId!==args.p_request_id||saved.expectedRevision!==args.p_expected_revision||JSON.stringify(saved.change)!==JSON.stringify(args.p_change))refuse('Exact saved publication requires review.')
   return publicationTargets(saved.reviewed,saved.change)
  }break
 }
 refuse('This request has no reviewed recovery-protection route. '+retained)
}
export function recoveryOptions<T extends {client:RpcClient}>(surface:Surface,options:T):T{
 const source=options.client as RpcClient&{auth?:unknown}
 const scoped:RpcClient=source.auth?accountRpc(source as typeof supabase,()=>recoveryHolds.context(),c=>recoveryHolds.assertContext(c)):source
 const client:RpcClient={rpc:async(name,args)=>{
  args=structuredClone(args)
  const actor=recoveryHolds.context()
  const savedKey=surface==='study'&&['ga_roadmap_receive_study_event','ga_roadmap_ack_consumer_event'].includes(name)?'rm-study-report-v1:'+actor.owner+':'+args.p_seq:
   surface==='publication'&&name==='ga_roadmap_publication_write'?'rm-publication-v1:'+actor.owner:null
  const originalSaved=savedKey?localStorage.getItem(savedKey):null
  const exactSaved=()=>{if(savedKey&&(!originalSaved||localStorage.getItem(savedKey)!==originalSaved))refuse('Saved work changed while checking protection. Preserve both requests for review.')}
  await refreshRecoveryHolds();recoveryHolds.assertContext(actor);exactSaved();rpcGuard(surface,name,args)
  const result=await scoped.rpc(name,args);recoveryHolds.assertContext(actor);exactSaved()
  if(result.error){
   const failure=recoveryHoldFailure(result.error)
   if(failure.blocked){setRecoveryHoldMessage(failure.message);throw Object.assign(Error(failure.message),{code:result.error.code,serverMessage:result.error.message})}
   return result
  }
  // Before existing contracts can clear pending storage or apply response rows,
  // recheck the current projection and original account. A new hold or failed
  // verification leaves the exact original request available for review.
  await refreshRecoveryHolds();recoveryHolds.assertContext(actor);exactSaved();rpcGuard(surface,name,args)
  if(object(result.data)){
   const data=result.data,targets:string[]=[]
   if(name==='ga_roadmap_receive_study_event'){
    if(data.task_id)targets.push(one(data.task_id))
    if(data.session?.task_id)targets.push(one(data.session.task_id))
   }
   if(name==='ga_roadmap_reconcile_done'&&currentGraph().some(t=>t.id===data.task_id))targets.push(one(data.task_id))
   if(name==='ga_roadmap_publication_write'&&data.current?.suggestion)targets.push(one(data.current.suggestion.rm_task_id))
   if(['ga_roadmap_edit_comparison','ga_roadmap_import_comparison'].includes(name))targets.push(one(data.comparison?.task_id))
   if(name==='ga_roadmap_add_log'&&data.entry?.task_id)targets.push(one(data.entry.task_id))
   if(['ga_roadmap_create_tasks','ga_roadmap_structure'].includes(name)&&Array.isArray(data.tasks)){
    const tree=currentGraph(),returned=new Set(data.tasks.map((row:Json)=>one(row.id)))
    for(const row of data.tasks){
     if(tree.some(t=>t.id===row.id))targets.push(one(row.id))
     if(row.parent_id&&!returned.has(row.parent_id))targets.push(one(row.parent_id))
    }
   }
   if(targets.length)assertRecoveryTargets([...new Set(targets)])
  }
  return result
 }}
 return {...options,client}
}

export function assertRecoveryStoreAction(name:string,args:any[]){
 const state=useStore.getState(),[first,second]=args
 switch(name){
  case 'toggleTask':assertRecoveryTargets([one(first)],true);if(!state.tree.find(t=>t.id===first)?.tags.includes('daily-routine'))refuseRecoveryLegacy();return
  case 'toggleGroup':case 'updateTask':assertRecoveryTargets([one(first)],true,object(second)&&second.parent_id?[one(second.parent_id)]:[]);return
  case 'updateTasks':assertRecoveryTargets(ids(first),true,(first as Json[]).flatMap(p=>p.patch?.parent_id?[one(p.patch.parent_id)]:[]));return
  case 'deleteTask':return assertRecoveryTargets([one(first)],true)
  case 'deleteTasks':return assertRecoveryTargets((first as unknown[]).map(one),true)
  case 'reorderTask':{const row=state.tree.find(t=>t.id===first);if(!row)refuse();return assertRecoveryTargets(state.tree.filter(t=>t.parent_id===row.parent_id).map(t=>t.id),true)}
  case 'addTask':case 'addFolder':return assertRecoveryTargets(first===null?[]:[one(first)])
  case 'capture':return assertRecoveryTargets(state.tree.map(t=>t.id),true)
  case 'addLog':return assertRecoveryTargets(first?.task_id?[one(first.task_id)]:[])
  case 'deleteLog':{const row=state.log.find(r=>r.id===first);if(!row||!row.task_id)refuse('Log identity requires review.');assertRecoveryTargets([row.task_id]);return refuseRecoveryLegacy()}
  case 'addResource':assertRecoveryTargets([one(first)]);return refuseRecoveryLegacy()
  case 'deleteResource':{const row=state.resources.find(r=>r.id===first);if(!row)refuse('Resource identity requires review.');assertRecoveryTargets([row.task_id]);return refuseRecoveryLegacy()}
  case 'setCompareWeights':case 'chooseCompareItem':return assertRecoveryTargets(comparisonTargets(first))
  default:refuse('Unknown task mutation route.')
 }
}
export function refuseRecoveryLegacy():never{return refuse('This legacy write is paused in the recovery preview. Use a reviewed checked action; existing work is retained.')}

supabase.auth.onAuthStateChange((_event,session)=>{
 const next=session&&!session.user.is_anonymous?session.user.id:null
 if(seen&&next!==previous)locked=true
 recoveryHolds.bind(next);previous=next;seen=true
 if(graphOwner!==next){graphOwner=null;graphEpoch=-1;message=''}
})
window.addEventListener('offline',()=>recoveryHolds.invalidate('Offline. Protection must be refreshed before a task action.'))
window.addEventListener('online',()=>recoveryHolds.invalidate('Connection restored. Refresh protection before retrying saved work.'))
window.addEventListener('pagehide',()=>recoveryHolds.invalidate('Page left. Recheck protection before continuing.'))
document.addEventListener('visibilitychange',()=>recoveryHolds.invalidate('Page visibility changed. Refresh protection before continuing.'))
