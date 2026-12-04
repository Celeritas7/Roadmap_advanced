import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {parseVisibility,selectVisibility} from '../mirror-visibility/contract.mjs';
const required=process.env.RM_A5B_MIRROR_SERVER_REQUIRED==='1',root=process.env.RM_A5B_MIRROR_COMMONPLACE_ROOT;
if(required)assert.ok(root);
const pin='d11e95ea77c42dfb2ef7e83ae17d1e4f3e387e8a';
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const id=n=>'a5b10000-0000-4000-8000-'+String(n).padStart(12,'0');
test('actual 21B mirror fence, ordinary compatibility and exact display projection in a disposable database',{timeout:180000,skip:!required},async t=>{
 const repo=resolve(root),platform=join(repo,'platform');
 assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:repo,encoding:'utf8'}).trim(),pin);
 const {protocolFixture,readCandidate,putEvent,access,users}=await import(pathToFileURL(join(platform,'tests/roadmap-hub-protocol-support.mjs')).href);
 const sql=await readFile(new URL('../mirror-visibility/projection-fixture.sql',import.meta.url),'utf8');
 const candidate=await readCandidate('21b_roadmap_mirror_audio_compatibility.sql'),audio=await readFile(join(platform,'tests/rm-a3b-audio-fixture.sql'),'utf8');
 assert.equal(blob(candidate),'7db520fbf97629ae2981243d2924e752517d8ab2');assert.equal(blob(audio),'7fa4477d9740ada271306e00ca8086f794da436d');
 const db=await protocolFixture();
 const {as}=access(db);
 const q=async(s,a=[])=>{await db.exec('reset role');return db.query(s,a)};
 const one=async(s,a=[])=>Object.values((await q(s,a)).rows[0])[0];
 const call=async(owner,s,a=[])=>Object.values((await as(owner,s,a)).rows[0])[0];
 const read=async owner=>parseVisibility(await call(owner,'select public.ga_roadmap_mirror_visibility()'),owner);
 const address=n=>({board_id:'fixture',item_key:'task:fixture',sub_id:String(n),opaque:{exact:n}});
 const deny=(p,code)=>assert.rejects(p,e=>e.code===code);
 const tables=['roadmap_tasks','roadmap_task_resources','roadmap_daily_logs','roadmap_user_settings','akatsuki_links','akatsuki_requests','akatsuki_cursors','ga_private.roadmap_mirror_pairs','ga_private.roadmap_mirror_receipts','ga_private.roadmap_hub_received','ga_private.roadmap_hub_acknowledged'];
 const rows=async(ts=tables)=>{const out={};for(const table of ts)out[table]=await one("select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]')::text from "+table+" t");out.clock=await one('select jsonb_build_object('last_value',last_value,'is_called',is_called)::text from public.akatsuki_seq');return out};
 try{
  await db.exec(audio);
  for(let n=1;n<=8;n++)await q("insert into roadmap_tasks(id,user_id,title,tags,kind) values($1,$2,'Same title',$3,$4)",[id(n),users.a,n===8?['dx']:n===7?['dx']:['wf'],n===7?'group':'task']);
  // Two distinct coherent linked same-title records, linked deletion, later
  // deletion, two links to one target, and one unlinked review candidate.
  for(const [n,target,deleted] of [[1,1,false],[2,2,false],[3,3,true],[4,4,false],[5,5,false],[6,5,false],[9,99,false]]){
   await putEvent(db,100+n,{title:'Same title',done:false,...(deleted?{del:true}:{})},address(n),users.a);
   await q("update akatsuki_requests set status='delivered',delivered_at=now() where seq=$1",[100+n]);
   await q("insert into akatsuki_links(id,user_id,a_app,a_addr,b_app,b_addr,kind,seq,source) values($1,$2,'wf',$3,'rm',$4,'task.upsert',$5,'wf')",[id(n+100),users.a,address(n),{id:id(target)},100+n]);
  }
  await putEvent(db,200,{del:true},address(4),users.a);await q("update akatsuki_requests set status='delivered',delivered_at=now() where seq=200");
  const preInstall=await rows(tables.slice(0,9));await db.exec(candidate);assert.deepEqual(await rows(tables.slice(0,9)),preInstall);
  await db.exec("set rm_a5b_mirror.fixture='synthetic-only';\n"+sql);
  const before=await rows(),report=await read(users.a);
  assert.deepEqual(selectVisibility(report,'linked').map(r=>r.task_id),[id(1),id(2)]);
  assert.deepEqual(selectVisibility(report,'review').map(r=>r.task_id),[id(3),id(4),id(5),id(6)]);
  assert.equal(report.unmatched_link_count,1);assert.equal(report.link_count,7);
  assert.equal((await read(users.b)).records.length,0);
  await deny(as(null,'select public.ga_roadmap_mirror_visibility()'),'42501');
  await q('update auth.users set email_confirmed_at=null where id=$1',[users.b]);await deny(as(users.b,'select public.ga_roadmap_mirror_visibility()'),'42501');
  await q('update auth.users set email_confirmed_at=now() where id=$1',[users.b]);
  assert.deepEqual(await rows(),before);
  t.diagnostic('Exact linked view, retained deletion and ambiguity, unlinked record visible in review, foreign denial, no row or clock changes');
  // Dirty legacy owner cannot create another mirror through old code or the
  // checked receiver. Synthetic gates here are test data, never real admission.
  await q("insert into ga_private.roadmap_mirror_access values($1,true,'synthetic only'),($2,true,'synthetic only')",[users.a,users.b]);
  await q("insert into ga_private.roadmap_hub_access values($1,true,'synthetic only'),($2,true,'synthetic only')",[users.a,users.b]);
  await putEvent(db,301,{title:'Fresh pending'},address(301),users.a);
  const closed=await rows();
  await deny(as(users.a,"insert into roadmap_tasks(title,tags) values('Legacy duplicate',array['wf'])"),'42501');
  await deny(as(users.a,"select akatsuki_ack('rm',301,$1)",[{id:id(8)}]),'42501');
  await deny(as(users.a,'select ga_roadmap_receive_task_event(301)'),'40001');
  assert.deepEqual(await rows(),closed);
  // Demonstrate narrow fence compatibility with ordinary legacy task edits;
  // not a claim that every native/indirect writer is production-safe.
  await as(users.a,"update roadmap_tasks set title='Ordinary edit' where id=$1",[id(8)]);
  assert.equal(await one('select title from roadmap_tasks where id=$1',[id(8)]),'Ordinary edit');
  t.diagnostic('Dirty-owner old insert/ack blocked; checked admission gate remains closed; ordinary edit still available');
  // A clean synthetic owner uses the existing checked receive/ack contract.
  await putEvent(db,401,{title:'Same title'},address(401),users.b);
  const first=await call(users.b,'select ga_roadmap_receive_task_event(401)');
  const retry=await call(users.b,'select ga_roadmap_receive_task_event(401)');
  assert.equal(first.task_id,retry.task_id);
  await call(users.b,'select ga_roadmap_ack_task_event(401)');
  const settled=await rows();await call(users.b,'select ga_roadmap_ack_task_event(401)');
  assert.deepEqual(await rows(),settled);
  await putEvent(db,402,{title:'Same title'},address(402),users.b);
  const other=await call(users.b,'select ga_roadmap_receive_task_event(402)');
  assert.notEqual(other.task_id,first.task_id);await call(users.b,'select ga_roadmap_ack_task_event(402)');
  const clean=await read(users.b);assert.equal(selectVisibility(clean,'linked').length,2);
  assert.equal(await one("select count(*)::int from roadmap_tasks where user_id=$1 and 'wf'=any(tags)",[users.b]),2);
  assert.deepEqual((await read(users.a)).records,report.records);
  t.diagnostic('Checked receive/ACK retry retains one exact target; same-title distinct sources remain distinct; other owner unaffected');
 }finally{await db.close()}
});
