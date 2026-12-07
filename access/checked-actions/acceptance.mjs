// Extend the already-owned #87 managed-role fixture. Use the original
// Akatsuki publish/consume/defer/ACK and WF's exact C6 journal shape.
import assert from 'node:assert/strict';
import {minimumCallerCatalogSql} from '../minimum-callers/catalog-fixture.mjs';
import {legacyDispatchSql} from '../minimum-callers/legacy-dispatch-fixture.mjs';
import {actionDelta} from './prepare.mjs';
export async function checkedActionAcceptance({op,sql,admin,claims,lit,json,id,a,b,addr,task,call,snap,data}){
 const fixtureMarker="set rm_checked_actions.fixture='synthetic-only';\n";
 const {sql:catalog}=await minimumCallerCatalogSql({});
 // The retained catalog creates real FK definitions referencing auth.users(id).
 // Only the isolated fixture's Auth table owner can grant REFERENCES; the
 // managed operator has deliberately limited SELECT privileges. Supply only
 // the missing column REFERENCES for synthetic catalog construction, then
 // restore the baseline before exercising any candidate operation.
 const fixtureAuthAcl=()=>admin("select coalesce(attacl::text,'') from pg_attribute where attrelid='auth.users'::regclass and attname='id';");
 const beforeAuthAcl=fixtureAuthAcl();
 assert.equal(op("select has_column_privilege('postgres','auth.users','id','REFERENCES');"),'f');
 admin("grant references(id) on auth.users to postgres;");
 try{
  assert.equal(op("select has_column_privilege('postgres','auth.users','id','REFERENCES');"),'t');
  op(catalog);
 }finally{admin("revoke references(id) on auth.users from postgres restrict;")}
 assert.equal(fixtureAuthAcl(),beforeAuthAcl);
 assert.equal(op("select has_column_privilege('postgres','auth.users','id','REFERENCES');"),'f');
 console.log('PASS synthetic catalog foreign-key construction and exact Auth column ACL restoration');
 const {sql:dispatch}=await legacyDispatchSql({});
 op(dispatch);
 // Synthetic counterparts of WF's owner-scoped entries write policies.
 // No production policies or data are inspected. The actual WF C6 handler
 // tests are independently run from the pinned WF repository.
 op(`create policy entries_insert_own on public.weekly_focus_entries for insert to authenticated with check(user_id=auth.uid());
 create policy entries_update_own on public.weekly_focus_entries for update to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
 grant insert,update on public.weekly_focus_entries to authenticated;
 insert into public.akatsuki_apps(user_id,id,name,pattern,emits,accepts) values
 (${lit(a)},'rm','Synthetic Roadmap','stream',array['task.done','task.skipped'],array['task.upsert']),
 (${lit(a)},'wf','Synthetic Weekly Focus','stream',array['task.upsert'],array['task.done','task.skipped']);
 insert into public.akatsuki_routes(user_id,from_app,to_app,kind,state) values
 (${lit(a)},'wf','rm','task.upsert','live'),(${lit(a)},'rm','wf','task.done','live'),(${lit(a)},'rm','wf','task.skipped','live');
 insert into public.akatsuki_vocab(user_id,ns,id,schema,meta) values
 (${lit(a)},'kind','task.upsert',${json({required:['title']})},'{}'),
 (${lit(a)},'kind','task.done',${json({required:['board_id','item_key','sub_id','at']})},${json({closed_statuses:['applied','already','unknown']})}),
 (${lit(a)},'kind','task.skipped',${json({required:['board_id','item_key','sub_id','reason','at']})},${json({closed_statuses:['applied','already','unknown']})});
 insert into public.weekly_focus_entries(user_id,board_id,item_key,payload) values
 (${lit(a)},${lit(addr.board_id)},${lit(addr.item_key)},${json({subtasks:[{id:addr.sub_id,t:'Synthetic same title',done:false,lat:false,u:1}],notes:'retain notes'})});
 insert into public.roadmap_suggestions(id,user_id,task,rm_task_id,title,say,until)
 values('synthetic-skip',${lit(a)},${json(addr)},${lit(task)},'Synthetic suggestion','Synthetic',now()+interval '1 day');
 select setval('public.akatsuki_seq',10000,true);`);
 // No new snapshot or backup. Read the fixture witness before adding the
 // command component, and require failed transaction rollback to preserve it.
 const delta=await actionDelta(),before=data();
 const deny=(label,work,pattern)=>{assert.throws(work,e=>pattern.test(String(e.stderr??e.message)),label);console.log('PASS '+label)};
 deny('missing fixture marker refuses command delta',()=>op(delta),/RM_CHECKED_ACTIONS_DISPOSABLE_ONLY/);
 op(fixtureMarker+delta.replace(/commit;$/,'rollback;'));
 assert.equal(data(),before);
 assert.equal(op("select to_regclass('ga_private.rm_min_commands') is null;"),'t');
 op(fixtureMarker+delta);
 assert.equal(data(),before);
 assert.equal(op("select count(*) from ga_private.rm_min_commands;"),'0');
 const rpc=(who,name,args='')=>JSON.parse(sql('authenticated',claims(who)+'select public.'+name+'('+args+');'));
 const prepare=(requestId,base,kind='task.done',suggestion=null,reason=null,taskId=task,who=a)=>rpc(who,'ga_roadmap_prepare_action',
  [lit(taskId),lit(requestId),base,lit(kind),suggestion===null?'null':lit(suggestion),reason===null?'null':lit(reason)].join(','));
 const status=(requestId,who=a)=>rpc(who,'ga_roadmap_action_status',lit(requestId));
 const publish=effect=>JSON.parse(sql('authenticated',claims(a)+'select row_to_json(q) from public.akatsuki_publish('+json(effect)+') q;'));
 const ownerRows=()=>JSON.parse(op("select jsonb_agg(to_jsonb(t) order by id) from public.roadmap_tasks t where user_id="+lit(a)+";"));
 const mirror=()=>ownerRows().find(r=>r.id===task);
 const commandRows=()=>Number(op("select count(*) from ga_private.rm_min_commands;"));
 const history=()=>op("select jsonb_agg(to_jsonb(t) order by id) from public.roadmap_tasks t where id<>"+lit(task)+";");
 const originalHistory=history(),originalMirror=mirror();
 deny('historical task not automatically admitted',()=>prepare(id(81),201,'task.done',null,null,id(3)),/RM_ACTION_PAIR_REQUIRED/);
 deny('foreign account cannot prepare mirror command',()=>prepare(id(81),201,'task.done',null,null,task,b),/RM_ACTION_PAIR_REQUIRED/);
 deny('unreviewed base cannot prepare command',()=>prepare(id(81),202),/RM_ACTION_CURRENT_PAIR_REQUIRED/);
 deny('arbitrary legacy publication remains held',()=>publish({from_app:'rm',to_app:'wf',kind:'task.done',src_addr:addr,
  payload:{...addr,at:new Date().toISOString()},idempotency_key:'legacy-unchecked'}),/RM_MIN_CHECKED_WRITER_REQUIRED/);
 assert.equal(commandRows(),0);
 const prepared=prepare(id(82),201),again=prepare(id(82),201),secondDevice=prepare(id(83),201);
 assert.deepEqual(again,prepared);assert.equal(secondDevice.request_id,prepared.request_id);
 assert.equal(secondDevice.requested_id,id(83));assert.deepEqual(secondDevice.effect,prepared.effect);
 assert.equal(commandRows(),1);
 assert.equal(status(prepared.request_id).state,'prepared');
 deny('different action for same base is held',()=>prepare(id(84),201,'task.skipped','synthetic-skip','later'),/RM_ACTION_ORIGINAL_CONFLICT/);
 deny('prepared payload cannot be altered',()=>publish({...prepared.effect,payload:{...prepared.effect.payload,at:'2000-01-01T00:00:00.000Z'}}),/RM_MIN_CHECKED_WRITER_REQUIRED/);
 const sent=publish(prepared.effect),seq=Number(sent.seq);
 assert.equal(sent.status,'pending');assert.ok(seq>201);
 assert.equal(Number(publish(prepared.effect).seq),seq);
 assert.equal(status(prepared.request_id).state,'pending');assert.deepEqual(mirror(),originalMirror);
 const consume=app=>JSON.parse(sql('authenticated',claims(a)+"select coalesce(jsonb_agg(to_jsonb(q)),'[]') from public.akatsuki_consume("+lit(app)+",100) q;"));
 assert.equal(consume('wf').find(r=>Number(r.seq)===seq).kind,'task.done');
 const ack=(n,reply,who=a)=>sql('authenticated',claims(who)+'select public.akatsuki_ack(\'wf\','+n+',null,'+json(reply)+",'delivered');");
 const reply={status:'applied',at:new Date().toISOString()};
 deny('ACK without exact WF receipt refused',()=>ack(seq,reply),/RM_MIN_CHECKED_WRITER_REQUIRED/);
 deny('unrelated legacy reply cannot bypass journal check',()=>sql('authenticated',claims(a)+"select public.akatsuki_reply('wf','rm','task.done',"+json(addr)+','+json(reply)+');'),/RM_MIN_CHECKED_WRITER_REQUIRED/);
 sql('authenticated',claims(a)+"select public.akatsuki_defer('wf',"+seq+",'synthetic pending');");
 assert.equal(Number(op('select attempts from public.akatsuki_requests where seq='+seq+';')),1);
 const row=n=>JSON.parse(op('select to_jsonb(q) from public.akatsuki_requests q where seq='+n+';'));
 function journal(n,outcome,field){
  const e=row(n),r={status:outcome==='apply'?'applied':outcome,at:new Date().toISOString()};
  const intent={seq:String(n),kind:e.kind,board:addr.board_id,item:addr.item_key,sub:addr.sub_id,
   createdAt:new Date(e.created_at).toISOString(),requestedAt:new Date(e.payload.at).toISOString()};
  const prior=JSON.parse(op('select payload from public.weekly_focus_entries where user_id='+lit(a)+' and board_id='+lit(addr.board_id)+' and item_key='+lit(addr.item_key)+';'));
  const claim={format:1,type:'intent',intent,outcome,at:r.at};
  if(outcome==='apply'){
   claim.baseHash='a'.repeat(64);claim.baseAt=new Date().toISOString();
   const next=structuredClone(prior);next.subtasks[0][field]=true;
   next.wfRoadmapCommits={...next.wfRoadmapCommits,[String(n)]:{intent,baseHash:claim.baseHash,reply:r}};
   sql('authenticated',claims(a)+'update public.weekly_focus_entries set payload='+json(next)+' where user_id='+lit(a)+' and board_id='+lit(addr.board_id)+' and item_key='+lit(addr.item_key)+';');
  }
  const receipt={format:1,type:'receipt',intent,reply:r};
  sql('authenticated',claims(a)+'insert into public.weekly_focus_entries(user_id,board_id,item_key,payload) values '+
   '('+[lit(a),lit(addr.board_id),lit('__rm_request:'+n+':intent'),json(claim)].join(',')+'),('+
   [lit(a),lit(addr.board_id),lit('__rm_request:'+n+':receipt'),json(receipt)].join(',')+');');
  return r;
 }
 const doneReply=journal(seq,'apply','done');
 deny('mismatched reply refused even with receipt',()=>ack(seq,{...doneReply,status:'already'}),/RM_MIN_CHECKED_WRITER_REQUIRED/);
 ack(seq,doneReply);
 const delivered=row(seq);assert.equal(delivered.status,'delivered');assert.deepEqual(delivered.reply,doneReply);
 ack(seq,doneReply);assert.deepEqual(row(seq),delivered,'duplicate ACK must preserve original reply sequence and timestamp');
 assert.equal(status(prepared.request_id).state,'awaiting-projection');assert.deepEqual(mirror(),originalMirror);
 assert.equal(JSON.parse(sql('authenticated',claims(a)+"select coalesce(jsonb_agg(to_jsonb(q)),'[]') from public.akatsuki_replies('rm',null,0,100) q;")).some(x=>Number(x.seq)===seq),false);
 // New exact synthetic source event and permit. Continue to use original
 // receiver, including its reviewed per-event admission requirement.
 function projection(payload){
  const result=publish({from_app:'wf',to_app:'rm',kind:'task.upsert',src_addr:addr,
   payload,idempotency_key:'synthetic:projection:'+JSON.stringify(payload)});
  const n=Number(result.seq);
  op('insert into ga_private.rm_min_permits(owner_id,seq,source_id,before_image,review_ref) select user_id,seq,'+lit(id(21))+',to_jsonb(e),\'synthetic exact follow-up\' from public.akatsuki_requests e where seq='+n+';');
  assert.equal(call('ga_roadmap_receive_task_event',n).task_id,task);
  assert.equal(call('ga_roadmap_receive_task_event',n).task_id,task);
  assert.equal(call('ga_roadmap_ack_task_event',n).status,'delivered');
  return n;
 }
 const doneBase=projection({title:'Synthetic same title',done:true,lat:false,clock:1});
 assert.equal(status(prepared.request_id).state,'confirmed');assert.equal(mirror().done,true);
 assert.equal(Number(publish(prepared.effect).seq),seq);
 const reopenedBase=projection({title:'Synthetic same title',done:false,lat:false,clock:2});
 assert.ok(reopenedBase>doneBase);assert.equal(status(prepared.request_id).state,'superseded');
 assert.equal(mirror().done,false);
 ack(seq,doneReply);assert.deepEqual(row(seq),delivered);assert.equal(mirror().done,false);
 deny('cross-owner status refused',()=>status(prepared.request_id,b),/RM_ACTION_REQUEST_REQUIRED/);
 deny('skip suggestion must belong to exact mirror',()=>prepare(id(85),reopenedBase,'task.skipped','nonexistent','later'),/RM_ACTION_CURRENT_TASK_REQUIRED/);
 const skip=prepare(id(86),reopenedBase,'task.skipped','synthetic-skip','later');
 const skipped=publish(skip.effect),skipSeq=Number(skipped.seq);
 assert.equal(Number(publish(skip.effect).seq),skipSeq);
 const skipReply=journal(skipSeq,'apply','lat');ack(skipSeq,skipReply);
 assert.equal(status(skip.request_id).state,'awaiting-projection');
 assert.ok(!mirror().tags.includes('parked'));
 projection({title:'Synthetic same title',done:false,lat:true,clock:3});
 assert.equal(status(skip.request_id).state,'confirmed');assert.ok(mirror().tags.includes('parked'));assert.equal(mirror().done,false);
 assert.equal(commandRows(),2);
 assert.equal(history(),originalHistory);
 assert.equal(snap(a).tasks.filter(t=>t.id===task).length,1);
 assert.equal(op("select count(*) from ga_private.rm_min_pairs where owner_id="+lit(a)+";"),'1');
 assert.equal(op("select count(*) from public.akatsuki_links where user_id="+lit(a)+" and a_app='wf' and b_app='rm' and a_addr="+json(addr)+";"),'1');
 assert.equal(op("select count(*) from public.roadmap_suggestions where id='synthetic-skip' and done_at is null;"),'1');
 assert.equal(op("select count(*) from public.weekly_focus_entries where user_id="+lit(a)+" and item_key="+lit(addr.item_key)+" and payload->>'notes'='retain notes';"),'1');
 deny('direct authenticated command-table access held',()=>sql('authenticated',claims(a)+'select * from ga_private.rm_min_commands;'),/permission denied/);
 deny('operator cannot erase command evidence',()=>op('delete from ga_private.rm_min_commands;'),/RM_MIN_REVIEW_IMMUTABLE/);
 console.log(JSON.stringify({status:'PASS_DISPOSABLE_CHECKED_ACTION_ROUNDTRIP',oneExactMirror:true,doneAndSkip:true,
  originalAckRetained:true,oldReplyDoesNotUndoReopen:true,legacyUnreviewedDenied:true,wfJournalRequired:true,
  productionQualified:false,installationAuthorized:false,deploymentAllowed:false}));
}
