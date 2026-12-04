// Native client compatibility only. Full hold, replay, stream, current-identity
// locking and signed transport qualification remain with the unchanged D3 job.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,realpath} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {createSessionActions} from '../staging/session-contract.ts';
import {createTaskCreations} from '../staging/task-creation-contract.ts';
import {createTaskEdits} from '../staging/task-edit-contract.ts';
import {createDailyResets} from '../staging/daily-reset-contract.ts';
import {createDailyLogs} from '../staging/daily-log-contract.ts';
import {createStructures} from '../staging/structure-contract.ts';
import {createComparisonEdits} from '../staging/comparison-contract.ts';
import {createComparisonImports} from '../staging/comparison-import-contract.ts';
import {OWNER_COLLECTIONS,validateOwnerSnapshot} from '../client/owner-snapshot.ts';

const COMMONPLACE='335f347f43e8e9760ef5bd9bd6528b612a9bbb14';
const root=process.env.RM_A5A_COMMONPLACE_ROOT;
if(process.env.RM_A5A_SERVER_REQUIRED==='1')assert.ok(root,'RM_A5A_COMMONPLACE_ROOT is required for actual native contract checks');
const exec=promisify(execFile);
const id=n=>'a5a00000-0000-4000-8000-'+String(n).padStart(12,'0');
const nativeRoutes={
 roadmap_start_session:{args:['p_task_id','p_day_key','p_source'],types:'uuid, text, text',result:'uuid',defaults:1},
 ga_roadmap_set_daily_task:{args:['p_task_id','p_expected_updated_at','p_done','p_day_key','p_request_id'],types:'uuid, timestamp with time zone, boolean, text, uuid'},
 ga_roadmap_reset_daily_tasks:{args:['p_tasks','p_day_key','p_timezone','p_request_id'],types:'jsonb, text, text, uuid'},
 ga_roadmap_edit_tasks:{args:['p_tasks','p_request_id'],types:'jsonb, uuid'},
 ga_roadmap_add_log:{args:['p_entry_id','p_entry','p_request_id'],types:'uuid, jsonb, uuid'},
 ga_roadmap_create_tasks:{args:['p_payload','p_request_id'],types:'jsonb, uuid'},
 ga_roadmap_structure:{args:['p_payload','p_request_id'],types:'jsonb, uuid'},
 ga_roadmap_edit_comparison:{args:['p_comparison_id','p_expected_updated_at','p_patch','p_request_id'],types:'uuid, timestamp with time zone, jsonb, uuid'},
 ga_roadmap_preview_import:{args:['p_comparison_id'],types:'uuid'},
 ga_roadmap_import_comparison:{args:['p_comparison_id','p_task_id','p_expected_revision','p_document','p_request_id'],types:'uuid, uuid, text, jsonb, uuid'},
};
function storage(){
 const rows=new Map();
 return {get length(){return rows.size},key:n=>[...rows.keys()][n]??null,
  getItem:key=>rows.get(key)??null,setItem:(key,value)=>rows.set(key,String(value)),removeItem:key=>rows.delete(key)};
}

async function fixture(){
 const checkout=await realpath(resolve(root));
 assert.equal((await exec('git',['rev-parse','HEAD'],{cwd:checkout})).stdout.trim(),COMMONPLACE,
  'A5A native compatibility requires the reviewed Commonplace checkpoint');
 await exec('git',['diff','--quiet',COMMONPLACE,'--','platform'],{cwd:checkout});
 const platform=join(checkout,'platform');
 const {createAcceptanceDatabase,users}=await import(pathToFileURL(join(platform,'tests/acceptance-fixture.mjs')).href);
 const {legacyFixture}=await import(pathToFileURL(join(platform,'tests/shared-access-fixture.mjs')).href);
 const db=await createAcceptanceDatabase();
 try{
  await db.exec(legacyFixture);
  for(const file of ['roadmap-session-fixture.sql','roadmap-records-fixture.sql'])
   await db.exec(await readFile(join(platform,'tests',file),'utf8'));
  for(const file of ['01_access_foundation.sql','03_roadmap_session_owner.sql','08_roadmap_daily_actions.sql',
   '09_roadmap_record_ownership.sql','10_roadmap_comparison_edits.sql','11_roadmap_comparison_imports.sql',
   '12_roadmap_daily_reset.sql','13_roadmap_task_edits.sql','14_roadmap_log_entries.sql',
   '15_roadmap_task_creation.sql','16_roadmap_structure.sql'])
   await db.exec(await readFile(join(platform,'operations/general-apps',file),'utf8'));
  const reset=()=>db.exec('rollback;reset role;reset all;set search_path=public;set timezone=\'UTC\';');
  const admin=async(query,params=[])=>{await reset();return db.query(query,params)};
  await admin(`insert into roadmap_tasks(id,user_id,parent_id,title,kind,tags) values
   ($1,$7,null,'Synthetic native folder','group','{}'),($2,$7,null,'Synthetic destination','group','{}'),
   ($3,$7,$1,'Synthetic ordinary task','task','{}'),($4,$7,$1,'Synthetic daily task','task','{daily-routine}'),
   ($5,$8,null,'Other synthetic owner','task','{}'),($6,$7,null,'Unresolved source task','task','{wf}');`,
   [id(1),id(2),id(3),id(4),id(5),id(6),users.a,users.b]);
  await admin(`insert into roadmap_comparisons(id,user_id,task_id,title,notes,weights) values($1,$2,$3,'Synthetic comparison','Retain notes','{"price":2}');`,[id(10),users.a,id(3)]);
  await admin(`insert into roadmap_tasks(id,user_id,title,kind,tags,done,updated_at) values
   ($1,$3,'Synthetic overdue daily task','task','{daily-routine}',true,now()-interval '2 days'),
   ($2,$3,'Synthetic untouched ordinary task','task','{}',false,now())`,[id(7),id(8),users.a]);
  await admin(`insert into roadmap_comparison_items(id,user_id,comparison_id,name,notes,price) values($1,$2,$3,'Synthetic product','Retain product note',50)`,[id(11),users.a,id(10)]);
  const calls=[];
  const client=(owner=users.a,{anonymous=false}={})=>({async rpc(name,args={}){
   assert.match(name,/^[a-z][a-z0-9_]+$/);
   await reset();
   await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
    [owner??'',JSON.stringify({sub:owner,role:owner?'authenticated':'anon',is_anonymous:anonymous})]);
   await db.exec('set role '+(owner?'authenticated':'anon'));
   const entries=Object.entries(args),params=entries.map(([,value])=>value&&typeof value==='object'?JSON.stringify(value):value);
   const query='select public.'+name+'('+entries.map(([key],index)=>{assert.match(key,/^[a-z_]+$/);return key+'=> $'+(index+1)}).join(',')+') data';
   let response;
   try{response={data:(await db.query(query,params)).rows[0]?.data,error:null}}
   catch(error){response={data:null,error:{code:error.code,message:error.message}}}
   calls.push({owner,name,args:structuredClone(args),response:structuredClone(response)});
   return response;
  }});
  const row=async(table,key)=>{assert.match(table,/^[a-z_]+$/);return (await admin('select to_jsonb(t) data from '+table+' t where id=$1',[key])).rows[0]?.data};
  const snapshot=async()=>{
   const tables=(await admin("select schemaname||'.'||tablename name from pg_tables where schemaname in ('public','ga_private') and tablename like 'roadmap_%' order by 1")).rows;
   const rows={};
   for(const {name} of tables)rows[name]=(await admin('select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),\'[]\') data from '+name+' t')).rows[0].data;
   return rows;
  };
  return {db,users,admin,client,calls,row,snapshot,checkout};
 }catch(error){await db.close();throw error}
}

test('A5A prepared native controllers match and obey the pinned PostgreSQL contracts',{skip:!root,timeout:120_000},async t=>{
 const f=await fixture(),{db,users,admin,client,calls,row,snapshot}=f;
 let readCompatibilityConfirmed=false;
 const bind=(factory,options={})=>{const controller=factory({client:client(),storage:storage(),uuid:randomUUID,requestId:randomUUID,...options});controller.bind(users.a);return controller};
 const success=async(name,args,actor=users.a)=>{const result=await client(actor).rpc(name,args);assert.equal(result.error,null,JSON.stringify(result.error));return result.data};
 const refuse=async(name,args,code,message,actor=users.a,options={})=>{
  const before=await snapshot(),result=await client(actor,options).rpc(name,args);
  assert.deepEqual(result,{data:null,error:{code,message}},'Refusal must be the reviewed server error, not a transport/schema failure');
  assert.deepEqual(await snapshot(),before,'Refused call changed native records or receipts');
 };
 const target=async(key,patch)=>{const task=await row('roadmap_tasks',key);return {id:key,expected_updated_at:task.updated_at,patch}};
 try{
  await t.test('every advertised native route has exact installed arguments, return type and browser authority',async()=>{
   const {CLIENT_ROUTE_CONTRACT:contract}=await import('../client/client-route-contract.mjs');
   assert.equal(contract.phase,'RM-A5A');assert.equal(contract.sourcePins.commonplace,COMMONPLACE);
   assert.ok(Object.values(contract.authority).length>0&&Object.values(contract.authority).every(value=>value===false));
   const advertised=new Set(contract.prepared.flatMap(operation=>operation.rpcs));
   assert.deepEqual([...advertised].sort(),[...Object.keys(nativeRoutes),'ga_roadmap_recovery_hold_projection'].sort(),
    'An additional advertised API requires its own actual contract qualification');
   for(const name of Object.keys(nativeRoutes))assert.ok(advertised.has(name),'Native controller must have a truthful route entry: '+name);
   const metadata=(await admin(`select p.proname name,p.proargnames args,oidvectortypes(p.proargtypes) types,
    pg_get_function_result(p.oid) result,p.pronargdefaults defaults,p.prosecdef definer,p.proconfig config,
    has_function_privilege('authenticated',p.oid,'execute') authenticated,
    has_function_privilege('anon',p.oid,'execute') anonymous,
    has_function_privilege('service_role',p.oid,'execute') service
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname=any($1) order by p.proname`,[Object.keys(nativeRoutes)])).rows;
   assert.equal(metadata.length,Object.keys(nativeRoutes).length,'Missing or overloaded native API requires review');
   for(const entry of metadata){
    const expected=nativeRoutes[entry.name];
    assert.deepEqual(entry.args,expected.args,entry.name);assert.equal(entry.types,expected.types,entry.name);
    assert.equal(entry.result,expected.result??'jsonb');assert.equal(entry.defaults,expected.defaults??0);
    assert.equal(entry.definer,true);assert.ok(entry.config.includes('search_path=""'));
    assert.equal(entry.authenticated,true);assert.equal(entry.anonymous,false);assert.equal(entry.service,false);
   }
   assert.equal((await admin("select to_regprocedure('public.ga_roadmap_recovery_hold_projection()') is null missing")).rows[0].missing,true,
    'The native prerequisite chain alone must not be mistaken for installed recovery protection');
  });

  await t.test('the complete eight-table read accepts real PostgreSQL nullable history without changing source rows',async()=>{
   await admin(`insert into roadmap_user_settings(user_id,role_overrides,custom_rules,preferences,updated_at)
    values($1,null,null,null,null)`,[users.a]);
   await admin(`insert into roadmap_daily_logs(id,user_id,task_id,log_date,context,duration_minutes,notes,created_at)
    values($1,$2,null,null,null,null,'Original nullable log history',null)`,[id(12),users.a]);
   await admin(`insert into roadmap_task_resources(id,user_id,task_id,label,url)
    values($1,$2,$3,'Retained synthetic resource','https://example.invalid/native-read')`,[id(13),users.a,id(8)]);
   await admin(`insert into roadmap_study_sessions(id,user_id,task_id,day_key,source,feedback,verification)
    values($1,$2,$3,'2026-11-25','synthetic-prior-study','{"retained":"original feedback"}','manual')`,[id(14),users.a,id(8)]);
   await admin(`insert into roadmap_roles(id,user_id,label) values('synthetic-read-role',$1,'Synthetic read role')`,[users.a]);
   await admin(`insert into roadmap_role_locations(role_id,location_id,user_id)
    values('synthetic-read-role','synthetic-local-place',$1)`,[users.a]);
   const before=await snapshot(),replies={};
   for(const [key,spec] of Object.entries(OWNER_COLLECTIONS)){
    assert.match(spec.table,/^[a-z_]+$/);
    for(const column of [...spec.columns.split(','),...spec.order])assert.match(column,/^[a-z_]+$/);
    const result=(await admin('select coalesce(jsonb_agg(to_jsonb(r)),\'[]\') data,count(*)::int count from '+
     '(select '+spec.columns+' from public.'+spec.table+' where user_id=$1 order by '+spec.order.join(',')+') r',[users.a])).rows[0];
    replies[key]={...result,error:null};
   }
   assert.equal(Object.keys(replies).length,8);
   for(const reply of Object.values(replies))assert.ok(reply.count>0,'Each real collection must have a positive compatibility control');
   const originalBytes=JSON.stringify(replies),view=validateOwnerSnapshot(replies,users.a);
   assert.equal(JSON.stringify(replies),originalBytes,'Read validation mutated original PostgreSQL response values');
   assert.deepEqual(view.settings,replies.settings.data[0]);
   for(const field of ['role_overrides','custom_rules','preferences','updated_at'])assert.equal(view.settings[field],null);
   assert.deepEqual(view.log.find(record=>record.id===id(12)),replies.log.data.find(record=>record.id===id(12)));
   assert.deepEqual(view.comparisonItems,replies.comparisonItems.data);
   assert.deepEqual(await snapshot(),before,'Read validation changed retained database rows or history');
   readCompatibilityConfirmed=true;
  });

  await t.test('actual creation/edit/session/daily/reset/log controllers accept real rows and keep original retry identities',async()=>{
   const creates=bind(createTaskCreations),intent=creates.prepare({kind:'task',parent_id:id(1),items:[{title:'Prepared native task',tags:['parked']}]});
   const created=await creates.run(intent);assert.equal(created.tasks[0].id,intent.payload.items[0].id);
   const replay=await creates.run(intent);assert.deepEqual(replay.tasks,created.tasks);assert.equal(calls.at(-1).response.data.replayed,true);
   assert.equal(creates.list()[0].requestId,intent.requestId);creates.acknowledge(replay);assert.deepEqual(creates.list(),[]);
   const edits=bind(createTaskEdits),edit=edits.prepare([{id:id(3),expectedUpdatedAt:(await row('roadmap_tasks',id(3))).updated_at,patch:{title:'Checked native title'}}]);
   const edited=await edits.run(edit);assert.equal(edited.tasks[0].title,'Checked native title');
   if(edits.acknowledge)edits.acknowledge(edited);
   const days=(await admin("select to_char((now() at time zone 'UTC')-interval '4 hours','YYYY-MM-DD') today,to_char((now() at time zone 'UTC')-interval '28 hours','YYYY-MM-DD') yesterday")).rows[0];
   const sessions=bind(createSessionActions,{logicalDay:()=>days.today});
   const start=await sessions.run(sessions.prepare('start',id(3)));assert.equal(start.kind,'start');assert.match(start.sessionId,/^[0-9a-f-]{36}$/);
   const daily=await sessions.run(sessions.prepare('daily',id(4),{day:days.yesterday,done:true,expectedUpdatedAt:(await row('roadmap_tasks',id(4))).updated_at}));
   assert.equal(daily.kind,'daily');assert.equal(daily.task.done,true);assert.equal(daily.session.task_id,id(4));assert.equal(daily.session.day_key,days.yesterday);
   const resets=bind(createDailyResets),reset=resets.prepare([{id:id(7),expectedUpdatedAt:(await row('roadmap_tasks',id(7))).updated_at}],days.today,'UTC');
   const resetResult=await resets.run(reset);assert.equal(resetResult.tasks[0].done,false);resets.acknowledge(resetResult);
   const logs=bind(createDailyLogs),log=logs.prepare({task_id:id(3),log_date:days.yesterday,context:'study',duration_minutes:25,notes:'Retain original day and text'});
   const logged=await logs.run(log),loggedAgain=await logs.run(log);assert.deepEqual(loggedAgain.entry,logged.entry);
   assert.equal(logged.entry.id,log.entryId);assert.equal(calls.at(-1).response.data.replayed,true);logs.acknowledge(loggedAgain);
   assert.deepEqual(logs.list(),[]);
  });

  await t.test('actual comparison/import and structure controllers preserve IDs, retained notes and detached history',async()=>{
   const comparisons=bind(createComparisonEdits),current=await row('roadmap_comparisons',id(10));
   const choice=await comparisons.run(comparisons.prepare(id(10),current.updated_at,{weights:{price:3},chosen_item:id(11)}));
   assert.equal(choice.comparison.chosen_item,id(11));assert.equal(choice.comparison.notes,'Retain notes');
   const imports=bind(createComparisonImports),preview=await imports.preview(id(10));
   const imported=await imports.run(imports.prepare({comparisonId:id(10),taskId:id(3),expectedRevision:preview.revision,
    document:{title:'Reviewed comparison',items:[{id:id(11),name:'Same exact product',price:55}]}}));
   assert.equal(imported.items[0].id,id(11));assert.equal(imported.items[0].notes,'Retain product note');assert.equal(imported.comparison.notes,'Retain notes');
   const structures=bind(createStructures),before=await row('roadmap_tasks',id(3));
   const moved=await structures.run(structures.prepare({kind:'move',tasks:[{id:id(3),label:before.title,expected_updated_at:before.updated_at,parent_id:id(2),position:0}]}));
   assert.equal(moved.tasks[0].parent_id,id(2));structures.acknowledge(moved);
   const toDelete=await row('roadmap_tasks',id(3)),historyBefore=await snapshot();
   const removed=await structures.run(structures.prepare({kind:'delete',tasks:[{id:id(3),label:toDelete.title,expected_updated_at:toDelete.updated_at}]}));
   assert.deepEqual(removed.deletedIds,[id(3)]);structures.acknowledge(removed);
   const after=await snapshot();assert.equal(await row('roadmap_tasks',id(3)),undefined);
   const retained=(await admin('select before_state from ga_private.roadmap_structure_receipts where auth_user_id=$1 and request_id=$2',[users.a,removed.requestId])).rows[0].before_state;
   for(const table of ['public.roadmap_daily_logs','public.roadmap_study_sessions','public.roadmap_comparisons']){
    const oldRows=historyBefore[table].filter(record=>record.task_id===id(3));assert.ok(oldRows.length>0,table);
    for(const old of oldRows){
     const {updated_at:oldStamp,...oldFields}=old,current=after[table].find(record=>record.id===old.id);
     const {updated_at:newStamp,...currentFields}=current;
     assert.deepEqual(currentFields,{...oldFields,task_id:null});
     if(oldStamp!==undefined)assert.ok(Number.isFinite(Date.parse(newStamp)));
     const {user_id:owner,...beforeImage}=old;assert.equal(owner,users.a);
     assert.deepEqual(retained[table.slice('public.'.length)].find(record=>record.id===old.id),beforeImage,
      'The original complete history row must remain in the deletion receipt');
    }
   }
  });

  await t.test('ordinary completion cannot be smuggled through daily or metadata routes; stale and mixed batches are atomic',async()=>{
   const task=await row('roadmap_tasks',id(8));
   await refuse('ga_roadmap_set_daily_task',{p_task_id:id(8),p_expected_updated_at:task.updated_at,p_done:true,p_day_key:'2026-11-25',p_request_id:randomUUID()},'22023','daily task required');
   await refuse('ga_roadmap_edit_tasks',{p_tasks:[await target(id(1),{done:true})],p_request_id:randomUUID()},'22023','only title, tags and expanded may be edited');
   await refuse('ga_roadmap_edit_tasks',{p_tasks:[{...await target(id(1),{title:'Stale edit'}),expected_updated_at:'2000-01-01T00:00:00Z'}],p_request_id:randomUUID()},'40001','task changed; review original edit');
   await refuse('ga_roadmap_edit_tasks',{p_tasks:[await target(id(1),{title:'Must not partially save'}),await target(id(5),{title:'Foreign'})],p_request_id:randomUUID()},'42501','task edit access denied');
   await refuse('ga_roadmap_edit_tasks',{p_tasks:[await target(id(1),{title:'あ'.repeat(1366)})],p_request_id:randomUUID()},'22023','invalid task title');
   await refuse('ga_roadmap_add_log',{p_entry_id:randomUUID(),p_entry:{task_id:null,log_date:'2026-11-25',context:null,duration_minutes:1441,notes:null},p_request_id:randomUUID()},'22023','daily log exceeds field limits');
  });

  await t.test('retained successful requests recheck pause, current confirmation and anonymous claims; failed controller retries stay saved',async()=>{
   const args={p_tasks:[await target(id(2),{title:'Original reviewed edit'})],p_request_id:randomUUID()};
   assert.equal((await success('ga_roadmap_edit_tasks',args)).replayed,false);
   const changed=await target(id(2),{title:'Newer ordinary work'});await success('ga_roadmap_edit_tasks',{p_tasks:[changed],p_request_id:randomUUID()});
   const retry=await success('ga_roadmap_edit_tasks',args);assert.equal(retry.replayed,true);assert.equal(retry.tasks[0].title,'Newer ordinary work');
   for(const [change,restore] of [
    ['update ga_private.roadmap_control set paused=true','update ga_private.roadmap_control set paused=false'],
    ["update auth.users set email_confirmed_at=null where id='"+users.a+"'","update auth.users set email_confirmed_at=now() where id='"+users.a+"'"],
   ]){
    await admin(change);try{await refuse('ga_roadmap_edit_tasks',args,'42501','task edit access denied')}finally{await admin(restore)}
   }
   await refuse('ga_roadmap_edit_tasks',args,'42501','task edit access denied',users.a,{anonymous:true});
   await refuse('ga_roadmap_edit_tasks',args,'42501','task edit access denied',users.b);
   const logs=bind(createDailyLogs),intent=logs.prepare({task_id:null,log_date:'2026-11-25',context:null,duration_minutes:1,notes:'Keep uncertain original'});
   const before=JSON.stringify(logs.list());await admin('update ga_private.roadmap_control set paused=true');
   try{await assert.rejects(()=>logs.run(intent),/Access denied, task unavailable or saving paused/);assert.equal(calls.at(-1).response.error.code,'42501');assert.equal(JSON.stringify(logs.list()),before)}
   finally{await admin('update ga_private.roadmap_control set paused=false')}
  });
  const reached=new Set(calls.filter(call=>call.response.error===null).map(call=>call.name));
  assert.deepEqual([...reached].sort(),Object.keys(nativeRoutes).sort(),'Every advertised native API must have an actual successful controller call');
  t.diagnostic(JSON.stringify({phase:'RM-A5A',serverBaseline:COMMONPLACE,successfulNativeRoutes:reached.size,
   rpcCalls:calls.length,readCollections:8,nullableLegacyRowsRetained:readCompatibilityConfirmed,transport:'PGlite SQL role/claim adapter; no signed Auth/PostgREST',
   productionQualified:false,projectionQualified:false,hostedAuthorized:false,admissionEnabled:false}));
 }finally{await db.close();await exec('git',['diff','--quiet',COMMONPLACE,'--','platform'],{cwd:f.checkout})}
});
