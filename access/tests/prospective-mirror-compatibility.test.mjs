// Exact companion, complete unchanged C3C, then narrowly scoped successor.
// All records, permissions and event effects below exist only in PGlite.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {renderProspectivePrototype,companionPin,changedSignatures} from '../mirror-compatibility/prepare.mjs';
import {pilotTableInventory,pilotRowsExpression,pilotClockExpression} from '../acceptance/rm-a4d2e-server-witness.mjs';

const required=process.env.RM_A5B_PROSPECTIVE_REQUIRED==='1',root=process.env.RM_A5B_PROSPECTIVE_COMMONPLACE_ROOT;
if(required)assert.ok(root,'Exact qualified companion is required');
const lit=v=>"'"+String(v).replaceAll("'","''")+"'";
const json=v=>lit(JSON.stringify(v))+'::jsonb';
const source=n=>({board_id:'synthetic-pilot-board',item_key:'task:fixture',sub_id:'new-source-'+n,opaque:{keep:'exact'}});
const route='ga_roadmap_receive_task_event',ackRoute='ga_roadmap_ack_task_event';

test('prospective exact-event compatibility retains dirty-owner history and uses the actual C3C receiver', {timeout:300000,skip:!required},async t=>{
 const repo=resolve(root),platform=join(repo,'platform');
 assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:repo,encoding:'utf8'}).trim(),companionPin);
 const load=p=>import(pathToFileURL(join(platform,p)).href);
 const {createAcceptanceDatabase,users}=await load('tests/acceptance-fixture.mjs');
 const {verifyNativeCompletionSources}=await load('acceptance/rm-a5b1-native-sources.mjs');
 const {rmA4d2c3cAcceptance}=await load('acceptance/rm-a4d2c3c-integrated-local.mjs');
 const sources=await verifyNativeCompletionSources(),db=await createAcceptanceDatabase();
 const reset=()=>db.exec('rollback;reset role;reset all;set search_path=public;');
 const format=v=>v===null?'':typeof v==='boolean'?(v?'t':'f'):typeof v==='object'?JSON.stringify(v):String(v);
 const sql=async query=>{await reset();try{return (await db.exec(query)).flatMap(r=>r.rows).map(r=>Object.values(r).map(format).join('|')).join('\n')}
  catch(e){await reset();throw Object.assign(Error(e.message),{code:e.code})}};
 const client=(owner=null)=>({async rpc(name,args={}){
  assert.match(name,/^[a-z][a-z0-9_]+$/);await reset();
  await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",[owner||'',JSON.stringify({sub:owner,role:owner?'authenticated':'anon',is_anonymous:false})]);
  await db.exec('set role '+(owner?'authenticated':'anon'));
  const entries=Object.entries(args);
  const query='select public.'+name+'('+entries.map(([k],i)=>{assert.match(k,/^[a-z_]+$/);return k+'=> $'+(i+1)}).join(',')+') data';
  try{return {data:(await db.query(query,entries.map(([,v])=>v&&typeof v==='object'?JSON.stringify(v):v))).rows[0]?.data,error:null}}
  catch(e){return {data:null,error:{code:e.code,message:e.message}}}
 }});
 const ok=async(owner,name,seq)=>{const r=await client(owner).rpc(name,{p_seq:seq});assert.equal(r.error,null,JSON.stringify(r.error));return r.data};
 const denied=async(owner,name,seq,code)=>{const r=await client(owner).rpc(name,{p_seq:seq});assert.equal(r.error?.code,code,JSON.stringify(r));assert.equal(r.data,null)};
 let groups=0;
 const check=async(name,run)=>{await run();groups++;t.diagnostic(name)};
 const table='ga_private.rm_a5b_event_permits';
 const row=(table,id)=>sql('select to_jsonb(t)::text from '+table+' t where id='+lit(id)+';');
 const sourceEvent=(owner,seq,address,payload,delivered=false)=>sql(
  'insert into public.akatsuki_requests(seq,user_id,from_app,to_app,kind,src_addr,src_clock,payload,idempotency_key,status,delivered_at) values('+
  [seq,lit(owner),"'wf'","'rm'","'task.upsert'",json(address),lit('clock-'+seq),json(payload),lit('fixture-'+seq),
   delivered?"'delivered'":"'pending'",delivered?'now()':'null'].join(',')+');');
 const link=(owner,id,address,task,seq)=>sql(
  'insert into public.akatsuki_links(id,user_id,a_app,a_addr,b_app,b_addr,kind,seq,source,a_clock) values('+
  [lit(id),lit(owner),"'wf'",json(address),"'rm'",json({id:task}),"'task.upsert'",seq,"'wf'",lit('clock-'+seq)].join(',')+');');
 const seed=async(n,mode,owner)=>{
  const roots=Array.from({length:4},()=>randomUUID()),canonical=randomUUID(),candidate=randomUUID(),other=randomUUID(),
   linkId=randomUUID(),otherLink=randomUUID(),oldSeq=840000000+n*100,otherSeq=oldSeq+1,seq=oldSeq+10,
   address=source(n),oldAddress=mode==='legacy'?address:source(n+100),otherAddress=source(n+200);
  for(let i=0;i<4;i++)await sql('insert into public.roadmap_tasks(id,user_id,title,kind,tags) values('+
   [lit(roots[i]),lit(owner),lit(i<2?'DX Engineer '+i:'Languages '+i),"'group'",i<2?"array['dx']":"array['lang']"].join(',')+');');
  for(const id of [canonical,candidate,other])await sql('insert into public.roadmap_tasks(id,user_id,parent_id,title,kind,tags) values('+
   [lit(id),lit(owner),lit(roots[1]),"'Same title'","'task'","array['wf','dx']"].join(',')+');');
  await sourceEvent(owner,oldSeq,oldAddress,{title:'Same title',done:false},true);
  await sourceEvent(owner,otherSeq,otherAddress,{title:'Same title',done:false,del:true},true);
  await link(owner,linkId,oldAddress,canonical,oldSeq);await link(owner,otherLink,otherAddress,other,otherSeq);
  await sourceEvent(owner,seq,address,{title:'Same title',done:true});
  await sql('insert into ga_private.roadmap_mirror_access values('+lit(owner)+",true,'synthetic permit test');"+
   'insert into ga_private.roadmap_hub_access values('+lit(owner)+",true,'synthetic permit test');");
  return {owner,mode,roots,canonical,candidate,other,linkId,otherLink,oldSeq,otherSeq,seq,address,oldAddress};
 };
 const putPermit=x=>sql('insert into '+table+'(owner_id,mode,event_seq,cutoff_seq,source_address,event_before,root_id,root_before,legacy_task_id,legacy_task_before,legacy_link_before,legacy_event_before,preserved_digest,review_ref,source_creation_ref) select '+
  [lit(x.owner),lit(x.mode),x.seq,x.seq-1,json(x.address),
   '(select to_jsonb(e) from public.akatsuki_requests e where seq='+x.seq+')',lit(x.roots[1]),
   '(select to_jsonb(t) from public.roadmap_tasks t where id='+lit(x.roots[1])+')',
   x.mode==='legacy'?lit(x.canonical):'null',
   x.mode==='legacy'?'(select to_jsonb(t) from public.roadmap_tasks t where id='+lit(x.canonical)+')':'null',
   x.mode==='legacy'?'(select to_jsonb(l) from public.akatsuki_links l where id='+lit(x.linkId)+')':'null',
   x.mode==='legacy'?'(select to_jsonb(e) from public.akatsuki_requests e where seq='+x.oldSeq+')':'null',
   'ga_private.rm_a5b_preserved_digest('+lit(x.owner)+','+json(x.address)+','+(x.mode==='legacy'?lit(x.canonical):'null')+')',
   "'Synthetic exact event review'",x.mode==='fresh'?"'Synthetic independently reviewed newly created source'":'null'].join(',')+';');
 try{
  // Create all synthetic Auth fixtures before the predecessor installs its
  // owner-registration guard. Do not disable or bypass that guard.
  const owners=Array.from({length:3},()=>randomUUID());
  for(let i=0;i<owners.length;i++)await db.query('insert into auth.users(id,email_confirmed_at,email) values($1,now(),$2)',[owners[i],'pilot-'+i+'@example.invalid']);
  const prior=await rmA4d2c3cAcceptance({mode:'sql-only',sql,client,check,pause:async()=>{},
   actors:[{id:users.a,client:client(users.a)},{id:users.b,client:client(users.b)}],
   revocationActor:{id:users.fresh,client:client(users.fresh)},data:(v,label)=>{assert.equal(v.error,null,label+' '+JSON.stringify(v.error));return v.data}});
  assert.equal(prior.phase,'RM-A4D2C3C');assert.equal(prior.productionQualified,false);
  const legacy=await seed(1,'legacy',owners[0]),fresh=await seed(2,'fresh',owners[1]),unapproved=await seed(3,'fresh',owners[2]);
  const originalTables=await pilotTableInventory(sql);
  const snapshot=async(tables=originalTables)=>sql("select encode(sha256(convert_to(jsonb_build_object('rows',"+pilotRowsExpression(tables)+",'clock',"+pilotClockExpression+
   ",'auth',(select jsonb_agg(to_jsonb(u) order by id) from auth.users u))::text,'UTF8')),'hex');");
  const initial=await snapshot();
  for(const x of [legacy,fresh,unapproved])await denied(x.owner,route,x.seq,'40001');
  assert.equal(await snapshot(),initial);
  const catalog=()=>sql("select jsonb_object_agg(p.oid::text,to_jsonb(p))::text from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','ga_private');");
  const catalogBefore=JSON.parse(await catalog());
  const predecessor=await sql('select ga_private.rm_hold_c3b3_catalog()::text;');
  const patch=await renderProspectivePrototype(repo);
  await sql("set rm_a5b_prospective.fixture='synthetic-only';\n"+patch);
  assert.equal(await snapshot(),initial,'Installation changed retained original rows');
  assert.equal(await sql('select count(*) from '+table+';'),'0');
  assert.equal(await sql('select ga_private.rm_hold_c3b3_catalog()::text;'),predecessor);
  assert.equal(await sql('select ga_private.rm_hold_c2_unknown_fk();'),'f');
  const catalogAfter=JSON.parse(await catalog());
  const changed=Object.keys(catalogBefore).filter(k=>JSON.stringify(catalogBefore[k])!==JSON.stringify(catalogAfter[k]));
  assert.equal(changed.length,3);
  const expectedOids=[]; // OIDs below are read serially on this one fixture connection.
  for(const signature of changedSignatures)expectedOids.push(await sql('select '+lit(signature)+'::regprocedure::oid;'));
  assert.deepEqual(changed.sort(),expectedOids.sort());
  for(const key of changed){const {prosrc:a,...before}=catalogBefore[key],{prosrc:b,...after}=catalogAfter[key];assert.notEqual(a,b);assert.deepEqual(after,before)}
  assert.equal(Object.keys(catalogAfter).length,Object.keys(catalogBefore).length+3);
  const allTables=await pilotTableInventory(sql);assert.deepEqual(allTables,[...originalTables,table].sort());
  t.diagnostic('Successor adds one private permit table, three private helpers and three exact body changes; 24 historical C3C gates intact; zero historical row effects');
  await putPermit(legacy);await putPermit(fresh);
  assert.equal(await snapshot(),initial,'Preparing review permit changed predecessor rows');
  assert.equal(await sql('select count(*) from '+table+';'),'2');
  const current=()=>snapshot(allTables);
  const rejectUnchanged=async(owner,name,seq,code)=>{const before=await current();await denied(owner,name,seq,code);assert.equal(await current(),before)};
  await rejectUnchanged(unapproved.owner,route,unapproved.seq,'40001');
  await rejectUnchanged(legacy.owner,route,legacy.oldSeq,'40001');
  await rejectUnchanged(fresh.owner,route,legacy.seq,'42501');
  await rejectUnchanged(null,route,fresh.seq,'42501');
  await rejectUnchanged(legacy.owner,ackRoute,legacy.seq,'40001');
  // Roll back every tamper/refusal transaction; original permit remains immutable.
  async function refusedMutation(x,mutation,code='40001'){
   const before=await current();
   await sql('begin;'+mutation+"set local request.jwt.claim.sub="+lit(x.owner)+";set local request.jwt.claims="+
    lit(JSON.stringify({sub:x.owner,role:'authenticated',is_anonymous:false}))+";set local role authenticated;"+
    "do $probe$ begin perform public."+route+"("+x.seq+");raise exception 'unexpected acceptance';exception when sqlstate "+lit(code)+" then null;end $probe$;rollback;");
   assert.equal(await current(),before);
  }
  await refusedMutation(legacy,"update public.akatsuki_requests set payload="+json({title:'Changed payload',done:true})+' where seq='+legacy.seq+';');
  await refusedMutation(fresh,"update public.roadmap_tasks set title='Changed exact root' where id="+lit(fresh.roots[1])+';');
  // Fresh source with prior same-tuple history is not accepted.
  await refusedMutation(fresh,'insert into public.akatsuki_requests(seq,user_id,from_app,to_app,kind,src_addr,payload,idempotency_key) values('+
   [fresh.seq-2,lit(fresh.owner),"'wf'","'rm'","'task.upsert'",json(fresh.address),json({title:'Old source'}),"'synthetic-old-source'"].join(',')+');');
  await refusedMutation(legacy,'insert into public.akatsuki_requests(seq,user_id,from_app,to_app,kind,src_addr,payload,idempotency_key) values('+
   [legacy.seq-2,lit(legacy.owner),"'rm'","'wf'","'task.done'",json(legacy.address),json({done:true}),"'synthetic-old-completion'"].join(',')+');');
  const beforeImmutable=await current();await assert.rejects(()=>sql('delete from '+table+';'),/RM_A5B_PERMIT_IMMUTABLE/);
  assert.equal(await current(),beforeImmutable);
  // Fault injection: a missing genuine receipt must roll back new pair and all effects.
  await sql("create function public.a5b_fixture_stop_receipt() returns trigger language plpgsql as $$begin return null;end$$;"+
   'create trigger a5b_fixture_stop_receipt before insert on ga_private.roadmap_hub_received for each row execute function public.a5b_fixture_stop_receipt();');
  await rejectUnchanged(legacy.owner,route,legacy.seq,'40001');
  await rejectUnchanged(fresh.owner,route,fresh.seq,'40001');
  await sql('drop trigger a5b_fixture_stop_receipt on ga_private.roadmap_hub_received;drop function public.a5b_fixture_stop_receipt();');
  for(const x of [legacy,fresh]){
   const retained=async()=>JSON.stringify({
    roots:await sql('select jsonb_agg(to_jsonb(t) order by id)::text from public.roadmap_tasks t where id in ('+x.roots.map(lit).join(',')+');'),
    candidate:await row('public.roadmap_tasks',x.candidate),other:await row('public.roadmap_tasks',x.other),
    otherLink:await row('public.akatsuki_links',x.otherLink),oldEvent:await sql('select to_jsonb(e)::text from public.akatsuki_requests e where seq='+x.oldSeq+';'),
    otherEvent:await sql('select to_jsonb(e)::text from public.akatsuki_requests e where seq='+x.otherSeq+';'),
    ...(x.mode==='fresh'?{canonical:await row('public.roadmap_tasks',x.canonical),link:await row('public.akatsuki_links',x.linkId)}:{})});
   const preserved=await retained(),count=()=>sql('select count(*) from public.roadmap_tasks where user_id='+lit(x.owner)+';');
   const originalCount=Number(await count()),first=await ok(x.owner,route,x.seq);
   assert.equal(first.replayed,false);assert.equal(first.tasks.find(r=>r.id===first.task_id).parent_id,x.roots[1]);
   if(x.mode==='legacy')assert.equal(first.task_id,x.canonical);else assert.notEqual(first.task_id,x.canonical);
   assert.equal(Number(await count()),originalCount+(x.mode==='fresh'?1:0));
   const afterReceive=await current(),retry=await ok(x.owner,route,x.seq);
   assert.equal(retry.task_id,first.task_id);assert.equal(retry.replayed,true);assert.equal(await current(),afterReceive);
   const ack=await ok(x.owner,ackRoute,x.seq);assert.equal(ack.outcome,'paired');
   const afterAck=await current();assert.equal((await ok(x.owner,ackRoute,x.seq)).replayed,true);assert.equal(await current(),afterAck);
   assert.equal(await retained(),preserved);
   assert.equal(await sql('select count(*) from ga_private.roadmap_mirror_receipts where auth_user_id='+lit(x.owner)+';'),'1');
   assert.equal(await sql('select count(*) from ga_private.roadmap_hub_received where auth_user_id='+lit(x.owner)+';'),'1');
   assert.equal(await sql('select count(*) from ga_private.roadmap_hub_acknowledged where auth_user_id='+lit(x.owner)+';'),'1');
   const saved=JSON.parse(await sql('select to_jsonb(l)::text from public.akatsuki_links l where user_id='+lit(x.owner)+' and a_addr='+json(x.address)+' and a_app=\'wf\' and b_app=\'rm\';'));
   assert.equal(saved.b_addr.id,first.task_id);assert.equal(Number(saved.seq),x.seq);
   if(x.mode==='legacy')assert.equal(saved.id,x.linkId);
   assert.equal(await sql('select count(*) from ga_private.roadmap_mirror_receipts where auth_user_id='+lit(x.owner)+' and seq<>'+x.seq+';'),'0');
   await rejectUnchanged(x.owner,route,x.otherSeq,'40001');
   t.diagnostic(x.mode+' prospective event: exact target, one genuine receipt chain, original candidate/root/history retained, exact retry');
  }
  // Existing legacy fence and control remain authoritative.
  const before=await current();
  await assert.rejects(()=>sql("begin;set local request.jwt.claim.sub="+lit(fresh.owner)+";set local role authenticated;insert into public.roadmap_tasks(title,tags) values('Old duplicate',array['wf']);rollback;"),e=>e.code==='42501');
  assert.equal(await current(),before);
  await sql('update ga_private.roadmap_hub_access set enabled=false where auth_user_id='+lit(fresh.owner)+';');
  await rejectUnchanged(fresh.owner,route,fresh.seq,'42501');
  await sql('update ga_private.roadmap_hub_access set enabled=true where auth_user_id='+lit(fresh.owner)+';');
  assert.equal((await ok(fresh.owner,route,fresh.seq)).replayed,true);
  assert.equal(await sql('select ga_private.rm_hold_c3b3_catalog()::text;'),predecessor);
  assert.deepEqual(await verifyNativeCompletionSources(),sources);
  t.diagnostic(JSON.stringify({priorGroups:groups,legacyNewTaskRows:0,freshNewTaskRows:1,oldReceiptsFabricated:0,permitScope:'one exact event per synthetic owner',productionQualified:false,admissionAuthorized:false}));
 }finally{await db.close()}
});
