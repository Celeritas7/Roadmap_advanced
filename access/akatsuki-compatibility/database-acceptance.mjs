import assert from 'node:assert/strict';
import {suggestionDelta} from './prepare-sql.mjs';
export async function historyAcceptance({op,sql,claims,lit,json,id,a,b,addr,task,rpc,prepare,status,publish,projection,journal,ack,mirror,skip,skipSeq,history,originalHistory,deny}){
 const marker="set rm_akatsuki_compat.fixture='synthetic-only';\n";
 const delta=await suggestionDelta();
 const rows=()=>op('select coalesce(jsonb_agg(to_jsonb(s) order by id),\'[]\') from public.roadmap_suggestions s;');
 const logs=()=>op('select coalesce(jsonb_agg(to_jsonb(s) order by id),\'[]\') from public.roadmap_suggestion_answers s;');
 const retained=rows(),retainedLogs=logs();
 deny('missing compatibility fixture marker refused',()=>op(delta),/RM_AKATSUKI_COMPAT_DISPOSABLE_ONLY/);
 op(marker+delta.replace(/commit;$/,'rollback;'));
 assert.equal(rows(),retained);assert.equal(logs(),retainedLogs);
 assert.equal(op("select to_regclass('ga_private.rm_min_suggestion_receipts') is null;"),'t');
 op(marker+delta);assert.equal(rows(),retained);assert.equal(logs(),retainedLogs);
 const context=(who,taskId)=>rpc(who,'ga_roadmap_action_context',lit(taskId));
 const confirm=(request,who=a,proof=status(request.request_id).task)=>rpc(who,'ga_roadmap_confirm_action_suggestion',[lit(request.request_id),json(proof)].join(','));
 const row=sid=>JSON.parse(op('select to_jsonb(s) from public.roadmap_suggestions s where id='+lit(sid)+';'));
 const receipts=()=>op('select count(*) from ga_private.rm_min_suggestion_receipts;');
 const c=context(a,task);assert.deepEqual(c.address,addr);assert.equal(c.task.id,task);assert.ok(c.task.tags.includes('parked'));assert.deepEqual(c.suggestions,[]);
 const ordinary=context(a,id(4));assert.equal(ordinary.address,null);assert.equal(ordinary.base_seq,null);
 deny('foreign source context refused',()=>context(b,task),/RM_CONTEXT_TASK_REQUIRED/);
 deny('historical unlinked row cannot become native reminder',()=>context(a,id(3)),/RM_CONTEXT_PAIR_REQUIRED/);
 deny('foreign suggestion confirmation refused',()=>confirm(skip,b),/RM_SUGGESTION_COMMAND_REQUIRED/);
 deny('incorrect independent task proof refused',()=>confirm(skip,a,{...status(skip.request_id).task,title:'wrong'}),/RM_SUGGESTION_PROJECTION_REQUIRED/);
 const skipReceipt=confirm(skip);assert.equal(skipReceipt.outcome,'recorded');assert.equal(skipReceipt.seq,skipSeq);
 const skippedRow=row('synthetic-skip'),skipLog=logs();
 assert.equal(skippedRow.answer,'skip');assert.equal(skippedRow.reason,'later');assert.equal(skippedRow.done_at,null);
 assert.equal(JSON.parse(skipLog).filter(x=>x.seq===skipSeq&&x.suggestion_id==='synthetic-skip'&&x.reason==='later').length,1);
 assert.deepEqual(confirm(skip),skipReceipt);assert.equal(logs(),skipLog);assert.equal(receipts(),'1');
 const reopened=projection({title:'Synthetic same title',done:false,lat:false,clock:4});
 deny('superseded skip cannot modify history',()=>confirm(skip),/RM_SUGGESTION_PROJECTION_REQUIRED/);
 assert.deepEqual(row('synthetic-skip'),skippedRow);
 op(`insert into public.roadmap_suggestions(id,user_id,task,rm_task_id,title,say,until,answer,answer_app,answered_at)
 values('synthetic-done',${lit(a)},${json(addr)},${lit(task)},'Same title','Fixture',now()+interval '1 day','start','wf',now()),
 ('synthetic-other',${lit(a)},${json({...addr,sub_id:'other'})},${lit(task)},'Same title','Fixture',now()+interval '1 day',null,null,null),
 ('synthetic-expired',${lit(a)},${json(addr)},${lit(task)},'Same title','Fixture',now()-interval '1 hour',null,null,null);`);
 const prior=row('synthetic-done'),other=row('synthetic-other'),expired=row('synthetic-expired');
 assert.deepEqual(context(a,task).suggestions.map(s=>s.id),['synthetic-done']);
 deny('expired association refused at new prepare',()=>prepare(id(91),reopened,'task.done','synthetic-expired'),/RM_ACTION_CURRENT_TASK_REQUIRED/);
 deny('same-title wrong tuple association refused',()=>prepare(id(92),reopened,'task.done','synthetic-other'),/RM_ACTION_CURRENT_TASK_REQUIRED/);
 const done=prepare(id(93),reopened,'task.done','synthetic-done');const doneSeq=Number(publish(done.effect).seq);
 deny('pending command cannot write suggestion history',()=>confirm(done),/RM_SUGGESTION_PROJECTION_REQUIRED/);
 const reply=journal(doneSeq,'apply','done');ack(doneSeq,reply);
 deny('ACK without later projection cannot write suggestion history',()=>confirm(done),/RM_SUGGESTION_PROJECTION_REQUIRED/);
 assert.deepEqual(row('synthetic-done'),prior);
 projection({title:'Synthetic same title',done:true,lat:false,clock:5});
 const doneReceipt=confirm(done);assert.equal(doneReceipt.outcome,'recorded');
 const completed=row('synthetic-done');
 assert.ok(completed.done_at);assert.equal(completed.answer,'start');assert.equal(completed.answered_at,prior.answered_at);assert.equal(completed.answer_app,prior.answer_app);
 assert.deepEqual(confirm(done),doneReceipt);assert.deepEqual(row('synthetic-done'),completed);
 assert.deepEqual(row('synthetic-other'),other);assert.deepEqual(row('synthetic-expired'),expired);assert.equal(logs(),skipLog);
 assert.equal(receipts(),'2');assert.equal(history(),originalHistory);assert.equal(mirror().done,true);
 deny('direct receipt-table writes denied',()=>sql('authenticated',claims(a)+'delete from ga_private.rm_min_suggestion_receipts;'),/permission denied/);
 deny('operator cannot rewrite suggestion receipt',()=>op('delete from ga_private.rm_min_suggestion_receipts;'),/RM_MIN_REVIEW_IMMUTABLE/);
 console.log(JSON.stringify({status:'PASS_CHECKED_SUGGESTION_HISTORY',skipExactlyOnce:true,doneAfterProjection:true,firstAnswerPreserved:true,foreignAndHistoricalHeld:true,reminderOriginReadOnly:true,productionQualified:false}));
}
