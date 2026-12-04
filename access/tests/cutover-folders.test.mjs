import test from 'node:test';
import assert from 'node:assert/strict';
import {
 assessFolderSelection,createPendingFolderSelection,FOLDER_SOURCE_PINS,FOLDER_PLAN_PROTOCOL,
 FOLDER_EVIDENCE_PROTOCOL,FOLDER_PURPOSES,FOLDER_AUTHORITY,FOLDER_MAX_AGE_MS,
} from '../readiness/folder-selection.mjs';

// Entirely synthetic. Digests are opaque placeholders, never represented as
// PostgreSQL hashes or actual independently collected database evidence.
const now=Date.parse('2026-12-04T10:02:00.000Z');
const at=delta=>new Date(now+delta).toISOString();
const id=n=>'70000000-0000-4000-8000-'+String(n).padStart(12,'0');
const hash=n=>n.toString(16).padStart(64,'0');
const owner=id(900),foreign=id(901);
const copy=x=>JSON.parse(JSON.stringify(x));
const encode=x=>typeof x==='bigint'?String(x):Array.isArray(x)?'['+x.map(encode).join(',')+']':
 x&&typeof x==='object'?'{'+Object.entries(x).map(([k,v])=>JSON.stringify(k)+':'+encode(v)).join(',')+'}':JSON.stringify(x);
const image=(table,row,digest)=>({table,columns:Object.keys(row),before_image:encode(row),row_digest:digest});
const task=(n,title,tags=[],parent=null,kind='group')=>image('public.roadmap_tasks',{
 id:id(n),user_id:owner,parent_id:parent,title,done:false,kind,position:n,expanded:true,tags,
 created_at:at(-86400000),updated_at:at(-600000),streak:0,streak_day:null,
},hash(1000+n));
function fixture(){
 const tasks=[
  task(1,'DX Engineer synthetic selected',['dx']),task(2,'DX Engineer synthetic retained',['dx']),
  task(3,'Languages synthetic selected',['lang']),task(4,'Languages synthetic retained',['lang']),
  task(5,'Captured',['inbox']),
  ...[['Shopping','shop'],['Places','place'],['App dev','dx'],['Languages','lang'],['Office','work'],['Home','house'],['Other',null]].map(([title,tag],i)=>task(10+i,title,tag?[tag]:[],id(5))),
  task(21,'Synthetic unresolved child',['wf','dx'],id(1),'task'),task(22,'Synthetic ordinary child',[],id(3),'task'),
 ];
 const log=image('public.roadmap_daily_logs',{id:id(100),user_id:owner,task_id:id(21),log_date:null,context:null,duration_minutes:5,notes:'Synthetic retained history',created_at:null},hash(2100));
 const resource=image('public.roadmap_task_resources',{id:id(101),user_id:owner,task_id:id(22),label:'Synthetic resource',url:'https://example.invalid/synthetic',kind:'web',position:0,created_at:at(-600000)},hash(2101));
 const link=image('public.akatsuki_links',{id:id(102),user_id:owner,a_app:'wf',a_addr:{board_id:'synthetic-board',item_key:'synthetic-item',sub_id:'synthetic-sub'},
  a_clock:null,b_app:'rm',b_addr:{id:id(21)},b_clock:null,kind:'task.upsert',seq:9007199254740993n,source:'wf',orphaned_at:null,last_synced_at:at(-600000)},hash(2102));
 const pins={...FOLDER_SOURCE_PINS,catalog_digest:hash(50),dependency_digest:hash(51)};
 const evidence={protocol:FOLDER_EVIDENCE_PROTOCOL,captured_at:at(-30000),complete:true,owner_id:owner,pins,witness_digest:hash(52),
  inventory:{task_count:tasks.length,task_ids:tasks.map(t=>JSON.parse(t.before_image).id),task_set_digest:hash(53),original_root_ids:[1,2,3,4].map(id)},
  tasks,projection:{owner_id:owner,qualified:false,revision:hash(54),records:[{task_id:id(21),state:'unresolved',row_digest:hash(1021)}]},
  dependencies:{owner_verified:true,catalog_qualified:true,scope_complete:true,foreign_references:0,unknown_dependencies:0,reference_set_digest:hash(55),
   records:[{...log,task_ids:[id(21)]},{...resource,task_ids:[id(22)]},{...link,task_ids:[id(21)]}]}};
 const selected=[1,3,5,10,11,12,13,14,15,16,null];
 const manifest={protocol:FOLDER_PLAN_PROTOCOL,environment:'synthetic-disposable',owner_id:owner,pins:copy(pins),
  reviewed_revision:hash(54),reviewed_witness_digest:hash(52),reviewed_evidence:{...copy(evidence),captured_at:at(-90000)},
  original_root_ids:[1,2,3,4].map(id),decisions:FOLDER_PURPOSES.map((purpose,i)=>({
   purpose,mode:selected[i]===null?'keep-unavailable':'select-exact',folder_id:selected[i]===null?null:id(selected[i]),
   expected_row_digest:selected[i]===null?null:hash(1000+selected[i]),review_id:id(10000+i),review_ref:'synthetic planning review',
   reviewed_at:at(-60000),review_state:'reviewed-for-planning',
  }))};
 return {manifest,evidence};
}
const assess=f=>assessFolderSelection(f.manifest,f.evidence,{now});
const codes=result=>result.blockers.map(b=>b.code);
const route=(result,purpose)=>result.routeAssessments.find(r=>r.purpose===purpose);
const routing=(result,code,purpose)=>result.routingBlockers.some(b=>b.code===code&&(purpose===undefined||b.purpose===purpose));
const taskEnvelope=(f,n)=>f.evidence.tasks.find(t=>JSON.parse(t.before_image).id===id(n));
function editTask(f,n,patch){const envelope=taskEnvelope(f,n);envelope.before_image=encode({...JSON.parse(envelope.before_image),...patch})}
function reviewed(f){f.manifest.reviewed_evidence={...copy(f.evidence),captured_at:at(-90000)};return f}
function addTask(f,envelope){
 f.evidence.tasks.push(envelope);f.evidence.inventory.task_ids.push(JSON.parse(envelope.before_image).id);f.evidence.inventory.task_count++;
}
function protect(f,n,state='held'){
 f.evidence.projection.records=f.evidence.projection.records.filter(r=>r.task_id!==id(n));
 f.evidence.projection.records.push({task_id:id(n),state,row_digest:taskEnvelope(f,n).row_digest});
}
function safeFlags(result){
 for(const key of Object.keys(FOLDER_AUTHORITY))assert.equal(result[key],false,key);
 assert.equal(result.evidenceProvenance,'externally-unverified');assert.equal(result.databaseCaptureVerified,false);
 for(const key of ['operation','operations','sql','commands','apply'])assert.equal(Object.hasOwn(result,key),false,key);
}

test('pending template stays blocked with unknown counts and no fabricated owner, roots or decisions',()=>{
 const input=createPendingFolderSelection(),before=copy(input),result=assessFolderSelection(input.manifest,input.currentEvidence,{now});
 assert.deepEqual(input,before);assert.equal(result.ready,false);assert.equal(result.evidenceReady,false);assert.equal(result.reviewComplete,false);
 assert.equal(input.manifest.owner_id,null);assert.equal(input.manifest.original_root_ids,null);assert.deepEqual(input.manifest.decisions,[]);
 assert.equal(result.counts.tasks,null);assert.deepEqual(result.originalRoots,[]);assert.deepEqual(result.routeAssessments,[]);
 for(const code of ['OWNER_REQUIRED','FINGERPRINTS_MISSING','REVIEW_EVIDENCE_MISSING','CURRENT_EVIDENCE_MISSING','REVIEW_PENDING'])assert.ok(codes(result).includes(code));
 safeFlags(result);assert.ok(Object.isFrozen(result));assert.ok(Object.isFrozen(result.blockers));
});

test('complete synthetic review preserves all four roots and protected descendants but does not qualify routing',()=>{
 const f=fixture(),before=copy(f),result=assess(f);assert.equal(result.ready,true,JSON.stringify(result.blockers));
 assert.equal(result.evidenceReady,true);assert.equal(result.reviewComplete,true);assert.equal(result.counts.originalRoots,4);
 assert.equal(result.counts.reviewedDecisions,11);assert.equal(result.counts.selectedDestinations,10);
 assert.deepEqual(result.originalRoots.map(row=>row.id),[1,2,3,4].map(id));
 assert.deepEqual(result.decisions.find(d=>d.purpose==='mirror-dx').protected_descendant_ids,[id(21)]);
 assert.ok(routing(result,'AUTOMATIC_ROUTES_UNAVAILABLE'));assert.ok(routing(result,'PRESERVED_HISTORY_NOT_RECONCILIATION'));
 assert.equal(route(result,'mirror-dx').outcome,'reject-ambiguous');
 assert.ok(routing(result,'CURRENT_ROUTE_USES_INFERENCE','capture-shopping'));
 assert.equal(result.checkedComparisonImport.choosesFolders,false);assert.equal(result.nativeExplicitParentCreation.oneTaskOnly,true);
 assert.deepEqual(f,before);safeFlags(result);
 assert.throws(()=>{result.decisions[0].descendant_ids.push(id(999))},TypeError);
});

test('mirror matching uses project tag OR case-sensitive prefix before eligibility',()=>{
 const f=fixture();editTask(f,2,{title:'DX Engineer synthetic title-only',tags:[]});reviewed(f);
 let result=assess(f),dx=route(result,'mirror-dx');
 assert.deepEqual(dx.match_ids,[id(1),id(2)]);assert.deepEqual(dx.reuse_eligible_ids,[id(1)]);
 assert.equal(dx.outcome,'reject-ambiguous');assert.ok(routing(result,'ROUTE_AMBIGUOUS','mirror-dx'));
 editTask(f,2,{title:'dx engineer synthetic lower-case',tags:[]});reviewed(f);result=assess(f);dx=route(result,'mirror-dx');
 assert.deepEqual(dx.match_ids,[id(1)]);assert.equal(dx.outcome,'reuse-existing');assert.equal(dx.matchesSelected,true);
 assert.equal(dx.exactIdArgumentSupported,false);assert.ok(routing(result,'CURRENT_ROUTE_USES_INFERENCE','mirror-dx'));
 editTask(f,2,{title:'Synthetic different title',tags:['dx']});reviewed(f);
 assert.equal(route(assess(f),'mirror-dx').outcome,'reject-ambiguous');
});

test('zero matches expose auto-creation and never replace the exact proposed selection',()=>{
 const f=fixture();for(const n of [1,2])editTask(f,n,{title:'Synthetic retained root '+n,tags:[]});reviewed(f);
 const result=assess(f),dx=route(result,'mirror-dx');
 assert.equal(result.ready,true);assert.deepEqual(dx.match_ids,[]);assert.equal(dx.selected_id,id(1));
 assert.equal(dx.matchesSelected,false);assert.equal(dx.outcome,'would-create');
 assert.ok(routing(result,'ROUTE_WOULD_CREATE','mirror-dx'));assert.ok(routing(result,'ROUTE_SELECTION_MISMATCH','mirror-dx'));safeFlags(result);
});

test('cross-category root matches are explicit and a shared selected root requires separate review',()=>{
 const f=fixture();editTask(f,1,{tags:['dx','lang']});reviewed(f);
 let result=assess(f);assert.ok(route(result,'mirror-lang').match_ids.includes(id(1)));assert.ok(route(result,'mirror-dx').match_ids.includes(id(1)));
 f.manifest.decisions[1].folder_id=id(1);f.manifest.decisions[1].expected_row_digest=hash(1001);result=assess(f);
 assert.equal(result.ready,false);assert.ok(codes(result).includes('DESTINATION_OVERLAP'));
});

test('capture root ambiguity counts invalid matches and blocks every category without choosing by age',()=>{
 const f=fixture();addTask(f,task(30,'Captured',[]));reviewed(f);
 const result=assess(f),root=route(result,'capture-root');
 assert.deepEqual(root.match_ids,[id(5),id(30)].sort());assert.deepEqual(root.reuse_eligible_ids,[id(5)]);
 assert.equal(root.outcome,'reject-ambiguous');assert.equal(route(result,'capture-shopping').outcome,'blocked-by-root');
 assert.deepEqual(route(result,'capture-shopping').match_ids,[]);assert.ok(routing(result,'ROUTE_BLOCKED_BY_ROOT','capture-shopping'));
});

test('capture category title, required tag subset, null elements and Other remain separate checks',()=>{
 const f=fixture();editTask(f,10,{tags:['shop','extra']});reviewed(f);
 let result=assess(f);assert.equal(route(result,'capture-shopping').outcome,'reuse-existing');assert.equal(route(result,'capture-other').outcome,'reuse-existing');
 editTask(f,10,{tags:['extra']});reviewed(f);result=assess(f);assert.equal(route(result,'capture-shopping').outcome,'reject-ineligible');
 editTask(f,10,{tags:['shop',null]});reviewed(f);result=assess(f);
 assert.deepEqual(route(result,'capture-shopping').reuse_eligible_ids,[id(10)]);assert.deepEqual(route(result,'capture-shopping').returned_shape_compatible_ids,[]);
 assert.equal(route(result,'capture-shopping').outcome,'reject-ineligible');assert.ok(codes(result).includes('DESTINATION_UNAVAILABLE'));
 editTask(f,10,{tags:null});reviewed(f);assert.deepEqual(route(assess(f),'capture-shopping').reuse_eligible_ids,[]);
});

test('missing named capture roots and categories expose creation without manufacturing their future IDs',()=>{
 const f=fixture();editTask(f,5,{title:'Synthetic exact capture destination'});reviewed(f);
 let result=assess(f);assert.equal(route(result,'capture-root').outcome,'would-create');
 assert.equal(route(result,'capture-shopping').outcome,'would-create-under-new-root');
 assert.equal(route(result,'capture-root').selected_id,id(5));assert.ok(routing(result,'ROUTE_SELECTION_MISMATCH','capture-root'));
 editTask(f,5,{title:'Captured'});editTask(f,10,{title:'Synthetic exact shopping destination'});reviewed(f);result=assess(f);
 assert.equal(route(result,'capture-shopping').outcome,'would-create');assert.equal(route(result,'capture-shopping').selected_id,id(10));
});

test('duplicate capture categories refuse even when exactly one has the required tags',()=>{
 const f=fixture();addTask(f,task(30,'Shopping',[],id(5)));reviewed(f);
 const result=assess(f),shopping=route(result,'capture-shopping');
 assert.deepEqual(shopping.match_ids,[id(10),id(30)]);assert.deepEqual(shopping.reuse_eligible_ids,[id(10)]);
 assert.equal(shopping.outcome,'reject-ambiguous');assert.equal(shopping.matchesSelected,false);
});

test('legacy comparison inference remains unavailable while checked import is identified as exact',()=>{
 const f=fixture();addTask(f,task(30,'Captured',['inbox']));addTask(f,task(31,'Shopping',[],id(30)));reviewed(f);
 let result=assess(f),legacy=route(result,'legacy-comparison');
 assert.equal(legacy.outcome,'legacy-order-dependent');assert.deepEqual(legacy.match_ids,[id(5),id(30)].sort());
 assert.deepEqual(legacy.shopping_matches.map(r=>r.match_ids).flat().sort(),[id(10),id(31)]);
 assert.equal(legacy.selected_id,null);assert.equal(legacy.taskIdentityResolution,'exact-task-or-title-inference');
 assert.ok(routing(result,'LEGACY_COMPARISON_UNAVAILABLE','legacy-comparison'));assert.equal(result.checkedComparisonImport.choosesFolders,false);
 const decision=f.manifest.decisions.at(-1);Object.assign(decision,{mode:'select-exact',folder_id:id(30),expected_row_digest:hash(1030)});
 result=assess(f);assert.equal(result.ready,false);assert.ok(codes(result).includes('LEGACY_COMPARISON_SELECTION_UNSUPPORTED'));
});

test('complete current graph rejects gaps, task parents, cycles, foreign rows and duplicate identities',()=>{
 const cases=[
  f=>editTask(f,22,{parent_id:id(999)}),
  f=>editTask(f,22,{parent_id:id(21)}),
  f=>{editTask(f,1,{parent_id:id(2)});editTask(f,2,{parent_id:id(1)})},
  f=>editTask(f,22,{user_id:foreign}),
  f=>{f.evidence.tasks.push(copy(f.evidence.tasks[0]));f.evidence.inventory.task_count++;f.evidence.inventory.task_ids.push(id(1))},
 ];
 for(const change of cases){const f=fixture();change(f);reviewed(f);const result=assess(f);assert.equal(result.ready,false);assert.equal(result.evidenceReady,false);safeFlags(result)}
});

test('original root loss, replacement and reparenting cannot be reduced to a selected subset',()=>{
 for(const mode of ['missing','replacement','reparented']){
  const f=fixture();
  if(mode==='missing'){f.evidence.tasks=f.evidence.tasks.filter(t=>JSON.parse(t.before_image).id!==id(2));f.evidence.inventory.task_ids=f.evidence.inventory.task_ids.filter(x=>x!==id(2));f.evidence.inventory.task_count--}
  if(mode==='replacement'){addTask(f,task(30,'Synthetic replacement',['dx']));f.evidence.inventory.original_root_ids[1]=id(30)}
  if(mode==='reparented')editTask(f,2,{parent_id:id(1)});
  const result=assess(f);assert.equal(result.ready,false);assert.ok(codes(result).includes('ORIGINAL_ROOTS_INVALID'),mode);
 }
});

test('every full task field and exact root/descendant version is retained across review and current capture',()=>{
 const changes=[
  {title:'Synthetic changed title'},{tags:['dx','extra']},{position:500},{done:true},
  {updated_at:at(-10000)},{created_at:at(-2000000)},{parent_id:id(2)},
 ];
 for(const patch of changes){const f=fixture();editTask(f,22,patch);const result=assess(f);assert.equal(result.ready,false);assert.ok(codes(result).includes('EVIDENCE_DRIFT'))}
 const f=fixture();f.evidence.inventory.task_set_digest=hash(999);assert.ok(codes(assess(f)).includes('EVIDENCE_DRIFT'));
});

test('protection blocks selected groups and ancestors while preserved protected children remain readable evidence',()=>{
 let f=fixture();protect(f,1);reviewed(f);let result=assess(f);
 assert.ok(codes(result).includes('DESTINATION_PROTECTED'));assert.equal(result.reviewComplete,false);
 f=fixture();protect(f,5);reviewed(f);result=assess(f);assert.ok(codes(result).includes('DESTINATION_PROTECTED'));
 f=fixture();f.evidence.projection.records=[];reviewed(f);assert.ok(codes(assess(f)).includes('PROJECTION_INVALID'));
 f=fixture();f.evidence.projection.records[0].row_digest=hash(999);reviewed(f);assert.ok(codes(assess(f)).includes('PROJECTION_INVALID'));
 f=fixture();f.evidence.projection.qualified=true;reviewed(f);assert.ok(codes(assess(f)).includes('PROJECTION_INVALID'));
});

test('a proposed capture category must bind the exact selected capture parent and cannot select a task',()=>{
 const f=fixture();editTask(f,10,{parent_id:id(2)});reviewed(f);let result=assess(f);
 assert.ok(codes(result).includes('DESTINATION_RELATION_INVALID'));
 editTask(f,10,{parent_id:id(5),kind:'task'});reviewed(f);result=assess(f);assert.ok(codes(result).includes('DESTINATION_UNAVAILABLE'));
});

test('dependency coverage refuses foreign, unknown, omitted and mismatched task references without exposing values',()=>{
 const cases=[
  f=>{f.evidence.dependencies.foreign_references=1},
  f=>{f.evidence.dependencies.unknown_dependencies=1},
  f=>{f.evidence.dependencies.scope_complete=false},
  f=>{f.evidence.dependencies.records[0].task_ids=[]},
  f=>{const r=f.evidence.dependencies.records[0];r.before_image=encode({...JSON.parse(r.before_image),user_id:foreign})},
  f=>{f.evidence.dependencies.records[0].table='public.synthetic_unknown_table'},
  f=>{const r=f.evidence.dependencies.records[2];r.before_image=r.before_image.replace('"b_addr":{"id":','"b_addr":{"unknown":')},
 ];
 for(const change of cases){
  const f=fixture();change(f);reviewed(f);const result=assess(f);assert.equal(result.ready,false);assert.equal(result.evidenceReady,false);
  const messages=JSON.stringify(result.blockers);assert.ok(!messages.includes(owner));assert.ok(!messages.includes(foreign));assert.ok(!messages.includes('Synthetic retained history'));
 }
});

test('raw PostgreSQL dependency numbers beyond 2^53 remain distinct and full history drift blocks',()=>{
 const f=fixture();assert.ok(f.evidence.dependencies.records[2].before_image.includes('9007199254740993'));
 assert.equal(assess(f).ready,true);
 f.evidence.dependencies.records[2].before_image=f.evidence.dependencies.records[2].before_image.replace('9007199254740993','9007199254740992');
 let result=assess(f);assert.equal(result.ready,false);assert.ok(codes(result).includes('EVIDENCE_DRIFT'));
 const other=fixture();other.evidence.dependencies.records[0].before_image=other.evidence.dependencies.records[0].before_image.replace('Synthetic retained history','Synthetic changed history');
 result=assess(other);assert.ok(codes(result).includes('EVIDENCE_DRIFT'));
});

test('full row envelopes cannot omit catalog fields, duplicate raw JSON keys or introduce unknown columns',()=>{
 for(const change of [
  row=>{row.columns=row.columns.filter(x=>x!=='updated_at');const value=JSON.parse(row.before_image);delete value.updated_at;row.before_image=encode(value)},
  row=>{row.before_image=row.before_image.replace('{"id":','{"id":"'+id(999)+'","id":')},
  row=>{row.columns.push('unreviewed');row.before_image=row.before_image.slice(0,-1)+',"unreviewed":true}'},
 ]){
  const f=fixture();change(f.evidence.tasks[0]);reviewed(f);const result=assess(f);assert.equal(result.ready,false);assert.equal(result.evidenceReady,false);
 }
});

test('legitimate nullable legacy task and log values are retained without invented defaults',()=>{
 const f=fixture();editTask(f,22,{tags:null,position:null,expanded:null,done:null,created_at:null,updated_at:null});reviewed(f);
 const before=copy(f),result=assess(f);assert.equal(result.ready,true,JSON.stringify(result.blockers));assert.deepEqual(f,before);
 editTask(f,1,{updated_at:null});reviewed(f);assert.ok(codes(assess(f)).includes('DESTINATION_UNAVAILABLE'));
});

test('freshness, exact source pins and separate reviewed/current capture binding fail closed',()=>{
 for(const change of [
  f=>{f.evidence.captured_at=at(-FOLDER_MAX_AGE_MS-1)},
  f=>{f.manifest.reviewed_evidence.captured_at=at(1)},
  f=>{f.evidence.captured_at=at(-100000)},
  f=>{f.manifest.reviewed_revision=hash(800)},
  f=>{f.manifest.reviewed_witness_digest=hash(801)},
  f=>{f.evidence.pins.catalog_digest=hash(802)},
  f=>{f.manifest.pins.commonplace_commit='f'.repeat(40)},
  f=>{f.manifest.decisions[0].reviewed_at=at(-100000)},
  f=>{f.manifest.decisions[0].reviewed_at=at(-10000)},
 ]){
  const f=fixture();change(f);assert.equal(assess(f).ready,false);
 }
 const f=fixture();for(const options of [{now:null},{now:NaN},{now,maxAgeMs:null},{now,maxAgeMs:FOLDER_MAX_AGE_MS+1},{now,maxAgeMs:0}])
  assert.equal(assessFolderSelection(f.manifest,f.evidence,options).ready,false);
});

test('impossible calendar or normalized midnight timestamps refuse while PostgreSQL fractions and offsets survive',()=>{
 for(const invalid of ['2026-02-30T10:01:00Z','2026-11-31T10:01:00Z','2026-12-03T24:00:00Z']){
  let f=fixture();f.evidence.captured_at=invalid;assert.ok(codes(assess(f)).includes('EVIDENCE_CLOCK_INVALID'));
  f=fixture();f.manifest.decisions[0].reviewed_at=invalid;assert.ok(codes(assess(f)).includes('EVIDENCE_CLOCK_INVALID'));
  f=fixture();editTask(f,22,{updated_at:invalid});reviewed(f);assert.ok(codes(assess(f)).includes('ROW_IMAGE_INVALID'));
 }
 const f=fixture();f.evidence.captured_at='2026-12-04T19:01:30.123456+09:00';
 f.manifest.decisions[0].reviewed_at='2026-12-04T19:01:00.000001+09:00';
 assert.equal(assess(f).ready,true);
});

test('comparison items resolve the exact retained comparison task and chosen item association',()=>{
 const f=fixture(),comparison=image('public.roadmap_comparisons',{
  id:id(300),user_id:owner,task_id:id(22),title:'Synthetic comparison',need:null,weights:{},source:null,notes:null,chosen_item:id(301),created_at:at(-600000),updated_at:at(-600000),
 },hash(2300)),item=image('public.roadmap_comparison_items',{
  id:id(301),user_id:owner,comparison_id:id(300),name:'Synthetic item',brand:null,model:null,image_url:null,url:null,shop:null,price:null,currency:'JPY',
  quality:null,life_years:null,warranty_months:null,size:null,rating:null,review_count:null,pros:[],cons:[],extra:{},notes:null,position:0,created_at:at(-600000),
 },hash(2301));
 f.evidence.dependencies.records.push({...comparison,task_ids:[id(22)]},{...item,task_ids:[id(22)]});reviewed(f);
 assert.equal(assess(f).ready,true);
 f.evidence.dependencies.records.at(-1).task_ids=[id(21)];reviewed(f);
 assert.ok(codes(assess(f)).includes('DEPENDENCY_REFERENCE_INVALID'));
 f.evidence.dependencies.records.at(-1).task_ids=[id(22)];f.evidence.dependencies.records=f.evidence.dependencies.records.filter(row=>row.table!=='public.roadmap_comparisons');reviewed(f);
 assert.ok(codes(assess(f)).includes('DEPENDENCY_REFERENCE_INVALID'));
});

test('active hold references retain their exact full beforeimage and release history cannot be malformed',()=>{
 const f=fixture();protect(f,21);
 const before=JSON.parse(taskEnvelope(f,21).before_image),hold=image('ga_private.rm_recovery_hold_decisions',{
  decision_id:id(400),owner_id:owner,task_id:id(21),row_digest:hash(1021),before_image:before,
  review_ref:'synthetic preserve-only review',held_at:at(-120000),release_id:null,release_ref:null,released_at:null,
 },hash(2400));
 f.evidence.dependencies.records.push({...hold,task_ids:[id(21)]});reviewed(f);assert.equal(assess(f).ready,true);
 let row=f.evidence.dependencies.records.at(-1),value=JSON.parse(row.before_image);value.before_image.title='Synthetic inconsistent historical title';
 row.before_image=encode(value);reviewed(f);assert.ok(codes(assess(f)).includes('DEPENDENCY_REFERENCE_INVALID'));
 value.before_image=before;value.release_id='not-a-release-identity';value.release_ref='synthetic invalid release';value.released_at=at(-100000);
 row.before_image=encode(value);reviewed(f);assert.ok(codes(assess(f)).includes('DEPENDENCY_REFERENCE_INVALID'));
});

test('incomplete, duplicate, changed and stale decisions cannot close the review',()=>{
 for(const change of [
  f=>{f.manifest.decisions.pop()},
  f=>{f.manifest.decisions[1].purpose=f.manifest.decisions[0].purpose},
  f=>{f.manifest.decisions[1].review_id=f.manifest.decisions[0].review_id},
  f=>{f.manifest.decisions[0].review_state='pending'},
  f=>{f.manifest.decisions[0].expected_row_digest=hash(9000)},
  f=>{f.manifest.decisions[0].folder_id=id(9999)},
  f=>{f.manifest.decisions[0].activationAllowed=true},
  f=>{f.manifest.authorized=true},
 ]){
  const f=fixture();change(f);const result=assess(f);assert.equal(result.ready,false);safeFlags(result);
 }
});

test('explicit keep-unavailable decisions can complete only the offline handoff',()=>{
 const f=fixture();
 for(const d of f.manifest.decisions)Object.assign(d,{mode:'keep-unavailable',folder_id:null,expected_row_digest:null});
 const result=assess(f);assert.equal(result.ready,true);assert.equal(result.counts.selectedDestinations,0);
 assert.ok(result.routeAssessments.every(row=>row.selected_id===null));assert.ok(result.routingBlockers.length>0);safeFlags(result);
});

test('falsy evidence, exotic objects, getters, cycles and sparse arrays are refused without executing getters',()=>{
 for(const bad of [false,0,'',[],{}]){
  let f=fixture();f.evidence=bad;assert.equal(assess(f).ready,false);
  f=fixture();f.manifest.reviewed_evidence=bad;assert.equal(assess(f).ready,false);
 }
 let reads=0;const f=fixture();Object.defineProperty(f.manifest,'owner_id',{enumerable:true,get(){reads++;throw Error('private')}});
 let result=assess(f);assert.equal(reads,0);assert.equal(result.ready,false);assert.ok(codes(result).includes('INPUT_INVALID'));
 for(const bad of [new Date(),Object.assign(Object.create({x:1}),{x:2}),[,,],{[Symbol('private')]:true}]){
  const input=fixture();input.manifest.decisions=bad;assert.equal(assess(input).ready,false);
 }
 const cycle=fixture();cycle.manifest.reviewed_evidence=cycle.manifest;result=assess(cycle);assert.equal(result.ready,false);
 const deep=fixture();let node={};deep.manifest.decisions=node;for(let i=0;i<66;i++)node=node.child={};
 assert.ok(codes(assess(deep)).includes('INPUT_LIMIT_EXCEEDED'));
});
