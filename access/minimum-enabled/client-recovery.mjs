// Run only after the unchanged signed minimum receiver scenarios have passed.
// Every SQL target is the private, randomly named disposable Docker fixture.
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {minimumProjectionSql} from './projection-fixture.mjs';
import {parseMinimumSnapshot} from './task-view.mjs';
import {createDatabaseRecovery} from './database-recovery.mjs';
import {browserAcceptance} from './browser-acceptance.mjs';

export async function clientRecoveryAcceptance(context){
 const {t,sql,origin,owner,other,signed,id,address,lit,json,send,permit,publicState,protectedState}=context;
 const snapshotRoute='ga_roadmap_minimum_snapshot';
 const privateState=()=>sql("select jsonb_build_array((select jsonb_agg(to_jsonb(t) order by source_id) from ga_private.rm_min_pairs t),(select jsonb_agg(to_jsonb(t) order by owner_id,seq) from ga_private.rm_min_receipts t))::text;");
 const preserved=protectedState(),beforePublic=publicState(),beforePrivate=privateState();
 sql("set rm_min.fixture='synthetic-only';\n"+await minimumProjectionSql());
 assert.equal(publicState(),beforePublic,'Read projection installation changed public rows');
 assert.equal(privateState(),beforePrivate,'Read projection installation changed receipts or pairs');
 assert.equal(sql("select has_schema_privilege('rm_min_writer','public','CREATE');"),'f');
 assert.equal(sql("select count(*) from pg_auth_members where roleid=(select oid from pg_roles where rolname='rm_min_writer');"),'0');
 async function snapshot(token){
  const response=await fetch(origin+'/rpc/'+snapshotRoute,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:'{}',signal:AbortSignal.timeout(10000)});
  return {status:response.status,body:await response.json()};
 }
 sql("notify pgrst, 'reload schema';");
 let ready=false;
 for(let attempt=0;attempt<120;attempt++){
  const reply=await snapshot(signed(owner));
  if(reply.status===200){parseMinimumSnapshot(reply.body,owner);ready=true;break;}
  assert.ok(['PGRST202','PGRST002'].includes(reply.body?.code),JSON.stringify(reply));
  await delay(250);
 }
 assert.ok(ready,'Signed minimum snapshot was not added to the schema cache');
 for(const token of [null,signed(owner,'wrong-fixture-signature'),signed(owner,context.secret,true)]){
  const denied=await snapshot(token);assert.ok([401,403].includes(denied.status),JSON.stringify(denied));
 }
 for(const actor of [owner,other]){
  const reply=await snapshot(signed(actor));assert.equal(reply.status,200,JSON.stringify(reply));
  const view=parseMinimumSnapshot(reply.body,actor);
  assert.ok(view.tasks.every(row=>row.user_id===actor));
 }
 assert.equal(publicState(),beforePublic,'Signed view reads changed public rows');
 assert.equal(privateState(),beforePrivate,'Signed view reads changed private receipts');
 // The optional caller comparison shares this exact read projection. It runs
 // before the existing browser/recovery cases, whose archive then includes
 // every added synthetic collection. Default qualification is unchanged.
 if(context.callerQualification)await context.callerQualification(context);
 // Two individually reviewed fresh sources plus an ordinary equal-title task.
 // No legacy source is admitted and the four original roots remain byte-identical.
 for(const [source,n,seq] of [[43,4,111],[44,5,112]]){
  send(seq,address(n),{title:'Client same title',done:false});
  sql("insert into ga_private.rm_min_sources(id,owner_id,address,root_id,first_seq,creation_review,enabled) values("+
   [lit(id(source)),lit(owner),json(address(n)),lit(id(1)),seq,"'Synthetic client recovery creation review'",'true'].join(',')+");");
  permit(seq,id(source));
 }
 sql("insert into public.roadmap_tasks(id,user_id,parent_id,title,tags) values("+
  [lit(id(60)),lit(owner),lit(id(1)),"'Client same title'","'{}'"].join(',')+");");
 const recovery=createDatabaseRecovery(context);
 try{
  await browserAcceptance({...context,checkpoint:recovery.checkpoint,restore:recovery.restore});
  assert.equal(protectedState(),preserved,'Client recovery changed retained legacy rows');
  assert.equal(sql("select status from public.akatsuki_requests where seq=103;"),'pending','Unreviewed source was delivered');
  assert.equal(sql("select count(*) from ga_private.rm_min_pairs where source_id in ("+lit(id(43))+','+lit(id(44))+");"),'2');
  assert.equal(sql("select count(distinct task_id) from ga_private.rm_min_pairs where source_id in ("+lit(id(43))+','+lit(id(44))+");"),'2');
  t.diagnostic(JSON.stringify({minimumClientRecovery:true,legacyPreserved:true,unreviewedEventPending:true,
   normalPlanRenderer:true,logicalDatabaseRestore:true,fullApplicationQualified:false,productionQualified:false}));
 }finally{await recovery.cleanup();}
}
