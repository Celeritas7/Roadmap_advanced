// Real source26 publication on the complete disposable package. Only this
// fixture's newly introduced offers/banner are replaced; old history stays.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {suggestionRowPriorSql,suggestionRowCandidateSql} from './prepare.mjs';

const target=Object.freeze({kind:'document',doc:'roadmap_now',path:'suggestion',key:''});
const reasons=Object.freeze(['not doable here','not enough time']);
const ordinaryFields=['answer','reason','answer_app','answered_at','missed'];
const withoutAnswer=row=>Object.fromEntries(Object.entries(row).filter(([key])=>!ordinaryFields.includes(key)));

export async function publicationControls(ctx){
 const {op,admin,lit,json,a,b,origin,tokenFor,source,publication,protected:scope}=ctx;
 assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
 assert.equal(op("select current_database()='rm_min_fixture' and current_user='postgres' and session_user='postgres' and current_setting('server_version_num')::int=170006;"),'t');
 assert.equal(op("select has_column_privilege('postgres','auth.users','id','UPDATE') and not has_table_privilege('postgres','auth.users','UPDATE');"),'t',
  'Publication controls require the explicit synthetic Auth row-lock lease');
 assert.equal(scope.owner,a);assert.notEqual(a,b);
 for(const value of [op,admin,lit,json,tokenFor,source?.witness,publication?.witness])assert.equal(typeof value,'function');
 const publicationBefore=publication.witness();
 assert.equal(publicationBefore.legacy_candidate_applied,true);
 assert.equal(op('select enabled from ga_private.roadmap_publication_access where auth_user_id='+lit(a)+';'),'t');
 assert.equal(op('select count(*) from ga_private.roadmap_publication_access where auth_user_id='+lit(b)+' and enabled;'),'0');
 const prefix='sg-ui107-'+randomUUID()+'-',trace=ctx.trace??[],traceStart=trace.length,cases={};
 const createdSuggestionIds=[],requestIds=[],requests=[];
 const rows=(table,where='true')=>JSON.parse(op("select coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text),'[]') from "+table+' r where '+where+';'));
 const fixedTables=[
  'public.roadmap_tasks','public.roadmap_suggestion_answers','public.roadmap_study_sessions',
  'public.weekly_focus_entries','public.weekly_focus_history','public.akatsuki_requests',
  'public.akatsuki_cursors','public.akatsuki_links','public.akatsuki_places',
  'ga_private.rm_min_roots','ga_private.rm_min_sources','ga_private.rm_min_permits',
  'ga_private.rm_min_pairs','ga_private.rm_min_receipts','ga_private.rm_min_commands',
  'ga_private.rm_min_suggestion_receipts','ga_private.rm_wf_server_receipts',
  'ga_private.roadmap_answer_receipts','ga_private.roadmap_study_sources','ga_private.roadmap_study_report_receipts',
  'ga_private.roadmap_consumer_access','ga_private.roadmap_consumer_received','ga_private.roadmap_consumer_acknowledged',
  'ga_private.roadmap_publication_access','ga_private.roadmap_shared_access',
  'ga_private.roadmap_mirror_access','ga_private.roadmap_mirror_pairs',
 ];
 const changingTables=['public.roadmap_suggestions','public.akatsuki_state',
  'ga_private.roadmap_publication_receipts','ga_private.roadmap_shared_receipts'];
 const readTables=names=>JSON.parse(op('select jsonb_build_object('+names.map(table=>lit(table)+
  ",(select coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text),'[]') from "+table+' r)').join(',')+');'));
 const witness=()=>readTables([...fixedTables,...changingTables]);
 const sequence=()=>JSON.parse(op("select jsonb_build_object('hub',(select jsonb_build_array(last_value,is_called) from public.akatsuki_seq),'answers',(select jsonb_build_array(last_value,is_called) from public.roadmap_suggestion_answers_id_seq));"));
 const baseline=readTables([...fixedTables,...changingTables]),initialClock=sequence();
 const fixed=Object.fromEntries(fixedTables.map(table=>[table,baseline[table]]));
 const row=id=>{const result=rows('public.roadmap_suggestions','id='+lit(id));assert.equal(result.length,1);return result[0]};
 const rowFence=()=>JSON.parse(op("select to_jsonb(p) from pg_proc p where p.oid='ga_private.rm_min_suggestion_row_fence()'::regprocedure;"));
 const candidateFence=rowFence();
 async function send(path,body,{owner=a,method='POST'}={}){
  assert.ok(path.startsWith('/rpc/ga_roadmap_publication_')||path==='/rpc/ga_roadmap_answer_local_suggestion'||path.startsWith('/roadmap_suggestions?'));
  assert.ok(owner===a||owner===b);assert.ok(['POST','PATCH'].includes(method));
  const response=await fetch(origin+path,{method,headers:{authorization:'Bearer '+tokenFor(owner),
   'content-type':'application/json',accept:'application/json',prefer:'return=representation','x-akatsuki-app':'rm'},
   body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(15000)});
  const data=await response.json();
  trace.push({actor:'rm-publication-control',owner,method,path,status:response.status});
  return {status:response.status,ok:response.ok,data};
 }
 const good=result=>{assert.equal(result.status,200,JSON.stringify(result.data));return result.data};
 const read=async()=>{
  const value=good(await send('/rpc/ga_roadmap_publication_read',{}));
  assert.equal(value.protocol,'roadmap.publication.v1');assert.equal(value.owner,a);assert.match(value.revision,/^[0-9a-f]{32}$/);
  assert.equal(value.banner.protocol,'roadmap.shared.v1');assert.equal(value.banner.owner,a);assert.deepEqual(value.banner.target,target);
  return value;
 };
 async function refused(work,message,{answerInsert=false}={}){
  const before=witness(),clock=sequence(),response=await work();
  assert.equal(response.status,403,JSON.stringify(response.data));assert.equal(response.data.code,'42501');
  if(message)assert.equal(response.data.message,message);
  assert.deepEqual(witness(),before,'Refused request committed application or receipt changes');
  const after=sequence();assert.deepEqual(after.hub,clock.hub);
  if(!answerInsert)assert.deepEqual(after.answers,clock.answers);
  // PostgreSQL sequence allocation is not transactional. A rejected source17
  // log insert may consume an ID, but cannot leave a row, receipt or effect.
  else assert.ok(after.answers[0]>=clock.answers[0]);
  return response;
 }

 const initial=await read();
 assert.equal(initial.banner.record,null,'This fixture must create its own combined banner');
 const task=rows('public.roadmap_tasks','id='+lit(scope.taskId)+' and user_id='+lit(a));assert.equal(task.length,1);
 assert.equal(task[0].done,false);assert.ok(task[0].tags.includes('wf'));
 const firstId=prefix+'original';createdSuggestionIds.push(firstId);
 op('insert into public.roadmap_suggestions(id,user_id,task,rm_task_id,title,level,ctx,tone_step,say,made_at,until) values('+
  [lit(firstId),lit(a),json(scope.address),lit(scope.taskId),lit(task[0].title),'null',"'{}'::jsonb",0,
   lit('Synthetic publication original'), 'clock_timestamp()',"clock_timestamp()+interval '45 minutes'"].join(',')+');');
 let current=await read();assert.equal(current.suggestion.id,firstId);
 for(const [index,reason] of reasons.entries()){
  const before=current,previous=row(before.suggestion.id),id=prefix+'published-'+index,requestId=randomUUID();
  assert.equal(previous.answer,null);assert.equal(previous.answered_at,null);assert.equal(previous.answer_app,null);
  const proposal={id,task:scope.address,rm_task_id:scope.taskId,task_updated_at:task[0].updated_at,
   title:task[0].title,level:null,ctx:{syntheticPublication:index},tone_step:0,
   say:'Synthetic reviewed publication '+index,
   until:JSON.parse(op("select to_jsonb(clock_timestamp()+interval '45 minutes');"))};
  const request={p_expected_revision:before.revision,p_change:{op:'publish',replace_reason:reason,suggestion:proposal},p_request_id:requestId};
  requests.push(request);requestIds.push(requestId);
  op(suggestionRowPriorSql);
  try{
   await refused(()=>send('/rpc/ga_roadmap_publication_write',request),'RM_SUGGESTION_CHECKED_EFFECT_REQUIRED');
   assert.equal(rows('public.roadmap_suggestions','id='+lit(id)).length,0);
  }finally{op(suggestionRowCandidateSql);assert.deepEqual(rowFence(),candidateFence)}
  const saved=good(await send('/rpc/ga_roadmap_publication_write',request));
  assert.equal(saved.protocol,'roadmap.publication.v1');assert.equal(saved.owner,a);assert.equal(saved.request_id,requestId);
  assert.equal(saved.expected_revision,request.p_expected_revision);assert.deepEqual(saved.change,request.p_change);
  assert.equal(saved.status,'saved');assert.equal(saved.replayed,false);assert.equal(saved.applied_revision,saved.current.revision);
  assert.notEqual(saved.current.revision,before.revision);
  createdSuggestionIds.push(id);current=await read();assert.deepEqual(current,saved.current);
  const replaced=row(previous.id),published=row(id);
  assert.deepEqual(withoutAnswer(replaced),withoutAnswer(previous));
  assert.equal(replaced.answer,'skip');assert.equal(replaced.reason,reason);assert.equal(replaced.answer_app,'rm');
  assert.equal(replaced.missed,false);assert.ok(Number.isFinite(Date.parse(replaced.answered_at)));
  assert.equal(replaced.answered_at,published.made_at,'Replacement and insertion must share the source26 instant');
  assert.deepEqual(current.suggestion,published);assert.equal(published.user_id,a);
  assert.equal(published.rm_task_id,scope.taskId);assert.deepEqual(published.task,scope.address);
  for(const key of ['title','level','ctx','tone_step','say'])assert.deepEqual(published[key],proposal[key]);
  assert.equal(Date.parse(published.until),Date.parse(proposal.until));
  for(const key of [...ordinaryFields,'done_at'])assert.equal(published[key],null);
  const bannerValue=Object.fromEntries(['id','task','title','level','say','tone_step','made_at','until'].map(key=>[key,published[key]]));
  assert.deepEqual(current.banner.record.value,bannerValue);assert.equal(current.banner.record.deleted_at,null);
  assert.equal(current.banner.record.owner_app,'rm');assert.equal(current.banner.record.updated_by,'rm');
  const where='auth_user_id='+lit(a)+' and request_id='+lit(requestId);
  const publicationReceipt=rows('ga_private.roadmap_publication_receipts',where),sharedReceipt=rows('ga_private.roadmap_shared_receipts',where);
  assert.equal(publicationReceipt.length,1);assert.equal(sharedReceipt.length,1);
  assert.equal(publicationReceipt[0].expected_revision,before.revision);assert.deepEqual(publicationReceipt[0].change,request.p_change);
  assert.equal(publicationReceipt[0].applied_revision,current.revision);
  assert.deepEqual(sharedReceipt[0].target,target);assert.deepEqual(sharedReceipt[0].change,{op:'put',value:bannerValue});
  assert.equal(sharedReceipt[0].expected_revision,before.banner.revision);assert.equal(sharedReceipt[0].applied_revision,current.banner.revision);
  assert.equal(publicationReceipt[0].created_at,sharedReceipt[0].created_at,'Both exact receipts belong to the coupled transaction');
  assert.deepEqual(readTables(fixedTables),fixed,'Publication must not create an answer, session, WF mutation or checked command');
  const committed=witness(),clock=sequence(),replay=good(await send('/rpc/ga_roadmap_publication_write',request));
  assert.deepEqual(replay,{...saved,replayed:true,current});
  assert.deepEqual(witness(),committed);assert.deepEqual(sequence(),clock);
 }
 cases.publicationBothPredecessorNoFitRefusals=true;
 cases.publicationBothExactNoFitReplacements=true;
 cases.publicationCombinedBannerAndReceipts=true;
 cases.publicationExactRequestReplayWithoutSequenceAdvance=true;

 // These are the same two strings, sent through the real local wrapper and
 // unchanged source17 answer writer. The separate log fence must refuse them
 // before it can create the old unchecked task.skipped follow-up.
 for(const reason of reasons){
  await refused(()=>send('/rpc/ga_roadmap_answer_local_suggestion',{
   p_payload:{suggestion_id:current.suggestion.id,action:'skip',reason,from_app:'rm',seq:null,day_key:'2026-12-08',at:null},
   p_request_id:randomUUID(),
  }),'RM_SUGGESTION_CHECKED_ANSWER_REQUIRED',{answerInsert:true});
 }
 cases.publicationReasonsStillRefusedByOrdinaryAnswerLog=true;

 const rowPath='/roadmap_suggestions?user_id=eq.'+a+'&id=eq.'+encodeURIComponent(current.suggestion.id);
 const change={answer:'skip',reason:reasons[0],answer_app:'rm',answered_at:new Date().toISOString(),missed:false};
 await refused(()=>send(rowPath,{...change,answer_app:'wf'},{method:'PATCH'}),'RM_SUGGESTION_CHECKED_EFFECT_REQUIRED');
 await refused(()=>send(rowPath,{...change,reason:reasons[0]+' '},{method:'PATCH'}),'RM_SUGGESTION_CHECKED_EFFECT_REQUIRED');
 const beforeForeign=witness(),foreignClock=sequence();
 assert.deepEqual(good(await send(rowPath,change,{owner:b,method:'PATCH'})),[]);
 assert.deepEqual(witness(),beforeForeign);assert.deepEqual(sequence(),foreignClock);
 cases.publicationRowBranchKeepsExactAppAndReason=true;cases.publicationRowOwnerPolicyRetained=true;

 // These two classifications are distinct in the retained policy. Establish
 // them only inside a rolled-back fixture transaction: command-only scope5
 // remains held; an exact active source plus command is scope7 and keeps the
 // ordinary no-fit row transition. Neither synthetic command is published or
 // retained, and this control does not bypass the separate answer-log fence.
 const scopeBefore=witness(),scopeClock=sequence(),onlyId=prefix+'scope5',combinedId=prefix+'scope7';
 const unrelated={board_id:prefix+'other',item_key:'unreviewed',sub_id:'unreviewed'};
 admin([
  'begin;set local role postgres;',
  'set local request.jwt.claims='+lit(JSON.stringify({sub:a,role:'authenticated',is_anonymous:false}))+';',
  'insert into public.roadmap_suggestions(id,user_id,task,rm_task_id,title,say,until) values '+
   '('+[lit(onlyId),lit(a),json(unrelated),'null',lit('Synthetic scope5'),lit('Rollback-only policy control'),"now()+interval '1 hour'"].join(',')+'),'+
   '('+[lit(combinedId),lit(a),json(scope.address),lit(scope.taskId),lit(task[0].title),lit('Rollback-only policy control'),"now()+interval '1 hour'"].join(',')+');',
  'insert into ga_private.rm_min_commands(owner_id,request_id,source_id,task_id,base_seq,kind,address,payload) values '+
   [[onlyId,9007199254740990],[combinedId,9007199254740991]].map(([id,seq])=>'('+[
    lit(a),lit(randomUUID()),lit(scope.sourceId),lit(scope.taskId),seq,"'task.done'",json(scope.address),json({suggestion_id:id})
   ].join(',')+')').join(',')+';',
  'set local role authenticated;',
  'do $policy$ declare prior_row jsonb;next_row jsonb;refused boolean:=false;begin',
  ' if ga_private.rm_min_suggestion_class('+[lit(a),lit(onlyId),'null',json(unrelated)].join(',')+')<>5'+
   ' or ga_private.rm_min_suggestion_class('+[lit(a),lit(combinedId),lit(scope.taskId),json(scope.address)].join(',')+')<>7'+
   " then raise exception 'PUBLICATION_SCOPE_CONTROL_SHAPE';end if;",
  ' begin update public.roadmap_suggestions set answer=\'skip\',reason='+lit(reasons[0])+",answer_app='rm',answered_at=clock_timestamp(),missed=false where id="+lit(onlyId)+';',
  " exception when sqlstate '42501' then if sqlerrm<>'RM_SUGGESTION_PROTECTED_IDENTITY' then raise;end if;refused:=true;end;",
  " if not refused then raise exception 'PUBLICATION_COMMAND_ONLY_SCOPE_NOT_HELD';end if;",
  ' select to_jsonb(s) into strict prior_row from public.roadmap_suggestions s where id='+lit(combinedId)+';',
  ' update public.roadmap_suggestions set answer=\'skip\',reason='+lit(reasons[0])+",answer_app='rm',answered_at=clock_timestamp(),missed=false where id="+lit(combinedId)+' returning to_jsonb(roadmap_suggestions) into strict next_row;',
  ' if (next_row-array['+ordinaryFields.map(lit).join(',')+"]::text[]) is distinct from (prior_row-array["+ordinaryFields.map(lit).join(',')+"]::text[]) then raise exception 'PUBLICATION_SCOPE7_EXTRA_CHANGE';end if;",
  " if next_row->>'answer'<>'skip' or next_row->>'answer_app'<>'rm' or next_row->>'reason'<>"+lit(reasons[0])+
   " or (next_row->>'missed')::boolean is distinct from false or next_row->>'answered_at' is null then raise exception 'PUBLICATION_SCOPE7_TRANSITION';end if;",
  'end $policy$;rollback;',
 ].join('\n'));
 assert.deepEqual(witness(),scopeBefore);assert.deepEqual(sequence(),scopeClock);
 cases.publicationCommandOnlyHeldAndActiveCommandScopeRetained=true;

 assert.deepEqual(readTables(fixedTables),fixed);
 assert.deepEqual(rows('public.roadmap_suggestions').filter(r=>!createdSuggestionIds.includes(r.id)),baseline['public.roadmap_suggestions']);
 assert.deepEqual(rows('public.akatsuki_state').filter(r=>!(r.user_id===a&&r.doc==='roadmap_now'&&r.path==='suggestion'&&r.item_key==='')),baseline['public.akatsuki_state']);
 for(const table of ['ga_private.roadmap_publication_receipts','ga_private.roadmap_shared_receipts']){
  const all=rows(table);assert.equal(all.filter(r=>r.auth_user_id===a&&requestIds.includes(r.request_id)).length,2);
  assert.deepEqual(all.filter(r=>!(r.auth_user_id===a&&requestIds.includes(r.request_id))),baseline[table]);
 }
 assert.deepEqual(rowFence(),candidateFence);
 const publicationAfter=publication.witness();
 assert.equal(publicationAfter.legacy_candidate_applied,true);
 assert.deepEqual(publicationAfter.routines,publicationBefore.routines);
 current=await read();assert.equal(current.suggestion.id,createdSuggestionIds.at(-1));
 assert.equal(current.suggestion.answer,null);assert.equal(current.suggestion.done_at,null);
 cases.publicationEarlierHistoryAndAdmissionsPreserved=true;
 return {cases,counts:{noFitReasons:reasons.length,predecessorRefusals:2,committedPublications:2,
  exactReplays:2,ordinaryAnswerLogRefusals:2,exactRowShapeRefusals:2,foreignRowPolicies:1,rollbackOnlyScopeControls:2},
  createdSuggestionIds,publicationRequests:requests,current,
  initialClock,finalClock:sequence(),transportRequests:trace.length-traceStart,
  ordinaryAnswerIdsMayAdvanceOnRefusal:true,actualPrivateCatalogMatched:false,
  privateSemanticWriterClosureVerified:false,productionQualified:false,installationAuthorized:false,activationAuthorized:false};
}
