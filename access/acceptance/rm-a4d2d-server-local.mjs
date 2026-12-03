// Roadmap staging clients on the complete, already-qualified C3C fixture.
// Callers supply only a fresh disposable SQL/RPC adapter; never a hosted target.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRecoveryHolds,recoveryHoldFailure} from '../staging/recovery-hold-contract.ts';
import {createTaskEdits} from '../staging/task-edit-contract.ts';
import {createDailyLogs} from '../staging/daily-log-contract.ts';
import {createCompletions} from '../staging/completion-contract.ts';

const lit=value=>"'"+String(value).replaceAll("'","''")+"'";
const ident=value=>'"'+String(value).replaceAll('"','""')+'"';
function storage(){
 const rows=new Map();
 return {get length(){return rows.size},key:index=>[...rows.keys()][index]??null,
  getItem:key=>rows.get(key)??null,setItem:(key,value)=>rows.set(key,String(value)),removeItem:key=>rows.delete(key),
  bytes:()=>JSON.stringify([...rows].sort(([a],[b])=>a.localeCompare(b)))};
}
const catalogSql=`select jsonb_build_object(
 'functions',(select coalesce(jsonb_agg(to_jsonb(p) order by p.oid),'[]') from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','ga_private')),
 'triggers',(select coalesce(jsonb_agg(to_jsonb(t) order by t.oid),'[]') from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','ga_private')),
 'constraints',(select coalesce(jsonb_agg(to_jsonb(c) order by c.oid),'[]') from pg_constraint c join pg_namespace n on n.oid=c.connamespace where n.nspname in ('public','ga_private')),
 'relations',(select coalesce(jsonb_agg(jsonb_build_object('oid',c.oid,'name',c.relname,'owner',c.relowner,'acl',c.relacl,'rls',c.relrowsecurity,'force',c.relforcerowsecurity) order by c.oid),'[]') from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','ga_private')),
 'policies',(select coalesce(jsonb_agg(to_jsonb(p) order by p.oid),'[]') from pg_policy p join pg_class c on c.oid=p.polrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','ga_private')));`;

export async function rmA4d2dServerAcceptance({mode,actors,sql,check,data,c3cResult}){
 assert.ok(['sql-only','signed-local'].includes(mode),'Explicit disposable evidence mode is required');
 assert.equal(c3cResult?.phase,'RM-A4D2C3C');
 assert.equal(c3cResult.productionQualified,false);assert.equal(c3cResult.projectionQualified,false);
 assert.equal(c3cResult.disposableAccepted,mode==='signed-local');
 assert.equal(c3cResult.identityChecks.status,'passed');
 const [a,b]=actors;assert.ok(a?.id&&b?.id&&a.id!==b.id);
 assert.equal(await sql("select current_setting('server_version_num')::int/10000;"),'17');
 const tables=JSON.parse(await sql("select jsonb_agg(jsonb_build_object('schema',n.nspname,'name',c.relname) order by n.nspname,c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','ga_private') and c.relkind in ('r','p');"));
 const rowsSql="select jsonb_object_agg(name,rows) from (values "+tables.map(t=>
  '('+lit(t.schema+'.'+t.name)+",(select coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text),'[]') from "+ident(t.schema)+'.'+ident(t.name)+' r))'
 ).join(',')+') s(name,rows);';
 const rows=()=>sql(rowsSql);
 const evidence=async()=>JSON.stringify({rows:await rows(),clock:await sql("select jsonb_build_object('last_value',last_value,'is_called',is_called) from public.akatsuki_seq;")});
 const tasks=async actor=>JSON.parse(await sql("select coalesce(jsonb_agg(to_jsonb(t) order by t.id),'[]') from public.roadmap_tasks t where user_id="+lit(actor.id)+';'));
 const rpc=async(actor,name,args={})=>data(await actor.client.rpc(name,args),name);
 const deny=(result,message)=>{assert.equal(result.error?.code,'42501',JSON.stringify(result.error));assert.equal(result.data,null);if(message)assert.equal(result.error.message,message);};
 const baseRows=JSON.parse(await rows()),catalogBefore=await sql(catalogSql);
 const originalFolders=JSON.parse(await sql("select jsonb_agg(to_jsonb(t) order by id) from public.roadmap_tasks t where kind='group' and parent_id is null and title in ('Languages','DX Engineer');"));
 assert.equal(originalFolders.length,4,'The four original C3B3 roots must still exist');
 const ids=Object.fromEntries(['parent','native','held','unresolved','staleParent','lateChild','other'].map(k=>[k,randomUUID()]));
 const decision=randomUUID(),release=randomUUID();
 let now=1_000,online=true,projectionBeforeHold,heldDigest,tree,projection;
 const holds=createRecoveryHolds({client:a.client,now:()=>now,isOnline:()=>online,maxAgeMs:100});holds.bind(a.id);
 const saved=storage(),observed=[];
 const watched={rpc:async(name,args)=>{const result=await a.client.rpc(name,args);observed.push({name,args,result});return result;}};
 const edits=createTaskEdits({client:watched,storage:saved,requestId:randomUUID});edits.bind(a.id);
 let retainedEdit;

 await check('D2D owner projection validates real protected inventory without changing task identities',async()=>{
  for(const [key,id] of Object.entries(ids)){
   if(key==='lateChild')continue;
   const owner=key==='other'?b.id:a.id,kind=['parent','staleParent'].includes(key)?'group':'task';
   const parent=['held','unresolved','native'].includes(key)?ids.parent:null;
   await sql('insert into public.roadmap_tasks(id,user_id,parent_id,title,kind,tags) values('+[
    lit(id),lit(owner),parent?lit(parent):'null',lit('D2D synthetic '+key),lit(kind),['held','unresolved'].includes(key)?"array['wf']":"'{}'"
   ].join(',')+');');
  }
  projectionBeforeHold=await holds.refresh();
  heldDigest=await sql('select ga_private.rm_hold_digest(t) from public.roadmap_tasks t where id='+lit(ids.held)+';');
  await sql('select ga_private.rm_hold_preserve('+[a.id,ids.held,decision,heldDigest,'D2D synthetic preservation only'].map(lit).join(',')+');');
  tree=await tasks(a);projection=await holds.refresh();
  assert.equal(projection.owner_id,a.id);assert.equal(projection.qualified,false);
  assert.equal(holds.snapshot().productionQualified,false);
  assert.notEqual(projection.revision,projectionBeforeHold.revision);
  assert.equal(holds.stateFor(ids.native,tree).state,'ordinary');
  for(const [id,state] of [[ids.held,'held'],[ids.unresolved,'unresolved']]){
   assert.equal(holds.stateFor(id,tree).state,state);assert.equal(holds.stateFor(id,tree).readOnly,true);
   assert.throws(()=>holds.assertIntent({targetIds:[id]},tree));
  }
  assert.throws(()=>holds.assertIntent({targetIds:[ids.parent],includeDescendants:true},tree));
  assert.throws(()=>holds.assertIntent({targetIds:[ids.native],destinationIds:[ids.held]},tree));
  assert.throws(()=>holds.assertIntent({targetIds:[ids.other]},tree));
  const owned=holds.assertIntent({targetIds:[ids.native]},tree);assert.equal(owned.context.owner,a.id);assert.equal(owned.revision,projection.revision);
  const otherHolds=createRecoveryHolds({client:b.client});otherHolds.bind(b.id);const other=await otherHolds.refresh();
  assert.ok(!other.records.some(r=>r.task_id===ids.held));
  const paired=other.records.find(r=>r.state==='paired-review-required');assert.ok(paired,'C3C checked pair must remain visible');
  assert.equal(otherHolds.stateFor(paired.task_id,await tasks(b)).readOnly,true);
  assert.throws(()=>otherHolds.assertIntent({targetIds:[paired.task_id],kind:'mirror'},tree));
 });

 await check('D2D staged native edits succeed only through the checked server and exact acknowledgement',async()=>{
  const task=tree.find(t=>t.id===ids.native);
  const p=edits.prepare([{id:task.id,expectedUpdatedAt:task.updated_at,patch:{title:'D2D verified native edit'}}]);
  holds.assertIntent({targetIds:p.tasks.map(t=>t.id)},tree);
  const before=saved.bytes(),result=await edits.run(p);
  assert.equal(result.tasks[0].title,'D2D verified native edit');assert.equal(saved.bytes(),before,'Receiving a result must not drop the queue');
  edits.acknowledge(result);assert.deepEqual(edits.list(),[]);
  tree=await tasks(a);
  assert.equal((await holds.refresh()).revision,projection.revision,'Ordinary task changes do not authorize protected records');
 });

 await check('D2D mixed protected edit is refused by both client and server while preserving the queued request',async()=>{
  retainedEdit=edits.prepare([ids.native,ids.held].map(id=>({id,expectedUpdatedAt:tree.find(t=>t.id===id).updated_at,patch:{title:'Must remain unapplied'}})));
  const before=await evidence(),queue=saved.bytes(),calls=observed.length;
  assert.throws(()=>holds.assertIntent({targetIds:retainedEdit.tasks.map(t=>t.id)},tree));
  assert.equal(observed.length,calls,'The local guard must not send a mixed batch');
  // Deliberately bypass the UI gate with the unchanged staged coordinator to
  // prove that current server checks remain independent of the projection.
  await assert.rejects(()=>edits.run(retainedEdit));
  deny(observed.at(-1).result);assert.equal(saved.bytes(),queue);
  assert.deepEqual(edits.list(),[retainedEdit]);assert.equal(await evidence(),before);
 });

 await check('D2D indirect daily logs refuse protected identities and retain the exact saved entry',async()=>{
  const logStorage=storage(),calls=[],logs=createDailyLogs({client:{rpc:async(name,args)=>{const result=await a.client.rpc(name,args);calls.push({name,result});return result;}},storage:logStorage,uuid:randomUUID});logs.bind(a.id);
  const ordinary=logs.prepare({task_id:ids.native,log_date:'2026-12-03',context:null,duration_minutes:10,notes:'D2D ordinary positive control'});
  holds.assertIntent({targetIds:[ids.native]},tree);
  const accepted=await logs.run(ordinary);assert.equal(accepted.entry.task_id,ids.native);logs.acknowledge(accepted);assert.deepEqual(logs.list(),[]);
  const entry={task_id:ids.held,log_date:'2026-12-03',context:null,duration_minutes:12,notes:'Synthetic protected log'};
  const p=logs.prepare(entry),before=await evidence(),queue=logStorage.bytes();
  assert.throws(()=>holds.assertIntent({targetIds:[entry.task_id]},tree));
  await assert.rejects(()=>logs.run(p));assert.equal(calls.at(-1).name,'ga_roadmap_add_log');deny(calls.at(-1).result);
  assert.equal(logStorage.bytes(),queue);assert.deepEqual(logs.list(),[p]);assert.equal(await evidence(),before);
 });

 await check('D2D separately reviewed release retains audit and returns to the same unresolved snapshot',async()=>{
  const heldRow=await sql('select to_jsonb(t) from public.roadmap_tasks t where id='+lit(ids.held)+';');
  await sql('select ga_private.rm_hold_release('+[a.id,ids.held,decision,release,heldDigest,'D2D separate synthetic release'].map(lit).join(',')+');');
  const released=await holds.refresh();
  assert.equal(released.revision,projectionBeforeHold.revision,'A snapshot digest is not a monotonic revision');
  assert.equal(holds.stateFor(ids.held,tree).state,'unresolved');
  assert.equal(holds.stateFor(ids.held,tree).readOnly,true);assert.throws(()=>holds.assertIntent({targetIds:[ids.held]},tree));
  assert.equal(await sql('select to_jsonb(t) from public.roadmap_tasks t where id='+lit(ids.held)+';'),heldRow);
  const audit=JSON.parse(await sql('select to_jsonb(h) from ga_private.rm_recovery_hold_decisions h where decision_id='+lit(decision)+';'));
  assert.equal(audit.release_id,release);assert.deepEqual(audit.before_image,JSON.parse(heldRow));
  const before=await evidence(),queue=saved.bytes();await assert.rejects(()=>edits.run(retainedEdit));
  assert.equal(saved.bytes(),queue);assert.equal(await evidence(),before);
 });

 await check('D2D an owner snapshot cannot authorize a stale structural mutation after a new protected descendant',async()=>{
  const initial=(await tasks(a)).find(t=>t.id===ids.staleParent);
  const moved=await rpc(a,'ga_roadmap_structure',{p_payload:{kind:'move',tasks:[{id:initial.id,expected_updated_at:initial.updated_at,label:initial.title,parent_id:null,position:1}]},p_request_id:randomUUID()});
  assert.equal(moved.tasks.find(t=>t.id===initial.id).position,1);
  const staleTree=await tasks(a);await holds.refresh();
  holds.assertIntent({targetIds:[ids.staleParent],includeDescendants:true},staleTree);
  const parent=staleTree.find(t=>t.id===ids.staleParent);
  await sql('insert into public.roadmap_tasks(id,user_id,parent_id,title,tags) values('+[lit(ids.lateChild),lit(a.id),lit(ids.staleParent),"'D2D late protected child'","array['wf']"].join(',')+');');
  const digest=await sql('select ga_private.rm_hold_digest(t) from public.roadmap_tasks t where id='+lit(ids.lateChild)+';');
  await sql('select ga_private.rm_hold_preserve('+[a.id,ids.lateChild,randomUUID(),digest,'D2D later synthetic preservation'].map(lit).join(',')+');');
  const before=await evidence();
  const result=await a.client.rpc('ga_roadmap_structure',{p_payload:{kind:'move',tasks:[{id:parent.id,expected_updated_at:parent.updated_at,label:parent.title,parent_id:null,position:2}]},p_request_id:randomUUID()});
  deny(result);assert.equal(await evidence(),before,'Stale structural refusal changed a descendant or receipt');
  await holds.refresh();tree=await tasks(a);assert.throws(()=>holds.assertIntent({targetIds:[ids.staleParent],includeDescendants:true},tree));
 });

 await check('D2D offline, expired and switched-owner projection states preserve the saved queue',async()=>{
  await holds.refresh();const before=await evidence(),queue=saved.bytes();
  online=false;assert.throws(()=>holds.assertIntent({targetIds:[ids.native]},tree));assert.equal(holds.stateFor(ids.native,tree).readOnly,true);
  online=true;now+=101;assert.throws(()=>holds.assertIntent({targetIds:[ids.native]},tree));await holds.refresh();
  const delayed=createRecoveryHolds({client:{rpc:async(name,args)=>{const result=await a.client.rpc(name,args);await gate;return result;}}});
  let releaseRead;const gate=new Promise(resolve=>{releaseRead=resolve;});delayed.bind(a.id);const pending=delayed.refresh();
  delayed.bind(b.id);releaseRead();await assert.rejects(()=>pending);
  assert.equal(delayed.snapshot().owner,b.id);assert.equal(delayed.snapshot().projection,null);
  edits.bind(b.id);assert.deepEqual(edits.list(),[]);edits.bind(a.id);assert.deepEqual(edits.list(),[retainedEdit]);
  assert.equal(saved.bytes(),queue);assert.equal(await evidence(),before);
 });

 await check('D2D missing first-completion target stays explicitly blocked with the same pending request',async()=>{
  const open=JSON.parse(await sql("select jsonb_agg(jsonb_build_object('request_id',d.request_id,'task_id',d.task_id)) from ga_private.roadmap_done_requests d where d.auth_user_id="+lit(b.id)+" and not d.closed and not exists(select from public.roadmap_tasks t where t.id=d.task_id) and not exists(select from ga_private.roadmap_done_receipts r where r.auth_user_id=d.auth_user_id and r.request_id=d.request_id);"));
  assert.ok(Array.isArray(open)&&open.length>0,'The C3C retained blocked request is required');
  const completionStorage=storage(),calls=[],completions=createCompletions({client:{rpc:async(name,args)=>{const result=await b.client.rpc(name,args);calls.push({name,args,result});return result;}},storage:completionStorage,uuid:randomUUID});completions.bind(b.id);
  const pending=await completions.discover(),p=pending.find(p=>p.requestId===open[0].request_id);assert.ok(p);
  const before=await evidence(),queue=completionStorage.bytes();
  for(let attempt=0;attempt<2;attempt++){
   await assert.rejects(()=>completions.run(p,false));
   const denial=calls.at(-1);assert.equal(denial.name,'ga_roadmap_reconcile_done');deny(denial.result,'RM_HOLD_INDIRECT_TARGET_UNAVAILABLE');
   const blocked=recoveryHoldFailure(denial.result.error);assert.equal(blocked.blocked,true);assert.match(blocked.message,/review/i);
   assert.equal(completionStorage.bytes(),queue);assert.equal(await evidence(),before);
  }
  assert.ok(!calls.some(c=>c.name==='akatsuki_publish'),'Blocked recovery must not republish through the legacy hub');
  assert.equal(await sql('select closed from ga_private.roadmap_done_requests where auth_user_id='+lit(b.id)+' and request_id='+lit(p.requestId)+';'),'f');
  assert.equal(await sql('select count(*) from ga_private.roadmap_done_receipts where auth_user_id='+lit(b.id)+' and request_id='+lit(p.requestId)+';'),'0');
 });

 await check('D2D current identity revocation denies projection and exact reminder retry without metadata changes',async()=>{
  const args={p_source_app:'rm',p_source_task_id:'task:'+ids.native,p_task_type:'task',p_source_url:null,p_title:'D2D reminder',p_body:'Synthetic reminder',
   p_due_at:new Date(Date.now()+86_400_000).toISOString(),p_category:'general',p_repeat_days:0,p_timezone:'Asia/Tokyo',p_request_id:randomUUID(),p_conditions:null,p_expected_id:null};
  const occurrence=await rpc(a,'akatsuki_app_task_save',args);assert.match(occurrence,/^[0-9a-f-]{36}$/);
  assert.equal(await rpc(a,'akatsuki_app_task_save',args),occurrence,'The exact reminder retry must succeed before identity revocation');
  const auth=JSON.parse(await sql('select jsonb_build_object(\'email_confirmed_at\',email_confirmed_at,\'is_anonymous\',is_anonymous) from auth.users where id='+lit(a.id)+';'));
  assert.ok(auth.email_confirmed_at);assert.equal(auth.is_anonymous,false);
  const before=await evidence();
  try{
   await sql('update auth.users set email_confirmed_at=null where id='+lit(a.id)+';');
   await assert.rejects(()=>holds.refresh());assert.equal(holds.stateFor(ids.native,tree).readOnly,true);
   deny(await a.client.rpc('akatsuki_app_task_save',args),'RM_HOLD_REPLAY_READ_DENIED');
   deny(await a.client.rpc('akatsuki_app_task_save',{...args,p_request_id:randomUUID()}),'RM_HOLD_REPLAY_READ_DENIED');
   assert.equal(await evidence(),before);
  }finally{await sql('update auth.users set email_confirmed_at='+lit(auth.email_confirmed_at)+'::timestamptz where id='+lit(a.id)+';');}
  await holds.refresh();assert.equal(await evidence(),before);
 });

 await check('D2D final catalog, original records, four roots and retained queues remain intact',async()=>{
  assert.equal(await sql(catalogSql),catalogBefore,'Client qualification changed the qualified SQL catalog or authority');
  const finalRows=JSON.parse(await rows());
  for(const [table,original] of Object.entries(baseRows)){
   const retained=new Set(finalRows[table].map(row=>JSON.stringify(row)));
   for(const row of original)assert.ok(retained.has(JSON.stringify(row)),'An original C3C row changed: '+table);
  }
  const folders=JSON.parse(await sql('select jsonb_agg(to_jsonb(t) order by id) from public.roadmap_tasks t where id in ('+originalFolders.map(t=>lit(t.id)).join(',')+');'));
  assert.deepEqual(folders,originalFolders);assert.deepEqual(edits.list(),[retainedEdit]);
  assert.equal(holds.snapshot().productionQualified,false);assert.equal((await holds.refresh()).qualified,false);
 });
 return {phase:'RM-A4D2D',scope:'disposable',mode,serverBaseline:'f6b13af844d612cd69bed29e5bdf420b0dba270b',
  disposableAccepted:mode==='signed-local',productionQualified:false,projectionQualified:false,
  groups:10,priorQualification:'full RM-A4D2C3C including confirmed reminder correction',
  recoveryBoundary:'first completion reconciliation after prior task deletion remains blocked; original request and queue retained'};
}
