// Real unchanged native adapters and real Supabase SDK. Only the fixed signed
// bootstrap and /rest/v1 -> direct PostgREST base path are synthetic.
import assert from 'node:assert/strict';
import {rm} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {prepareNativeCallers} from './prepare-native-callers.mjs';

const taskColumns='id,parent_id,title,done,kind,position,expanded,tags,streak,streak_day,created_at,updated_at';
const logColumns='id,task_id,log_date,context,duration_minutes,notes,created_at';
const resourceColumns='id,task_id,label,url,kind,position,created_at';
const sessionColumns='id,task_id,day_key,source,started_at,completed_at,duration_min,feedback,verification,created_at';
const settingsColumns='role_overrides,custom_rules,preferences,updated_at';
const tables=Object.freeze([
 'roadmap_tasks','roadmap_daily_logs','roadmap_user_settings','roadmap_task_resources',
 'roadmap_study_sessions','roadmap_comparisons','roadmap_comparison_items','roadmap_role_locations','roadmap_roles',
]);
const methods=Object.freeze({
 roadmap_tasks:['GET','POST','PATCH','DELETE'],roadmap_daily_logs:['GET','POST','DELETE'],
 roadmap_user_settings:['GET','POST'],roadmap_task_resources:['GET','POST','DELETE'],
 roadmap_study_sessions:['GET','PATCH'],roadmap_comparisons:['GET','PATCH'],
 roadmap_comparison_items:['GET'],roadmap_role_locations:['GET'],
 'rpc/roadmap_start_session':['POST'],'rpc/roadmap_complete_session':['POST'],
});
const sorted=rows=>[...rows].sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
const fenceError=error=>error?.code==='42501'&&error?.message==='RM_MIN_CHECKED_WRITER_REQUIRED';

function boundedTransport(origin,token,owner,audit){
 return async(input,init)=>{
  const request=new Request(input,init),url=new URL(request.url);
  assert.equal(url.origin,origin,'Native SDK attempted an external request');
  assert.ok(!url.username&&!url.password&&!url.hash,'Unexpected native SDK URL');
  assert.ok(url.pathname.startsWith('/rest/v1/'),'Native SDK attempted Auth, Storage or an unrelated endpoint');
  const path=url.pathname.slice('/rest/v1/'.length);
  assert.ok(Object.hasOwn(methods,path)&&methods[path].includes(request.method),'Unexpected native SDK route: '+request.method+' '+path);
  assert.equal(request.headers.get('authorization'),'Bearer '+token,'Fixture request lost its fixed owner');
  assert.equal(request.headers.get('x-akatsuki-app'),'rm');
  const target=origin+'/'+path+url.search;
  const signal=AbortSignal.any([request.signal,AbortSignal.timeout(15000)]);
  const response=await fetch(new Request(target,request),{signal,redirect:'error',credentials:'omit',cache:'no-store'});
  audit.push({owner,method:request.method,path,status:response.status});
  return response;
 };
}

async function loadCaller(origin,token,owner,audit,prepared){
 const fixture=await prepareNativeCallers();prepared.push(fixture.root);
 const load=path=>import(pathToFileURL(join(fixture.root,path)).href);
 const bootstrap=await load('src/lib/supabase.ts');
 const sdk=bootstrap.configureFixtureClient({origin,token,fetch:boundedTransport(origin,token,owner,audit)});
 const [sync,resources,comparisons,sessions,daily]=await Promise.all([
  load('src/store/sync.ts'),load('src/store/resourceSync.ts'),load('src/store/compareSync.ts'),
  load('src/store/studySessions.ts'),load('src/lib/dailyReset.ts'),
 ]);
 return {sync,resources,comparisons,sessions,daily,sdk,inventory:fixture.inventory};
}

export async function nativeCallerAcceptance(context){
 const {origin,owner,other,signed,id,sql,lit,json,t}=context;
 const url=new URL(origin);
 assert.equal(url.origin,origin);assert.equal(url.protocol,'http:');assert.equal(url.hostname,'127.0.0.1');assert.ok(url.port);
 assert.equal(sql('select current_database();'),'rm_min_fixture');
 assert.equal(owner,'a5c00000-0000-4000-8000-000000000001');
 assert.equal(other,'a5c00000-0000-4000-8000-000000000002');
 assert.equal(id(200),'a5c10000-0000-4000-8000-000000000200');
 const rows=table=>"(select coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text),'[]') from "+table+' r)';
 const hash=expression=>sql("select encode(sha256(convert_to(("+expression+")::text,'UTF8')),'hex');");
 const allNative=()=>hash('jsonb_build_array('+tables.map(table=>rows('public.'+table)).join(',')+')');
 const protectedState=()=>hash("jsonb_build_array((select coalesce(jsonb_agg(to_jsonb(r) order by r.id),'[]') from public.roadmap_tasks r where coalesce(r.tags,'{}')&&array['wf','orphaned','wf-orphan'] or ga_private.rm_min_protected(r.id)),"+
  ['public.akatsuki_links','public.akatsuki_requests','public.akatsuki_cursors','ga_private.rm_min_roots','ga_private.rm_min_sources','ga_private.rm_min_permits','ga_private.rm_min_pairs','ga_private.rm_min_receipts'].map(rows).join(',')+')');
 const record=(table,key)=>JSON.parse(sql('select to_jsonb(r) from public.'+table+' r where id='+lit(key)+';')||'null');
 const expected=(table,columns,who)=>JSON.parse(sql("select coalesce(jsonb_agg(to_jsonb(r)),'[]') from (select "+columns+' from public.'+table+' where user_id='+lit(who)+') r;'));
 const prepared=[],audit=[],checks=[];
 const check=async(name,work)=>{
  await t.test(name,async()=>{await work();checks.push(name);});
  assert.equal(checks.at(-1),name,'Stop native qualification after a failed assertion');
 };
 const before=allNative(),protectedBefore=protectedState();
 try{
  const [a,b]=await Promise.all([
   loadCaller(origin,signed(owner),owner,audit,prepared),loadCaller(origin,signed(other),other,audit,prepared),
  ]);
  assert.equal(a.inventory.sdk.version,b.inventory.sdk.version);
  // These IDs and role keys are solely this runner's synthetic records.
  assert.equal(sql('select count(*) from public.roadmap_tasks where id in ('+[200,201,202,203].map(n=>lit(id(n))).join(',')+');'),'0');
  assert.equal(sql('select count(*) from public.roadmap_user_settings where user_id in ('+lit(owner)+','+lit(other)+');'),'0','Run native callers before fixtures that populate these settings owners');
  sql("insert into public.roadmap_tasks(id,user_id,title,kind) values("+lit(id(200))+','+lit(owner)+",'Synthetic native owner root','group'),("+lit(id(201))+','+lit(other)+",'Synthetic native other root','group');"+
   "insert into public.roadmap_tasks(id,user_id,parent_id,title,tags) values("+lit(id(202))+','+lit(owner)+','+lit(id(200))+",'Synthetic native owner task',array['short-burst']),("+lit(id(203))+','+lit(other)+','+lit(id(201))+",'Synthetic native other task',array['short-burst']);");
  for(const [who,task,log,resource,comparison,item,session,role] of [
   [owner,202,204,206,208,210,212,'rm-min-native-owner'],[other,203,205,207,209,211,213,'rm-min-native-other'],
  ]){
   sql('insert into public.roadmap_daily_logs(id,user_id,task_id,log_date,context,duration_minutes,notes) values('+[lit(id(log)),lit(who),lit(id(task)),"'2000-01-01'","'fixture'",7,lit(role)].join(',')+');'+
    'insert into public.roadmap_task_resources(id,user_id,task_id,label,url,kind,position) values('+[lit(id(resource)),lit(who),lit(id(task)),lit(role),"'https://example.invalid/synthetic-native'","'web'",2].join(',')+');'+
    'insert into public.roadmap_comparisons(id,user_id,task_id,title,weights) values('+[lit(id(comparison)),lit(who),lit(id(task)),lit(role),json({price:2,quality:3})].join(',')+');'+
    'insert into public.roadmap_comparison_items(id,user_id,comparison_id,name,price,quality,life_years,warranty_months,rating,review_count,pros,cons,extra) values('+[lit(id(item)),lit(who),lit(id(comparison)),lit(role),1234.5,4.5,3.25,12,4.25,7,"array['synthetic-pro']","array['synthetic-con']",json({weight_g:120})].join(',')+');'+
    'insert into public.roadmap_study_sessions(id,user_id,task_id,day_key,source,started_at,completed_at,verification) values('+[lit(id(session)),lit(who),lit(id(task)),"'2000-01-01'","'fixture'","'2000-01-01T00:00:00Z'","'2000-01-01T00:07:00Z'","'manual'"].join(',')+');'+
    'insert into public.roadmap_roles(id,user_id,label) values('+[lit(role),lit(who),lit(role)].join(',')+');'+
    'insert into public.roadmap_role_locations(role_id,location_id,user_id) values('+[lit(role),lit(role+'-place'),lit(who)].join(',')+');');
  }

  await check('current SDK settings insert and partial role update preserve ordinary preferences',async()=>{
   const original={role_overrides:{'rm-min-native-owner':'on'},custom_rules:{'rm-min-native-owner':{defaultStart:8}},preferences:{density:'compact'}};
   const saved=await a.sync.upsertSettings(original);
   for(const [key,value] of Object.entries(original))assert.deepEqual(saved[key],value);
   await b.sync.upsertSettings({role_overrides:{'rm-min-native-other':'off'},preferences:{density:'comfy'}});
   const updated=await a.sync.upsertSettings({role_overrides:{'rm-min-native-owner':'off'}});
   assert.deepEqual(updated.role_overrides,{'rm-min-native-owner':'off'});
   assert.deepEqual(updated.custom_rules,original.custom_rules);assert.deepEqual(updated.preferences,original.preferences);
   assert.deepEqual(await a.sync.fetchSettings(),expected('roadmap_user_settings',settingsColumns,owner)[0]);
   assert.equal((await b.sync.fetchSettings()).preferences.density,'comfy');
  });

  await check('eight native read collections match signed owner-isolated PostgreSQL rows',async()=>{
   for(const [client,who] of [[a,owner],[b,other]]){
    const [tasks,logs,settings,resources,sessions,comparison,roles]=await Promise.all([
     client.sync.fetchTasks(),client.sync.fetchLogs(),client.sync.fetchSettings(),client.resources.fetchResources(),
     client.sessions.fetchSessions(),client.comparisons.fetchComparisons(),client.sync.fetchRoleLocations(),
    ]);
    const collections=[
     [tasks,'roadmap_tasks',taskColumns],[logs,'roadmap_daily_logs',logColumns],
     [resources,'roadmap_task_resources',resourceColumns],[sessions,'roadmap_study_sessions',sessionColumns],
     [comparison.comparisons,'roadmap_comparisons','*'],[comparison.items,'roadmap_comparison_items','*'],
     [roles,'roadmap_role_locations','role_id,location_id'],
    ];
    for(const [actual,table,columns] of collections){
     assert.ok(actual.length>0,'Missing synthetic witness for '+table);
     assert.deepEqual(sorted(actual),sorted(expected(table,columns,who)),table+' exposed missing or foreign rows');
    }
    assert.deepEqual(settings,expected('roadmap_user_settings',settingsColumns,who)[0]);
    assert.ok(tasks.every((row,index)=>index===0||tasks[index-1].position<=row.position));
    assert.ok(resources.every((row,index)=>index===0||resources[index-1].position<=row.position));
    assert.equal(comparison.items[0].price,1234.5);assert.equal(typeof comparison.items[0].life_years,'number');
   }
  });

  await check('ordinary task create edit reorder and delete use unchanged native adapters',async()=>{
   const group=await a.sync.insertTask({parent_id:id(200),title:'Synthetic native CRUD',kind:'group',tags:[],position:1,expanded:true});
   const first=await a.sync.insertTask({parent_id:group.id,title:'Synthetic retained 10',kind:'task',tags:['short-burst'],position:0});
   const second=await a.sync.insertTask({parent_id:group.id,title:'Synthetic native sibling',kind:'task',position:1});
   assert.notEqual(first.id,id(10),'An ordinary same-title task was inferred to be a mirror');
   assert.equal(record('roadmap_tasks',first.id).user_id,owner);
   const edited=await a.sync.updateTask(first.id,{title:'Synthetic native edited',done:true,tags:['daily-routine'],streak:1,streak_day:'2000-01-01'});
   assert.equal(edited.title,'Synthetic native edited');assert.equal(edited.done,true);assert.equal(edited.streak,1);
   assert.deepEqual(edited.tags,['daily-routine']);
   await a.sync.reorderTasks([{id:first.id,position:1},{id:second.id,position:0}]);
   assert.equal(record('roadmap_tasks',first.id).position,1);assert.equal(record('roadmap_tasks',second.id).position,0);
   const requests=audit.length;await a.sync.reorderTasks([]);await a.sync.deleteTasks([]);assert.equal(audit.length,requests);
   await a.sync.deleteTask(first.id);assert.equal(record('roadmap_tasks',first.id),null);
   await a.sync.deleteTasks([second.id,group.id]);assert.equal(record('roadmap_tasks',second.id),null);assert.equal(record('roadmap_tasks',group.id),null);
   assert.equal(protectedState(),protectedBefore);
  });

  await check('ordinary log resource and comparison operations remain available',async()=>{
   const log=await a.sync.insertLog({task_id:id(202),log_date:'2000-01-02',context:'fixture',duration_minutes:17,notes:'Synthetic adapter log'});
   assert.equal(record('roadmap_daily_logs',log.id).user_id,owner);assert.equal(log.duration_minutes,17);
   const resource=await a.resources.insertResource({task_id:id(202),label:'Synthetic adapter resource',url:'https://example.invalid/native-adapter',kind:'web',position:3});
   assert.equal(record('roadmap_task_resources',resource.id).user_id,owner);assert.equal(resource.position,3);
   await a.comparisons.updateComparison(id(208),{weights:{price:3,quality:1},chosen_item:id(210)});
   const comparison=record('roadmap_comparisons',id(208));assert.deepEqual(comparison.weights,{price:3,quality:1});assert.equal(comparison.chosen_item,id(210));
   assert.deepEqual(record('roadmap_comparisons',id(209)).weights,{price:2,quality:3});
   await a.comparisons.updateComparison(id(208),{chosen_item:null});assert.equal(record('roadmap_comparisons',id(208)).chosen_item,null);
   await a.sync.deleteLog(log.id);assert.equal(record('roadmap_daily_logs',log.id),null);
   await a.resources.deleteResource(resource.id);assert.equal(record('roadmap_task_resources',resource.id),null);
   assert.equal(protectedState(),protectedBefore);
  });

  await check('actual legacy session start complete and retract preserve the ordinary task row',async()=>{
   const taskBefore=record('roadmap_tasks',id(202)),day=a.daily.dayKey();
   const session=()=>JSON.parse(sql('select to_jsonb(r) from public.roadmap_study_sessions r where task_id='+lit(id(202))+' and day_key='+lit(day)+';')||'null');
   assert.equal(session(),null);
   await a.sessions.startSession(id(202));const started=session();
   assert.ok(started.started_at);assert.equal(started.user_id,owner);assert.equal(started.source,'roadmap');assert.equal(started.completed_at,null);
   await a.sessions.startSession(id(202));assert.deepEqual(session(),started,'Repeated launch should keep the original start');
   await a.sessions.completeSessionManually(id(202),17);const completed=session();
   assert.equal(completed.id,started.id);assert.ok(completed.completed_at);assert.equal(completed.verification,'manual');assert.equal(completed.duration_min,17);
   await a.sessions.uncompleteSessionToday(id(202));const retracted=session();
   assert.equal(retracted.id,started.id);assert.equal(retracted.started_at,started.started_at);assert.equal(retracted.completed_at,null);assert.equal(retracted.verification,'manual');
   assert.equal(retracted.duration_min,17);assert.equal(a.daily.dayKey(),day,'The fixture crossed the logical-day boundary');
   assert.deepEqual(record('roadmap_tasks',id(202)),taskBefore,'Legacy session RPC unexpectedly changed the task');
   await assert.rejects(a.sessions.completeSessionManually(id(203),9),error=>error?.code==='42501');
   assert.equal(protectedState(),protectedBefore);
  });

  await check('native mirror and ancestor writes are refused; mixed fanout is visibly partial',async()=>{
   await assert.rejects(a.sync.insertTask({parent_id:id(200),title:'Synthetic refused mirror',kind:'task',tags:['wf']}),fenceError);
   await assert.rejects(a.sync.updateTask(id(10),{title:'Synthetic refused edit'}),fenceError);
   await assert.rejects(a.sync.updateTask(id(1),{expanded:false}),fenceError);
   await assert.rejects(a.sync.deleteTask(id(10)),fenceError);
   const ordinaryBefore=record('roadmap_tasks',id(202));
   await assert.rejects(a.sync.deleteTasks([id(202),id(10)]),fenceError);
   assert.deepEqual(record('roadmap_tasks',id(202)),ordinaryBefore,'One multirow DELETE should roll back as a statement');
   const ancestorBefore=[5,12,14].map(n=>record('roadmap_tasks',id(n)));
   await assert.rejects(a.sync.deleteTask(id(5)),fenceError);
   assert.deepEqual([5,12,14].map(n=>record('roadmap_tasks',id(n))),ancestorBefore,'Ancestor cascade escaped the mirror fence');
   await assert.rejects(a.sync.reorderTasks([{id:id(202),position:71},{id:id(10),position:72}]),fenceError);
   assert.equal(record('roadmap_tasks',id(202)).position,71,'The real independent ordinary PATCH should commit');
   assert.equal(protectedState(),protectedBefore,'The rejected parallel mirror PATCH changed protected state');
   await a.sync.updateTask(id(202),{position:ordinaryBefore.position});
  });

  await check('foreign native mutations preserve data and expose no-row success semantics',async()=>{
   const foreign={task:record('roadmap_tasks',id(203)),log:record('roadmap_daily_logs',id(205)),resource:record('roadmap_task_resources',id(207)),comparison:record('roadmap_comparisons',id(209))};
   await assert.rejects(a.sync.updateTask(id(203),{title:'Synthetic refused foreign edit'}),error=>error?.code==='PGRST116');
   await a.sync.deleteTask(id(203));await a.sync.deleteLog(id(205));await a.resources.deleteResource(id(207));
   await a.comparisons.updateComparison(id(209),{chosen_item:id(210)});
   assert.deepEqual({task:record('roadmap_tasks',id(203)),log:record('roadmap_daily_logs',id(205)),resource:record('roadmap_task_resources',id(207)),comparison:record('roadmap_comparisons',id(209))},foreign);
   assert.equal(protectedState(),protectedBefore);
  });

  await check('synthetic native rows are removed and all prior native and mirror rows remain exact',async()=>{
   await a.sync.deleteLog(id(204));await b.sync.deleteLog(id(205));
   await a.resources.deleteResource(id(206));await b.resources.deleteResource(id(207));
   sql('delete from public.roadmap_comparison_items where id in ('+lit(id(210))+','+lit(id(211))+');'+
    'delete from public.roadmap_comparisons where id in ('+lit(id(208))+','+lit(id(209))+');'+
    "delete from public.roadmap_role_locations where (role_id,user_id) in (('rm-min-native-owner',"+lit(owner)+"),('rm-min-native-other',"+lit(other)+'));'+
    "delete from public.roadmap_roles where (id,user_id) in (('rm-min-native-owner',"+lit(owner)+"),('rm-min-native-other',"+lit(other)+'));'+
    'delete from public.roadmap_user_settings where user_id in ('+lit(owner)+','+lit(other)+');');
   await a.sync.deleteTask(id(200));await b.sync.deleteTask(id(201));
   assert.equal(allNative(),before,'Native compatibility runner left a prior-row change or synthetic row behind');
   assert.equal(protectedState(),protectedBefore);
  });

  const summary={sdk:a.inventory.sdk.version,checks,readCollections:8,signedOwners:2,realServerReplies:true,
   unchangedAdapterModules:4,protectedMirrorStatePreserved:true,nativeBaselineRestored:true,
   observedCompatibilityLimits:[
    {id:'mixed-reorder-partial-commit',observed:true,detail:'The native reorder helper sends independent PATCH requests; the ordinary sibling commits while the protected mirror request is refused.'},
    {id:'rls-no-row-success',observed:true,detail:'Native delete and comparison update helpers accept a successful response with zero owner-visible affected rows.'},
    {id:'full-app-owner-and-store-lifecycle',observed:false,detail:'This fixed-owner adapter test does not qualify App/useStore account retirement, optimistic state reconciliation, background loops or offline recovery.'},
    {id:'legacy-session-split-effects',observed:true,detail:'Legacy session routines affect the session ledger only; ordinary task completion and its session update remain separate client operations.'},
   ],productionQualified:false,fullApplicationQualified:false};
  assert.ok(audit.some(row=>row.path==='rpc/roadmap_start_session'&&row.status===200));
  assert.ok(audit.some(row=>row.path==='rpc/roadmap_complete_session'&&row.status===200));
  assert.ok(audit.some(row=>row.path==='roadmap_tasks'&&row.method==='PATCH'&&row.status===403));
  t.diagnostic(JSON.stringify({...summary,httpRequests:audit.length}));
  return summary;
 }finally{await Promise.all(prepared.map(root=>rm(root,{recursive:true,force:true})));}
}
