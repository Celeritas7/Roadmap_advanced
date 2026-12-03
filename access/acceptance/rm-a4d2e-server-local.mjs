// Exact-ID preservation/release rehearsal after the complete pinned C3C and
// both D2D qualifications. All data, decisions and reviews are synthetic.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {assessPilotPlan} from './rm-a4d2e-pilot-plan.mjs';
import {createRecoveryHolds} from '../staging/recovery-hold-contract.ts';
import {sqlLiteral as lit,pilotTableInventory,pilotRowsExpression,pilotClockExpression,
 pilotCatalogDigestExpression,pilotDependencyDigestExpression,readPilotEvidence,
 pilotActionSql,pilotTransactionSql,expectPilotRefusal} from './rm-a4d2e-server-witness.mjs';

const json=value=>lit(JSON.stringify(value))+'::jsonb';
const uid=n=>'a4d2e000-0000-4000-8000-'+String(n).padStart(12,'0');
const sourceSeq=n=>String(9_100_000_000_000_000n+BigInt(n));
const scopeAddress=n=>({board_id:'d2e-synthetic',item_key:'fixture:dx',sub_id:String(n),opaque:{version:1,retained:'entire source tuple'}});
const marker=value=>'D2E_'+value;
const freeze=value=>{if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value)}return value};

function plan(evidence,kind,decisionId=randomUUID()){
 return {protocol:'rm-a4d2e-pilot-plan-v1',environment:'synthetic-disposable',scope:evidence.scope,pins:evidence.pins,
  origin:{status:'unresolved',independent_creation_receipt:null},reviewed_revision:evidence.projection.revision,
  reviewed_witness_digest:evidence.witness_digest,reviewed_evidence:structuredClone(evidence),
  decision:{kind,decision_id:decisionId,hold_decision_id:kind==='release-only'?JSON.parse(evidence.hold.before_image).decision_id:null,
   review_ref:'D2E synthetic exact-ID preservation planning review',reviewed_at:new Date().toISOString(),review_state:'reviewed-for-planning'}};
}

async function seedPilot(sql,actor){
 assert.equal(await sql('select count(*) from public.roadmap_tasks where user_id='+lit(actor.id)+';'),'0','Pilot owner must be a fresh unused synthetic actor');
 const taskRows=[];
 const timestamp=n=>new Date(Date.UTC(2026,0,2,12,0,0)+n*10000).toISOString();
 for(const [n,title,tags] of [[10,'D2E DX source',['dx']],[11,'D2E DX other',[]],[12,'D2E Languages source',['lang']],[13,'D2E Languages other',[]]]){
  taskRows.push([uid(n),actor.id,null,title,'group',n-10,tags,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z']);
 }
 for(let n=1;n<=241;n++)taskRows.push([uid(1000+n),actor.id,uid(n<=229?10:12),n===1?'D2E original candidate':'D2E linked '+n,'task',n,['wf',n<=229?'dx':'lang'],timestamp(n),timestamp(n)]);
 for(let n=1;n<=69;n++){
  const created=new Date(new Date(timestamp(n)).getTime()+22).toISOString();
  taskRows.push([uid(2000+n),actor.id,uid(n<=54?10:11),n===1?'D2E original candidate':'D2E unresolved '+n,'task',n+300,['wf','dx'],created,created]);
 }
 for(let n=1;n<=298;n++)taskRows.push([uid(3000+n),actor.id,uid(n%2===0?11:13),'D2E personal '+n,'task',n,['personal'],'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z']);
 const values=taskRows.map(values=>'('+values.map((v,i)=>v===null?'null':i===6?'array['+v.map(lit).join(',')+']::text[]':lit(v)).join(',')+')');
 // Roots precede child batches; every identity is explicit and independent of
 // titles, timestamps or any guess about historical creation provenance.
 await sql('insert into public.roadmap_tasks(id,user_id,parent_id,title,kind,position,tags,created_at,updated_at) values '+values.slice(0,4).join(',')+';');
 await sql('insert into public.roadmap_tasks(id,user_id,parent_id,title,kind,position,tags,created_at,updated_at) values '+values.slice(4).join(',')+';');
 const events=[],links=[];
 for(let n=1;n<=241;n++){
  const created=new Date(new Date(timestamp(n)).getTime()-1000).toISOString(),delivered=new Date(new Date(timestamp(n)).getTime()+1000).toISOString();
  events.push('('+[sourceSeq(n),lit(actor.id),"'wf'","'rm'","'task.upsert'",json(scopeAddress(n)),lit('d2e-clock-'+n),json({title:n===1?'D2E original candidate':'D2E linked '+n,done:false}),lit('d2e-synthetic:'+n),"'delivered'",lit(created),lit(delivered)].join(',')+')');
  links.push('('+[lit(uid(4000+n)),lit(actor.id),"'wf'",json(scopeAddress(n)),lit('d2e-clock-'+n),"'rm'",json({id:uid(1000+n)}),"'task.upsert'",sourceSeq(n),"'wf'",lit(delivered)].join(',')+')');
 }
 await sql('insert into public.akatsuki_requests(seq,user_id,from_app,to_app,kind,src_addr,src_clock,payload,idempotency_key,status,created_at,delivered_at) values '+events.join(',')+';');
 await sql('insert into public.akatsuki_links(id,user_id,a_app,a_addr,a_clock,b_app,b_addr,kind,seq,source,last_synced_at) values '+links.join(',')+';');
 // This legacy link has no checked private pair. Current C3B3 guards correctly
 // refuse manufacturing task_tags history for it; capture its empty retained
 // source-history set and preserve the predecessor's real history separately.
 for(const table of ['roadmap_mirror_access','roadmap_completion_access'])await sql('insert into ga_private.'+table+'(auth_user_id,enabled,review_ref) values('+lit(actor.id)+",false,'D2E synthetic admission remains closed');");
 const sourceAddress=await sql('select a_addr::text from public.akatsuki_links where id='+lit(uid(4001))+';');
 return {owner_id:actor.id,candidate_id:uid(2001),anchor_id:uid(1001),link_id:uid(4001),source_seq:sourceSeq(1),source_address:sourceAddress,source_key:'d2e-synthetic/fixture:dx/1'};
}

export async function rmA4d2eServerAcceptance({mode,actors,pilotActor,sql,check,data,companionResult,d2dResult,pins}){
 assert.ok(['sql-only','signed-local'].includes(mode));
 assert.equal(companionResult?.phase,'RM-A4D2D');assert.equal(companionResult.server?.phase,'RM-A4D2C3C');
 assert.equal(companionResult.client?.status,'passed');assert.equal(companionResult.client.originalAuthorityPreserved,true);
 assert.equal(companionResult.productionQualified,false);assert.equal(companionResult.projectionQualified,false);
 assert.equal(companionResult.disposableAccepted,mode==='signed-local');
 assert.equal(d2dResult?.phase,'RM-A4D2D');assert.equal(d2dResult.groups,10);assert.equal(d2dResult.productionQualified,false);
 assert.ok(pilotActor?.client&&actors.every(a=>a.id!==pilotActor.id));
 assert.equal(await sql("select current_setting('server_version_num')::int/10000;"),'17');
 const tables=await pilotTableInventory(sql);
 const catalogBefore=await sql("set timezone='UTC';set search_path='';select "+pilotCatalogDigestExpression+';');
 const originalRows=JSON.parse(await sql('select '+pilotRowsExpression(tables)+';'));
 const originalFour=await sql("select jsonb_agg(to_jsonb(t) order by id) from public.roadmap_tasks t where kind='group' and parent_id is null and title in ('Languages','DX Engineer');");
 assert.equal(JSON.parse(originalFour).length,4);
 const originalIdentity=await sql('select jsonb_build_object(\'id\',id,\'confirmed\',email_confirmed_at,\'anonymous\',is_anonymous) from auth.users where id='+lit(pilotActor.id)+';');
 let context,reviewed,preservePlan,held,releasePlan,initialRows,initialClock,dependencyBefore,groups=0;
 const group=async(name,fn)=>check('D2E '+name,async()=>{await fn();groups++;});
 const snapshot=async()=>({rows:await sql('select '+pilotRowsExpression(tables)+';'),clock:await sql('select '+pilotClockExpression+';'),catalog:await sql("set search_path='';select "+pilotCatalogDigestExpression+';')});
 const stable=async(before,label)=>assert.deepEqual(await snapshot(),before,label);
 const deny=async(action,options)=>{
  const before=await snapshot();await expectPilotRefusal(sql,context,action,options);await stable(before,options.message+' changed data, clocks or catalog');
 };
 const apply=options=>pilotActionSql(context,{manifest:preservePlan,expectedEvidence:reviewed,kind:'preserve-only',...options});

 await group('seeds exact 612 tasks, 241 links, 69 unlinked candidates and four roots without altering the qualified catalog',async()=>{
  const scope=await seedPilot(sql,pilotActor);context=freeze({scope,tables,pins,catalogDigest:catalogBefore});
  assert.equal(await sql("set search_path='';select "+pilotCatalogDigestExpression+';'),catalogBefore);
  reviewed=freeze(await readPilotEvidence(sql,context));
  assert.equal(reviewed.pins.catalog_digest,catalogBefore,'The trusted catalog is the qualified predecessor, not an arbitrary fresh capture');
  assert.equal(reviewed.inventory.task_count,612);assert.equal(reviewed.inventory.authoritative_link_count,241);
  assert.equal(reviewed.inventory.unlinked_candidate_count,69);assert.equal(reviewed.roots.length,4);assert.equal(reviewed.inventory.other_candidate_ids.length,68);
  assert.equal(reviewed.scope.source_seq,'9100000000000001');assert.match(reviewed.source_event.before_image,/"seq": 9100000000000001/);
  assert.equal(reviewed.retained_rows.length,0,'No checked source history may be fabricated for the unpaired legacy link');
  assert.equal(reviewed.hold,null);assert.equal(reviewed.projection.qualified,false);
  assert.equal(reviewed.projection.records.find(r=>r.task_id===context.scope.candidate_id).state,'unresolved');
  preservePlan=plan(reviewed,'preserve-only');
  const readiness=assessPilotPlan(preservePlan,reviewed);assert.equal(readiness.ready,true,JSON.stringify(readiness));
  initialRows=await sql('select '+pilotRowsExpression(tables,{includeLedger:false})+';');initialClock=await sql('select '+pilotClockExpression+';');
  dependencyBefore=reviewed.pins.dependency_digest;
 });

 await group('current signed projection remains read-only and no browser role can invoke private preservation',async()=>{
  const projection=data(await pilotActor.client.rpc('ga_roadmap_recovery_hold_projection',{}),'D2E real owner projection');
  assert.deepEqual(projection,reviewed.projection);
  const before=await snapshot();
  for(const role of ['anon','authenticated','service_role']){
   assert.equal(await sql('select has_function_privilege('+lit(role)+",'ga_private.rm_hold_preserve(uuid,uuid,uuid,text,text)','EXECUTE');"),'f');
   assert.equal(await sql('select has_function_privilege('+lit(role)+",'ga_private.rm_hold_release(uuid,uuid,uuid,uuid,text,text)','EXECUTE');"),'f');
  }
  await stable(before,'Projection or privilege inspection changed evidence');
 });

 await group('refuses foreign, mismatched, stale, incomplete and expired reviewed witnesses with precise refusals',async()=>{
  const changed=(mutate)=>{const manifest=structuredClone(preservePlan);mutate(manifest);return apply({manifest});};
  for(const mutate of [m=>{m.scope.owner_id=actors[1].id},m=>{m.scope.candidate_id=uid(2002)},m=>{m.scope.anchor_id=uid(1002)},m=>{m.scope.source_seq='9100000000000002'},m=>{m.scope.source_address='{}'},m=>{m.pins.commonplace_commit='0'.repeat(40)}]){
   await deny(changed(mutate),{code:'42501',message:marker('EXACT_REVIEW_REQUIRED')});
  }
  for(const mutate of [m=>{delete m.environment},m=>{delete m.decision.kind},m=>{delete m.decision.review_state},m=>{delete m.decision.reviewed_at},
   m=>{delete m.decision.review_ref},m=>{m.decision.review_ref=null},m=>{m.decision.review_ref=false},m=>{m.decision.review_ref={unreviewed:true}},
   m=>{m.decision.review_ref=''},m=>{m.decision.review_ref=' leading'},m=>{m.decision.review_ref='trailing\n'},m=>{m.decision.review_ref='x'.repeat(513)},
   m=>{m.decision.decision_id=null},m=>{m.decision.decision_id='invalid'},m=>{m.decision.hold_decision_id=randomUUID()},m=>{delete m.decision.hold_decision_id},m=>{m.decision.extra=true}]){
   await deny(changed(mutate),{code:'42501',message:marker('EXACT_REVIEW_REQUIRED')});
  }
  for(const mutate of [m=>{delete m.reviewed_evidence.captured_at},m=>{m.reviewed_evidence.captured_at=null},m=>{m.reviewed_evidence.captured_at='invalid'},m=>{m.reviewed_evidence.captured_at='2026-99-99T00:00:00Z'},m=>{m.decision.reviewed_at=false}]){
   await deny(changed(mutate),{code:'42501',message:marker('REVIEW_TIMESTAMP_INVALID')});
  }
  for(const mutate of [m=>{m.reviewed_witness_digest='0'.repeat(64)},m=>{m.reviewed_revision='0'.repeat(64)},m=>{m.reviewed_evidence.candidate.row_digest='0'.repeat(64)},m=>{m.reviewed_evidence.complete=false},m=>{m.reviewed_evidence.anchor.before_image=m.reviewed_evidence.candidate.before_image}]){
   await deny(changed(mutate),{message:marker('WITNESS_STALE')});
  }
  await deny(changed(m=>{m.reviewed_evidence.captured_at='2020-01-01T00:00:00.000Z'}),{message:marker('REVIEW_EXPIRED')});
  await deny(changed(m=>{m.reviewed_evidence.captured_at=new Date(Date.now()+60_000).toISOString()}),{message:marker('REVIEW_EXPIRED')});
  await deny(changed(m=>{m.reviewed_evidence.captured_at=new Date(new Date(reviewed.captured_at).getTime()-1).toISOString()}),{message:marker('WITNESS_STALE')});
 });

 await group('refuses link target, full opaque address, source clock, sequence and event-status changes',async()=>{
  const linkWhere=' where id='+lit(context.scope.link_id)+';',eventWhere=' where seq='+context.scope.source_seq+';';
  const drift=[
   'update public.akatsuki_links set b_addr='+json({id:uid(1002)})+linkWhere,
   "update public.akatsuki_links set a_addr=a_addr||'{\"opaque\":{\"changed\":true}}'::jsonb"+linkWhere,
   "update public.akatsuki_links set a_clock='different-source-clock'"+linkWhere,
   'update public.akatsuki_links set seq=seq+1'+linkWhere,
   "update public.akatsuki_links set orphaned_at='2026-01-03Z'"+linkWhere,
   "update public.akatsuki_requests set src_addr=src_addr-'opaque'"+eventWhere,
   "update public.akatsuki_requests set status='pending'"+eventWhere,
   "update public.akatsuki_requests set reply='{\"unreviewed\":true}'::jsonb"+eventWhere,
   "update public.akatsuki_requests set payload=payload||'{\"deleted\":false}'::jsonb"+eventWhere,
  ];
  for(const prefix of drift)await deny(apply(),{prefix,message:marker('EXACT_SOURCE_CHANGED')});
 });

 await group('refuses full-tuple variants and newer source events independently of titles or row counts',async()=>{
  const variant={...scopeAddress(1),opaque:{version:2,retained:'variant'}};
  const duplicateLink='insert into public.akatsuki_links(id,user_id,a_app,a_addr,b_app,b_addr,kind,seq) values('+[
   lit(uid(9991)),lit(pilotActor.id),"'wf'",json(variant),"'rm'",json({id:uid(1002)}),"'task.upsert'",context.scope.source_seq
  ].join(',')+');';
  await deny(apply(),{prefix:duplicateLink,message:marker('SOURCE_AMBIGUOUS')});
  const conflict=await readPilotEvidence(sql,context,{prefix:duplicateLink});
  assert.deepEqual(conflict.coverage.source_conflicts,['source-ambiguous']);
  const conflictAssessment=assessPilotPlan(plan(conflict,'preserve-only'),conflict);
  assert.equal(conflictAssessment.ready,false);assert.ok(conflictAssessment.blockers.some(b=>b.code==='DEPENDENCIES_UNRESOLVED'));
  const newer='insert into public.akatsuki_requests(seq,user_id,from_app,to_app,kind,src_addr,payload,idempotency_key) values('+[
   sourceSeq(9999),lit(pilotActor.id),"'wf'","'rm'","'task.upsert'",lit(context.scope.source_address)+'::jsonb',json({title:'D2E original candidate',done:false}),"'d2e-newer-source'"
  ].join(',')+');';
  await deny(apply(),{prefix:newer,message:marker('SOURCE_AMBIGUOUS')});
 });

 await group('binds every original row and rejects parent drift or same-count ordinary-task replacement',async()=>{
  await deny(apply(),{prefix:"update public.roadmap_tasks set title='D2E changed parent' where id="+lit(uid(10))+';',message:marker('WITNESS_STALE')});
  const replace='delete from public.roadmap_tasks where id='+lit(uid(3001))+';'+
   'insert into public.roadmap_tasks(id,user_id,parent_id,title,kind,tags) values('+[lit(uid(9992)),lit(pilotActor.id),lit(uid(13)),"'D2E same-count substitute'","'task'","array['personal']"].join(',')+');';
  await deny(apply(),{prefix:replace,message:marker('WITNESS_STALE')});
  for(const id of [context.scope.candidate_id,context.scope.anchor_id])await deny('update public.roadmap_tasks set title='+lit('D2E forbidden task drift')+' where id='+lit(id)+';',
   {code:'42501',message:'RM_HOLD_TARGET_PROTECTED'});
 });

 await group('refuses new candidate dependencies, unknown foreign keys, trigger drift and effective privilege changes',async()=>{
  const dependency='insert into public.akatsuki_links(id,user_id,a_app,a_addr,b_app,b_addr,kind,seq) values('+[
   lit(uid(9993)),lit(pilotActor.id),"'wf'",json(scopeAddress(9993)),"'rm'",json({id:context.scope.candidate_id}),"'task.upsert'",context.scope.source_seq
  ].join(',')+');';
  await deny(apply(),{prefix:dependency,message:marker('DEPENDENCY_BLOCKED')});
  for(const prefix of [
   'alter table public.roadmap_daily_logs add constraint d2e_unreviewed_fk foreign key(id) references public.roadmap_tasks(id) not valid;',
   'alter table public.roadmap_tasks disable trigger rm_hold_task_guard;',
   'grant execute on function ga_private.rm_hold_preserve(uuid,uuid,uuid,text,text) to authenticated;',
   'grant select(before_image) on ga_private.rm_recovery_hold_decisions to authenticated;',
   'create procedure public.d2e_unreviewed_procedure() language sql as $$select 1$$;',
   "create aggregate public.d2e_unreviewed_sum(bigint)(sfunc=pg_catalog.int8pl,stype=bigint,initcond='0');",
  ])await deny(apply(),{prefix,message:marker('CATALOG_DRIFT')});
  const drifted=await readPilotEvidence(sql,context,{prefix:'create procedure public.d2e_unreviewed_capture() language sql as $$select 1$$;'});
  assert.equal(drifted.coverage.catalog_qualified,false,'A current unreviewed catalog cannot become its own trusted baseline');
 });

 await group('current identity and independent admission remain separate from preserve-only planning',async()=>{
  await deny(apply(),{prefix:'update ga_private.roadmap_mirror_access set enabled=true where auth_user_id='+lit(pilotActor.id)+';',code:'42501',message:marker('ADMISSION_MUST_REMAIN_CLOSED')});
  for(const mutation of ['email_confirmed_at=null','is_anonymous=true']){
   const before=await snapshot();
   // The synthetic owner change is made before entering the lock/validation
   // sequence. Its nested statement is rolled back after the exact denial.
   const statement=pilotTransactionSql(context,apply());
   const body=statement.slice('begin;'.length,-'commit;'.length);
   const probe="begin;update auth.users set "+mutation+' where id='+lit(pilotActor.id)+";do $identity$ declare denied boolean:=false;begin begin execute "+lit(body)+";exception when others then if sqlstate<>'42501' or sqlerrm<>'D2E_CURRENT_IDENTITY_REQUIRED' then raise;end if;denied:=true;end;if not denied then raise exception 'Identity unexpectedly accepted';end if;end $identity$;rollback;";
   await sql(probe);await stable(before,'Current identity denial changed application evidence');
  }
  assert.equal(await sql('select jsonb_build_object(\'id\',id,\'confirmed\',email_confirmed_at,\'anonymous\',is_anonymous) from auth.users where id='+lit(pilotActor.id)+';'),originalIdentity);
 });

 await group('faults after validation and after actual hold insertion roll back every decision and beforeimage',async()=>{
  await deny(apply({afterValidation:"raise exception 'D2E_INJECTED_AFTER_VALIDATION' using errcode='P0001';"}),{code:'P0001',message:marker('INJECTED_AFTER_VALIDATION')});
  await deny(apply({afterHold:"raise exception 'D2E_INJECTED_AFTER_HOLD' using errcode='P0001';"}),{code:'P0001',message:marker('INJECTED_AFTER_HOLD')});
  const originalDecision=originalRows['ga_private.rm_recovery_hold_decisions'][0];assert.ok(originalDecision);
  const ledgerDrift="update ga_private.rm_recovery_hold_decisions set review_ref=review_ref||' unexpected D2E mutation' where decision_id="+lit(originalDecision.decision_id)+';';
  await deny(apply({afterHold:ledgerDrift}),{message:marker('UNEXPECTED_LEDGER_CHANGE')});
  await deny(apply(),{prefix:ledgerDrift,message:marker('WITNESS_STALE')});
  const before=await snapshot();await sql(pilotTransactionSql(context,apply(),{commit:false}));await stable(before,'Outer transaction rollback left a hold decision');
  assert.equal(await sql('select count(*) from ga_private.rm_recovery_hold_decisions where task_id='+lit(context.scope.candidate_id)+';'),'0');
 });

 await group('preserves only the exact reviewed candidate using the real private helper and full beforeimage',async()=>{
  await sql(pilotTransactionSql(context,apply()));
  held=freeze(await readPilotEvidence(sql,context));
  assert.equal(held.pins.catalog_digest,catalogBefore);assert.equal(held.pins.dependency_digest,dependencyBefore);
  assert.equal(held.inventory.task_set_digest,reviewed.inventory.task_set_digest);assert.deepEqual(held.inventory,reviewed.inventory);
  assert.deepEqual(held.candidate,reviewed.candidate);assert.deepEqual(held.anchor,reviewed.anchor);assert.deepEqual(held.roots,reviewed.roots);
  assert.deepEqual(held.link,reviewed.link);assert.deepEqual(held.source_event,reviewed.source_event);assert.deepEqual(held.retained_rows,reviewed.retained_rows);
  assert.equal(held.projection.records.find(r=>r.task_id===context.scope.candidate_id).state,'held');
  const audit=JSON.parse(held.hold.before_image);assert.equal(audit.decision_id,preservePlan.decision.decision_id);
  assert.equal(audit.owner_id,pilotActor.id);assert.equal(audit.row_digest,reviewed.candidate.row_digest);
  assert.deepEqual(audit.before_image,JSON.parse(reviewed.candidate.before_image));assert.equal(audit.release_id,null);
  await deny(apply(),{message:marker('WITNESS_STALE')});
 });

 await group('a separate release requires the exact active hold and fresh unchanged witness; failure retains the hold',async()=>{
  releasePlan=plan(held,'release-only');
  const readiness=assessPilotPlan(releasePlan,held);assert.equal(readiness.ready,true,JSON.stringify(readiness));
  const release=options=>pilotActionSql(context,{manifest:releasePlan,expectedEvidence:held,kind:'release-only',...options});
  for(const mutate of [m=>{m.reviewed_evidence.hold.row_digest='0'.repeat(64)},m=>{m.reviewed_evidence.hold.before_image=reviewed.candidate.before_image},m=>{m.reviewed_witness_digest=reviewed.witness_digest}]){
   const manifest=structuredClone(releasePlan);mutate(manifest);await deny(release({manifest}),{message:marker('WITNESS_STALE')});
  }
  const wrong=structuredClone(releasePlan);wrong.decision.hold_decision_id=randomUUID();
  await deny(release({manifest:wrong}),{message:'RM_HOLD_RELEASE_STALE'});
  for(const mutate of [m=>{m.decision.hold_decision_id=null},m=>{m.decision.hold_decision_id='invalid'},m=>{m.decision.decision_id=m.decision.hold_decision_id},m=>{m.decision.review_ref=false}]){
   const manifest=structuredClone(releasePlan);mutate(manifest);await deny(release({manifest}),{code:'42501',message:marker('EXACT_REVIEW_REQUIRED')});
  }
  await deny(release({afterHold:"raise exception 'D2E_INJECTED_AFTER_RELEASE' using errcode='P0001';"}),{code:'P0001',message:marker('INJECTED_AFTER_RELEASE')});
  await sql(pilotTransactionSql(context,release()));
  const after=await readPilotEvidence(sql,context);
  assert.equal(after.hold,null);assert.deepEqual(after.projection,reviewed.projection,'Release must return to unresolved, never ordinary or admitted');
  const audit=JSON.parse(await sql('select to_jsonb(h) from ga_private.rm_recovery_hold_decisions h where decision_id='+lit(preservePlan.decision.decision_id)+';'));
  assert.equal(audit.release_id,releasePlan.decision.decision_id);assert.ok(audit.released_at);assert.equal(audit.release_ref,releasePlan.decision.review_ref);
  assert.equal(audit.row_digest,reviewed.candidate.row_digest);assert.deepEqual(audit.before_image,JSON.parse(reviewed.candidate.before_image));
 });

 await group('released unresolved rows still refuse checked writes and mirror/completion admission',async()=>{
  const before=await snapshot();
  const holds=createRecoveryHolds({client:pilotActor.client});holds.bind(pilotActor.id);await holds.refresh();
  const tasks=JSON.parse(await sql("select jsonb_agg(to_jsonb(t) order by id) from public.roadmap_tasks t where user_id="+lit(pilotActor.id)+';'));
  assert.equal(holds.stateFor(context.scope.candidate_id,tasks).state,'unresolved');
  assert.throws(()=>holds.assertIntent({targetIds:[context.scope.candidate_id]},tasks),{message:'A selected task, affected descendant or destination is read-only. Original records and saved work remain intact.'});
  const target=JSON.parse(reviewed.candidate.before_image);
  const edit=await pilotActor.client.rpc('ga_roadmap_edit_tasks',{p_tasks:[{id:target.id,expected_updated_at:target.updated_at,patch:{title:'Must stay preserved'}}],p_request_id:randomUUID()});
  assert.equal(edit.error?.code,'42501');assert.equal(edit.error.message,'RM_HOLD_REPLAY_TARGET_PROTECTED');assert.equal(edit.data,null);
  for(const table of ['roadmap_mirror_access','roadmap_completion_access'])assert.equal(await sql('select enabled from ga_private.'+table+' where auth_user_id='+lit(pilotActor.id)+';'),'f');
  assert.equal(await sql('select count(*) from ga_private.roadmap_mirror_pairs where task_id in ('+lit(context.scope.candidate_id)+','+lit(context.scope.anchor_id)+');'),'0');
  await stable(before,'Released unresolved refusal changed retained evidence');
 });

 await group('final complete rows, source evidence, 68 untouched candidates, original fixtures and catalog remain exact',async()=>{
  assert.equal(await sql('select '+pilotRowsExpression(tables,{includeLedger:false})+';'),initialRows);
  assert.equal(await sql('select '+pilotClockExpression+';'),initialClock);
  assert.equal(await sql("set search_path='';select "+pilotCatalogDigestExpression+';'),catalogBefore);
  assert.equal(await sql('select '+pilotDependencyDigestExpression(tables)+';'),dependencyBefore);
  const finalRows=JSON.parse(await sql('select '+pilotRowsExpression(tables)+';'));
  for(const [table,original] of Object.entries(originalRows)){
   const retained=new Set(finalRows[table].map(row=>JSON.stringify(row)));
   for(const row of original)assert.ok(retained.has(JSON.stringify(row)),'Original qualified fixture row changed: '+table);
  }
  assert.equal(await sql("select jsonb_agg(to_jsonb(t) order by id) from public.roadmap_tasks t where kind='group' and parent_id is null and title in ('Languages','DX Engineer');"),originalFour);
  assert.equal(await sql('select count(*) from ga_private.rm_recovery_hold_decisions where owner_id='+lit(pilotActor.id)+';'),'1');
  assert.equal(await sql('select count(*) from ga_private.rm_recovery_hold_decisions where owner_id='+lit(pilotActor.id)+' and release_id is null;'),'0');
 });

 return {phase:'RM-A4D2E',scope:'synthetic-disposable',mode,actualServerBaseline:pins.commonplace_commit,
  predecessorDeclaredBaseline:d2dResult.serverBaseline,priorQualification:'complete Commonplace C3C + companion D2D + current Roadmap D2D',groups,
  inventory:{tasks:612,authoritativeLinks:241,unlinkedCandidates:69,roots:4,otherCandidatesUntouched:68},
  preservedDecisions:1,releasedDecisions:1,activeHolds:0,finalCandidateState:'unresolved',admissionEnabled:false,
  catalogUnchanged:true,originalRowsPreserved:true,productionQualified:false,projectionQualified:false,hostedAuthorized:false,
  disposableAccepted:mode==='signed-local'};
}
