import type {RpcClient} from './session-contract.ts'

// Supplemental staging checks only. Every write still needs current server
// enforcement. Neither a snapshot revision nor this controller grants access.
export type RecoveryHoldState='held'|'unresolved'|'conflict'|'paired-review-required'
export type RecoveryHoldRecord=Readonly<{task_id:string;state:RecoveryHoldState;row_digest:string}>
export type HoldProjection=Readonly<{owner_id:string;qualified:false;revision:string;records:readonly RecoveryHoldRecord[]}>
export type RecoveryContext=Readonly<{owner:string|null;epoch:number}>
export type RecoveryTask={id:string;parent_id:string|null;tags:readonly string[];user_id?:string}
export type RecoveryIntent={
 targetIds:readonly string[];destinationIds?:readonly string[];includeDescendants?:boolean;
 kind?:'native'|'mirror';allowEmpty?:boolean;expectedRevision?:string;
}
export type RecoveryHoldView={
 owner:string|null;epoch:number;status:'unavailable'|'loading'|'ready'|'stale'|'offline';
 projection:HoldProjection|null;reason:string;productionQualified:false;
}
export type RecoveryPresentation={
 state:RecoveryHoldState|'ordinary'|'evidence-unavailable';readOnly:boolean;label:string;reason:string;
}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const digest=/^[0-9a-f]{64}$/
const states=new Set<RecoveryHoldState>(['held','unresolved','conflict','paired-review-required'])
const mirrorTags=new Set(['wf','orphaned','wf-orphan'])
const isId=(value:unknown):value is string=>typeof value==='string'&&uuid.test(value)
const isDigest=(value:unknown):value is string=>typeof value==='string'&&digest.test(value)
const object=(value:unknown):value is Record<string,unknown>=>value!==null&&typeof value==='object'&&!Array.isArray(value)
const keys=(value:Record<string,unknown>,expected:readonly string[])=>Object.keys(value).length===expected.length&&expected.every(key=>Object.hasOwn(value,key))
const unavailable='Recovery information is unavailable. Records and saved requests remain read-only until a current account check succeeds.'
const labels:Record<RecoveryHoldState,{label:string;reason:string}>={
 held:{label:'Preserved — read-only',reason:'This exact record is preserved. Its hold does not establish a Weekly Focus source identity.'},
 unresolved:{label:'Unresolved — review required',reason:'This record needs an individually reviewed disposition. Its identity and history remain unchanged.'},
 conflict:{label:'Conflict — review required',reason:'The current recovery evidence conflicts. Keep this record and its saved work for review.'},
 'paired-review-required':{label:'Linked — review required',reason:'This legacy link still requires checked-pair review. It does not permit mirror or ordinary writes.'},
}

export function parseRecoveryHoldProjection(value:unknown,owner:string):HoldProjection{
 if(!isId(owner)||!object(value)||!keys(value,['owner_id','qualified','revision','records'])||
  value.owner_id!==owner||value.qualified!==false||!isDigest(value.revision)||!Array.isArray(value.records)||value.records.length>20000)
  throw Error('Recovery projection was not confirmed for the current account.')
 const ids=new Set<string>(),records:RecoveryHoldRecord[]=[]
 for(const record of value.records){
  if(!object(record)||!keys(record,['task_id','state','row_digest'])||!isId(record.task_id)||
   !states.has(record.state as RecoveryHoldState)||!isDigest(record.row_digest)||ids.has(record.task_id))
   throw Error('Recovery projection records need review. All records remain read-only.')
  ids.add(record.task_id)
  records.push(Object.freeze({task_id:record.task_id,state:record.state as RecoveryHoldState,row_digest:record.row_digest}))
 }
 // row_digest is the server's full PostgreSQL row digest. Do not manufacture a
 // comparison by hashing the smaller browser TaskRow or JavaScript JSON.
 return Object.freeze({owner_id:owner,qualified:false,revision:value.revision,records:Object.freeze(records)})
}

const deniedMessages=new Set([
 'RM_HOLD_TARGET_PROTECTED','RM_HOLD_TARGET_UNAVAILABLE','RM_HOLD_READ_DENIED',
 'RM_HOLD_REPLAY_TARGET_PROTECTED','RM_HOLD_REPLAY_TARGET_UNAVAILABLE',
 'RM_HOLD_REPLAY_IDENTITY_UNRESOLVED','RM_HOLD_REPLAY_IDENTITY_CONFLICT',
 'RM_HOLD_REPLAY_HISTORY_REVIEW_REQUIRED','RM_HOLD_REPLAY_READ_DENIED',
 'RM_HOLD_SUGGESTION_IDENTITY_CONFLICT','RM_HOLD_SUGGESTION_TARGET_UNRESOLVED',
 'RM_HOLD_SUGGESTION_UNAVAILABLE','RM_HOLD_REMINDER_SOURCE_UNREVIEWED',
 'RM_HOLD_STUDY_TARGET_CONFLICT','RM_HOLD_EVENT_UNAVAILABLE',
 'RM_HOLD_REMINDER_ROOT_UNAVAILABLE','RM_HOLD_COMPARISON_UNAVAILABLE',
 'RM_HOLD_COMPLETION_REQUEST_UNAVAILABLE',
])
export function recoveryHoldFailure(error:unknown):{blocked:boolean;code:string|null;message:string}{
 const code=object(error)&&typeof error.code==='string'?error.code:null
 const original=object(error)&&typeof error.message==='string'?error.message:'Request was not confirmed.'
 if(code==='42501'&&original==='RM_HOLD_INDIRECT_TARGET_UNAVAILABLE')return {
  blocked:true,code,message:'Blocked — review required. Original completion request and evidence remain saved; no receipt was recorded.',
 }
 if(code==='42501'&&deniedMessages.has(original))return {
  blocked:true,code,message:'Blocked — review required. Original request and recovery evidence remain saved. '+original,
 }
 if(code==='40001'&&original==='RM_HOLD_RETRY_CURRENT_OWNER')return {
  blocked:true,code,message:'Refresh the current account and recovery information before retrying the exact saved request. '+original,
 }
 // Transport, deadlock, schema-cache and unrelated failures never count as an
 // expected hold refusal. Preserve the original error for the normal caller.
 return {blocked:false,code,message:original}
}

export function createRecoveryHolds({client,now=()=>Date.now(),isOnline=()=>typeof navigator==='undefined'||navigator.onLine!==false,maxAgeMs=30000}:{
 client:RpcClient;now?:()=>number;isOnline?:()=>boolean;maxAgeMs?:number;
}){
 if(!Number.isFinite(maxAgeMs)||maxAgeMs<=0||maxAgeMs>30000)throw Error('Recovery freshness must be between 1 and 30000 milliseconds.')
 let owner:string|null=null,epoch=0,generation=0,checkedAt:number|null=null,projection:HoldProjection|null=null
 let status:RecoveryHoldView['status']='unavailable',reason=unavailable
 let running:{generation:number;promise:Promise<HoldProjection>}|null=null
 const listeners=new Set<()=>void>()
 const notify=()=>{for(const listener of listeners)listener()}
 const context=():RecoveryContext=>Object.freeze({owner,epoch})
 function assertContext(actor:RecoveryContext){
  if(!owner||!actor||actor.owner!==owner||actor.epoch!==epoch)throw Error('Account changed. Original work and recovery evidence remain saved for the original account.')
 }
 function clear(next:RecoveryHoldView['status'],message:string,emit:boolean){
  if(status===next&&reason===message&&projection===null&&checkedAt===null)return
  generation++;projection=null;checkedAt=null;status=next;reason=message
  if(emit)notify()
 }
 function invalidate(message=unavailable){clear('unavailable',message,true)}
 function online(){try{return isOnline()===true}catch{return false}}
 function clock(){try{const value=now();return Number.isFinite(value)?value:NaN}catch{return NaN}}
 function snapshot():RecoveryHoldView{
  // Observing offline or stale state permanently invalidates the old snapshot;
  // reconnecting or correcting the clock cannot resurrect it without a read.
  if(!online())clear('offline','Offline — recovery information must be refreshed before any change. Saved work remains intact.',false)
  else if(projection&&checkedAt!==null){
   const age=clock()-checkedAt
   if(!Number.isFinite(age)||age<0||age>=maxAgeMs)clear('stale','Recovery information expired. Refresh it before changing records; saved requests remain intact.',false)
  }
  return Object.freeze({owner,epoch,status,projection,reason,productionQualified:false})
 }
 function current():HoldProjection{
  const view=snapshot()
  if(!owner||view.status!=='ready'||!view.projection)throw Error(view.reason||unavailable)
  return view.projection
 }
 function refresh():Promise<HoldProjection>{
  const actor=context()
  try{assertContext(actor);if(!online()){snapshot();throw Error('Offline — recovery information cannot be refreshed. Saved work remains intact.')}}
  catch(error){return Promise.reject(error)}
  if(running&&running.generation===generation)return running.promise
  const started=clock(),requestGeneration=++generation
  projection=null;checkedAt=null;status='loading';reason='Checking recovery information for the current account.'
  const work=(async()=>{
   try{
    if(!Number.isFinite(started))throw Error('The current time could not be verified. Recovery records remain read-only.')
    const result=await client.rpc('ga_roadmap_recovery_hold_projection',{})
    assertContext(actor)
    if(requestGeneration!==generation)throw Error('Recovery information changed while loading. Refresh the current account again.')
    if(!online()){snapshot();throw Error('Connection changed while checking recovery information. Refresh before changing records.')}
    if(result.error)throw Error(recoveryHoldFailure(result.error).message)
    const received=clock()
    if(!Number.isFinite(received)||received<started||received-started>=maxAgeMs)throw Error('Recovery response is stale. Refresh before changing records.')
    const parsed=parseRecoveryHoldProjection(result.data,actor.owner!)
    projection=parsed;checkedAt=started;status='ready';reason='Recovery information is current for this staging account. Production activation remains closed.'
    notify();return parsed
   }catch(error){
    // A late response from another owner/generation must not erase that owner's
    // newer successful projection, nor surface its previous IDs or private data.
    if(actor.owner===owner&&actor.epoch===epoch&&requestGeneration===generation)
     clear('unavailable',error instanceof Error?error.message:unavailable,true)
    throw error
   }
  })()
  running={generation:requestGeneration,promise:work};notify()
  void work.finally(()=>{if(running?.promise===work){running=null;notify()}}).catch(()=>{})
  return work
 }
 function graph(tasks:readonly RecoveryTask[],value:HoldProjection):Map<string,RecoveryTask>{
  if(!Array.isArray(tasks)||tasks.length>20000)throw Error('The current task inventory needs review before changes.')
  const rows=new Map<string,RecoveryTask>()
  for(const row of tasks){
   if(!object(row)||!isId(row.id)||(row.parent_id!==null&&!isId(row.parent_id))||!Array.isArray(row.tags)||
    !row.tags.every(tag=>typeof tag==='string')||rows.has(row.id)||
    Object.hasOwn(row,'user_id')&&row.user_id!==owner)
    throw Error('The current task inventory is incomplete, ambiguous or belongs to another account.')
   rows.set(row.id,{id:row.id,parent_id:row.parent_id as string|null,tags:[...row.tags] as string[],
    ...(Object.hasOwn(row,'user_id')?{user_id:owner!}:{})})
  }
  const settled=new Set<string>()
  for(const row of rows.values()){
   let cursor:string|null=row.id;const path=new Set<string>()
   while(cursor!==null&&!settled.has(cursor)){
    if(path.has(cursor)||!rows.has(cursor))throw Error('The current task hierarchy is incomplete or contains a cycle.')
    path.add(cursor);cursor=rows.get(cursor)!.parent_id
   }
   for(const id of path)settled.add(id)
  }
  const protectedIds=new Set(value.records.map(record=>record.task_id))
  if(value.records.some(record=>!rows.has(record.task_id))||
   [...rows.values()].some(row=>row.tags.some(tag=>mirrorTags.has(tag))&&!protectedIds.has(row.id)))
   throw Error('Task inventory and recovery information do not match. Refresh both before making changes.')
  return rows
 }
 function stateFor(taskId:string,tasks:readonly RecoveryTask[]):RecoveryPresentation{
  try{
   const value=current(),rows=graph(tasks,value)
   if(!isId(taskId)||!rows.has(taskId))throw Error('This task is not in the current owned inventory.')
   const record=value.records.find(record=>record.task_id===taskId)
   if(record)return {state:record.state,readOnly:true,...labels[record.state]}
   return {state:'ordinary',readOnly:false,label:'Ordinary staging task',reason:'Existing checked server authorization is still required for every change.'}
  }catch(error){return {state:'evidence-unavailable',readOnly:true,label:'Read-only — check required',reason:error instanceof Error?error.message:unavailable}}
 }
 function statesFor(tasks:readonly RecoveryTask[]):Map<string,RecoveryPresentation>{
  try{
   const value=current(),rows=graph(tasks,value),records=new Map(value.records.map(record=>[record.task_id,record]))
   return new Map([...rows.keys()].map(taskId=>{
    const record=records.get(taskId)
    const presentation:RecoveryPresentation=record?{state:record.state,readOnly:true,...labels[record.state]}:
     {state:'ordinary',readOnly:false,label:'Ordinary staging task',reason:'Existing checked server authorization is still required for every change.'}
    return [taskId,presentation]
   }))
  }catch(error){
   const reason=error instanceof Error?error.message:unavailable
   return new Map((Array.isArray(tasks)?tasks:[]).filter(row=>object(row)&&isId(row.id)).map(row=>[row.id,
    {state:'evidence-unavailable',readOnly:true,label:'Read-only — check required',reason} as RecoveryPresentation]))
  }
 }
 function capture(){const value=current();return Object.freeze({context:context(),revision:value.revision})}
 function assertIntent(intent:RecoveryIntent,tasks:readonly RecoveryTask[],actor:RecoveryContext=context()){
  assertContext(actor)
  const value=current(),rows=graph(tasks,value)
  const validIds=(ids:unknown):ids is readonly string[]=>Array.isArray(ids)&&ids.length<=20000&&ids.every(isId)&&new Set(ids).size===ids.length
  if(!object(intent)||Object.keys(intent).some(key=>!['targetIds','destinationIds','includeDescendants','kind','allowEmpty','expectedRevision'].includes(key))||
   !validIds(intent.targetIds)||intent.destinationIds!==undefined&&!validIds(intent.destinationIds)||
   intent.includeDescendants!==undefined&&typeof intent.includeDescendants!=='boolean'||intent.allowEmpty!==undefined&&typeof intent.allowEmpty!=='boolean'||
   intent.kind!==undefined&&!['native','mirror'].includes(intent.kind)||
   intent.expectedRevision!==undefined&&(!isDigest(intent.expectedRevision)||intent.expectedRevision!==value.revision))
   throw Error('Recovery intent or snapshot revision is invalid. Preserve the original request for review.')
  if(intent.kind==='mirror')throw Error('Mirror admission remains closed. Preserve original links, requests and recovery evidence for review.')
  const targets=new Set(intent.targetIds),destinations=intent.destinationIds??[]
  if(!targets.size&&!destinations.length&&intent.allowEmpty!==true)throw Error('Resolve the exact owned task before changing its records.')
  if(intent.includeDescendants){
   const children=new Map<string,string[]>()
   for(const row of rows.values())if(row.parent_id!==null)children.set(row.parent_id,[...(children.get(row.parent_id)??[]),row.id])
   const queue=[...targets]
   for(let index=0;index<queue.length;index++)for(const id of children.get(queue[index])??[])if(!targets.has(id)){targets.add(id);queue.push(id)}
  }
  for(const destination of destinations)targets.add(destination)
  const protectedIds=new Set(value.records.map(record=>record.task_id))
  for(const id of targets){
   if(!rows.has(id))throw Error('The exact task is not available in the current owned inventory. Preserve the request for review.')
   if(protectedIds.has(id))throw Error('A selected task, affected descendant or destination is read-only. Original records and saved work remain intact.')
  }
  return Object.freeze({context:context(),revision:value.revision,targetIds:Object.freeze([...targets].sort())})
 }
 return {context,assertContext,refresh,invalidate,snapshot,stateFor,statesFor,capture,assertIntent,notify,
  bind(next:string|null){
   if(next!==null&&!isId(next)){
    owner=null;epoch++;clear('unavailable','Sign in with a verified account before checking recovery records.',false);notify()
    throw Error('Invalid recovery account identity.')
   }
   if(next!==owner){owner=next;epoch++;clear('unavailable',unavailable,false);notify()}
  },
  subscribe(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener)}},
 }
}
