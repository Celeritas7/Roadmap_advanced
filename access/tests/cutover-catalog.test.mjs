import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,realpath} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {CATALOG_MARKER,CATALOG_LIMITS,parseCatalogOutput,assessCatalogReview} from '../readiness/catalog-review.mjs';
import {CATALOG_AUTHORITY,NATIVE_SOURCE_PINS,NATIVE_ROUTE_CONTRACTS,NATIVE_GAPS,NATIVE_INSTALLATION_ORDER} from '../readiness/native-gaps.mjs';

const supplied=process.env.RM_A5B_COMMONPLACE_ROOT;
if(process.env.RM_A5B_SERVER_REQUIRED==='1')assert.ok(supplied,'RM_A5B_COMMONPLACE_ROOT is required for the actual catalog review gate');
const exec=promisify(execFile),sha=value=>createHash('sha256').update(value).digest('hex');
const id=n=>'a5b00000-0000-4000-8000-'+String(n).padStart(12,'0');
const quote=value=>'"'+String(value).replaceAll('"','""')+'"';
const sqlText=await readFile(new URL('../readiness/catalog-preflight.sql',import.meta.url),'utf8');

test('A5B absent or malformed metadata cannot become installed authority',()=>{
 for(const input of [null,undefined,{},false,{sourcePins:NATIVE_SOURCE_PINS,fixture:true,installed:true}]){
  const result=assessCatalogReview(input);assert.equal(result.validReport,false);
  assert.deepEqual(result.authority,CATALOG_AUTHORITY);assert.equal(result.installedClosureVerified,false);
  assert.ok(result.blockers.includes('INSTALLED_WRITER_CLOSURE_NOT_VERIFIED'));
 }
 for(const value of ['',CATALOG_MARKER+'{}',CATALOG_MARKER+'{}\n'+CATALOG_MARKER+'{}','private-account-value'])
  assert.throws(()=>parseCatalogOutput(value),e=>e.code==='A5B_CATALOG_OUTPUT_INVALID'&&!e.message.includes('private-account-value'));
 assert.deepEqual(NATIVE_GAPS.map(g=>g.id),['ordinary-completion','resources','log-deletion','settings','explicit-capture']);
 for(const gap of NATIVE_GAPS){assert.equal(gap.status,'missing-reviewed-contract');assert.ok(gap.requirements.length>=9);}
 const seen=new Set();for(const row of NATIVE_INSTALLATION_ORDER){
  assert.deepEqual(Object.keys(row).sort(),['dependsOn','files','id','label']);
  assert.ok(row.dependsOn.every(key=>seen.has(key)));seen.add(row.id);
 }
});

test('A5B metadata-only preflight qualifies the exact native fixture and exposes real legacy gaps',
 {skip:!supplied,timeout:120000},async t=>{
 const root=await realpath(resolve(supplied));
 assert.equal((await exec('git',['rev-parse','HEAD'],{cwd:root})).stdout.trim(),NATIVE_SOURCE_PINS.commonplace);
 await exec('git',['diff','--quiet',NATIVE_SOURCE_PINS.commonplace,'--','platform'],{cwd:root});
 const platform=join(root,'platform');
 for(const expected of NATIVE_ROUTE_CONTRACTS){
  assert.equal(expected.sourceSha256.length,64,'Source hash must be exact');
  assert.equal(sha(await readFile(join(root,expected.source))),expected.sourceSha256);
 }
 const {createAcceptanceDatabase,users}=await import(pathToFileURL(join(platform,'tests/acceptance-fixture.mjs')).href);
 const {legacyFixture}=await import(pathToFileURL(join(platform,'tests/shared-access-fixture.mjs')).href);
 const db=await createAcceptanceDatabase();
 const reset=()=>db.exec('rollback;reset role;reset all;set search_path=public;set timezone=\'UTC\';');
 const admin=async(sql,args=[])=>{await reset();return args.length?db.query(sql,args):(await db.exec(sql)).at(-1)??{rows:[]};};
 let captures=0,legacyProbes=0,checkedRefusals=0;
 try{
  await db.exec(legacyFixture);
  for(const name of ['roadmap-session-fixture.sql','roadmap-records-fixture.sql'])await db.exec(await readFile(join(platform,'tests',name),'utf8'));
  for(const name of ['01_access_foundation.sql','03_roadmap_session_owner.sql','08_roadmap_daily_actions.sql',
   '09_roadmap_record_ownership.sql','10_roadmap_comparison_edits.sql','11_roadmap_comparison_imports.sql',
   '12_roadmap_daily_reset.sql','13_roadmap_task_edits.sql','14_roadmap_log_entries.sql',
   '15_roadmap_task_creation.sql','16_roadmap_structure.sql'])await db.exec(await readFile(join(platform,'operations/general-apps',name),'utf8'));
  await admin('insert into roadmap_tasks(id,user_id,title,kind,tags) values($1,$2,\'Synthetic native target\',\'task\',\'{}\')',[id(1),users.a]);
  await admin('insert into roadmap_task_resources(id,user_id,task_id,label,url) values($1,$2,$3,\'Synthetic retained resource\',\'https://example.invalid/a5b\')',[id(2),users.a,id(1)]);
  await admin('insert into roadmap_daily_logs(id,user_id,task_id,log_date,created_at,notes) values($1,$2,null,null,null,\'Retained synthetic log\')',[id(3),users.a]);
  await admin('insert into roadmap_user_settings(user_id,role_overrides,custom_rules,preferences,updated_at) values($1,null,null,null,null)',[users.a]);
  await admin('create sequence public.roadmap_a5b_catalog_sequence');
  const snapshot=async()=>{
   await reset();const tables=(await db.query("select n.nspname schema,c.relname name from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind='r' and (n.nspname='ga_private' or n.nspname='auth' or (n.nspname='public' and c.relname like 'roadmap_%')) order by n.nspname,c.relname")).rows;
   const result={};for(const table of tables)result[table.schema+'.'+table.name]=(await db.query('select coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text),\'[]\') data from '+quote(table.schema)+'.'+quote(table.name)+' r')).rows[0].data;
   return result;
  };
  const capture=async()=>{
   await reset();captures++;const values=await db.exec(sqlText);
   const output=values.flatMap(v=>v.rows).map(row=>Object.values(row).join('|')).join('\n');
   return parseCatalogOutput(output);
  };
  let baseline;
  await t.test('read-only capture fingerprints real metadata and no user-defined routine executes',async()=>{
   await admin("create table public.a5b_catalog_canary(id int primary key,hits int not null); insert into public.a5b_catalog_canary values(1,0)");
   await admin("create function public.ga_roadmap_catalog_canary() returns void language plpgsql security definer as $$begin update public.a5b_catalog_canary set hits=hits+1;raise exception 'must never execute during metadata capture';end$$");
   const before=await snapshot();baseline=await capture();assert.deepEqual(await snapshot(),before);
   assert.equal((await admin('select hits from public.a5b_catalog_canary')).rows[0].hits,0);
   assert.equal(baseline.readOnly,true);assert.equal(baseline.isolation,'repeatable read');assert.equal(baseline.complete,true);
   const data=JSON.parse(baseline.catalogText);assert.ok(data.routines.some(r=>r.name==='ga_roadmap_catalog_canary'));
   assert.equal(baseline.catalogText.includes('must never execute'),false,'Routine bodies must not be exported');
   assert.equal(baseline.catalogText.includes('Retained synthetic log'),false,'Application rows must not be exported');
   assert.equal(baseline.catalogText.includes(users.a),false,'Auth identities must not be exported');
   await admin('drop function public.ga_roadmap_catalog_canary();drop table public.a5b_catalog_canary');
   baseline=await capture();const review=assessCatalogReview(baseline);
   assert.equal(review.validReport,true);assert.equal(review.metadataComplete,true);assert.equal(review.fresh,true);
   assert.equal(review.observedNativeContracts.length,10);
   for(const route of review.observedNativeContracts){
    assert.equal(route.present,true,route.id);assert.equal(route.signatureCompatible,true,route.id);
    assert.equal(route.metadataCompatible,true,route.id);assert.equal(route.originalDefinitionMatches,true,route.id);
    assert.equal(route.browserAuthorityCompatible,true,route.id);
   }
   assert.ok(review.blockers.includes('PROTECTION_CATALOG_INCOMPLETE'));
   assert.ok(review.blockers.includes('LEGACY_DIRECT_WRITERS_EXPOSED'));
   assert.equal(review.blockers.includes('NATIVE_OWNER_POLICY_REVIEW_REQUIRED'),false);
   assert.deepEqual(review.authority,CATALOG_AUTHORITY);
   for(const table of ['roadmap_tasks','roadmap_task_resources','roadmap_daily_logs','roadmap_user_settings'])
    assert.ok(review.legacyWriterExposure.some(r=>r.role==='authenticated'&&r.relation===table&&r.privileges.includes('delete')));
  });
  await t.test('psql framing, exact digest and complete counts reject malformed or relabelled evidence',()=>{
   const framed='BEGIN\nSET\nSET\nSET\nSET\n'+CATALOG_MARKER+JSON.stringify(baseline)+'\nROLLBACK\n';
   assert.deepEqual(parseCatalogOutput(framed),baseline);
   assert.deepEqual(parseCatalogOutput(CATALOG_MARKER+JSON.stringify(baseline)),baseline);
   for(const output of [framed+'\n'+CATALOG_MARKER+JSON.stringify(baseline),framed.replace(CATALOG_MARKER,''),framed.replace('catalogDigest','private-account-value'),
    'ERROR: private-account-value\n'+framed,framed.replace('ROLLBACK','ROLLBACK FAILED'),framed+'unexpected private-account-value\n',
    framed.replace('SET\n',''),framed.replace('BEGIN\n',''),framed.replace('\nROLLBACK\n','\n')])
    assert.throws(()=>parseCatalogOutput(output),e=>e.code==='A5B_CATALOG_OUTPUT_INVALID'&&!e.message.includes('private-account-value'));
   for(const change of [r=>{r.catalogText+=' ';},r=>{r.sourcePins=NATIVE_SOURCE_PINS;},r=>{r.authority.installedClosureVerified=true;},r=>{r.counts.routines--;},r=>{r.fixture={installed:true};}]){
    const changed=structuredClone(baseline);change(changed);assert.equal(assessCatalogReview(changed).validReport,false);
   }
   const duplicateOuter=JSON.stringify(baseline).replace('{','{"schemaVersion":1,');
   assert.throws(()=>parseCatalogOutput(CATALOG_MARKER+duplicateOuter),{code:'A5B_CATALOG_OUTPUT_INVALID'});
   const duplicateInner=structuredClone(baseline);
   duplicateInner.catalogText=duplicateInner.catalogText.replace('{','{"roles":[],');duplicateInner.catalogDigest=sha(duplicateInner.catalogText);
   assert.equal(assessCatalogReview(duplicateInner).validReport,false);
   const escapedDuplicate=structuredClone(baseline);
   escapedDuplicate.catalogText=escapedDuplicate.catalogText.replace('{','{"ro\\u006ces":[],');escapedDuplicate.catalogDigest=sha(escapedDuplicate.catalogText);
   assert.equal(assessCatalogReview(escapedDuplicate).validReport,false);
   for(const collection of ['table_privileges','column_privileges','routine_privileges','schema_privileges','sequence_privileges']){
    for(const mode of ['missing','substituted']){
     const changed=structuredClone(baseline),data=JSON.parse(changed.catalogText);
     assert.ok(data[collection].length>=3,'Actual role/object matrix must contain all three roles');
     if(mode==='missing'){data[collection].shift();changed.counts[collection]--;}
     else data[collection][0].role=data[collection][0].role==='anon'?'authenticated':'anon';
     changed.catalogText=JSON.stringify(data);changed.catalogDigest=sha(changed.catalogText);
     assert.equal(assessCatalogReview(changed).validReport,false,collection+' '+mode);
    }
   }
   for(const capturedAt of ['2026-02-30T12:00:00Z','2026-12-04T24:00:00Z','2026-00-01T00:00:00Z'])
    assert.equal(assessCatalogReview({...baseline,capturedAt}).validReport,false);
   assert.throws(()=>parseCatalogOutput(CATALOG_MARKER+'['.repeat(18)+'0'+']'.repeat(18)),{code:'A5B_CATALOG_OUTPUT_INVALID'});
   const stale=assessCatalogReview(baseline,{now:Date.parse(baseline.capturedAt)+300001});
   assert.equal(stale.fresh,false);assert.ok(stale.blockers.includes('CATALOG_FRESHNESS_REVIEW_REQUIRED'));
   assert.equal(stale.installedClosureVerified,false);
   const changed=structuredClone(baseline),rows=JSON.parse(changed.catalogText);
   rows.routines=null;changed.counts.routines=CATALOG_LIMITS.routines+1;changed.complete=false;
   changed.catalogText=JSON.stringify(rows);changed.catalogDigest=sha(changed.catalogText);
   const bounded=assessCatalogReview(changed);assert.equal(bounded.validReport,true);assert.equal(bounded.metadataComplete,false);
   assert.ok(bounded.blockers.includes('CATALOG_CAPTURE_INCOMPLETE'));
  });
  await t.test('custom role/function setting values are fingerprinted without exporting a secret sentinel',async()=>{
   const sentinel='synthetic-private-setting-never-export-a5b';
   await admin("alter role authenticated set app.synthetic_secret='"+sentinel+"';alter function public.ga_roadmap_edit_tasks(jsonb,uuid) set app.synthetic_secret='"+sentinel+"'");
   const report=await capture(),data=JSON.parse(report.catalogText),review=assessCatalogReview(report);
   assert.equal(JSON.stringify(report).includes(sentinel),false);
   assert.equal(JSON.stringify(report).includes('app.synthetic_secret'),false);
   assert.equal(data.roles.find(r=>r.name==='authenticated').config_count,1);
   assert.match(data.roles.find(r=>r.name==='authenticated').config_sha256,/^[0-9a-f]{64}$/);
   assert.ok(data.routines.find(r=>r.name==='ga_roadmap_edit_tasks'&&r.types==='jsonb, uuid').config.includes('[unreviewed-setting]'));
   assert.ok(review.blockers.includes('NATIVE_ROUTE_DEFINITION_REVIEW_REQUIRED'));
   await admin('alter role authenticated reset app.synthetic_secret;alter function public.ga_roadmap_edit_tasks(jsonb,uuid) reset app.synthetic_secret');
   const privileged=(await admin("select rolbypassrls from pg_roles where rolname='service_role'")).rows[0].rolbypassrls;
   await admin('alter role service_role bypassrls');
   const custody=assessCatalogReview(await capture());assert.ok(custody.blockers.includes('PRIVILEGED_CUSTODY_REVIEW_REQUIRED'));
   assert.equal(custody.blockers.includes('BROWSER_ROLE_AUTHORITY_DRIFT'),false);
   if(!privileged)await admin('alter role service_role nobypassrls');
  });
  await t.test('overloads and changed routine defaults/configuration/body are visible and require review',async()=>{
   await admin('create function public.ga_roadmap_edit_tasks(text,uuid) returns jsonb language sql as $$select \'{}\'::jsonb$$');
   let review=assessCatalogReview(await capture());assert.ok(review.blockers.includes('NATIVE_ROUTE_OVERLOAD_REVIEW_REQUIRED'));
   assert.deepEqual(review.overloads,[{id:'ga_roadmap_edit_tasks',count:2}]);
   await admin('drop function public.ga_roadmap_edit_tasks(text,uuid)');
   const original=(await admin("select pg_get_functiondef('public.ga_roadmap_edit_tasks(jsonb,uuid)'::regprocedure) definition")).rows[0].definition;
   await admin('alter function public.ga_roadmap_edit_tasks(jsonb,uuid) cost 101');
   review=assessCatalogReview(await capture());
   let changed=review.observedNativeContracts.find(r=>r.id==='ga_roadmap_edit_tasks');
   assert.equal(changed.metadataCompatible,true,'COST drift is independently bound by the complete definition fingerprint');
   assert.equal(changed.originalDefinitionMatches,false);assert.ok(review.blockers.includes('NATIVE_ROUTE_DEFINITION_REVIEW_REQUIRED'));
   await admin(original);
   const support=(await admin("select proname from pg_proc where pronamespace='pg_catalog'::regnamespace and proname in('text_starts_with_support','varchar_support') and prorettype='internal'::regtype and proargtypes='2281'::oidvector order by proname limit 1")).rows[0];
   assert.ok(support,'A real built-in planner support routine must be available in PostgreSQL 17');
   await admin('alter function public.ga_roadmap_edit_tasks(jsonb,uuid) support pg_catalog.'+quote(support.proname));
   review=assessCatalogReview(await capture());changed=review.observedNativeContracts.find(r=>r.id==='ga_roadmap_edit_tasks');
   assert.equal(changed.metadataCompatible,false);assert.equal(changed.originalDefinitionMatches,false);
   assert.ok(review.blockers.includes('NATIVE_ROUTE_DEFINITION_REVIEW_REQUIRED'));
   await admin(original);
   await admin("create or replace function public.ga_roadmap_edit_tasks(p_tasks jsonb,p_request_id uuid) returns jsonb language plpgsql security definer set search_path=public as $$begin return '{}'::jsonb;end$$");
   review=assessCatalogReview(await capture());assert.ok(review.blockers.includes('NATIVE_ROUTE_DEFINITION_REVIEW_REQUIRED'));
   assert.equal(review.observedNativeContracts.find(r=>r.id==='ga_roadmap_edit_tasks').originalDefinitionMatches,false);
   await admin(original);
   const missing=(await admin("select pg_get_functiondef('public.ga_roadmap_preview_import(uuid)'::regprocedure) definition")).rows[0].definition;
   await admin('drop function public.ga_roadmap_preview_import(uuid)');
   assert.ok(assessCatalogReview(await capture()).blockers.includes('NATIVE_ROUTE_MISSING'));
   await admin(missing);await admin('revoke all on function public.ga_roadmap_preview_import(uuid) from public,anon,authenticated,service_role;grant execute on function public.ga_roadmap_preview_import(uuid) to authenticated');
  });
  await t.test('inherited column/function authority and schema/private grants cannot hide behind table ACLs',async()=>{
   await admin('create role a5b_extra_writer;grant update(done) on public.roadmap_tasks to a5b_extra_writer;grant execute on function public.ga_roadmap_edit_tasks(jsonb,uuid) to a5b_extra_writer;grant a5b_extra_writer to anon');
   let report=await capture(),review=assessCatalogReview(report),data=JSON.parse(report.catalogText);
   assert.ok(data.memberships.some(r=>r.member==='anon'&&r.role==='a5b_extra_writer'&&r.inherit_option));
   assert.ok(review.legacyWriterExposure.some(r=>r.kind==='column'&&r.role==='anon'&&r.relation==='roadmap_tasks'&&r.column==='done'));
   assert.ok(review.blockers.includes('NATIVE_ROUTE_AUTHORITY_DRIFT'));
   await admin('revoke a5b_extra_writer from anon;drop owned by a5b_extra_writer;drop role a5b_extra_writer');
   await admin('grant create on schema ga_private to authenticated;grant select on ga_private.roadmap_task_edit_receipts to authenticated');
   review=assessCatalogReview(await capture());assert.ok(review.blockers.includes('BROWSER_SCHEMA_DDL_EXPOSED'));assert.ok(review.blockers.includes('PRIVATE_BROWSER_EXPOSURE'));
   await admin('revoke create on schema ga_private from authenticated;revoke select on ga_private.roadmap_task_edit_receipts from authenticated');
  });
  await t.test('changed owner policies, disabled triggers and unexpected inbound dependencies remain explicit',async()=>{
   await admin('alter table public.roadmap_daily_logs disable row level security');
   assert.ok(assessCatalogReview(await capture()).blockers.includes('NATIVE_OWNER_POLICY_REVIEW_REQUIRED'));
   await admin('alter table public.roadmap_daily_logs enable row level security');
   const trigger=(await admin("select tgname from pg_trigger where tgrelid='public.roadmap_tasks'::regclass and not tgisinternal order by tgname limit 1")).rows[0].tgname;
   await admin('alter table public.roadmap_tasks disable trigger '+quote(trigger));
   assert.ok(assessCatalogReview(await capture()).blockers.includes('DISABLED_OR_REPLICA_ONLY_TRIGGER_REVIEW_REQUIRED'));
   await admin('alter table public.roadmap_tasks enable trigger '+quote(trigger));
   await admin('create table public.a5b_unreviewed_dependency(id uuid primary key,task_id uuid references public.roadmap_tasks(id))');
   const review=assessCatalogReview(await capture());assert.ok(review.blockers.includes('UNREVIEWED_NATIVE_DEPENDENCY'));
   assert.ok(review.unreviewedDependencies.some(r=>r.relation==='a5b_unreviewed_dependency'));
   await admin('drop table public.a5b_unreviewed_dependency');
   await admin('create view public.a5b_unreviewed_writer as select id,user_id,title,done from public.roadmap_tasks;grant update(done) on public.a5b_unreviewed_writer to authenticated');
   const report=await capture(),viewReview=assessCatalogReview(report),data=JSON.parse(report.catalogText);
   assert.equal(data.relations.some(r=>r.name==='a5b_unreviewed_writer'),false,'The fixed relation scope must not silently widen');
   assert.ok(viewReview.unreviewedDependencies.some(r=>r.kind==='catalog-dependent-object'&&r.class==='pg_catalog.pg_rewrite'&&
    r.schema==='public'&&r.relation==='a5b_unreviewed_writer'));
   assert.ok(viewReview.blockers.includes('UNRESOLVED_CATALOG_DEPENDENT_OBJECT'));
   assert.equal(viewReview.installedClosureVerified,false);
   await admin('drop view public.a5b_unreviewed_writer');
  });
  await t.test('real ordinary legacy writes remain exposed under RPC pause, and every probe rolls back',async()=>{
   await admin('update ga_private.roadmap_control set paused=true where id');
   const before=await snapshot();
   const asOwner=async(work)=>{
    await reset();await db.exec('begin');
    await db.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",
     [users.a,JSON.stringify({sub:users.a,role:'authenticated',is_anonymous:false})]);
    await db.exec('set local role authenticated');
    try{return await work();}finally{await db.exec('rollback');await reset();}
   };
   const probes=[
    ['update public.roadmap_tasks set done=true where id=$1 returning id',[id(1)]],
    ["insert into public.roadmap_task_resources(id,user_id,task_id,label,url) values($1,$2,$3,'Synthetic new resource','https://example.invalid/probe') returning id",[id(4),users.a,id(1)]],
    ['delete from public.roadmap_task_resources where id=$1 returning id',[id(2)]],
    ['delete from public.roadmap_daily_logs where id=$1 returning id',[id(3)]],
    ["update public.roadmap_user_settings set role_overrides='{}'::jsonb where user_id=$1 returning user_id",[users.a]],
   ];
   for(const [query,args] of probes){assert.equal((await asOwner(()=>db.query(query,args))).rows.length,1);legacyProbes++;assert.deepEqual(await snapshot(),before);}
   await assert.rejects(()=>asOwner(()=>db.query('select public.ga_roadmap_edit_tasks($1::jsonb,$2::uuid)',
    [JSON.stringify([{id:id(1),expected_updated_at:new Date().toISOString(),patch:{title:'Must not save'}}]),id(5)])),
    e=>e.code==='42501'&&e.message==='task edit access denied');checkedRefusals++;
   assert.deepEqual(await snapshot(),before);
   await admin('update ga_private.roadmap_control set paused=false where id');
  });
  await t.test('an actual over-bound catalog returns incomplete metadata without pretending a truncated set is complete',async()=>{
   const count=(await admin('select count(*)::int count from pg_roles')).rows[0].count;
   const names=Array.from({length:257-count},(_,i)=>'a5b_bound_role_'+i);
   await admin(names.map(name=>'create role '+name).join(';'));
   const report=await capture();assert.equal(report.complete,false);assert.equal(report.counts.roles,257);
   assert.equal(JSON.parse(report.catalogText).roles,null);
   const review=assessCatalogReview(report);assert.equal(review.metadataComplete,false);assert.equal(review.installedClosureVerified,false);
   await admin(names.map(name=>'drop role '+name).join(';'));
  });
  t.diagnostic(JSON.stringify({phase:'RM-A5B',serverBaseline:NATIVE_SOURCE_PINS.commonplace,
   nativeRoutes:10,catalogCaptures:captures,rolledBackLegacyWriterProbes:legacyProbes,exactPausedCheckedRefusals:checkedRefusals,
   installedClosureVerified:false,productionQualified:false,hostedExecutionAllowed:false,admissionEnabled:false,
   transport:'PGlite PostgreSQL catalog and SQL role/claim fixture; no signed transport'}));
 }finally{await db.close();await exec('git',['diff','--quiet',NATIVE_SOURCE_PINS.commonplace,'--','platform'],{cwd:root});}
});
