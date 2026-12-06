// Targeted PostgreSQL 17.6 managed-role comparison, not a repeat of the
// complete private installation or backup rehearsal. Synthetic data only.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash,randomBytes} from 'node:crypto';
import {resolve,join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {render} from '../minimum-closure/managed-authority.mjs';
import {disposableSnapshotSql,disposableSnapshotInverse,signature} from './snapshot-contract.mjs';
import {parseMinimumSnapshot,selectMinimumTasks} from '../minimum-enabled/task-view.mjs';
assert.deepEqual(process.argv.slice(2),['--fixture']);
const root=resolve(process.env.RM_A5C_COMMONPLACE_ROOT??'missing');
assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),'d11e95ea77c42dfb2ef7e83ae17d1e4f3e387e8a');
const pins={'roadmap-session-fixture.sql':'82dded76c2d4120bb80190c1a67d1c03e7593c21',
 'roadmap-hub-fixture.sql':'de3704a42eeae4d680a2efec23fa970fb216dff4',
 'roadmap-hub-protocol-fixture.sql':'c0d55ba8c96932965da52db8589af00529b003a4',
 'rm-a3b-audio-fixture.sql':'7fa4477d9740ada271306e00ca8086f794da436d'};
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const legacy=[];
for(const [file,pin] of Object.entries(pins)){const s=await readFile(join(root,'platform/tests',file),'utf8');assert.equal(blob(s),pin,file);legacy.push(s)}
const a='a5c00000-0000-4000-8000-000000000001',b='a5c00000-0000-4000-8000-000000000002',
 unconfirmed='a5c00000-0000-4000-8000-000000000003',anonymous='a5c00000-0000-4000-8000-000000000004';
const id=n=>'a5c10000-0000-4000-8000-'+String(n).padStart(12,'0');
const lit=s=>"'"+String(s).replaceAll("'","''")+"'";
const json=v=>lit(JSON.stringify(v))+'::jsonb';
const claims=(who,anon=false)=>'set request.jwt.claims='+lit(JSON.stringify({sub:who,role:'authenticated',is_anonymous:anon}))+';\n';
const addr={board_id:'synthetic-reviewed',item_key:'app:synthetic',sub_id:'1'},title='Synthetic same title';
const db='rm-app-contract-'+randomBytes(8).toString('hex'),password=randomBytes(24).toString('hex');
const docker=(args,input)=>execFileSync('docker',args,{input,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:180000,maxBuffer:8*1024*1024}).trim();
const sql=(role,s)=>docker(['exec','-i',db,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U',role,'-d','rm_min_fixture'],s);
const op=s=>sql('postgres',s),admin=s=>sql('rm_fixture_admin',s);
const check=(name,work)=>{work();console.log('PASS '+name)};
const denied=(name,role,s,pattern)=>check(name,()=>assert.throws(()=>sql(role,s),e=>pattern.test(String(e.stderr??e.message))));
const marker="set rm_app_contract.fixture='synthetic-only';\n";
let created=false;
try{
 docker(['run','-d','--name',db,'--network','none','-e','POSTGRES_USER=rm_fixture_admin','-e','POSTGRES_PASSWORD='+password,'-e','POSTGRES_DB=rm_min_fixture','postgres:17.6']);created=true;
 let ready=false;for(let n=0;n<120;n++){
  try{ready=docker(['exec',db,'pg_isready','-h','127.0.0.1','-U','rm_fixture_admin','-d','rm_min_fixture']).includes('accepting connections')&&admin('select current_database();')==='rm_min_fixture';if(ready)break}catch{}
  await delay(250);
 }assert.ok(ready);
 assert.equal(admin("select current_setting('server_version_num')::int=170006;"),'t');
 // Same observed-profile operator/owner separation as the retained managed
 // fixture; no grant option on Auth schema or auth.uid().
 admin(`create role postgres login nosuperuser createrole createdb inherit bypassrls replication;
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
 op(`alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
alter default privileges grant execute on functions to anon,authenticated,service_role;
create table public.roadmap_tasks(id uuid);create table public.roadmap_study_sessions(id uuid);`);
 for(const s of legacy)op(s);
 op(`insert into public.roadmap_tasks(id,user_id,title,kind,tags,parent_id) values
 (${lit(id(1))},${lit(a)},'Root A','group',array['dx'],null),
 (${lit(id(2))},${lit(b)},'Root B','group',array['dx'],null),
 (${lit(id(3))},${lit(a)},${lit(title)},'task',array['wf','dx'],${lit(id(1))}),
 (${lit(id(4))},${lit(a)},${lit(title)},'task',array['dx'],${lit(id(1))}),
 (${lit(id(5))},${lit(b)},'Other owner task','task',array['dx'],${lit(id(2))});`);
 op("set rm_min.fixture='synthetic-only';\n"+render(await readFile(new URL('../minimum-enabled/enabled-fixture.sql',import.meta.url),'utf8')));
 const tables=['public.roadmap_tasks','public.akatsuki_links','public.akatsuki_requests','public.akatsuki_cursors',
  'ga_private.rm_min_roots','ga_private.rm_min_sources','ga_private.rm_min_permits','ga_private.rm_min_pairs','ga_private.rm_min_receipts'];
 const data=()=>op("select jsonb_build_array("+tables.map(t=>"(select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb) from "+t+" t)").join(',')+",(select jsonb_build_array(last_value,is_called) from public.akatsuki_seq));");
 const authority=()=>op(`select jsonb_build_object(
 'members',(select jsonb_agg(to_jsonb(m) order by roleid,member,grantor) from pg_auth_members m),
 'relations',(select jsonb_agg(jsonb_build_array(c.oid,c.relacl,c.relowner,c.relrowsecurity,c.relforcerowsecurity) order by c.oid)
  from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','auth','ga_private')),
 'policies',(select jsonb_agg(to_jsonb(p) order by schemaname,tablename,policyname) from pg_policies p where p.schemaname in ('public','auth','ga_private')),
 'routines',(select jsonb_agg(jsonb_build_array(p.oid,p.proacl,p.proowner,pg_get_functiondef(p.oid)) order by p.oid) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname in ('public','auth','ga_private') and p.proname<>'ga_roadmap_minimum_snapshot'),
 'schemas',(select jsonb_agg(jsonb_build_array(nspname,nspacl) order by nspname) from pg_namespace where nspname in ('public','auth','ga_private')),
 'defaults',(select coalesce(jsonb_agg(to_jsonb(d) order by d.oid),'[]') from pg_default_acl d));`);
 const before=data(),meta=authority(),forward=await disposableSnapshotSql();
 denied('missing disposable marker refuses', 'postgres',forward,/RM_APP_CONTRACT_DISPOSABLE_ONLY/);
 op(marker+forward.replace(/commit;\n$/,'rollback;'));
 assert.equal(data(),before);assert.equal(authority(),meta);
 assert.equal(op("select to_regprocedure('"+signature+"') is null;"),'t');
 op(marker+forward);
 assert.equal(data(),before);assert.equal(authority(),meta);
 op(marker+disposableSnapshotInverse);
 assert.equal(data(),before);assert.equal(authority(),meta);
 assert.equal(op("select to_regprocedure('"+signature+"') is null;"),'t');
 console.log('PASS additive read route rollback and exact inverse preserve existing records and authority');
 op(marker+forward);
 const read=who=>JSON.parse(sql('authenticated',claims(who)+'select '+signature+';'));
 const snap=who=>parseMinimumSnapshot(read(who),who);
 const byId=(s,taskId)=>s.visibility.records.find(x=>x.task_id===taskId);
 const ids=(s,mode)=>selectMinimumTasks(s,mode).map(r=>r.id).sort();
 const expected=who=>JSON.parse(op("select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]'::jsonb) from public.roadmap_tasks t where user_id="+lit(who)+";"));
 // Compare UTC JSON from both routes (fixture operator default TZ is UTC).
 for(const who of [a,b]){const s=snap(who);assert.deepEqual(s.tasks,expected(who));assert.equal(s.visibility.link_count,0)}
 assert.equal(byId(snap(a),id(3)).state,'unlinked-review');
 assert.deepEqual(ids(snap(a),'linked'),[id(1),id(4)].sort());
 assert.deepEqual(ids(snap(a),'all'),[id(1),id(3),id(4)].sort());
 assert.deepEqual(ids(snap(b),'all'),[id(2),id(5)].sort());
 assert.equal(data(),before);assert.equal(authority(),meta);
 console.log('PASS complete owner-scoped snapshot preserves ordinary equal-title and unlinked historical IDs');
 for(const [name,claim] of [['missing',"set request.jwt.claims='{}';"],['unconfirmed',claims(unconfirmed)],
  ['stored anonymous',claims(anonymous)],['anonymous claim',claims(a,true)],['unknown',claims(id(999))]])
  denied(name+' actor denied','authenticated',claim+'select '+signature+';',/RM_MIN_ACTOR_DENIED/);
 for(const role of ['anon','service_role','authenticator','cp_excel_owner'])
  denied(role+' cannot execute snapshot',role==='cp_excel_owner'?'rm_fixture_admin':role,
   (role==='cp_excel_owner'?'set session authorization cp_excel_owner;':'')+claims(a)+'select '+signature+';',/permission denied/);
 assert.equal(data(),before);assert.equal(authority(),meta);
 // Reuse the exact checked receiver for the synthetic admitted event. No
 // historical pair is adopted; this is a newly seeded disposable event.
 op(`insert into ga_private.rm_min_roots(owner_id,root_id,before_image) select user_id,id,to_jsonb(t) from public.roadmap_tasks t where id=${lit(id(1))};
 insert into ga_private.rm_min_sources(id,owner_id,address,root_id,first_seq,creation_review,enabled) values(${lit(id(21))},${lit(a)},${json(addr)},${lit(id(1))},201,'synthetic fresh review',true);
 insert into public.akatsuki_requests(seq,user_id,from_app,to_app,kind,src_addr,payload,idempotency_key) values(201,${lit(a)},'wf','rm','task.upsert',${json(addr)},${json({title,done:false})},'synthetic:201');
 insert into ga_private.rm_min_permits(owner_id,seq,source_id,before_image,review_ref) select user_id,seq,${lit(id(21))},to_jsonb(e),'synthetic exact event' from public.akatsuki_requests e where seq=201;`);
 const call=(name,arg)=>JSON.parse(sql('authenticated',claims(a)+'select public.'+name+'('+arg+');'));
 const first=call('ga_roadmap_receive_task_event',201),task=first.task_id;
 assert.equal(call('ga_roadmap_receive_task_event',201).task_id,task);
 const afterReceive=data(),pending=snap(a);
 assert.equal(byId(pending,task).state,'unlinked-review');
 assert.ok(ids(pending,'all').includes(task));assert.ok(!ids(pending,'linked').includes(task));
 assert.deepEqual(pending.tasks,expected(a));assert.equal(data(),afterReceive);
 assert.equal(call('ga_roadmap_ack_task_event',201).status,'delivered');
 assert.equal(call('ga_roadmap_ack_task_event',201).replayed,true);
 const afterAck=data(),linked=snap(a);
 assert.equal(byId(linked,task).state,'linked');
 assert.deepEqual(ids(linked,'linked'),[id(1),id(4),task].sort());
 assert.deepEqual(ids(linked,'all'),[id(1),id(3),id(4),task].sort());
 assert.deepEqual(linked.tasks,expected(a));
 assert.deepEqual(ids(snap(b),'all'),[id(2),id(5)].sort());
 assert.equal(data(),afterAck);assert.equal(authority(),meta);
 console.log('PASS checked receive/readback/ACK changes only the admitted mirror classification; retry keeps exact ID');
 // Ordinary edit should appear in current snapshot; read endpoint never
 // writes a row or changes a receipt even after admission.
 sql('authenticated',claims(a)+"update public.roadmap_tasks set title='Ordinary edit' where id="+lit(id(4))+";");
 const edited=data();assert.equal(snap(a).tasks.find(r=>r.id===id(4)).title,'Ordinary edit');assert.equal(data(),edited);
 console.log(JSON.stringify({status:'PASS_TARGETED_MANAGED_SNAPSHOT_FIXTURE',readOnlyRoute:true,oneExposedRoute:true,
  managedActorBridge:true,noNewDirectAuthGrant:true,readOnlyInverse:true,ownerIsolation:true,checkedMirrorStableId:true,
  syntheticOnly:true,productionQualified:false,installationAuthorized:false,deploymentAllowed:false}));
}finally{if(created)docker(['rm','-f',db]);}
