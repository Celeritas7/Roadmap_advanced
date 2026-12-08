import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {serverJournalDelta} from './prepare.mjs';
import {loadPlanner} from './source.mjs';
const exec=promisify(execFile);
export async function serverJournalAcceptance({op,sql,admin,claims,lit,json,id,a,b,addr,task,call,snap,data,db}){
 const marker="set rm_wf_server_journal.fixture='synthetic-only';\n";
 const delta=await serverJournalDelta(),planner=await loadPlanner();
 const as=(who,query)=>sql('authenticated',claims(who)+query);
 const denial=(name,fn,pattern)=>{assert.throws(fn,e=>pattern.test(String(e.stderr??e.message)),name);console.log('PASS '+name)};
 const scope=(key=addr.item_key,owner=a)=>'user_id='+lit(owner)+' and board_id='+lit(addr.board_id)+' and item_key='+lit(key);
 const row=(key=addr.item_key,owner=a)=>JSON.parse(op("select coalesce((select to_jsonb(t) from public.weekly_focus_entries t where "+scope(key,owner)+"),'null'::jsonb);"));
 const entries=()=>op("select jsonb_agg(to_jsonb(t) order by user_id,board_id,item_key) from public.weekly_focus_entries t;");
 const count=()=>Number(op('select count(*) from ga_private.rm_wf_server_receipts;'));
 const request=n=>JSON.parse(op('select to_jsonb(q) from public.akatsuki_requests q where seq='+n+';'));
 const rpc=(who,name,args)=>JSON.parse(as(who,'select public.'+name+'('+args+');'));
 const apply=(n,who=a,board=addr.board_id)=>rpc(who,'ga_weekly_focus_apply_roadmap_command',[n,lit(board)].join(','));
 const prepare=(base,kind,requestId,reason=null)=>rpc(a,'ga_roadmap_prepare_action',
  [lit(task),lit(requestId),base,lit(kind),kind==='task.skipped'?lit('synthetic-skip'):'null',reason===null?'null':lit(reason)].join(','));
 const publish=effect=>JSON.parse(as(a,'select row_to_json(q) from public.akatsuki_publish('+json(effect)+') q;'));
 const ack=(seq,reply,who=a)=>as(who,"select public.akatsuki_ack('wf',"+seq+",null,"+json(reply)+",'delivered');");
 const status=p=>rpc(a,'ga_roadmap_action_status',lit(p.request_id));
 const current=()=>row().payload;
 const sub=(payload=current())=>payload.subtasks.find(s=>s.id===addr.sub_id);
 const mirror=()=>snap(a).tasks.find(t=>t.id===task);
 const cas=(previous,next,key=addr.item_key)=>as(a,
  'update public.weekly_focus_entries set payload='+json(next)+',updated_at=clock_timestamp() where '+scope(key)+
  ' and updated_at='+lit(previous.updated_at)+'::timestamptz and payload='+json(previous.payload)+' returning item_key;');
 function project(){
  const payload=planner.projection(current(),addr.sub_id);
  const event=publish({from_app:'wf',to_app:'rm',kind:'task.upsert',src_addr:addr,src_clock:String(payload.u),
   payload,idempotency_key:'server-fixture:projection:'+JSON.stringify(payload)});
  const n=Number(event.seq);assert.equal(event.status,'pending');
  op('insert into ga_private.rm_min_permits(owner_id,seq,source_id,before_image,review_ref) select user_id,seq,'+
   lit(id(21))+",to_jsonb(e),'synthetic exact follow-up' from public.akatsuki_requests e where seq="+n+';');
  assert.equal(call('ga_roadmap_receive_task_event',n).task_id,task);
  assert.equal(call('ga_roadmap_ack_task_event',n).status,'delivered');
  return n;
 }
 // Preserve existing rows, including legacy journal bytes, a historical
 // marker-bearing task, unrelated record categories, and a foreign owner.
 const payload={subtasks:[{id:addr.sub_id,t:'Synthetic same title',done:false,lat:false,u:1,ctx:['focus'],detail:{retain:'yes'}},
  {id:'unrelated',t:'Unrelated',done:false,lat:false,u:2,notes:'keep'}],notes:'retain notes',custom:{nested:[1,'x']}};
 op('update public.weekly_focus_entries set payload='+json(payload)+' where '+scope()+';');
 op("create policy entries_delete_own on public.weekly_focus_entries for delete to authenticated using(user_id=auth.uid());\n"+
 'grant delete on public.weekly_focus_entries to authenticated;');
 const historyKey='__rm_request:77:receipt',historyClaim='__rm_request:77:intent',markedKey='app:legacy-marker';
 const historical={format:1,type:'receipt',intent:{seq:'77'},reply:{status:'applied',at:'2026-01-01T00:00:00.000Z'}};
 const fixtureRows=[
  [a,historyKey,historical],[a,historyClaim,{format:1,type:'intent',intent:{seq:'77'},outcome:'apply'}],
  [a,markedKey,{subtasks:[{id:'old',t:'Old',done:true,u:1}],wfRoadmapCommits:{'77':{historic:true}}}],
  [a,'__vault:synthetic',{record:'keep'}],[a,'__chat:synthetic',{record:'keep'}],
  [a,'app:cost-requests',{subtasks:[{id:'cost_1',t:'Cost request',u:0}],notes:'retain cost lane'}],
  [b,addr.item_key,{subtasks:[{id:addr.sub_id,t:'Foreign',done:false,u:1}],notes:'foreign'}]];
 op('insert into public.weekly_focus_entries(user_id,board_id,item_key,payload) values '+
  fixtureRows.map(([owner,key,p])=>'('+[lit(owner),lit(addr.board_id),lit(key),json(p)].join(',')+')').join(',')+';');
 const before=entries(),otherBefore=row(addr.item_key,b),oldHistory=row(historyKey),oldClaim=row(historyClaim);
 const vaultBefore=row('__vault:synthetic'),chatBefore=row('__chat:synthetic');
 const costBefore=row('app:cost-requests');
 denial('missing disposable marker refuses journal delta',()=>op(delta),/RM_WF_SERVER_JOURNAL_DISPOSABLE_ONLY/);
 op(marker+delta.replace(/commit;\n$/,'rollback;\n'));
 assert.equal(entries(),before);assert.equal(op("select to_regclass('ga_private.rm_wf_server_receipts') is null;"),'t');
 assert.equal(op("select not exists(select from pg_roles where rolname='rm_wf_command_writer');"),'t');
 op(marker+delta);assert.equal(entries(),before);assert.equal(count(),0);
 denial('replay of candidate installation refused',()=>op(marker+delta),/RM_WF_SERVER_JOURNAL_DISPOSABLE_ONLY/);
 console.log('PASS disposable installation and rollback preserve original rows');
 const fixed='2026-12-01T12:00:00.000Z',ms=Date.parse(fixed);
 const plan=(p,kind,base=planner.projection(p,addr.sub_id))=>JSON.parse(op('select ga_private.rm_wf_flat_plan('+
  [json(p),lit(addr.sub_id),lit(kind),json(base),ms].join(',')+');'));
 for(const kind of ['task.done','task.skipped']){
  const server=plan(payload,kind),client=planner.transition(payload,addr.sub_id,kind,fixed);
  assert.equal(server.outcome,'applied');assert.equal(client.outcome,'apply');assert.deepEqual(server.payload,client.payload);
 }
 for(const p of [
  {...payload,taskSchemaVersion:2},{...payload,subtasks:[...payload.subtasks,{...payload.subtasks[0]}]},
  {...payload,subtasks:[{...payload.subtasks[0],id:undefined}]},
  {...payload,subtasks:[{...payload.subtasks[0],id:2}]},
  {...payload,subtasks:[{...payload.subtasks[0],parentId:'x'}]},
  {...payload,subtasks:[{...payload.subtasks[0],u:9007199254740992}]},
  {...payload,subtasks:[{...payload.subtasks[0],archived:true}]},
  {...payload,subtasks:[{...payload.subtasks[0],occurrenceId:'recurring'}]}]){
  denial('unsupported or ambiguous checklist held',()=>plan(p,'task.done',planner.projection(payload,addr.sub_id)),/RM_WF_UNSUPPORTED_TASK/);
 }
 const changed={...payload,subtasks:payload.subtasks.map(s=>s.id===addr.sub_id?{...s,t:'Changed'}:s)};
 denial('different reviewed projection held',()=>plan(changed,'task.done',planner.projection(payload,addr.sub_id)),/RM_WF_SOURCE_CHANGED/);
 const aliasPayload={...payload,subtasks:payload.subtasks.map(s=>s.id===addr.sub_id?{...s,ctx:['@old',' @train ','@train']}:s)};
 const normalizedProjection=planner.projection(aliasPayload,addr.sub_id,[['@old','Old','old','@train']]);
 assert.deepEqual(normalizedProjection.ctx,['@train']);
 denial('context normalization ambiguity held rather than rewritten',()=>plan(aliasPayload,'task.done',normalizedProjection),/RM_WF_SOURCE_CHANGED/);
 console.log('PASS exact pinned Weekly Focus done/skip planner parity for canonical flat rows');
 // Historic reserved rows cannot be inserted, edited, deleted, or renamed;
 // no marker can be injected or stripped by a browser, definer or operator.
 const insert=(key,p)=>as(a,'insert into public.weekly_focus_entries(user_id,board_id,item_key,payload) values('+
  [lit(a),lit(addr.board_id),lit(key),json(p)].join(',')+');');
 denial('reserved key insertion refused',()=>insert('__rm_request:999:intent',historical),/RM_WF_LEGACY_JOURNAL_HELD/);
 denial('reserved key update refused',()=>as(a,'update public.weekly_focus_entries set payload='+json({bad:true})+' where '+scope(historyKey)+';'),/RM_WF_LEGACY_JOURNAL_HELD/);
 denial('reserved key delete refused',()=>as(a,'delete from public.weekly_focus_entries where '+scope(historyKey)+';'),/RM_WF_LEGACY_JOURNAL_HELD/);
 denial('rename into reserved key refused',()=>as(a,"update public.weekly_focus_entries set item_key='__rm_request:999:receipt' where "+scope()+';'),/RM_WF_LEGACY_JOURNAL_HELD/);
 denial('rename out of reserved key refused',()=>as(a,"update public.weekly_focus_entries set item_key='app:elsewhere' where "+scope(historyKey)+';'),/RM_WF_LEGACY_JOURNAL_HELD/);
 denial('marker injection on task refused',()=>cas(row(),{...current(),wfRoadmapCommits:{'999':{fake:true}}}),/RM_WF_MARKER_HELD/);
 denial('marker injection on insert refused',()=>insert('app:injection',{wfRoadmapCommits:{}}),/RM_WF_MARKER_HELD/);
 const oldMarked=row(markedKey),strip={...oldMarked.payload};delete strip.wfRoadmapCommits;
 denial('historical marker removal refused',()=>cas(oldMarked,strip,markedKey),/RM_WF_MARKER_HELD/);
 denial('historical marked row deletion held',()=>as(a,'delete from public.weekly_focus_entries where '+scope(markedKey)+';'),/RM_WF_MARKER_HELD/);
 denial('historical marked row rename held',()=>as(a,"update public.weekly_focus_entries set item_key='app:rename' where "+scope(markedKey)+';'),/RM_WF_MARKER_HELD/);
 denial('table truncate held even for operator',()=>op('truncate public.weekly_focus_entries;'),/RM_WF_TRUNCATE_HELD/);
 assert.equal(cas(oldMarked,{...oldMarked.payload,notes:'ordinary note'},markedKey),markedKey);
 assert.deepEqual(row(markedKey).payload.wfRoadmapCommits,oldMarked.payload.wfRoadmapCommits);
 insert('app:ordinary-delete',{subtasks:[{id:'1',t:'Ordinary',u:0}]});
 assert.equal(as(a,'delete from public.weekly_focus_entries where '+scope('app:ordinary-delete')+' returning item_key;'),'app:ordinary-delete');
 assert.equal(row('app:ordinary-delete'),null);
 assert.deepEqual(row(historyKey),oldHistory);assert.deepEqual(row(historyClaim),oldClaim);
 // Direct ACK and even an exact-looking browser claim cannot substitute for
 // the server receipt. The task and receipt are changed together.
 let base=project(),p=prepare(base,'task.done',id(181)),seq=Number(publish(p.effect).seq);
 const ordinary=row();
 assert.equal(cas(ordinary,{...ordinary.payload,notes:'concurrent ordinary note'}),addr.item_key);
 assert.equal(cas(ordinary,{...ordinary.payload,notes:'stale ordinary edit'}),'');
 const prior=row(),beforeCommand=entries();
 denial('ACK before server receipt held',()=>ack(seq,{status:'applied',at:fixed}),/RM_MIN_CHECKED_WRITER_REQUIRED/);
 denial('cross-owner command refused',()=>apply(seq,b),/RM_WF_COMMAND_REQUIRED/);
 denial('wrong active board refused',()=>apply(seq,a,'another-board'),/RM_WF_COMMAND_REQUIRED/);
 denial('anonymous claim refused',()=>sql('authenticated',claims(a,true)+'select public.ga_weekly_focus_apply_roadmap_command('+seq+','+lit(addr.board_id)+');'),/RM_MIN_ACTOR_DENIED/);
 denial('anon cannot execute command',()=>sql('anon',claims(a)+'select public.ga_weekly_focus_apply_roadmap_command('+seq+','+lit(addr.board_id)+');'),/permission denied/);
 denial('browser cannot write receipt',()=>as(a,"insert into ga_private.rm_wf_server_receipts(owner_id,seq) values("+lit(a)+','+seq+');'),/permission denied/);
 assert.equal(entries(),beforeCommand);assert.equal(count(),0);
 // Two actual independent PostgreSQL sessions attempt the same command.
 assert.match(db,/^rm-app-contract-[a-f0-9]{16}$/);
 const concurrent=()=>exec('docker',['exec',db,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','authenticated','-d','rm_min_fixture',
  '-c',claims(a)+'select public.ga_weekly_focus_apply_roadmap_command('+seq+','+lit(addr.board_id)+');'],
  {timeout:20000,maxBuffer:1048576}).then(x=>JSON.parse(x.stdout.trim()));
 const results=await Promise.all([concurrent(),concurrent()]);
 assert.deepEqual(results[0],results[1]);const receipt=results[0];
 assert.equal(receipt.protocol,'rm-wf-server-receipt-v1');assert.equal(receipt.owner_id,a);assert.equal(receipt.seq,seq);
 assert.equal(receipt.board,addr.board_id);assert.equal(receipt.item,addr.item_key);assert.equal(receipt.reply.status,'applied');
 assert.equal(count(),1);
 assert.deepEqual(apply(seq),receipt); // lost-response retry, not a new transition
 const committed=row();assert.equal(sub(committed.payload).done,true);
 assert.deepEqual(committed.payload.subtasks[1],prior.payload.subtasks[1]);
 assert.equal(committed.payload.notes,'concurrent ordinary note');assert.deepEqual(committed.payload.custom,prior.payload.custom);
 assert.equal(Object.hasOwn(committed.payload,'wfRoadmapCommits'),false);
 assert.deepEqual(sub(committed.payload).detail,sub(prior.payload).detail);
 assert.ok(sub(committed.payload).u>sub(prior.payload).u);
 denial('mismatched reply rejected',()=>ack(seq,{...receipt.reply,status:'already'}),/RM_MIN_CHECKED_WRITER_REQUIRED/);
 ack(seq,receipt.reply);const delivered=request(seq);assert.equal(delivered.status,'delivered');assert.deepEqual(delivered.reply,receipt.reply);
 ack(seq,receipt.reply);assert.deepEqual(request(seq),delivered);
 assert.equal(status(p).state,'awaiting-projection');assert.equal(mirror().done,false);
 base=project();assert.equal(status(p).state,'confirmed');assert.equal(mirror().done,true);
 // A later ordinary user reopen must not be overwritten by receipt replay.
 const reopened={...committed.payload,subtasks:committed.payload.subtasks.map(s=>s.id===addr.sub_id?{...s,done:false,u:s.u+1}:s)};
 assert.equal(cas(row(),reopened),addr.item_key);const reopenRow=row();
 assert.deepEqual(apply(seq),receipt);ack(seq,receipt.reply);
 assert.deepEqual(row(),reopenRow);assert.deepEqual(request(seq),delivered);assert.equal(count(),1);
 base=project();assert.equal(status(p).state,'superseded');assert.equal(mirror().done,false);
 p=prepare(base,'task.skipped',id(182),'later');seq=Number(publish(p.effect).seq);
 // A prior transition clock can be a millisecond ahead of the server stamp;
 // use no sleep or client timestamp guess: the checked source clock itself
 // is a bounded precondition. Tests should hold if it cannot be satisfied.
 const skipReceipt=apply(seq);
 assert.equal(skipReceipt.reply.status,'applied');assert.equal(sub().lat,true);assert.equal(sub().done,false);
 assert.ok(sub().latAt>0);assert.equal(count(),2);ack(seq,skipReceipt.reply);
 base=project();assert.equal(status(p).state,'confirmed');assert.ok(mirror().tags.includes('parked'));
 const parked=row(),unparked={...parked.payload,subtasks:parked.payload.subtasks.map(s=>s.id===addr.sub_id?{...s,lat:false,latAt:0,u:s.u+1}:s)};
 assert.equal(cas(parked,unparked),addr.item_key);base=project();
 p=prepare(base,'task.done',id(183));seq=Number(publish(p.effect).seq);
 const stale=row(),newer={...stale.payload,subtasks:stale.payload.subtasks.map(s=>s.id===addr.sub_id?{...s,t:'New user title',u:s.u+1}:s)};
 assert.equal(cas(stale,newer),addr.item_key);const now=row();
 denial('stale checked command does not rebase or create receipt',()=>apply(seq),/RM_WF_SOURCE_CHANGED/);
 assert.deepEqual(row(),now);assert.equal(count(),2);assert.equal(request(seq).status,'pending');
 denial('operator cannot delete immutable server receipts',()=>op('delete from ga_private.rm_wf_server_receipts;'),/RM_MIN_REVIEW_IMMUTABLE/);
 denial('operator cannot truncate immutable server receipts',()=>op('truncate ga_private.rm_wf_server_receipts;'),/RM_MIN_REVIEW_IMMUTABLE/);
 assert.deepEqual(row(addr.item_key,b),otherBefore);assert.deepEqual(row(historyKey),oldHistory);assert.deepEqual(row(historyClaim),oldClaim);
 assert.deepEqual(row('__vault:synthetic'),vaultBefore);assert.deepEqual(row('__chat:synthetic'),chatBefore);
 assert.deepEqual(row('app:cost-requests'),costBefore);
 assert.equal(cas(costBefore,{...costBefore.payload,notes:'ordinary Cost note'},'app:cost-requests'),'app:cost-requests');
 assert.equal(row('app:cost-requests').payload.notes,'ordinary Cost note');
 assert.equal(snap(a).tasks.filter(x=>x.id===task).length,1);
 console.log(JSON.stringify({status:'PASS_DISPOSABLE_SERVER_JOURNAL',sameOwnerConcurrentReplay:true,immutableServerReceipts:2,
  actualPlannerParity:true,crossOwnerDenied:true,legacyForgeryDenied:true,ordinaryCasPreserved:true,
  staleCommandHeld:true,productionQualified:false,installationAuthorized:false,activationAuthorized:false}));
}
