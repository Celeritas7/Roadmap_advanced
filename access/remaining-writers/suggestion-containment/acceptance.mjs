import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {serverJournalDelta} from '../server-journal/prepare.mjs';
import {loadPlanner} from '../server-journal/source.mjs';
import {suggestionDelta} from '../../akatsuki-compatibility/prepare-sql.mjs';
import {aclForward,aclInverse,aclWitnessSql,candidates} from './acl.mjs';
import {fenceForward,fenceInverse,fenceWitnessSql} from './prepare.mjs';
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
export async function suggestionContainmentAcceptance({op,sql,admin,claims,lit,json,id,a,b,addr,task,call,snap,data,db}){
 const marker="set rm_suggestion_containment.fixture='synthetic-only';\n";
 const planner=await loadPlanner();
 const banner=await readFile(process.env.RM_A5C_WEEKLY_FOCUS_PHASE3B_ROOT+'/js/akatsuki-banner.js','utf8');
 assert.equal(blob(banner),'b7c68c6f28999b62d8a7e695d611f24401d22166');
 assert.ok(banner.includes("kind: 'suggestion.answered', addr: { suggestion_id: current.id }"));
 const source=await readFile(new URL('../../../src/lib/suggester.ts',import.meta.url),'utf8');
 assert.equal(blob(source),'9469f389589769f01cbd1d9d9df024011459f6d9');
 for(const anchor of ["not doable here","not enough time",".update({ missed: true })",
  ".update({ done_at: new Date().toISOString() })","onConflict: 'user_id,seq', ignoreDuplicates: true",
  ".insert({ id, task: t.addr, rm_task_id: t.rmId, title: t.title"])assert.ok(source.includes(anchor),anchor);
 const legacy=await readFile(process.env.RM_A5C_COMMONPLACE_ROOT+'/platform/operations/general-apps/17_roadmap_suggestion_delivery.sql','utf8');
 assert.equal(blob(legacy),'9a6362112b9d000fe7b7aa940d6372a5c3999042');
 const as=(who,query)=>sql('authenticated',claims(who)+query);
 const denial=(name,fn,pattern)=>{assert.throws(fn,e=>pattern.test(String(e.stderr??e.message)),name);console.log('PASS '+name)};
 const rpc=(who,name,args)=>JSON.parse(as(who,'select public.'+name+'('+args+');'));
 const rows=()=>op("select coalesce(jsonb_agg(to_jsonb(s) order by id),'[]') from public.roadmap_suggestions s;");
 const logs=()=>op("select coalesce(jsonb_agg(to_jsonb(s) order by id),'[]') from public.roadmap_suggestion_answers s;");
 const row=sid=>JSON.parse(op("select coalesce((select to_jsonb(s) from public.roadmap_suggestions s where id="+lit(sid)+"),'null');"));
 const log=(sid,seq)=>JSON.parse(op("select coalesce((select to_jsonb(s) from public.roadmap_suggestion_answers s where suggestion_id="+lit(sid)+" and seq="+seq+"),'null');"));
 const count=()=>Number(op('select count(*) from ga_private.rm_min_suggestion_receipts;'));
 const checkedLogs=seq=>Number(op('select count(*) from public.roadmap_suggestion_answers where user_id='+lit(a)+' and seq='+seq+';'));
 const scope=(key=addr.item_key,owner=a)=>'user_id='+lit(owner)+' and board_id='+lit(addr.board_id)+' and item_key='+lit(key);
 const entry=()=>JSON.parse(op('select to_jsonb(t) from public.weekly_focus_entries t where '+scope()+';'));
 const update=(sid,change,who=a)=>as(who,'update public.roadmap_suggestions set '+change+' where id='+lit(sid)+' returning id;');
 const offer=(sid,association=addr,taskId=task,who=a,extras='')=>as(who,
  'insert into public.roadmap_suggestions(id,task,rm_task_id,title,say,until'+(extras?',done_at':'')+') values('+
  [lit(sid),json(association),taskId===null?'null':lit(taskId),lit('Synthetic offer'),lit('Fixture'),"now()+interval '1 day'"].join(',')+
  (extras?','+extras:'')+') returning id;');
 const native={board_id:'rm',item_key:'native:'+id(4),sub_id:id(4)};
 const unreviewed={board_id:'unreviewed-board',item_key:'app:other',sub_id:'1'};
 const foreign={...addr};
 const addLog=(sid,seq,from,action,reason=null,at=null,who=a,ignore=false)=>as(who,
  'insert into public.roadmap_suggestion_answers(seq,suggestion_id,from_app,action,reason,answered_at_app) values('+
  [seq===null?'null':seq,lit(sid),lit(from),lit(action),reason===null?'null':lit(reason),at===null?'null':lit(at)].join(',')+')'+
  (ignore?' on conflict(user_id,seq) do nothing':'')+' returning id;');
 const fields=(action,reason,from,missed)=>"answer="+lit(action)+",reason="+(reason===null?'null':lit(reason))+
  ",answer_app="+(from===null?'null':lit(from))+",answered_at=now(),missed="+missed;
 // Keep the exact server-journal and suggestion RPC candidates as predecessors.
 // The synthetic checked setup already has one reviewed source/pair and offer.
 op("set rm_wf_server_journal.fixture='synthetic-only';\n"+await serverJournalDelta());
 op("set rm_akatsuki_compat.fixture='synthetic-only';\n"+await suggestionDelta());
 const payload={subtasks:[{id:addr.sub_id,t:'Synthetic same title',done:false,lat:false,u:1,ctx:['focus'],notes:'retain subtask notes'},
  {id:'unrelated',t:'Unrelated',done:false,lat:false,u:2}],notes:'retain entry notes'};
 op('update public.weekly_focus_entries set payload='+json(payload)+' where '+scope()+';');
 // Seed pre-existing history before containment; no adoption or migration.
 op('insert into public.roadmap_suggestions(id,user_id,task,rm_task_id,title,say,until,answer,answer_app,answered_at) values '+
 [
  ['history-protected',a,addr,task,'start','wf','now()'],
  ['history-alias',a,{...addr,extra:'alias'},task,null,null,'null'],
  ['native-ordinary',a,native,id(4),null,null,'null'],
  ['unreviewed-ordinary',a,unreviewed,id(4),null,null,'null'],
  ['foreign-ordinary',b,foreign,id(5),null,null,'null']
 ].map(([sid,owner,association,taskId,answer,app,at])=>'('+[lit(sid),lit(owner),json(association),lit(taskId),lit('Synthetic old offer'),lit('Fixture'),"now()+interval '1 day'",answer?lit(answer):'null',app?lit(app):'null',at].join(',')+')').join(',')+';');
 op('insert into public.roadmap_suggestions(id,user_id,task,rm_task_id,title,say,until) values('+
  [lit('protected-expired'),lit(a),json(addr),lit(task),lit('Expired offer'),lit('Fixture'),"now()-interval '1 hour'"].join(',')+');');
 op("insert into public.roadmap_suggestion_answers(user_id,seq,suggestion_id,from_app,action) values "+
  "("+[lit(a),77,lit('history-protected'),lit('wf'),lit('start')].join(',')+"),"+
  "("+[lit(a),78,lit('native-ordinary'),lit('rm'),lit('start')].join(',')+");");
 const historyRow=row('history-protected'),aliasRow=row('history-alias'),historyLog=log('history-protected',77);
 const nativeLog=log('native-ordinary',78),foreignRow=row('foreign-ordinary'),beforeRows=rows(),beforeLogs=logs();
 const oldAcl=op(aclWitnessSql),oldFence=op(fenceWitnessSql);
 assert.equal(JSON.parse(oldAcl).effective.length,10);assert.ok(JSON.parse(oldAcl).effective.every(x=>x[3]===true));
 assert.equal(candidates.length,10);
 denial('ACL missing fixture marker refused',()=>op(aclForward()),/RM_SUGGESTION_ACL_DISPOSABLE_ONLY/);
 denial('fence missing fixture marker refused',()=>op(fenceForward()),/RM_SUGGESTION_FENCE_DISPOSABLE_ONLY/);
 op(marker+aclForward().replace(/commit;$/,'rollback;'));assert.equal(op(aclWitnessSql),oldAcl);
 op(marker+fenceForward().replace(/commit;$/,'rollback;'));assert.equal(op(fenceWitnessSql),oldFence);
 assert.equal(rows(),beforeRows);assert.equal(logs(),beforeLogs);
 // A residual PUBLIC privilege and separately granted column privilege
 // must fail the exact delta and roll back the entire transaction.
 op('grant truncate on public.roadmap_suggestions to public;');
 const publicAcl=op(aclWitnessSql);
 denial('residual PUBLIC authority refuses all ten changes',()=>op(marker+aclForward()),/RM_SUGGESTION_ACL_RESIDUAL/);
 assert.equal(op(aclWitnessSql),publicAcl);
 op('revoke truncate on public.roadmap_suggestions from public restrict;');assert.equal(op(aclWitnessSql),oldAcl);
 op('grant references(id) on public.roadmap_suggestion_answers to authenticated;');
 const columnAcl=op(aclWitnessSql);
 denial('column-level residual or unintended removal refuses delta',()=>op(marker+aclForward()),/RM_SUGGESTION_ACL_COLUMN_(RESIDUAL|CHANGED)/);
 assert.equal(op(aclWitnessSql),columnAcl);
 op('revoke references(id) on public.roadmap_suggestion_answers from authenticated restrict;');assert.equal(op(aclWitnessSql),oldAcl);
 op(marker+aclForward());
 const narrowed=JSON.parse(op(aclWitnessSql)),old=JSON.parse(oldAcl);
 assert.equal(narrowed.acl.length,old.acl.length-10);assert.ok(narrowed.effective.every(x=>x[3]===false));
 assert.deepEqual(narrowed.seq,old.seq);assert.deepEqual(narrowed.columns,old.columns);
 assert.equal(op("select has_sequence_privilege('authenticated','public.roadmap_suggestion_answers_id_seq','USAGE') and has_table_privilege('authenticated','public.roadmap_suggestions','SELECT,INSERT,UPDATE,DELETE');"),'t');
 op(marker+aclInverse());assert.equal(op(aclWitnessSql),oldAcl);
 op(marker+fenceForward());
 assert.notEqual(op(fenceWitnessSql),oldFence);
 op(marker+fenceInverse());assert.equal(op(fenceWitnessSql),oldFence);
 assert.equal(rows(),beforeRows);assert.equal(logs(),beforeLogs);
 op(marker+aclForward());op(marker+fenceForward());
 assert.equal(rows(),beforeRows);assert.equal(logs(),beforeLogs);
 console.log('PASS ten-cell delta, residual refusal, rollback and exact pre-admission inverse preserve history');
 denial('sequence reset denied without changing value',()=>as(a,"select setval('public.roadmap_suggestion_answers_id_seq',999999,true);"),/permission denied/);
 assert.deepEqual(JSON.parse(op(aclWitnessSql)).seq,old.seq);
 denial('operator cannot truncate suggestion history',()=>op('truncate public.roadmap_suggestions;'),/RM_SUGGESTION_TRUNCATE_HELD/);
 denial('operator cannot truncate answer history',()=>op('truncate public.roadmap_suggestion_answers;'),/RM_SUGGESTION_TRUNCATE_HELD/);
 // Ordinary native/unreviewed paths remain ordinary, including local
 // null-seq answers, native done and ordinary unreviewed skip-with-reason.
 assert.equal(update('native-ordinary',fields('start',null,'rm',false)),'native-ordinary');
 assert.ok(addLog('native-ordinary',null,'rm','start'));
 assert.equal(update('native-ordinary','done_at=now()'),'native-ordinary');
 assert.ok(row('native-ordinary').done_at);
 assert.equal(update('unreviewed-ordinary',fields('skip','ordinary reason','wf',false)),'unreviewed-ordinary');
 assert.ok(addLog('unreviewed-ordinary',null,'wf','skip','ordinary reason'));
 assert.equal(update('foreign-ordinary',fields('dismiss',null,'rm',true),b),'foreign-ordinary');
 assert.equal(update('history-protected','done_at=now()',b),'');
 assert.deepEqual(row('history-protected'),historyRow);
 // Exact protected fresh offers, first start/dismiss, no-reason skip and
 // automatic replacement/expiry still follow incumbent field shapes.
 for(const sid of ['protected-start','protected-dismiss','protected-miss','protected-auto','protected-checked-done','protected-started-skip'])
  assert.equal(offer(sid),sid);
 assert.equal(update('protected-start',fields('start',null,'wf',false)),'protected-start');
 assert.ok(addLog('protected-start',null,'rm','start'));
 assert.equal(update('protected-miss',fields('skip',null,'wf',true)),'protected-miss');
 assert.ok(addLog('protected-miss',null,'wf','skip'));
 assert.equal(update('protected-auto',fields('skip','not doable here',null,false)),'protected-auto');
 assert.equal(update('protected-expired','missed=true'),'protected-expired');
 assert.equal(update('protected-checked-done',fields('start',null,'wf',false)),'protected-checked-done');
 assert.equal(update('protected-started-skip',fields('start',null,'wf',false)),'protected-started-skip');
 // Exercise ordinary incoming non-null sequence identity, including exact
 // replay of the current browser's ignoreDuplicates append shape.
 const at=new Date().toISOString(),ordinarySeq=Number(op("select nextval('public.akatsuki_seq');"));
 op("insert into public.akatsuki_requests(seq,user_id,from_app,to_app,kind,src_addr,payload,idempotency_key) values("+
  [ordinarySeq,lit(a),lit('wf'),lit('rm'),lit('suggestion.answered'),json({suggestion_id:'protected-dismiss'}),
   json({suggestion_id:'protected-dismiss',action:'dismiss',at,app:'wf'}),lit('wf:ans:protected-dismiss')].join(',')+');');
 assert.ok(addLog('protected-dismiss',ordinarySeq,'wf','dismiss',null,at,a,true));
 assert.equal(addLog('protected-dismiss',ordinarySeq,'wf','dismiss',null,at,a,true),'');
 assert.equal(update('protected-dismiss',fields('dismiss',null,'wf',true)),'protected-dismiss');
 assert.ok(log('protected-dismiss',ordinarySeq));
 denial('arbitrary future seq on protected ordinary log refused',()=>addLog('protected-start',999998,'wf','start'),/RM_SUGGESTION_CHECKED_ANSWER_REQUIRED/);
 denial('direct checked completion forgery refused',()=>update('protected-start','done_at=now()'),/RM_SUGGESTION_CHECKED_EFFECT_REQUIRED/);
 denial('direct parking answer refused',()=>update('synthetic-skip',fields('skip','later','rm',false)),/RM_SUGGESTION_CHECKED_EFFECT_REQUIRED/);
 denial('legacy parking log refused',()=>addLog('synthetic-skip',null,'rm','skip','later'),/RM_SUGGESTION_CHECKED_ANSWER_REQUIRED/);
 denial('early missed transition held',()=>update('synthetic-skip','missed=true'),/RM_SUGGESTION_CHECKED_EFFECT_REQUIRED/);
 denial('terminal offer injection held',()=>offer('fake-terminal',addr,task,a,'now()'),/RM_SUGGESTION_PROTECTED_OFFER/);
 denial('tuple alias offer held',()=>offer('fake-alias',{...addr,extra:'alias'},task),/RM_SUGGESTION_PROTECTED_OFFER/);
 denial('native alias of reviewed mirror held',()=>offer('fake-native',native,task),/RM_SUGGESTION_PROTECTED_OFFER/);
 denial('protected identity rename refused',()=>update('protected-start',"id='renamed'"),/RM_SUGGESTION_PROTECTED_IDENTITY/);
 denial('protected to unrelated address refused',()=>update('protected-start','task='+json(unreviewed)),/RM_SUGGESTION_PROTECTED_IDENTITY/);
 denial('unrelated to protected address refused',()=>update('native-ordinary','task='+json(addr)+',rm_task_id='+lit(task)),/RM_SUGGESTION_PROTECTED_IDENTITY/);
 denial('pre-existing tuple alias remains held',()=>update('history-alias','done_at=now()'),/RM_SUGGESTION_PROTECTED_IDENTITY/);
 denial('protected historical suggestion delete refused',()=>as(a,"delete from public.roadmap_suggestions where id='history-protected';"),/RM_SUGGESTION_PROTECTED_HISTORY/);
 denial('protected historical answer update refused',()=>as(a,"update public.roadmap_suggestion_answers set action='skip' where seq=77;"),/RM_SUGGESTION_PROTECTED_ANSWER_HISTORY/);
 denial('protected historical answer delete refused',()=>as(a,"delete from public.roadmap_suggestion_answers where seq=77;"),/RM_SUGGESTION_PROTECTED_ANSWER_HISTORY/);
 denial('higher-isolation old writer held',()=>as(a,"begin isolation level repeatable read; update public.roadmap_suggestions set done_at=now() where id='protected-start';commit;"),/RM_SUGGESTION_ISOLATION_HELD/);
 // An operator-owned legacy definer does not inherit the checked lane.
 op("create function public.rm_fixture_old_suggestion_done(p_id text) returns void language sql security definer set search_path='' as $$update public.roadmap_suggestions set done_at=now() where id=p_id$$;revoke all on function public.rm_fixture_old_suggestion_done(text) from public,anon,service_role;grant execute on function public.rm_fixture_old_suggestion_done(text) to authenticated;");
 denial('legacy SECURITY DEFINER direct completion refused',()=>as(a,"select public.rm_fixture_old_suggestion_done('protected-start');"),/RM_SUGGESTION_CHECKED_EFFECT_REQUIRED/);
 assert.deepEqual(row('history-protected'),historyRow);assert.deepEqual(row('history-alias'),aliasRow);
 assert.deepEqual(log('history-protected',77),historyLog);assert.deepEqual(log('native-ordinary',78),nativeLog);
 console.log('PASS native, unreviewed, offered, start, dismissal, expiry and ordinary answer history compatibility');
 // Full checked command flow uses the actual server-journal candidate and
 // exact WF source projection, not a browser-written receipt or mock ACK.
 const publish=effect=>JSON.parse(as(a,'select row_to_json(q) from public.akatsuki_publish('+json(effect)+') q;'));
 const prepare=(base,kind,requestId,sid,reason=null)=>rpc(a,'ga_roadmap_prepare_action',
  [lit(task),lit(requestId),base,lit(kind),lit(sid),reason===null?'null':lit(reason)].join(','));
 const apply=seq=>rpc(a,'ga_weekly_focus_apply_roadmap_command',[seq,lit(addr.board_id)].join(','));
 const ack=(seq,reply)=>as(a,"select public.akatsuki_ack('wf',"+seq+",null,"+json(reply)+",'delivered');");
 const status=p=>rpc(a,'ga_roadmap_action_status',lit(p.request_id));
 const confirm=(p,who=a,proof=status(p).task)=>rpc(who,'ga_roadmap_confirm_action_suggestion',[lit(p.request_id),json(proof)].join(','));
 function project(){
  const p=planner.projection(entry().payload,addr.sub_id);
  const event=publish({from_app:'wf',to_app:'rm',kind:'task.upsert',src_addr:addr,src_clock:String(p.u),payload:p,
   idempotency_key:'suggestion-fixture:projection:'+JSON.stringify(p)});
  const n=Number(event.seq);assert.equal(event.status,'pending');
  op('insert into ga_private.rm_min_permits(owner_id,seq,source_id,before_image,review_ref) select user_id,seq,'+
   lit(id(21))+",to_jsonb(e),'synthetic exact follow-up' from public.akatsuki_requests e where seq="+n+';');
  assert.equal(call('ga_roadmap_receive_task_event',n).task_id,task);
  assert.equal(call('ga_roadmap_ack_task_event',n).status,'delivered');
  return n;
 }
 function reopen(field){
  const oldEntry=entry(),next={...oldEntry.payload,subtasks:oldEntry.payload.subtasks.map(s=>s.id===addr.sub_id?
   {...s,[field]:false,...(field==='lat'?{latAt:0}:{}),u:s.u+1}:s)};
  assert.equal(as(a,'update public.weekly_focus_entries set payload='+json(next)+',updated_at=clock_timestamp() where '+scope()+
   ' and payload='+json(oldEntry.payload)+' and updated_at='+lit(oldEntry.updated_at)+'::timestamptz returning item_key;'),addr.item_key);
  return project();
 }
 function finish(p,seq){
  const r=apply(seq);
  assert.equal(r.reply.status,'applied');assert.deepEqual(apply(seq),r);
  ack(seq,r.reply);assert.equal(status(p).state,'awaiting-projection');
  denial('server ACK alone cannot write suggestion history',()=>confirm(p),/RM_SUGGESTION_PROJECTION_REQUIRED/);
  const base=project();assert.equal(status(p).state,'confirmed');return base;
 }
 let base=project(),p=prepare(base,'task.done',id(281),'protected-checked-done');
 // Never adopt an unrelated legacy log that preoccupies a fresh sequence.
 const seqCollision=Number(op('select last_value from public.akatsuki_seq;'))+1;
 assert.ok(addLog('native-ordinary',seqCollision,'rm','start'));
 const collisionLog=log('native-ordinary',seqCollision);
 denial('new checked publication with pre-existing log seq is held',()=>publish(p.effect),/RM_MIN_CHECKED_WRITER_REQUIRED/);
 assert.deepEqual(log('native-ordinary',seqCollision),collisionLog);
 let seq=Number(publish(p.effect).seq);assert.ok(seq>seqCollision);
 denial('checked command seq reserved even on native suggestion',()=>addLog('native-ordinary',seq,'rm','start'),/RM_SUGGESTION_CHECKED_ANSWER_REQUIRED/);
 denial('legacy log seq cannot be renamed into reserved seq',()=>as(a,'update public.roadmap_suggestion_answers set seq='+seq+' where seq=78;'),/RM_SUGGESTION_PROTECTED_ANSWER_HISTORY/);
 denial('pending command cannot confirm suggestion',()=>confirm(p),/RM_SUGGESTION_PROJECTION_REQUIRED/);
 denial('foreign confirmation refused',()=>confirm(p,b),/RM_SUGGESTION_COMMAND_REQUIRED/);
 const started=row('protected-checked-done');
 base=finish(p,seq);
 const done=confirm(p);assert.equal(done.outcome,'recorded');assert.deepEqual(confirm(p),done);
 const completed=row('protected-checked-done');
 assert.ok(completed.done_at);assert.equal(completed.answer,'start');assert.equal(completed.answered_at,started.answered_at);
 assert.equal(completed.answer_app,started.answer_app);assert.equal(checkedLogs(seq),0);assert.equal(count(),1);
 denial('direct rewrite of checked completion refused',()=>update('protected-checked-done','done_at=null'),/RM_SUGGESTION_CHECKED_EFFECT_REQUIRED/);
 base=reopen('done');assert.equal(status(p).state,'superseded');
 denial('superseded command cannot modify history',()=>confirm(p),/RM_SUGGESTION_PROJECTION_REQUIRED/);
 assert.deepEqual(row('protected-checked-done'),completed);
 p=prepare(base,'task.skipped',id(282),'synthetic-skip','later');seq=Number(publish(p.effect).seq);
 denial('forged exact-looking checked answer before projection refused',()=>addLog('synthetic-skip',seq,'rm','skip','later',at),/RM_SUGGESTION_CHECKED_ANSWER_REQUIRED/);
 base=finish(p,seq);
 const skip=confirm(p);assert.equal(skip.outcome,'recorded');assert.equal(skip.seq,seq);assert.deepEqual(confirm(p),skip);
 const skipped=row('synthetic-skip'),skipLog=log('synthetic-skip',seq);
 assert.equal(skipped.answer,'skip');assert.equal(skipped.reason,'later');assert.equal(skipped.done_at,null);
 assert.equal(skipLog.action,'skip');assert.equal(skipLog.from_app,'rm');assert.equal(checkedLogs(seq),1);assert.equal(count(),2);
 assert.equal(Number(publish(p.effect).seq),seq);
 denial('checked answer history rewrite refused',()=>as(a,'update public.roadmap_suggestion_answers set reason='+lit('wrong')+' where seq='+seq+';'),/RM_SUGGESTION_PROTECTED_ANSWER_HISTORY/);
 denial('checked answer history delete refused',()=>as(a,'delete from public.roadmap_suggestion_answers where seq='+seq+';'),/RM_SUGGESTION_PROTECTED_ANSWER_HISTORY/);
 assert.deepEqual(log('synthetic-skip',seq),skipLog);
 base=reopen('lat');
 const priorStart=row('protected-started-skip');
 p=prepare(base,'task.skipped',id(283),'protected-started-skip','another reason');seq=Number(publish(p.effect).seq);
 base=finish(p,seq);
 const retained=confirm(p);assert.equal(retained.outcome,'previous-history-retained');
 assert.deepEqual(confirm(p),retained);assert.deepEqual(row('protected-started-skip'),priorStart);
 assert.equal(log('protected-started-skip',seq).reason,'another reason');assert.equal(count(),3);
 denial('nonempty scoped ACL inverse refused',()=>op(marker+aclInverse()),/RM_SUGGESTION_ACL_DISPOSABLE_ONLY/);
 denial('nonempty fence inverse refused',()=>op(marker+fenceInverse()),/RM_SUGGESTION_FENCE_DISPOSABLE_ONLY/);
 denial('operator cannot erase checked suggestion receipts',()=>op('delete from ga_private.rm_min_suggestion_receipts;'),/RM_MIN_REVIEW_IMMUTABLE/);
 // The old history guard must still reject a non-task event that claims the
 // exact reviewed task address. The normal banner uses a suggestion address.
 const malformedSeq=Number(op("select nextval('public.akatsuki_seq');"));
 op('insert into public.akatsuki_requests(seq,user_id,from_app,to_app,kind,src_addr,payload,idempotency_key) values('+
  [malformedSeq,lit(a),lit('wf'),lit('rm'),lit('suggestion.answered'),json(addr),
   json({suggestion_id:'protected-dismiss',action:'dismiss',at,app:'wf'}),lit('synthetic:malformed-task-address')].join(',')+');');
 const beforeMalformedReplay=entry(),beforeMalformedHistory=rows(),beforeMalformedLogs=logs();
 denial('malformed suggestion event at task address remains held',()=>call('ga_roadmap_receive_task_event',base),/RM_MIN_HISTORY_HELD/);
 assert.deepEqual(entry(),beforeMalformedReplay);assert.equal(rows(),beforeMalformedHistory);assert.equal(logs(),beforeMalformedLogs);
 assert.equal(count(),3);
 // A revoked source remains historical protected scope.
 op('update ga_private.rm_min_sources set enabled=false where id='+lit(id(21))+';');
 denial('revoked source history cannot be deleted',()=>as(a,"delete from public.roadmap_suggestions where id='synthetic-skip';"),/RM_SUGGESTION_PROTECTED_HISTORY/);
 assert.deepEqual(row('synthetic-skip'),skipped);assert.deepEqual(row('history-protected'),historyRow);
 assert.deepEqual(row('history-alias'),aliasRow);assert.deepEqual(log('history-protected',77),historyLog);
 assert.deepEqual(log('native-ordinary',78),nativeLog);assert.deepEqual(log('native-ordinary',seqCollision),collisionLog);
 assert.equal(snap(a).tasks.filter(x=>x.id===task).length,1);
 assert.deepEqual(entry().payload.subtasks[1],payload.subtasks[1]);
 console.log(JSON.stringify({status:'PASS_DISPOSABLE_SUGGESTION_CONTAINMENT',scopedPrivilegeRemovals:10,exactInverseBeforeAdmission:true,
  historicalRecordsRetained:true,ordinarySuggestionPaths:true,checkedDoneAndSkip:true,checkedReceiptCount:3,
  noForgedSeqAdoption:true,productionQualified:false,installationAuthorized:false,activationAuthorized:false}));
}
