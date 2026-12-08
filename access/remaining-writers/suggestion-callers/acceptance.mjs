// Actual retained controller and signed ordinary RPCs on the already composed
// disposable package. Initial incoming events and source admission are fixture
// setup; no suggestion publisher, browser UI, or actual private queue is qualified.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {loadSuggestionCaller,suggestionControllerPins} from './client.mjs';
import {ordinaryAnswerPriorSql,ordinaryAnswerCandidateSql} from './prepare.mjs';

const plain=value=>JSON.parse(JSON.stringify(value));
const queueKey=p=>'rm-suggestion-answer-v1:'+p.owner+':'+p.requestId;

export async function ordinarySuggestionAcceptance(ctx){
 const {op,admin,lit,json,a,b,origin,tokenFor,source,protected:scope}=ctx;
 assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
 assert.equal(op("select current_database()='rm_min_fixture' and current_user='postgres' and session_user='postgres' and current_setting('server_version_num')::int=170006;"),'t');
 assert.equal(scope.owner,a);assert.ok(typeof tokenFor==='function');
 assert.equal(op('select enabled from ga_private.rm_min_sources where id='+lit(scope.sourceId)+' and owner_id='+lit(a)+';'),'t');
 assert.equal(op('select count(*) from ga_private.rm_min_pairs where source_id='+lit(scope.sourceId)+' and owner_id='+lit(a)+' and task_id='+lit(scope.taskId)+' and not source_deleted;'),'1');
 assert.equal(typeof source.withSyntheticRowLockAuthority,'function');
 assert.equal(typeof admin,'function');
 source.enroll(a);source.enroll(b);
 const mount=await loadSuggestionCaller(),trace=ctx.trace??[],firstTrace=trace.length;
 const prefix='sg-caller106-'+randomUUID()+'-',day='2026-12-08',at=new Date().toISOString();
 const cases={},retained=[];
 const rows=(table,where='true')=>JSON.parse(op("select coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text),'[]') from "+table+' r where '+where+';'));
 const tables=['public.roadmap_tasks','public.roadmap_suggestions','public.roadmap_suggestion_answers',
  'public.roadmap_study_sessions','public.akatsuki_requests','public.akatsuki_cursors',
  'public.weekly_focus_entries','public.weekly_focus_history','ga_private.roadmap_answer_receipts',
  'ga_private.roadmap_consumer_received','ga_private.roadmap_consumer_acknowledged',
  'ga_private.rm_min_commands','ga_private.rm_min_suggestion_receipts','ga_private.rm_wf_server_receipts'];
 const witness=()=>Object.fromEntries(tables.map(t=>[t,rows(t)]));
 const sequence=()=>JSON.parse(op("select jsonb_build_object('hub',(select jsonb_build_array(last_value,is_called) from public.akatsuki_seq),'answers',(select jsonb_build_array(last_value,is_called) from public.roadmap_suggestion_answers_id_seq));"));
 const preservedTables=['public.roadmap_tasks','public.weekly_focus_entries','public.weekly_focus_history',
  'ga_private.rm_min_commands','ga_private.rm_min_suggestion_receipts','ga_private.rm_wf_server_receipts'];
 const preserved=Object.fromEntries(preservedTables.map(t=>[t,rows(t)]));
 const oldRows=Object.fromEntries(['public.roadmap_suggestions','public.roadmap_suggestion_answers','public.roadmap_study_sessions',
  'ga_private.roadmap_answer_receipts','ga_private.roadmap_consumer_received','ga_private.roadmap_consumer_acknowledged'].map(t=>[t,rows(t)]));
 const sourceBefore=rows('ga_private.rm_min_sources'),pairsBefore=rows('ga_private.rm_min_pairs');
 const seedSuggestion=(suffix,{owner=a,address=scope.address,taskId=scope.taskId}={})=>{
  const sid=prefix+suffix;
  op('insert into public.roadmap_suggestions(id,user_id,task,rm_task_id,title,say,until) values('+[
   lit(sid),lit(owner),json(address),taskId===null?'null':lit(taskId),lit('Retained ordinary '+suffix),lit('Synthetic ordinary caller'),"now()+interval '1 day'"
  ].join(',')+');');return sid;
 };
 const payload=(sid,action,{seq=null,reason=null,from=seq===null?'rm':'wf',stamp=seq===null?null:at}={})=>({
  suggestion_id:sid,action,reason,from_app:from,seq,day_key:day,at:stamp,
 });
 // Exact original event bytes are fixture setup, not a pretend publication.
 const seedEvent=(sid,action,reason=null,owner=a)=>{
  const p={suggestion_id:sid,action,reason,at,app:'wf'};
  return Number(op('insert into public.akatsuki_requests(seq,user_id,from_app,to_app,kind,src_addr,payload,idempotency_key) values('+[
   "nextval('public.akatsuki_seq')",lit(owner),"'wf'","'rm'","'suggestion.answered'",json({suggestion_id:sid}),json(p),lit('wf:ans:'+sid)
  ].join(',')+') returning seq;'));
 };
 function client(owner=a,fault={}){
  const storage=new Map([['akatsuki_outbox_rm','opaque older hub queue'],['offline-pack','retained offline work'],
   ['rm-suggestion-answer-v1:'+b+':'+randomUUID(),'opaque foreign answer queue']]);
  return mount({origin,owner,token:tokenFor(owner),storage,trace,fault});
 }
 function save(c,p){
  const intent=c.answers.prepare(p),key=queueKey(intent);
  // Retained queues can have different JSON formatting. The source must read
  // their original bytes; only its own confirmed acknowledgement removes them.
  const raw=JSON.stringify(plain(intent),null,2)+'\n';c.storage.set(key,raw);
  return {intent,key,raw};
 }
 async function held(c,saved,code){
  const before=witness(),n=trace.length;
  await assert.rejects(()=>c.answers.run(c.answers.list().find(p=>p.requestId===saved.intent.requestId)),e=>e?.code===code);
  assert.equal(c.storage.get(saved.key),saved.raw);assert.deepEqual(witness(),before);
  assert.ok(trace.length>n,'Hold must reach the real signed endpoint');
  assert.ok(trace.slice(n).every(r=>!['/rpc/akatsuki_publish','/rpc/ga_roadmap_ack_consumer_event'].includes(r.path)));
  retained.push({c,saved});
 }
 async function finish(c,saved){
  const result=await c.answers.run(c.answers.list().find(p=>p.requestId===saved.intent.requestId));
  await c.answers.confirm(result);c.answers.acknowledge(result);
  assert.equal(c.storage.has(saved.key),false);return plain(result);
 }
 function checkUnrelatedStorage(c){
  assert.equal(c.storage.get('akatsuki_outbox_rm'),'opaque older hub queue');
  assert.equal(c.storage.get('offline-pack'),'retained offline work');
  assert.ok([...c.storage].some(([key,value])=>key.startsWith('rm-suggestion-answer-v1:'+b+':')&&value==='opaque foreign answer queue'));
 }
 const consumerGateWhere='auth_user_id in ('+[a,b].map(lit).join(',')+") and from_app='wf' and kind='suggestion.answered'";
 function closeSyntheticConsumerGates(){
  assert.equal(op('select count(*) from ga_private.roadmap_consumer_access;'),'2');
  assert.equal(op('select count(*) from ga_private.roadmap_consumer_access where '+consumerGateWhere+' and enabled;'),'2');
  op('update ga_private.roadmap_consumer_access set enabled=false where '+consumerGateWhere+' and enabled;');
  assert.equal(op('select count(*) from ga_private.roadmap_consumer_access where enabled;'),'0');
  cases.syntheticConsumerAdmissionsClosed=true;
 }

 // Check PostgreSQL's actual scanner and the full source-pinned expression.
 // REL_17_6 scan.l explicitly maps E'\\v' to vertical tab; documentation's
 // abbreviated escape table is not evidence that it means the letter v.
 const escapeBytes=JSON.parse(op(String.raw`select jsonb_build_object(
 'verticalTabHex',encode(convert_to(E'\v','UTF8'),'hex'),
 'verticalTabMatchesCodepoint',E'\v'=chr(11),
 'unicodeEscapeMatches',E'\v'=E'\u000b',
 'literalVHex',encode(convert_to('v','UTF8'),'hex'));`));
 assert.deepEqual(escapeBytes,{verticalTabHex:'0b',verticalTabMatchesCodepoint:true,unicodeEscapeMatches:true,literalVHex:'76'});
 const whitespacePoints=[0x0009,0x000a,0x000b,0x000c,0x000d,0x0020,0x00a0,0x1680,
  0x2000,0x2001,0x2002,0x2003,0x2004,0x2005,0x2006,0x2007,0x2008,0x2009,0x200a,
  0x2028,0x2029,0x202f,0x205f,0x3000,0xfeff];
 const normalizationInputs=whitespacePoints.flatMap(point=>{
  const character=String.fromCodePoint(point);return [character,character+'v'+character,'v'+character+'v'];
 }).concat('v');
 assert.equal(typeof source.reasonTrim,'string');
 const normalization=JSON.parse(op('select jsonb_agg(jsonb_build_array(n,'+source.reasonTrim+') order by n) from (values '+
  normalizationInputs.map((reason,n)=>'('+n+','+json({reason})+')').join(',')+') samples(n,payload);'));
 assert.deepEqual(normalization,normalizationInputs.map((reason,n)=>[n,reason.trim()||null]));
 cases.postgresVerticalTabEscapeVerified=true;cases.pinnedSourceReasonNormalizationParity=true;

 // The exact legacy Auth row lock needs UPDATE authority absent from the
 // unchanged managed profile. A real refusal precedes every positive case.
 const dismiss=seedSuggestion('local-dismiss'),baseline=client(),baselineSaved=save(baseline,payload(dismiss,'dismiss'));
 await held(baseline,baselineSaved,'42501');retained.pop();
 cases.originalAuthRowLockProfileHeld=true;

 await source.withSyntheticRowLockAuthority(async()=>{
  const dismissed=await finish(baseline.reload(),baselineSaved);
  assert.equal(dismissed.outcome,'applied');assert.equal(dismissed.row.answer,'dismiss');
  assert.equal(rows('public.roadmap_suggestion_answers','suggestion_id='+lit(dismiss)).length,1);
  cases.protectedLocalDismiss=true;checkUnrelatedStorage(baseline);

  const start=seedSuggestion('local-start'),fault={loseAnswer:true};let c=client(a,fault);
  const saved=save(c,payload(start,'start')),beforeStart=rows('public.roadmap_study_sessions','task_id='+lit(scope.taskId)+' and day_key='+lit(day));
  assert.deepEqual(beforeStart,[],'A fresh fixture day is required for ordinary start');
  await assert.rejects(()=>c.answers.run(saved.intent),e=>e?.code==='FIXTURE_LOST_SUGGESTION_COMMIT');
  assert.equal(fault.answerLost,true);assert.equal(c.storage.get(saved.key),saved.raw);
  const committed=witness(),clockAfterStart=sequence();
  assert.equal(rows('public.roadmap_study_sessions','task_id='+lit(scope.taskId)+' and day_key='+lit(day)).length,1);
  assert.equal(rows('public.roadmap_suggestion_answers','suggestion_id='+lit(start)).length,1);
  c=c.reload();const started=await finish(c,saved);
  assert.equal(started.outcome,'applied');assert.equal(started.row.answer,'start');
  assert.deepEqual(witness(),committed);assert.deepEqual(sequence(),clockAfterStart);checkUnrelatedStorage(c);
  cases.protectedLocalStart=true;cases.committedAnswerLossReloadReplayed=true;

  const miss=seedSuggestion('local-miss'),missClient=client(),missSaved=save(missClient,payload(miss,'skip'));
  const missed=await finish(missClient,missSaved);
  assert.equal(missed.row.answer,'skip');assert.equal(missed.row.reason,null);assert.equal(missed.row.missed,true);
  cases.protectedLocalNoReasonSkip=true;

  // An already-answered suggestion retains its earlier answer. This receipt
  // records the attempted answer; it must not start a new study session.
  const earlierRow=rows('public.roadmap_suggestions','id='+lit(dismiss)),sessions=rows('public.roadmap_study_sessions');
  const alreadyClient=client(),alreadySaved=save(alreadyClient,payload(dismiss,'start'));
  assert.equal((await finish(alreadyClient,alreadySaved)).outcome,'already_answered');
  assert.deepEqual(rows('public.roadmap_suggestions','id='+lit(dismiss)),earlierRow);assert.deepEqual(rows('public.roadmap_study_sessions'),sessions);
  cases.earlierAnswerAndSessionRetained=true;

  // A server ACK is a real no-reply receipt. Lose its committed response and
  // recover with the same saved request, without allocating any new sequence.
  const incoming=seedSuggestion('incoming-dismiss'),seq=seedEvent(incoming,'dismiss'),ackFault={loseAck:true};
  let incomingClient=client(a,ackFault);const incomingSaved=save(incomingClient,payload(incoming,'dismiss',{seq}));
  const received=await incomingClient.answers.run(incomingSaved.intent),beforeAck=sequence();
  await assert.rejects(()=>incomingClient.answers.confirm(received),e=>e?.code==='FIXTURE_LOST_SUGGESTION_COMMIT');
  assert.equal(ackFault.ackLost,true);assert.equal(incomingClient.storage.get(incomingSaved.key),incomingSaved.raw);
  const ackCommitted=witness();assert.deepEqual(sequence(),beforeAck);
  const event=rows('public.akatsuki_requests','seq='+seq)[0];
  assert.equal(event.status,'delivered');assert.equal(event.reply,null);assert.equal(event.reply_seq,null);
  const ack=rows('ga_private.roadmap_consumer_acknowledged','auth_user_id='+lit(a)+' and seq='+seq);
  assert.equal(ack.length,1);assert.deepEqual(ack[0].result,{seq,kind:'suggestion.answered',status:'delivered',outcome:'applied',replayed:false});
  incomingClient=incomingClient.reload();assert.equal((await finish(incomingClient,incomingSaved)).outcome,'applied');
  assert.deepEqual(witness(),ackCommitted);assert.deepEqual(sequence(),beforeAck);checkUnrelatedStorage(incomingClient);
  cases.realIncomingReceiptAndNoReplyAck=true;cases.committedAckLossReloadWithoutSequenceAdvance=true;

  const unicode=seedSuggestion('unicode-miss'),rawWhitespace='\n\t\u00a0\ufeff ',unicodeSeq=seedEvent(unicode,'skip',rawWhitespace);
  const unicodeClient=client(),unicodeSaved=save(unicodeClient,payload(unicode,'skip',{seq:unicodeSeq,reason:rawWhitespace}));
  assert.equal(unicodeSaved.intent.payload.reason,null);
  op(ordinaryAnswerPriorSql);
  try{await held(unicodeClient,unicodeSaved,'42501');retained.pop()}
  finally{op(ordinaryAnswerCandidateSql)}
  const unicodeResult=await finish(unicodeClient,unicodeSaved);
  assert.equal(unicodeResult.row.reason,null);assert.equal(unicodeResult.row.missed,true);
  assert.equal(rows('public.roadmap_suggestion_answers','suggestion_id='+lit(unicode)).length,1);
  cases.predecessorWhitespaceMismatchReproduced=true;cases.reviewedWhitespaceOrdinarySkip=true;

  // The letter v remains a nonblank reason. A real vertical tab is whitespace
  // in both the retained browser controller and unchanged candidate37.
  const literalV=seedSuggestion('literal-v'),literalVSeq=seedEvent(literalV,'skip','v'),literalVClient=client();
  await held(literalVClient,save(literalVClient,payload(literalV,'skip',{seq:literalVSeq,reason:'v'})),'42501');
  assert.equal(rows('public.akatsuki_requests','seq='+literalVSeq)[0].status,'pending');
  cases.literalVReasonedSkipHeld=true;
  const verticalTab=seedSuggestion('vertical-tab'),verticalTabSeq=seedEvent(verticalTab,'skip','\u000b'),verticalTabClient=client();
  const verticalTabSaved=save(verticalTabClient,payload(verticalTab,'skip',{seq:verticalTabSeq,reason:'\u000b'}));
  assert.equal(verticalTabSaved.intent.payload.reason,null);
  const verticalTabResult=await finish(verticalTabClient,verticalTabSaved);
  assert.equal(verticalTabResult.normalized.reason,null);assert.equal(verticalTabResult.row.reason,null);
  assert.equal(verticalTabResult.row.answer,'skip');assert.equal(verticalTabResult.row.missed,true);
  const verticalTabEvent=rows('public.akatsuki_requests','seq='+verticalTabSeq)[0];
  assert.equal(verticalTabEvent.payload.reason,'\u000b');assert.equal(verticalTabEvent.status,'delivered');
  assert.equal(verticalTabEvent.reply,null);assert.equal(verticalTabEvent.reply_seq,null);
  assert.equal(rows('public.roadmap_suggestion_answers','suggestion_id='+lit(verticalTab)).length,1);
  assert.equal(rows('ga_private.roadmap_consumer_acknowledged','auth_user_id='+lit(a)+' and seq='+verticalTabSeq).length,1);
  cases.verticalTabOrdinarySkipAcknowledged=true;

  for(const incoming of [false,true]){
   const sid=seedSuggestion(incoming?'incoming-reasoned-hold':'local-reasoned-hold'),reason='Keep this original parking reason';
   const n=incoming?seedEvent(sid,'skip',reason):null,testClient=client();
   await held(testClient,save(testClient,payload(sid,'skip',{seq:n,reason})),'42501');
   assert.equal(rows('public.roadmap_suggestion_answers','suggestion_id='+lit(sid)).length,0);
   if(incoming)assert.equal(rows('public.akatsuki_requests','seq='+n)[0].status,'pending');
  }
  cases.reasonedSkipQueuesHeldWithoutUncheckedPublish=true;

  const unknown=prefix+'unknown',unknownSeq=seedEvent(unknown,'dismiss'),unknownClient=client();
  const unknownResult=await finish(unknownClient,save(unknownClient,payload(unknown,'dismiss',{seq:unknownSeq})));
  assert.equal(unknownResult.outcome,'unknown');assert.equal(unknownResult.row,null);
  assert.equal(rows('public.roadmap_suggestions','id='+lit(unknown)).length,0);
  assert.equal(rows('ga_private.roadmap_consumer_acknowledged','auth_user_id='+lit(a)+' and seq='+unknownSeq)[0].result.outcome,'unknown');
  cases.unknownHistoryAcknowledgedWithoutRecreation=true;

  const foreign=seedSuggestion('foreign',{owner:b,address:{board_id:'rm'},taskId:null}),foreignBefore=rows('public.roadmap_suggestions','id='+lit(foreign));
  const foreignSeq=seedEvent(foreign,'dismiss',null,b),foreignClient=client();
  await held(foreignClient,save(foreignClient,payload(foreign,'dismiss',{seq:foreignSeq})),'42501');
  assert.deepEqual(rows('public.roadmap_suggestions','id='+lit(foreign)),foreignBefore);
  cases.foreignStoredEventHeld=true;

  const legacy=prefix+'legacy-receipt',legacySeq=seedEvent(legacy,'dismiss'),legacyClient=client();
  const legacySaved=save(legacyClient,payload(legacy,'dismiss',{seq:legacySeq}));
  op('insert into ga_private.roadmap_answer_receipts(auth_user_id,request_id,seq,payload,outcome,effect) values('+[
   lit(a),lit(legacySaved.intent.requestId),legacySeq,json(plain(legacySaved.intent.payload)),"'unknown'","null"
  ].join(',')+');\n'+
  'insert into ga_private.roadmap_consumer_received(auth_user_id,seq,evidence,receipt_id,outcome,effect,normalized) select '+
   [lit(a),legacySeq,'ga_private.roadmap_hub_evidence(q)',lit(legacySaved.intent.requestId),"'unknown'","'null'::jsonb",'null'].join(',')+
   ' from public.akatsuki_requests q where user_id='+lit(a)+' and seq='+legacySeq+';');
  const legacyBefore=witness(),legacyClock=sequence();
  // Hasql-transaction 1.0.1.4 (used by PostgREST 12.2.3) retries 40001
  // indefinitely. First prove the exact SQL refusal independently of HTTP.
  admin([
   'begin;','set local role authenticated;',
   'set local request.jwt.claims='+lit(JSON.stringify({sub:a,role:'authenticated',is_anonymous:false}))+';',
   'do $legacy_control$ declare refused boolean:=false;begin',
   ' begin',
   '  perform public.ga_roadmap_receive_suggestion_event('+legacySeq+','+lit(legacySaved.intent.requestId)+'::uuid,'+lit(day)+');',
   " exception when sqlstate '40001' then",
   "  if sqlerrm is distinct from 'legacy normalized answer requires reconciliation' then raise;end if;",
   '  refused:=true;',' end;',
   " if not refused then raise exception 'LEGACY_RECONCILIATION_REFUSAL_NOT_OBSERVED';end if;",
   'end $legacy_control$;','rollback;',
  ].join('\n'));
  assert.deepEqual(witness(),legacyBefore);assert.deepEqual(sequence(),legacyClock);
  assert.equal(legacyClient.storage.get(legacySaved.key),legacySaved.raw);
  cases.legacySqlReconciliationRefusal=true;
  const legacyTraceStart=trace.length;
  try{
   await assert.rejects(()=>legacyClient.answers.run(legacyClient.answers.list().find(p=>p.requestId===legacySaved.intent.requestId)),error=>{
    const attempts=trace.slice(legacyTraceStart);
    return error?.code===''&&attempts.length===1&&attempts[0].actor==='rm-suggestion'&&attempts[0].owner===a&&
     attempts[0].method==='POST'&&attempts[0].path==='/rpc/ga_roadmap_receive_suggestion_event'&&attempts[0].status===0&&
     attempts[0].timeout===true&&attempts[0].errorName==='TimeoutError'&&attempts[0].signalAborted===true&&attempts[0].signalReason==='TimeoutError';
   });
   assert.equal(legacyClient.storage.get(legacySaved.key),legacySaved.raw);
   assert.deepEqual(witness(),legacyBefore);assert.deepEqual(sequence(),legacyClock);
   assert.ok(trace.slice(legacyTraceStart).every(r=>!['/rpc/akatsuki_publish','/rpc/ga_roadmap_ack_consumer_event'].includes(r.path)));
   cases.legacyTransportTimeoutRetained=true;
  }finally{
   // The client deadline alone does not stop the server retry. The existing
   // source gate is checked first; disabling only these new fixture gates
   // makes the next transaction refuse with non-retried 42501.
   closeSyntheticConsumerGates();
  }
  // Reuse the exact original saved bytes. held() records this queue once,
  // after both the timeout and the post-closure refusal have preserved it.
  await held(legacyClient,legacySaved,'42501');
  cases.legacyGateClosedReplayHeld=true;
  assert.equal(rows('ga_private.roadmap_consumer_acknowledged','auth_user_id='+lit(a)+' and seq='+legacySeq).length,0);
  cases.legacyReceiptNotAdopted=true;

  // Do not revoke/re-enable the active source needed by the checked caller.
  // Exercise a historical association only when the retained fixture has one.
  const retired=JSON.parse(op("select coalesce((select to_jsonb(sg) from public.roadmap_suggestions sg join ga_private.rm_min_sources s on s.owner_id=sg.user_id and not s.enabled join ga_private.rm_min_pairs p on p.source_id=s.id and p.owner_id=s.owner_id join public.roadmap_tasks t on t.id=p.task_id and t.user_id=sg.user_id where sg.user_id="+lit(a)+" and sg.rm_task_id=p.task_id and sg.task=s.address and sg.answered_at is null and sg.answer is null and sg.done_at is null limit 1),'null');"));
  if(retired){const retiredClient=client();await held(retiredClient,save(retiredClient,payload(retired.id,'dismiss')),'42501')}
  cases.retiredSourceCallerExercised=!!retired;
 });

 assert.equal(op('select count(*) from ga_private.roadmap_consumer_access where enabled;'),'0');
 assert.equal(cases.syntheticConsumerAdmissionsClosed,true);

 for(const {c,saved} of retained){assert.equal(c.storage.get(saved.key),saved.raw);checkUnrelatedStorage(c)}
 assert.deepEqual(rows('ga_private.rm_min_sources'),sourceBefore);assert.deepEqual(rows('ga_private.rm_min_pairs'),pairsBefore);
 for(const table of preservedTables)assert.deepEqual(rows(table),preserved[table],table);
 for(const [table,earlier] of Object.entries(oldRows)){
  const current=new Set(rows(table).map(row=>JSON.stringify(row)));
  for(const row of earlier)assert.ok(current.has(JSON.stringify(row)),'Changed prior ordinary row: '+table);
 }
 const requests=trace.slice(firstTrace).filter(r=>r.actor==='rm-suggestion');
 assert.ok(requests.length);assert.ok(requests.every(r=>r.path!=='/rpc/akatsuki_publish'));
 const counters={signedRequests:requests.length,retainedHeldQueues:retained.length,sourceNormalizationCases:normalizationInputs.length,
  answerHistoryRows:rows('public.roadmap_suggestion_answers','suggestion_id like '+lit(prefix+'%')).length,
  exactNoReplyAcknowledgements:rows('ga_private.roadmap_consumer_acknowledged').filter(r=>r.result?.kind==='suggestion.answered').length};
 const result={cases,counters,controllerPins:suggestionControllerPins,
  exactRetainedController:true,realSignedPostgREST:true,fullContainmentInstalled:true,
  syntheticAuthRowLockLease:true,actualAuthRowLockAuthorityQualified:false,
  legacyErrorDeliveryQualified:false,
  incomingEventsFixtureSeeded:true,suggestionPublisherQualified:false,ordinaryUiQualified:false,
  allWhitespaceEndToEndQualified:false,actualPrivateQueuesQualified:false,oldClientQuiescenceVerified:false,
  productionQualified:false,installationAuthorized:false,activationAuthorized:false};
 console.log(JSON.stringify({status:'PASS_ORDINARY_SUGGESTION_CALLERS',...result}));
 return result;
}
