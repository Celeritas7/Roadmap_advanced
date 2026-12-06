// RM-A5C exact-source managed-authority comparison. Never a hosted installer.
import assert from 'node:assert/strict';
import {inverseSql} from './managed-inverse.mjs';
import {qualifyFinalFixture} from './final-transaction-fixture.mjs';
import {eventWitness,eventGuard,fixtureGuardedForward,fixtureSnapshotTests} from './production-candidate.mjs';
import {preservationDigest,preservationGuard,guardedForward,simulatedEvents} from './observed-authority.mjs';
import {prepareIntegrated,dependencyTables,aclWitnessSql,fkShapeSql,seedDependencies,protectedDependenciesSql,ordinaryDeleteWitnessSql} from './integrated-rollback.mjs';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash,randomBytes} from 'node:crypto';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
const fixturePin='996aacf70e165325fd3414a4262d8c409837ed72';
const companionPin='d11e95ea77c42dfb2ef7e83ae17d1e4f3e387e8a';
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const sha=s=>createHash('sha256').update(s).digest('hex');
const exact=(s,a,b)=>{assert.equal(s.split(a).length,2,'Fixture anchor changed');return s.replace(a,()=>b);};
const transfers=['ga_private.rm_min_actor()','ga_private.rm_min_validate(uuid,bigint)','public.ga_roadmap_receive_task_event(bigint)','public.ga_roadmap_ack_task_event(bigint)','public.ga_roadmap_stream_next()'];
const lit=s=>"'"+String(s).replaceAll("'","''")+"'";
const json=v=>lit(JSON.stringify(v))+'::jsonb';
const custody=`do $custody$ begin
 if (select count(*) from pg_auth_members where roleid='rm_min_writer'::regrole or member='rm_min_writer'::regrole)<>1
 or not exists(select from pg_auth_members where roleid='rm_min_writer'::regrole and member='postgres'::regrole
 and grantor='rm_fixture_admin'::regrole and admin_option and not set_option and not inherit_option)
 or pg_has_role('postgres','rm_min_writer','SET') or pg_has_role('postgres','rm_min_writer','USAGE')
 then raise exception 'RM_MANAGED_CREATOR_CUSTODY_MISMATCH';end if;
end $custody$;`;
export function render(source){
 assert.equal(blob(source),fixturePin);
 const actor=source.match(/create function ga_private\.rm_min_actor\(\) returns uuid\n[\s\S]*?end \$actor\$;/g);
 assert.equal(actor?.length,1);
 const bridge=exact(exact(actor[0],'ga_private.rm_min_actor()','ga_private.rm_min_request_actor()'),"language plpgsql set search_path=''","language plpgsql security definer set search_path=''");
 let s=exact(source,actor[0],'');
 const direct=`grant usage on schema public,auth to rm_min_writer;
grant execute on function auth.uid() to rm_min_writer;
grant select(id,email_confirmed_at,is_anonymous) on auth.users to rm_min_writer;`;
 s=exact(s,direct,'-- RM_MANAGED_AUTH_BRIDGE_ANCHOR');
 assert.equal(s.split('auth.uid()').length-1,8);
 s=s.replaceAll('auth.uid()','ga_private.rm_min_actor()');
 s=exact(s,'-- RM_MANAGED_AUTH_BRIDGE_ANCHOR',`grant usage on schema public to rm_min_writer;
${bridge}
revoke all on function ga_private.rm_min_request_actor() from public,anon,authenticated,service_role;
grant execute on function ga_private.rm_min_request_actor() to rm_min_writer;
create function ga_private.rm_min_actor() returns uuid
language plpgsql security invoker set search_path='' as $actor$
begin return ga_private.rm_min_request_actor();end $actor$;
revoke all on function ga_private.rm_min_actor() from public,anon,authenticated,service_role;`);
 // A non-superuser cannot change the new owner's ACL after the transfer.
 // Finalize callable ACLs as the original owner first; ownership change
 // rewrites the owner/grantor rather than broadening the grants.
 const acl=s.match(/revoke all on function ga_private\.rm_min_actor\(\),ga_private\.rm_min_validate\(uuid,bigint\),\n[\s\S]*?grant execute on function public\.ga_roadmap_receive_task_event\(bigint\),public\.ga_roadmap_ack_task_event\(bigint\),public\.ga_roadmap_stream_next\(\) to authenticated;/g);
 assert.equal(acl?.length,1);
 s=exact(s,acl[0],'');
 s=exact(s,'grant create on schema public,ga_private to rm_min_writer;',acl[0]+'\ngrant create on schema public,ga_private to rm_min_writer;');
 s=exact(s,'grant create on schema public,ga_private to rm_min_writer;',custody+'\ngrant rm_min_writer to postgres with set true, inherit false granted by postgres;\ngrant create on schema public,ga_private to rm_min_writer;');
 s=exact(s,'revoke create on schema public,ga_private from rm_min_writer;','revoke create on schema public,ga_private from rm_min_writer;\nrevoke rm_min_writer from postgres granted by postgres;\n'+custody);
 assert.equal(s.split('auth.uid()').length-1,1);
 assert.ok(s.includes('RM_MIN_DISPOSABLE_ONLY'));
 for(const sig of transfers)assert.ok(s.includes('alter function '+sig+' owner to rm_min_writer;'));
 return s;
}
const a='a5c00000-0000-4000-8000-000000000001',b='a5c00000-0000-4000-8000-000000000002',unconfirmed='a5c00000-0000-4000-8000-000000000003',anonymous='a5c00000-0000-4000-8000-000000000004',unknown='a5c00000-0000-4000-8000-000000000005';
const id=n=>'a5c10000-0000-4000-8000-'+String(n).padStart(12,'0');
const claims=(who,anon=false)=>'set request.jwt.claims='+lit(JSON.stringify({sub:who,role:'authenticated',is_anonymous:anon}))+';\n';
const addr={board_id:'synthetic-managed',item_key:'app:synthetic',sub_id:'1'};
const adminRole='rm_fixture_admin';
async function run(){
 const args=process.argv.slice(2),observed=args.length===2&&args[1]==='--observed-profile';
 assert.deepEqual(args,observed?['--disposable-only','--observed-profile']:['--disposable-only']);
 const root=resolve(process.env.RM_A5C_COMMONPLACE_ROOT??'missing');
 assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),companionPin);
 const pins={'roadmap-session-fixture.sql':'82dded76c2d4120bb80190c1a67d1c03e7593c21','roadmap-hub-fixture.sql':'de3704a42eeae4d680a2efec23fa970fb216dff4','roadmap-hub-protocol-fixture.sql':'c0d55ba8c96932965da52db8589af00529b003a4','rm-a3b-audio-fixture.sql':'7fa4477d9740ada271306e00ca8086f794da436d'};
 const legacy=[];for(const [file,pin] of Object.entries(pins)){const s=await readFile(join(root,'platform/tests',file),'utf8');assert.equal(blob(s),pin,file);legacy.push(s);}
 const source=await readFile(new URL('../minimum-enabled/enabled-fixture.sql',import.meta.url),'utf8'),candidate=render(source);
 const integrated=await prepareIntegrated({commonplaceRoot:root,akatsukiRoot:resolve(process.env.RM_A5C_AKATSUKI_ROOT??'missing')});
 let integratedForward=integrated.forward(candidate);
 assert.throws(()=>render(source+'\n'));
 const db='rm-managed-'+randomBytes(8).toString('hex'),password=randomBytes(24).toString('hex');
 const docker=(args,input)=>execFileSync('docker',args,{input,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:180000,maxBuffer:8*1024*1024}).trim();
 const sql=(role,s)=>docker(['exec','-i',db,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U',role,'-d','rm_min_fixture'],s);
 const op=s=>sql('postgres',s),admin=s=>sql(adminRole,s);
 const check=(name,s,role='postgres')=>{assert.equal(sql(role,s),'t',name);console.log('PASS '+name);};
 const denied=(name,role,s,pattern)=>{assert.throws(()=>sql(role,s),e=>pattern.test(String(e.stderr??e.message)),name);console.log('PASS '+name);};
 const marker="set rm_min.fixture='synthetic-only';\n";
 let created=false;
 try{
  docker(['run','-d','--name',db,'--network','none','-e','POSTGRES_USER='+adminRole,'-e','POSTGRES_PASSWORD='+password,'-e','POSTGRES_DB=rm_min_fixture','postgres:17.6']);created=true;
  let ready=false;for(let n=0;n<120;n++){try{ready=docker(['exec',db,'pg_isready','-h','127.0.0.1','-U',adminRole,'-d','rm_min_fixture']).includes('accepting connections')&&admin('select current_database();')==='rm_min_fixture';if(ready)break;}catch{}await delay(250);}assert.ok(ready);
  check('exact PostgreSQL version',"select current_setting('server_version_num')::int=170006;",adminRole);
  admin(`create role postgres login nosuperuser createrole ${observed?'createdb inherit bypassrls replication':'nocreatedb noinherit nobypassrls noreplication'};
create role rm_fixture_auth nologin nosuperuser nocreaterole nocreatedb noinherit nobypassrls;
create role anon login nosuperuser nocreaterole nocreatedb noinherit nobypassrls;
create role authenticated login nosuperuser nocreaterole nocreatedb noinherit nobypassrls;
create role service_role login nosuperuser nocreaterole nocreatedb noinherit bypassrls;
create role authenticator login nosuperuser nocreaterole nocreatedb noinherit nobypassrls;
create role cp_excel_owner nologin nosuperuser nocreaterole nocreatedb noinherit nobypassrls;
grant anon,authenticated,service_role to authenticator with inherit false,set true;
alter database rm_min_fixture owner to postgres;
revoke create on schema public from public;
grant usage on schema public to anon,authenticated,service_role;
create schema auth authorization rm_fixture_auth;
set role rm_fixture_auth;
revoke all on schema auth from public;
create table auth.users(id uuid primary key,email_confirmed_at timestamptz,is_anonymous boolean not null default false,private_fixture_value text not null default 'synthetic');
create function auth.uid() returns uuid language sql stable set search_path='' as $uid$
 select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid
$uid$;
revoke all on function auth.uid() from public;
grant usage on schema auth to postgres,anon,authenticated,service_role;
grant execute on function auth.uid() to postgres,anon,authenticated,service_role;
grant select(id,email_confirmed_at,is_anonymous) on auth.users to postgres with grant option;
insert into auth.users(id,email_confirmed_at,is_anonymous) values (${lit(a)},now(),false),(${lit(b)},now(),false),(${lit(unconfirmed)},null,false),(${lit(anonymous)},now(),true);
reset role;`);
  check('managed operator authority',`select current_user='postgres' and session_user='postgres'
   and (select rolcreaterole and not rolsuper and rolbypassrls=${observed} and rolinherit=${observed} and rolcreatedb=${observed} and rolreplication=${observed} and rolcanlogin from pg_roles where rolname=current_user)
   and has_database_privilege(current_user,current_database(),'CREATE') and has_schema_privilege(current_user,'public','CREATE')
   and has_schema_privilege(current_user,'auth','USAGE') and not has_schema_privilege(current_user,'auth','USAGE WITH GRANT OPTION')
   and has_function_privilege(current_user,'auth.uid()','EXECUTE') and not has_function_privilege(current_user,'auth.uid()','EXECUTE WITH GRANT OPTION')
   and has_column_privilege(current_user,'auth.users','id','SELECT WITH GRANT OPTION')
   and has_column_privilege(current_user,'auth.users','email_confirmed_at','SELECT WITH GRANT OPTION')
   and has_column_privilege(current_user,'auth.users','is_anonymous','SELECT WITH GRANT OPTION')
   and not has_column_privilege(current_user,'auth.users','private_fixture_value','SELECT');`);
  op(`alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
alter default privileges grant execute on functions to anon,authenticated,service_role;
create table public.roadmap_tasks(id uuid);create table public.roadmap_study_sessions(id uuid);`);
  if(observed)op(`alter default privileges in schema public grant all on sequences to anon,authenticated,service_role;`);
  for(const s of legacy)op(s);
  op(marker+integrated.setup);
  check('all six inbound task foreign keys use exact action shapes',fkShapeSql);
  check('30 direct privilege cells and sequence usage before assembly',aclWitnessSql(true));
  op(`insert into public.roadmap_tasks(id,user_id,title,kind,tags,parent_id) values
   (${lit(id(1))},${lit(a)},'synthetic root A','group',array['dx'],null),(${lit(id(2))},${lit(b)},'synthetic root B','group',array['dx'],null),(${lit(id(3))},${lit(a)},'synthetic retained task','task',array['wf'],${lit(id(1))});
insert into public.roadmap_study_sessions(id,user_id,task_id,day_key,source) values(${lit(id(4))},${lit(a)},${lit(id(3))},'2099-01-01','synthetic');
insert into public.akatsuki_links(id,user_id,a_app,a_addr,b_app,b_addr,kind,seq) values(${lit(id(5))},${lit(a)},'wf','{"board_id":"old","item_key":"app:old","sub_id":"1"}','rm',${json({id:id(3)})},'task.upsert',10);
insert into public.akatsuki_requests(seq,user_id,from_app,to_app,kind,src_addr,payload,idempotency_key) values(10,${lit(a)},'wf','rm','task.upsert','{"board_id":"old","item_key":"app:old","sub_id":"1"}','{"title":"historical"}','old:10');`);
  op(seedDependencies(a,id));
  if(observed){
   op(`create function public.rm_fixture_excel_entry() returns integer language sql security invoker set search_path='' as $$select 1$$;
revoke all on function public.rm_fixture_excel_entry() from public,anon,authenticated,service_role;
grant execute on function public.rm_fixture_excel_entry() to anon;`);
   admin(simulatedEvents);
   check('observed operator attributes and default creator self-grant setting',"select current_setting('createrole_self_grant')='';");
  }
  const rows=(table,where='true')=>"(select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb) from public."+table+" t where "+where+")";
  const data=()=>op('select jsonb_build_array('+['roadmap_tasks','roadmap_study_sessions','akatsuki_links','akatsuki_requests','akatsuki_cursors','akatsuki_state','akatsuki_audio',...dependencyTables].map(t=>rows(t)).join(',')+');');
  const retained=()=>op('select jsonb_build_array('+[rows('roadmap_tasks','id in ('+[1,2,3].map(n=>lit(id(n))).join(',')+')'),rows('roadmap_study_sessions','id='+lit(id(4))),rows('akatsuki_links','id='+lit(id(5))),rows('akatsuki_requests','seq=10')].join(',')+');');
  const catalog=()=>op(`select jsonb_build_object('schema',to_regnamespace('ga_private') is null,'writer',not exists(select from pg_roles where rolname='rm_min_writer'),
   'roles',(select jsonb_agg(to_jsonb(m) order by roleid,member,grantor) from pg_auth_members m),
   'routines',(select jsonb_agg(jsonb_build_array(p.oid,pg_get_functiondef(p.oid),p.proacl,p.proowner) order by p.oid) from pg_proc p where pronamespace='public'::regnamespace and prokind='f'),
   'policies',(select jsonb_agg(to_jsonb(p) order by tablename,policyname) from pg_policies p where schemaname='public'),
   'triggers',(select jsonb_agg(jsonb_build_array(t.oid,pg_get_triggerdef(t.oid),t.tgenabled) order by t.oid) from pg_trigger t join pg_class r on r.oid=t.tgrelid where r.relnamespace='public'::regnamespace),
   'relations',(select jsonb_agg(jsonb_build_array(oid,relname,relowner,relacl,relrowsecurity) order by oid) from pg_class where relnamespace='public'::regnamespace),
   'constraints',(select jsonb_agg(jsonb_build_array(k.oid,pg_get_constraintdef(k.oid),k.convalidated) order by k.oid) from pg_constraint k where k.connamespace='public'::regnamespace),
   'defaults',(select coalesce(jsonb_agg(to_jsonb(d) order by d.oid),'[]'::jsonb) from pg_default_acl d),
   'columns',(select jsonb_agg(jsonb_build_array(c.oid,a.attnum,a.attacl,a.atttypid,a.attnotnull,pg_get_expr(d.adbin,d.adrelid)) order by c.oid,a.attnum) from pg_class c join pg_attribute a on a.attrelid=c.oid left join pg_attrdef d on d.adrelid=c.oid and d.adnum=a.attnum where c.relnamespace='public'::regnamespace and a.attnum>0 and not a.attisdropped),
   'seq',(select jsonb_build_array(last_value,is_called) from public.akatsuki_seq));`);
  const before=data(),meta=catalog(),history=retained();
  op(marker+exact(candidate,'\ncommit;','\nrollback;'));assert.equal(catalog(),meta);assert.equal(data(),before);console.log('PASS additive transaction rollback before admission');
  denied('injected transaction failure','postgres',marker+exact(candidate,'\ncommit;','\nselect 1/0;\ncommit;'),/division by zero/);assert.equal(catalog(),meta);assert.equal(data(),before);
  op(marker+candidate);assert.equal(data(),before);
  // The first install commits. Rehearse the explicit inverse under the same
  // nonsuperuser operator, compare the old metadata and rows, then reinstall
  // the same candidate for the existing receiver qualification.
  op(marker+inverseSql);
  assert.equal(catalog(),meta,'Pre-admission postcommit inverse catalog mismatch');
  assert.equal(data(),before,'Pre-admission postcommit inverse row mismatch');
  console.log('PASS explicit pre-admission postcommit additive inverse');
  // The integrated witness compares semantic ACL ordering as well as the
  // original byte-exact definitions and constraint metadata.
  const canonicalCatalog=()=>{const m=JSON.parse(catalog());for(const row of m.relations)if(Array.isArray(row[3]))row[3].sort();return JSON.stringify(m);};
  const integratedMeta=canonicalCatalog(),originalDefinitions=JSON.parse(op(integrated.captureDefinitionsSql));
  let unchangedDigest,finalExecutable,eventRows;
  if(observed){
   unchangedDigest=op(preservationDigest+';');
   integratedForward=guardedForward(integratedForward,unchangedDigest);
   eventRows=JSON.parse(op("set search_path='';select "+eventWitness+';'));
   assert.equal(eventRows.length,2);
   fixtureSnapshotTests(op,denied,marker);
   const wrongEvents=structuredClone(eventRows);wrongEvents[0].body_sha256='0'.repeat(64);
   denied('candidate event fingerprint drift refuses transaction','postgres',marker+"begin;set local search_path='';\n"+eventGuard(wrongEvents)+'rollback;',/RM_FINAL_EVENT_DRIFT/);
   integratedForward=fixtureGuardedForward(integratedForward,eventRows,adminRole);
   // Establish the clean control before injecting either side effect; never
   // accept a generic guard error in place of the expected negative case.
   op(marker+exact(integratedForward,'\ncommit;','\nrollback;'));
   assert.equal(canonicalCatalog(),integratedMeta);assert.equal(data(),before);
   assert.equal(op(preservationDigest+';'),unchangedDigest);
   console.log('PASS observed-profile clean postcondition control');
   for(const [mode,code] of [['new_acl','RM_PROFILE_NEW_ROUTINE_ACL'],['old_acl','RM_PROFILE_UNRELATED_METADATA_DRIFT: routines'],['schema_acl','RM_PROFILE_UNRELATED_METADATA_DRIFT: schemas public']]){
    denied('event hook unexpected '+mode+' atomically refused','postgres',marker+"set rm_fixture.ddl_mode='"+mode+"';\n"+integratedForward,new RegExp(code));
    assert.equal(canonicalCatalog(),integratedMeta);assert.equal(data(),before);
    assert.equal(op(preservationDigest+';'),unchangedDigest);
   }
  }
  op(marker+exact(integratedForward,'\ncommit;','\nrollback;'));
  assert.equal(canonicalCatalog(),integratedMeta);assert.equal(data(),before);console.log('PASS integrated transaction rollback');
  denied('integrated injected transaction failure','postgres',marker+exact(integratedForward,'\ncommit;','\nselect 1/0;\ncommit;'),/division by zero/);
  assert.equal(canonicalCatalog(),integratedMeta);assert.equal(data(),before);
  op(marker+integratedForward);assert.equal(data(),before);
  check('30 direct privileges removed in combined transaction',aclWitnessSql(false));
  const installedDefinitions=JSON.parse(op(integrated.captureDefinitionsSql));
  for(const [sig,def] of originalDefinitions)assert.notEqual(installedDefinitions.find(x=>x[0]===sig)[1],def,'legacy body not replaced');
  let integratedInverse=integrated.inverse(inverseSql,originalDefinitions,installedDefinitions);
  if(observed)integratedInverse=exact(integratedInverse,'\ncommit;','\n'+preservationGuard(unchangedDigest)+'\ncommit;');
  op(marker+integratedInverse);
  assert.equal(canonicalCatalog(),integratedMeta,'Integrated inverse catalog mismatch');assert.equal(data(),before,'Integrated inverse row mismatch');
  assert.deepEqual(JSON.parse(op(integrated.captureDefinitionsSql)),originalDefinitions);
  check('30 direct privileges restored by combined inverse',aclWitnessSql(true));
  console.log('PASS complete fixture pre-admission postcommit inverse');
  if(observed)finalExecutable=qualifyFinalFixture({op,denied,marker,originalDefinitions,installedDefinitions,eventRows,catalog:canonicalCatalog,data,expectedCatalog:integratedMeta,expectedData:before});
  op(marker+(finalExecutable?.f??integratedForward));assert.equal(data(),before);
  assert.deepEqual(JSON.parse(op(integrated.captureDefinitionsSql)),installedDefinitions);
  check('30 direct privileges recontained',aclWitnessSql(false));
  assert.equal(sql('authenticated',claims(a)+"select seq from public.akatsuki_consume('rm',1);"),'11');
  assert.equal(sql('authenticated',claims(a)+"select seq from public.akatsuki_replies('rm',null,0,1);"),'13');
  denied('cross-owner legacy start','authenticated',claims(a)+`select public.roadmap_start_session(${lit(id(2))},'2099-01-03','synthetic');`,/RM_NATIVE_SESSION_TASK_REQUIRED/);
  assert.equal(data(),before);
  check('five exact ownership transfers',`select count(*)=5 from pg_proc where oid in (${transfers.map(s=>lit(s)+'::regprocedure').join(',')}) and proowner='rm_min_writer'::regrole;`);
  check('private bridge owner and execute scope',`select (select proowner='postgres'::regrole and prosecdef from pg_proc where oid='ga_private.rm_min_request_actor()'::regprocedure)
   and has_function_privilege('rm_min_writer','ga_private.rm_min_request_actor()','EXECUTE')
   and not exists(select from pg_roles where rolname in ('anon','authenticated','service_role','authenticator') and has_function_privilege(rolname,'ga_private.rm_min_request_actor()','EXECUTE'));`);
  check('exact checked RPC execution scope',`select (select count(*)=3 from pg_proc where oid in (${transfers.slice(2).map(s=>lit(s)+'::regprocedure').join(',')}) and has_function_privilege('authenticated',oid,'EXECUTE') and not has_function_privilege('anon',oid,'EXECUTE') and not has_function_privilege('service_role',oid,'EXECUTE'));`);
  check('only automatic administrator custody remains',`select (select count(*)=1 from pg_auth_members where roleid='rm_min_writer'::regrole or member='rm_min_writer'::regrole)
   and exists(select from pg_auth_members where roleid='rm_min_writer'::regrole and member='postgres'::regrole and grantor='rm_fixture_admin'::regrole and admin_option and not set_option and not inherit_option)
   and not pg_has_role('postgres','rm_min_writer','SET') and not pg_has_role('postgres','rm_min_writer','USAGE')
   and not exists(select from pg_roles where rolname in ('anon','authenticated','service_role','authenticator') and (pg_has_role(rolname,'postgres','MEMBER') or pg_has_role(rolname,'rm_min_writer','MEMBER')));`);
  check('writer has no broad privileges',`select (select not rolcanlogin and not rolsuper and not rolbypassrls and not rolcreaterole and not rolcreatedb and not rolreplication and not rolinherit from pg_roles where rolname='rm_min_writer')
   and not has_schema_privilege('rm_min_writer','auth','USAGE') and not has_function_privilege('rm_min_writer','auth.uid()','EXECUTE')
   and not has_any_column_privilege('rm_min_writer','auth.users','SELECT') and not has_schema_privilege('rm_min_writer','public','CREATE')
   and not has_schema_privilege('rm_min_writer','ga_private','CREATE') and not has_database_privilege('rm_min_writer',current_database(),'CREATE');`);
  if(observed){
   denied('Excel owner cannot execute native patch',adminRole,"set session authorization cp_excel_owner;select public.ga_roadmap_native_patch('[]');",/permission denied for function/);
   check('Excel owner has no focused privileges',`select not exists(select from pg_class c where c.oid in ('public.roadmap_tasks'::regclass,'public.roadmap_study_sessions'::regclass,'public.akatsuki_requests'::regclass,'public.akatsuki_links'::regclass,'public.akatsuki_cursors'::regclass,'public.weekly_focus_entries'::regclass) and (has_table_privilege('cp_excel_owner',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') or has_any_column_privilege('cp_excel_owner',c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) and not has_sequence_privilege('cp_excel_owner','public.akatsuki_seq','USAGE,SELECT,UPDATE');`);
   denied('BYPASSRLS operator cannot delete protected child','postgres',`delete from public.roadmap_tasks where id=${lit(id(401))};`,/RM_MIN_CHECKED_WRITER_REQUIRED/);
   assert.equal(data(),before);
  }
  for(const r of ['postgres','anon','authenticated','service_role','authenticator'])denied(r+' cannot currently SET writer',r,'set role rm_min_writer;',/permission denied to set role/);
  denied('browser cannot call bridge','authenticated',claims(a)+'select ga_private.rm_min_request_actor();',/permission denied/);
  denied('writer cannot read Auth',adminRole,'set session authorization rm_min_writer;select id from auth.users;',/permission denied/);
  denied('writer cannot call Auth directly',adminRole,'set session authorization rm_min_writer;select auth.uid();',/permission denied/);
  check('empty private state at installation',`select not exists(select from ga_private.rm_min_roots) and not exists(select from ga_private.rm_min_sources)
   and not exists(select from ga_private.rm_min_permits) and not exists(select from ga_private.rm_min_pairs) and not exists(select from ga_private.rm_min_receipts);`);
  // Only synthetic fresh sources are admitted to exercise the actual receiver.
  for(const [who,root,sourceId,seq] of [[a,id(1),id(21),201],[b,id(2),id(22),202]]){
   op(`insert into ga_private.rm_min_roots(owner_id,root_id,before_image) select user_id,id,to_jsonb(t) from public.roadmap_tasks t where id=${lit(root)};
insert into ga_private.rm_min_sources(id,owner_id,address,root_id,first_seq,creation_review,enabled) values(${lit(sourceId)},${lit(who)},${json(addr)},${lit(root)},${seq},'synthetic independently reviewed',true);
insert into public.akatsuki_requests(seq,user_id,from_app,to_app,kind,src_addr,payload,idempotency_key) values(${seq},${lit(who)},'wf','rm','task.upsert',${json(addr)},'{"title":"synthetic managed task"}','synthetic-managed:'||${seq});
insert into ga_private.rm_min_permits(owner_id,seq,source_id,before_image,review_ref) select user_id,seq,${lit(sourceId)},to_jsonb(e),'synthetic exact event' from public.akatsuki_requests e where seq=${seq};`);
  }
  const call=(who,fn,arg='')=>JSON.parse(sql('authenticated',claims(who)+'select public.'+fn+'('+arg+');'));
  const targets=[];
  for(const [who,seq] of [[a,201],[b,202]]){
   assert.equal(call(who,'ga_roadmap_stream_next').owner_id,who);
   const first=call(who,'ga_roadmap_receive_task_event',seq),retry=call(who,'ga_roadmap_receive_task_event',seq);
   assert.equal(first.replayed,false);assert.equal(retry.replayed,true);assert.equal(first.task_id,retry.task_id);
   assert.equal(call(who,'ga_roadmap_ack_task_event',seq).status,'delivered');assert.equal(call(who,'ga_roadmap_ack_task_event',seq).replayed,true);targets.push(first.task_id);
  }
  assert.notEqual(targets[0],targets[1]);
  check('one checked mirror per owner',`select (select count(*)=2 and count(distinct task_id)=2 from ga_private.rm_min_pairs)
   and (select count(*)=2 from ga_private.rm_min_receipts where ack_result is not null)
   and (select count(*)=2 from public.akatsuki_links where seq in (201,202))
   and (select count(*)=2 from public.roadmap_tasks where id in (${targets.map(lit).join(',')}));`);
  denied('cross-account receive','authenticated',claims(b)+'select public.ga_roadmap_receive_task_event(201);',/RM_MIN_EXACT_REVIEW_REQUIRED/);
  for(const [name,claim] of [['missing',"set request.jwt.claims='{}';"],['unknown',claims(unknown)],['unconfirmed',claims(unconfirmed)],['stored anonymous',claims(anonymous)],['anonymous claim',claims(a,true)]])
   denied(name+' actor denied','authenticated',claim+'select public.ga_roadmap_stream_next();',/RM_MIN_ACTOR_DENIED/);
  denied('anon RPC denied','anon','select public.ga_roadmap_stream_next();',/permission denied/);
  denied('legacy duplicate held','authenticated',claims(a)+`insert into public.roadmap_tasks(id,title,kind,tags) values(${lit(id(30))},'synthetic duplicate','task',array['wf']);`,/RM_MIN_CHECKED_WRITER_REQUIRED/);
  denied('root cascade held','authenticated',claims(a)+`delete from public.roadmap_tasks where id=${lit(id(1))};`,/RM_MIN_CHECKED_WRITER_REQUIRED/);
  const allBeforeDelete=data(),protectedDependencies=op(protectedDependenciesSql(id));
  denied('historical link-only protected child delete held','authenticated',claims(a)+`delete from public.roadmap_tasks where id=${lit(id(401))};`,/RM_MIN_CHECKED_WRITER_REQUIRED/);
  assert.equal(data(),allBeforeDelete,'Blocked direct deletion changed dependencies');
  denied('ordinary ancestor cascade to protected child held','authenticated',claims(a)+`delete from public.roadmap_tasks where id=${lit(id(400))};`,/RM_MIN_CHECKED_WRITER_REQUIRED/);
  assert.equal(data(),allBeforeDelete,'Blocked cascade changed dependencies');
  sql('authenticated',claims(a)+`delete from public.roadmap_tasks where id=${lit(id(402))};`);
  check('ordinary cascade retains intended SET NULL and CASCADE behavior',ordinaryDeleteWitnessSql(id));
  assert.equal(op(protectedDependenciesSql(id)),protectedDependencies,'Ordinary deletion affected protected dependencies');
  sql('authenticated',claims(a)+`insert into public.roadmap_tasks(id,title,kind,tags) values(${lit(id(31))},'ordinary synthetic task','task','{}');
update public.roadmap_tasks set title='ordinary synthetic changed' where id=${lit(id(31))};
select public.roadmap_start_session(${lit(id(31))},'2099-01-03','synthetic');
select public.roadmap_complete_session(${lit(id(31))},'synthetic','2099-01-03',3,'{}','manual');
delete from public.roadmap_tasks where id=${lit(id(31))};`);
  assert.equal(retained(),history);console.log('PASS ordinary task operations and retained history');
  const postPilotData=data(),postPilotCatalog=catalog();
  denied('inverse refuses genuine synthetic admissions','postgres',marker+inverseSql,/RM_MANAGED_INVERSE_NONEMPTY/);
  denied('integrated inverse refuses genuine synthetic admissions','postgres',marker+integratedInverse,/RM_MANAGED_INVERSE_NONEMPTY/);
  if(finalExecutable)denied('full rendered inverse refuses genuine synthetic admissions','postgres',marker+finalExecutable.i,/RM_FINAL_PRIVATE_STATE_NONEMPTY|RM_MANAGED_INVERSE_NONEMPTY/);
  assert.equal(data(),postPilotData);assert.equal(catalog(),postPilotCatalog);
  console.log(JSON.stringify({status:'PASS_DISPOSABLE_MANAGED_AUTHORITY_ONLY',candidateSha256:sha(candidate),observedOperatorProfileModel:observed,syntheticDdlSideEffectTests:observed,exactHostedEventTriggersQualified:false,fiveOwnershipTransfers:true,automaticAdminMembershipRetained:true,temporarySetAndInheritRemoved:true,preAdmissionRollback:true,preAdmissionPostcommitInverse:true,integratedTransactionRollback:true,integratedPreAdmissionPostcommitInverse:true,sixInboundForeignKeysTested:true,fourLegacyReplacements:true,scopedPrivilegeCells:30,nonemptyInverseRefused:true,syntheticOnly:true,installedWriterClosureVerified:false,hostedAuthVerified:false,productionQualified:false,installationAuthorized:false},null,2));
 }finally{if(created)docker(['rm','-f',db]);}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)await run();
