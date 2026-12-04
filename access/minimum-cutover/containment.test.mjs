// RM-A5C: deliberately compare a narrow legacy fence and a stopped-mode
// containment experiment on a fresh, in-memory PostgreSQL 17 database.
// Never accepts a database URL, hosted connection, private rows or installer.
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {join,resolve} from 'node:path';

const pin='d11e95ea77c42dfb2ef7e83ae17d1e4f3e387e8a';
assert.ok(process.env.RM_A5C_COMMONPLACE_ROOT,'Exact companion checkout required');
const root=resolve(process.env.RM_A5C_COMMONPLACE_ROOT);
assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),pin);
const platform=join(root,'platform');
const {PGlite}=createRequire(join(platform,'package.json'))('@electric-sql/pglite');
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const files={
 'tests/roadmap-session-fixture.sql':'82dded76c2d4120bb80190c1a67d1c03e7593c21',
 'tests/roadmap-hub-fixture.sql':'de3704a42eeae4d680a2efec23fa970fb216dff4',
 'tests/roadmap-hub-protocol-fixture.sql':'c0d55ba8c96932965da52db8589af00529b003a4',
 'tests/rm-a3b-audio-fixture.sql':'7fa4477d9740ada271306e00ca8086f794da436d',
 'operations/general-apps/21b_roadmap_mirror_audio_compatibility.sql':'7db520fbf97629ae2981243d2924e752517d8ab2'
};
const sources={};
for(const [name,sha] of Object.entries(files)){
 const source=await readFile(join(platform,name),'utf8');
 assert.equal(blob(source),sha,name+' drift');sources[name]=source;
}
const candidate=sources['operations/general-apps/21b_roadmap_mirror_audio_compatibility.sql'];
const start='create function ga_private.rm_a3b_legacy_fence()';
const end='-- A preexisting link without its exact reviewed pair holds before RECEIVE.';
assert.equal(candidate.split(start).length,2);assert.equal(candidate.split(end).length,2);
const legacy=candidate.slice(candidate.indexOf(start),candidate.indexOf(end));
assert.ok(legacy.includes('rm_a3b_cursor_truncate_fence'));
function replaceExact(s,from,to){assert.equal(s.split(from).length,2,from);return s.replace(from,()=>to)}
// Stopped-mode experiment only. Never an enabled checked receiver: it
// intentionally refuses even postgres/definer writes to protected records.
function stoppedFence(){
 let s=replaceExact(legacy,'language plpgsql security invoker set search_path=',
 'language plpgsql security definer set search_path=');
 s=replaceExact(s," if current_user='postgres' then\n  if tg_op='TRUNCATE' then return null;elsif tg_op='DELETE' then return old;else return new;end if;\n end if;\n",'');
 for(const [op,row] of [['INSERT','old'],['DELETE','new']]){
  const prefix=row==='old'?'blocked:=':'blocked:=blocked or ';
  const before="  if tg_op<>'"+op+"' then "+prefix+"coalesce("+row+".tags,'{}')&&array['wf','orphaned','wf-orphan'];end if;";
  const after=before.replace(';end if;', 
   " or exists(select from ga_private.rm_a5c_fixture_roots r where r.id="+row+".id and r.owner_id="+row+".user_id)"+
   " or exists(select from public.akatsuki_links l where l.user_id="+row+".user_id and l.a_app='wf' and l.b_app='rm'"+
   " and case when pg_input_is_valid(l.b_addr->>'id','uuid') then (l.b_addr->>'id')::uuid="+row+".id else false end);end if;");
  s=replaceExact(s,before,after);
 }
 return s;
}

const owner='a5c00000-0000-4000-8000-000000000001';
const other='a5c00000-0000-4000-8000-000000000002';
const id=n=>'a5c10000-0000-4000-8000-'+String(n).padStart(12,'0');
const addr=n=>({board_id:'synthetic',item_key:'app:synthetic',sub_id:String(n)});
const tables=['roadmap_tasks','roadmap_study_sessions','akatsuki_links','akatsuki_requests','akatsuki_cursors','akatsuki_audio'];
async function setup(){
 const db=new PGlite();
 try{
  await db.exec("create role anon;create role authenticated;create role service_role;"+
   "alter default privileges in schema public grant all on tables to anon,authenticated,service_role;"+
   "alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;"+
   "create schema auth;create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;"+
   "grant usage on schema public,auth to anon,authenticated,service_role;grant execute on function auth.uid() to anon,authenticated,service_role;"+
   "create table public.roadmap_tasks(id uuid);create table public.roadmap_study_sessions(id uuid);");
  for(const name of Object.keys(files).filter(x=>x.startsWith('tests/')))await db.exec(sources[name]);
  const q=async(sql,args=[])=>{await db.exec('reset role');return db.query(sql,args)};
  const as=async(user,sql,args=[])=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user]);await db.exec('set role authenticated');return db.query(sql,args)};
  const one=async(sql,args=[])=>Object.values((await q(sql,args)).rows[0])[0];
  const snapshot=async()=>{const rows={};for(const table of tables)rows[table]=await one("select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]')::text from public."+table+" t");return rows};
  assert.equal(await one("select current_setting('server_version_num')::int/10000"),17);
  assert.equal(await one("select to_regnamespace('ga_private') is null"),true);
  assert.equal(await one("select to_regprocedure('public.ga_roadmap_receive_task_event(bigint)') is null"),true);
  for(let n=1;n<=5;n++)await q("insert into roadmap_tasks(id,user_id,title,tags,kind) values($1,$2,$3,$4,'group')",[id(n),owner,'Synthetic root '+n,n<=4?['dx']:[]]);
  for(const [n,parent,tags] of [[10,1,['wf','dx']],[11,2,[]],[12,5,[]],[13,3,['wf']]]){
   await q("insert into roadmap_tasks(id,user_id,parent_id,title,tags) values($1,$2,$3,$4,$5)",[id(n),owner,id(parent),'Synthetic task '+n,tags]);
  }
  await q("insert into roadmap_tasks(id,user_id,title,tags) values($1,$2,'Other owner',array['wf'])",[id(20),other]);
  for(const [n,from,kind,status] of [[100,'wf','task.upsert','delivered'],[101,'wf','task.upsert','pending'],[102,'study','session.completed','pending']])
   await q("insert into akatsuki_requests(seq,user_id,from_app,to_app,kind,src_addr,payload,idempotency_key,status) values($1,$2,$3,'rm',$4,$5,$6,$7,$8)",[n,owner,from,kind,addr(n),{title:'Synthetic'},'fixture:'+n,status]);
  await q("insert into akatsuki_links(id,user_id,a_app,a_addr,b_app,b_addr,kind,seq,source) values($1,$2,'wf',$3,'rm',$4,'task.upsert',100,'wf')",[id(30),owner,addr(100),{id:id(11)}]);
  await q("insert into akatsuki_cursors(user_id,app,last_seq) values($1,'rm',100)",[owner]);
  await q("insert into akatsuki_vocab(user_id,ns,id,schema) values($1,'enum','tts_voice',$2)",[owner,{values:{ja:{default:'synthetic-voice'}}}]);
  // Artificial callable definer used to test the *class* of bypass. Not a
  // claim that an identically named hosted routine exists.
  await db.exec("create function public.rm_a5c_fixture_definer(p uuid) returns void language sql security definer set search_path='' as $$update public.roadmap_tasks set title='Definer changed' where id=p$$;grant execute on function public.rm_a5c_fixture_definer(uuid) to authenticated;");
  return {db,q,as,one,snapshot};
 }catch(e){await db.close();throw e}
}
const denied=p=>assert.rejects(p,e=>e.code==='42501');
async function install(f,stopped){
 const before=await f.snapshot();
 await f.db.exec("create schema ga_private;");
 if(stopped){
  await f.db.exec("create table ga_private.rm_a5c_fixture_roots(id uuid primary key,owner_id uuid not null);alter table ga_private.rm_a5c_fixture_roots enable row level security;revoke all on ga_private.rm_a5c_fixture_roots from public,anon,authenticated,service_role;");
  for(let n=1;n<=4;n++)await f.q("insert into ga_private.rm_a5c_fixture_roots values($1,$2)",[id(n),owner]);
 }
 await f.db.exec(stopped?stoppedFence():legacy);
 assert.deepEqual(await f.snapshot(),before,'Installing fixture must not change existing public rows');
 assert.equal(await f.one("select count(*)::int from pg_trigger where tgname like 'rm_a3b_%' and not tgisinternal"),7);
 assert.equal(await f.one("select to_regprocedure('public.ga_roadmap_receive_task_event(bigint)') is null"),true);
}
async function directBoundary(f){
 const before=await f.snapshot();
 await denied(f.as(owner,"insert into roadmap_tasks(title,tags) values('Duplicate',array['wf'])"));
 await denied(f.as(owner,"update roadmap_tasks set title='Changed' where id=$1",[id(10)]));
 await denied(f.as(owner,"select public.akatsuki_ack('rm',101,$1::jsonb)",[{id:id(10)}]));
 await denied(f.as(owner,"update akatsuki_links set b_addr=$1 where seq=100",[{id:id(12)}]));
 await denied(f.as(owner,"update akatsuki_requests set status='delivered' where seq=101"));
 await denied(f.as(owner,"truncate public.akatsuki_cursors"));
 assert.deepEqual(await f.snapshot(),before);
}
test('narrow extracted 21B fence: direct protection without the predecessor chain is not installed writer closure',async t=>{
 const f=await setup();
 try{
  await install(f,false);
  await directBoundary(f);
  // The tagged task can still be changed by an arbitrary postgres-owned
  // definer. The linked-only target is not recognized by the tag check.
  await f.as(owner,"select public.rm_a5c_fixture_definer($1)",[id(10)]);
  assert.equal(await f.one("select title from roadmap_tasks where id=$1",[id(10)]),'Definer changed');
  await f.as(owner,"update roadmap_tasks set title='Linked only changed' where id=$1",[id(11)]);
  assert.equal(await f.one("select title from roadmap_tasks where id=$1",[id(11)]),'Linked only changed');
  // Record the actual cascade behavior, do not equate a denied direct
  // delete with protection against a parent deletion.
  let cascade='blocked';
  try{await f.as(owner,"delete from roadmap_tasks where id=$1",[id(1)]);cascade='allowed'}
  catch(e){assert.equal(e.code,'42501')}
  const remains=await f.one("select count(*)::int from roadmap_tasks where id=$1",[id(10)]);
  assert.equal(remains,cascade==='allowed'?0:1);
  t.diagnostic(JSON.stringify({fenceOnly:true,postgresDefinerBypass:true,linkedOnlyEditBypass:true,parentCascade:cascade,productionQualified:false}));
 }finally{await f.db.close()}
});
test('stopped-mode comparison: preserve exact roots, linked and tagged rows, while ordinary writes and R019 work',async t=>{
 const f=await setup();
 try{
  await install(f,true);
  await directBoundary(f);
  const before=await f.snapshot();
  await denied(f.as(owner,"select public.rm_a5c_fixture_definer($1)",[id(10)]));
  await denied(f.q("update roadmap_tasks set title='Privileged change' where id=$1",[id(10)]));
  await denied(f.as(owner,"update roadmap_tasks set title='Linked only changed' where id=$1",[id(11)]));
  await denied(f.as(owner,"delete from roadmap_tasks where id=$1",[id(11)]));
  for(let n=1;n<=4;n++){
   await denied(f.as(owner,"delete from roadmap_tasks where id=$1",[id(n)]));
   await denied(f.as(owner,"update roadmap_tasks set title='Root changed' where id=$1",[id(n)]));
  }
  await denied(f.as(owner,"delete from roadmap_tasks where id=$1",[id(13)]));
  assert.deepEqual(await f.snapshot(),before);
  await f.as(owner,"update roadmap_tasks set title='Ordinary edited',done=true where id=$1",[id(12)]);
  assert.equal(await f.one("select title from roadmap_tasks where id=$1",[id(12)]),'Ordinary edited');
  await f.as(owner,"insert into roadmap_tasks(id,parent_id,title) values($1,$2,'Ordinary new')",[id(14),id(5)]);
  await f.as(owner,"delete from roadmap_tasks where id=$1",[id(5)]);
  assert.equal(await f.one("select count(*)::int from roadmap_tasks where id in ($1,$2,$3)",[id(5),id(12),id(14)]),0);
  // Existing other-app invoker acknowledgement still works.
  await f.as(owner,"select public.akatsuki_ack('rm',102)");
  assert.equal(await f.one("select status from akatsuki_requests where seq=102"),'delivered');
  // A future exact WF event may remain pending; no checked consumption,
  // receipt fabrication, cursor advancement or new mirror is permitted.
  await f.as(owner,"insert into akatsuki_requests(seq,from_app,to_app,kind,src_addr,payload,idempotency_key) values(103,'wf','rm','task.upsert',$1,$2,'fixture:103')",[addr(103),{title:'Future pending'}]);
  await denied(f.as(owner,"select public.akatsuki_ack('rm',103)"));
  assert.equal(await f.one("select status from akatsuki_requests where seq=103"),'pending');
  // Exact R019 enqueue runs against local fixture tables only; no worker,
  // provider request, network, or expenditure is involved.
  await f.as(owner,"insert into akatsuki_requests(seq,from_app,to_app,kind,src_addr,payload,idempotency_key) values(104,'study','tts','audio.wanted',$1,$2,'fixture:104')",[addr(104),{lang:'ja',voice:'synthetic-voice',items:[{key:'fixture-audio',text:'Synthetic'}]}]);
  assert.equal(await f.one("select status from akatsuki_requests where seq=104"),'delivered');
  assert.equal(await f.one("select count(*)::int from akatsuki_audio where status='wanted'"),1);
  assert.equal(await f.one("select count(*)::int from roadmap_tasks where user_id=$1 and id in ($2,$3,$4,$5,$6,$7,$8)",[owner,id(1),id(2),id(3),id(4),id(10),id(11),id(13)]),7);
  assert.equal(await f.one("select title from roadmap_tasks where id=$1",[id(20)]),'Other owner');
  t.diagnostic('Stopped-mode protection is not a delivery installation. No receiver, pair, receipt or admission exists.');
 }finally{await f.db.close()}
});
