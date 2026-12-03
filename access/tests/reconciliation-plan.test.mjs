import test from 'node:test';
import assert from 'node:assert/strict';
import {assessReconciliationPlan,RECONCILIATION_SOURCE_PINS,RECONCILIATION_PLAN_PROTOCOL,RECONCILIATION_EVIDENCE_PROTOCOL,RECONCILIATION_SCHEMA} from '../acceptance/rm-a4d3-reconciliation-plan.mjs';
import {parseReconciliationJson} from '../acceptance/reconciliation-json.mjs';

// Entirely synthetic fixtures. Repeated opaque digest sentinels test binding;
// they are not PostgreSQL hashes and make no claim about database provenance.
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const hash='a'.repeat(64),changedHash='b'.repeat(64),now=Date.parse('2026-12-03T00:00:10.000Z');
const image=(table,row)=>({table,columns:Object.keys(row),before_image:JSON.stringify(row),row_digest:hash});
const edit=(envelope,update)=>{const row=JSON.parse(envelope.before_image);update(row);envelope.before_image=JSON.stringify(row);envelope.columns=Object.keys(row);return envelope};
const clone=x=>structuredClone(x);
const codes=result=>result.blockers.map(x=>x.code);
const noAuthority=result=>{
 for(const key of ['authorized','executionAllowed','hostedExecutionAllowed','productionQualified','activationAllowed','sourceIdentityEstablished','pairAdoptionAllowed','receiptSynthesisAllowed','admissionEnabled','checkedPairsEstablished'])assert.equal(result[key],false,key);
 assert.equal(Object.hasOwn(result,'operation'),false);
};

// The CLI suite can copy this constructor without importing node:test effects.
function fixture(at=now){
 const owner=uuid(1),created=new Date(at-2000).toISOString(),captured=new Date(at-1000).toISOString(),reviewed=new Date(at-500).toISOString();
 const roots=[1001,1002,1003,1004].map(uuid),linked=Array.from({length:241},(_,i)=>uuid(2001+i)),candidates=Array.from({length:69},(_,i)=>uuid(3001+i)),ordinary=Array.from({length:298},(_,i)=>uuid(4001+i));
 const tasks=[...roots,...linked,...candidates,...ordinary].map((id,i)=>image('public.roadmap_tasks',{
  id,user_id:owner,parent_id:i<4?null:roots[i%4],title:'Synthetic task '+i,kind:i<4?'group':'task',position:i,expanded:true,
  tags:i>=4&&i<314?['wf']:[],done:false,streak:0,streak_day:null,created_at:created,updated_at:created,
 }));
 const source_events=linked.map((taskId,i)=>image('public.akatsuki_requests',{
  seq:8000000001+i,user_id:owner,from_app:'wf',to_app:'rm',kind:'task.upsert',src_addr:{board_id:'synthetic',item_key:'study:fixture',sub_id:'item-'+i,opaque:{origin:'retained'}},
  src_clock:'opaque-'+i,payload:{title:'Source '+i,done:false},status:'delivered',reply:null,reply_seq:null,created_at:created,delivered_at:created,idempotency_key:'synthetic-source-'+i,
 }));
 const links=linked.map((taskId,i)=>{const event=JSON.parse(source_events[i].before_image);return image('public.akatsuki_links',{
  id:uuid(5001+i),user_id:owner,a_app:'wf',a_addr:event.src_addr,a_clock:event.src_clock,b_app:'rm',b_addr:{id:taskId},kind:'task.upsert',seq:event.seq,orphaned_at:null,
 })});
 const pins={...RECONCILIATION_SOURCE_PINS,catalog_digest:hash,dependency_digest:hash};
 const evidence={protocol:RECONCILIATION_EVIDENCE_PROTOCOL,captured_at:captured,complete:true,owner_id:owner,pins,witness_digest:hash,
  inventory:{task_ids:tasks.map(t=>JSON.parse(t.before_image).id),link_ids:links.map(t=>JSON.parse(t.before_image).id),candidate_ids:candidates,root_ids:roots,task_set_digest:hash},
  rows:{tasks,links,source_events,completion_events:[],mirror_pairs:[],mirror_receipts:[],hub_received:[],hub_acknowledged:[],done_requests:[],done_aliases:[],done_receipts:[],hold_decisions:[],retained_rows:[]},
  projection:{owner_id:owner,qualified:false,revision:hash,records:[...linked,...candidates].map(task_id=>({task_id,state:'unresolved',row_digest:hash}))},
  admission:{mirror_enabled:false,hub_enabled:false,completion_enabled:false},coverage:{owner_verified:true,catalog_qualified:true,dependency_scope_complete:true,source_history_complete:true,completion_history_complete:true,foreign_references:[],unknown_dependencies:[],source_conflicts:[]},
 };
 const manifest={protocol:RECONCILIATION_PLAN_PROTOCOL,environment:'synthetic-disposable',owner_id:owner,pins:clone(pins),reviewed_revision:hash,reviewed_witness_digest:hash,reviewed_evidence:clone(evidence),
  link_reviews:links.map((l,i)=>({link_id:uuid(5001+i),task_id:linked[i],original_event_seq:String(8000000001+i),latest_event_seq:String(8000000001+i),review_id:uuid(6001+i),review_ref:'synthetic-individual-link-'+i,reviewed_at:reviewed,review_state:'reviewed-for-planning'})),
  dispositions:candidates.map((task_id,i)=>({task_id,state:'unresolved',hold_decision_id:null,review_id:uuid(7001+i),review_ref:'synthetic-individual-candidate-'+i,reviewed_at:reviewed,review_state:'reviewed-for-planning'})),
 };
 return {manifest,evidence,now:at};
}
const assessed=f=>assessReconciliationPlan(f.manifest,f.evidence,{now:f.now});
function both(f,change){change(f.evidence);f.manifest.reviewed_evidence=clone(f.evidence)}
function eventRow(f,index=0){return JSON.parse(f.evidence.rows.source_events[index].before_image)}
function addPair(f){
 const e=eventRow(f),taskId=f.manifest.link_reviews[0].task_id,created=e.created_at;
 both(f,current=>{
  current.rows.mirror_pairs.push(image('ga_private.roadmap_mirror_pairs',{auth_user_id:current.owner_id,address_hash:'c'.repeat(32),address:e.src_addr,task_id:taskId,project:'lang',last_seq:e.seq,last_payload:e.payload,suppressed:false,source_deleted:false,effect_seq:e.seq}));
  current.rows.mirror_receipts.push(image('ga_private.roadmap_mirror_receipts',{auth_user_id:current.owner_id,seq:e.seq,address:e.src_addr,payload:e.payload,created_at:created}));
  const {from_app,to_app,kind,src_addr,src_clock,payload,idempotency_key}=e;
  current.rows.hub_received.push(image('ga_private.roadmap_hub_received',{auth_user_id:current.owner_id,seq:e.seq,evidence:{from_app,to_app,kind,src_addr,src_clock,payload,idempotency_key},received_at:created}));
  current.rows.hub_acknowledged.push(image('ga_private.roadmap_hub_acknowledged',{auth_user_id:current.owner_id,seq:e.seq,result:{seq:e.seq,address:e.src_addr,status:'delivered',outcome:'paired',replayed:false},acknowledged_at:created}));
  edit(current.rows.tasks.find(row=>JSON.parse(row.before_image).id===taskId),row=>{row.title=e.payload.title;row.tags=['wf','lang'];row.done=e.payload.done});
  current.projection.records.find(r=>r.task_id===taskId).state='paired-review-required';
 });return taskId;
}
function addCompletion(f,{eventSeq=8100000001,replySeq=8100000002,status='applied',outcome=status,requestId=uuid(9001),recorded=true}={}){
 const source=eventRow(f),taskId=f.manifest.link_reviews[0].task_id,created=source.created_at;
 both(f,current=>{
  const effect={from_app:'rm',to_app:'wf',kind:'task.done',src_addr:source.src_addr,src_clock:null,payload:{...source.src_addr,at:created,suggestion_id:null},idempotency_key:'rm:done:'+requestId},reply={status};
  current.rows.completion_events.push(image('public.akatsuki_requests',{seq:eventSeq,user_id:current.owner_id,...effect,status:'delivered',reply,reply_seq:replySeq,created_at:created,delivered_at:created}));
  current.rows.done_requests.push(image('ga_private.roadmap_done_requests',{auth_user_id:current.owner_id,request_id:requestId,task_id:taskId,suggestion_id:null,effect,last_reply_seq:recorded?replySeq:0,last_reply:recorded?reply:null,outcome:recorded?outcome:null,closed:recorded,created_at:created}));
  current.rows.done_aliases.push(image('ga_private.roadmap_done_aliases',{auth_user_id:current.owner_id,request_id:requestId,canonical_id:requestId,task_id:taskId,suggestion_id:null}));
  if(recorded)current.rows.done_receipts.push(image('ga_private.roadmap_done_receipts',{auth_user_id:current.owner_id,reply_seq:replySeq,request_id:requestId,hub_seq:eventSeq,reply,outcome,created_at:created}));
  if(recorded&&['applied','already','unknown'].includes(outcome))edit(current.rows.tasks.find(row=>JSON.parse(row.before_image).id===taskId),row=>{if(outcome==='unknown')row.tags=[...row.tags,'orphaned'];else row.done=true});
 });
}

test('all241 legacy mappings and69 individual unresolved reviews prepare a nonauthorizing handoff',()=>{
 const result=assessed(fixture());assert.equal(result.ready,true,JSON.stringify(result.blockers));assert.equal(result.evidenceReady,true);assert.equal(result.reviewComplete,true);
 assert.deepEqual(Object.keys(result.counts),RECONCILIATION_SCHEMA.counts);assert.equal(result.counts.tasks,612);assert.equal(result.counts.mappingsPrepared,241);assert.equal(result.counts.unresolvedCandidates,69);
 assert.equal(result.counts.existingPairs,0);assert.equal(result.counts.originalReceiveReceipts,0);assert.equal(result.counts.originalAckReceipts,0);
 assert.ok(result.admissionBlockers.some(x=>x.code==='CHECKED_PAIR_MISSING'));assert.ok(result.admissionBlockers.some(x=>x.code==='ORIGINAL_RECEIVE_MISSING'));assert.ok(result.admissionBlockers.some(x=>x.code==='ORIGINAL_ACK_MISSING'));
 assert.ok(result.admissionBlockers.some(x=>x.code==='UNPAIRED_CANDIDATES'));assert.equal(result.mappings[0].existing_pair,null);noAuthority(result);assert.ok(Object.isFrozen(result));
});

test('unknown evidence remains distinct from asserted complete absence and produces no mappings',()=>{
 const f=fixture();f.manifest.reviewed_evidence=null;f.manifest.link_reviews=null;f.manifest.dispositions=null;
 const result=assessReconciliationPlan(f.manifest,null,{now});assert.equal(result.ready,false);assert.equal(result.evidenceReady,false);assert.equal(result.counts.tasks,0);assert.deepEqual(result.mappings,[]);
 assert.ok(codes(result).includes('REVIEW_EVIDENCE_MISSING'));assert.ok(codes(result).includes('CURRENT_EVIDENCE_MISSING'));noAuthority(result);
});

test('malformed and falsy values fail closed without throwing or leaking values',()=>{
 for(const bad of [null,false,0,'private-owner-secret',[],{},undefined]){const f=fixture();assert.doesNotThrow(()=>assessReconciliationPlan(bad,bad,{now}));const result=assessReconciliationPlan(f.manifest,bad,{now});assert.equal(result.ready,false);noAuthority(result);assert.ok(!JSON.stringify(result.blockers).includes('private-owner-secret'))}
 const f=fixture();for(const bad of [false,0,'']){f.manifest.reviewed_evidence=bad;assert.equal(assessed(f).ready,false)}
});

test('all source pins, catalog/dependency/set witnesses and current full images must remain exact',()=>{
 for(const change of [e=>{e.pins.catalog_digest=changedHash},e=>{e.inventory.task_set_digest=changedHash},e=>{e.witness_digest=changedHash},e=>{edit(e.rows.tasks[400],r=>{r.title+=' changed'})}]){
  const f=fixture();change(f.evidence);assert.equal(assessed(f).ready,false);
 }
 const f=fixture();f.manifest.pins.commonplace_commit='0'.repeat(40);assert.ok(codes(assessed(f)).includes('SOURCE_PINS_UNREVIEWED'));
});

test('stale, future and backwards current capture is refused; a returned unchanged revision may match',()=>{
 const f=fixture();assert.equal(assessReconciliationPlan(f.manifest,f.evidence,{now:now+300000}).ready,false);
 f.evidence.captured_at=new Date(now+1).toISOString();assert.ok(codes(assessed(f)).includes('EVIDENCE_CLOCK_INVALID'));
 f.evidence.captured_at=new Date(now-1500).toISOString();assert.ok(codes(assessed(f)).includes('EVIDENCE_CLOCK_INVALID'));
 f.evidence.captured_at=new Date(now-100).toISOString();assert.equal(assessed(f).ready,true);
});

test('full owner sets, every parent chain, and the69 exact unlinked identities are checked',()=>{
 for(const change of [e=>{e.rows.tasks.pop()},e=>{edit(e.rows.tasks[4],r=>{r.user_id=uuid(99)})},e=>{edit(e.rows.tasks[4],r=>{r.parent_id=uuid(999999)})},e=>{edit(e.rows.tasks[4],r=>{r.parent_id=r.id})},e=>{e.inventory.candidate_ids[0]=e.inventory.root_ids[0]},e=>{e.inventory.candidate_ids[0]=JSON.parse(e.rows.tasks[4].before_image).id}]){
  const f=fixture();both(f,change);assert.equal(assessed(f).ready,false);
 }
});

test('omitted columns, duplicate semantic keys and malformed task shapes are rejected',()=>{
 for(const change of [e=>{edit(e.rows.tasks[4],r=>{delete r.user_id})},e=>{edit(e.rows.tasks[4],r=>{r.title=null})},e=>{edit(e.rows.tasks[4],r=>{r.position='bad'})},e=>{e.rows.tasks[4].before_image=e.rows.tasks[4].before_image.replace('{','{"title":"duplicate",')}]){
  const f=fixture();both(f,change);assert.equal(assessed(f).ready,false);
 }
});

test('unknown history is blocked, and partial-address or wrong-owner correlation never maps',()=>{
 for(const change of [e=>{e.rows.source_events=null},e=>{e.rows.done_receipts=null},e=>{e.coverage.source_history_complete=false},e=>{edit(e.rows.source_events[0],r=>{r.src_addr.opaque.origin='different'})},e=>{edit(e.rows.links[0],r=>{r.b_addr.id=JSON.parse(e.rows.tasks[5].before_image).id})}]){
  const f=fixture();both(f,change);assert.equal(assessed(f).ready,false);
 }
});

test('a later pending event is the latest source event without becoming a consumed pair cursor',()=>{
 const f=fixture();addPair(f);const next=eventRow(f);next.seq=8200000001;next.status='pending';next.delivered_at=null;next.idempotency_key='synthetic-later';next.payload={title:'Pending later source'};
 both(f,e=>e.rows.source_events.push(image('public.akatsuki_requests',next)));assert.ok(codes(assessed(f)).includes('REVIEW_INVALID'));
 f.manifest.link_reviews[0].latest_event_seq=String(next.seq);const result=assessed(f);assert.equal(result.ready,true,JSON.stringify(result.blockers));assert.equal(result.mappings[0].latest_event_seq,String(next.seq));
 assert.equal(result.mappings[0].existing_pair.last_seq,'8000000001');assert.equal(result.counts.pendingSourceEvents,1);assert.ok(result.mappings[0].admissionBlockers.includes('SOURCE_WORK_PENDING'));noAuthority(result);
});

test('exact original private receive and ACK facts are reported without deriving creation identity',()=>{
 const f=fixture();addPair(f);const result=assessed(f);assert.equal(result.ready,true,JSON.stringify(result.blockers));assert.equal(result.counts.existingPairs,1);assert.equal(result.counts.originalReceiveReceipts,1);assert.equal(result.counts.originalAckReceipts,1);noAuthority(result);
 for(const change of [e=>{edit(e.rows.hub_received[0],r=>{r.evidence.src_clock={changed:true}})},e=>{edit(e.rows.hub_received[0],r=>{r.evidence.idempotency_key='wrong'})},e=>{edit(e.rows.hub_acknowledged[0],r=>{r.result.address.sub_id='wrong'})},e=>{edit(e.rows.mirror_receipts[0],r=>{r.payload.title='wrong'})}]){
  const broken=clone(f);both(broken,change);assert.ok(codes(assessed(broken)).includes('RECEIPT_BINDING_MISMATCH'));
 }
});

test('missing original receive and ACK receipts stay visible even when a checked pair row exists',()=>{
 const f=fixture();addPair(f);both(f,e=>{e.rows.hub_received=[];e.rows.hub_acknowledged=[]});const result=assessed(f);assert.equal(result.ready,true);
 assert.ok(result.mappings[0].admissionBlockers.includes('ORIGINAL_RECEIVE_MISSING'));assert.ok(result.mappings[0].admissionBlockers.includes('ORIGINAL_ACK_MISSING'));noAuthority(result);
});

test('later applied completion controls effects while a consumed source may advance only last_seq',()=>{
 const f=fixture();addPair(f);addCompletion(f);const later=eventRow(f);later.seq=8050000001;later.idempotency_key='synthetic-intermediate';later.payload={title:'Older than completion'};
 both(f,e=>{
  e.rows.source_events.push(image('public.akatsuki_requests',later));e.rows.mirror_receipts.push(image('ga_private.roadmap_mirror_receipts',{auth_user_id:e.owner_id,seq:later.seq,address:later.src_addr,payload:later.payload,created_at:later.created_at}));
  edit(e.rows.mirror_pairs[0],r=>{r.last_seq=later.seq;r.last_payload=later.payload;r.effect_seq=8100000002});
 });f.manifest.link_reviews[0].latest_event_seq=String(later.seq);
 const result=assessed(f);assert.equal(result.ready,true,JSON.stringify(result.blockers));const mapping=result.mappings[0];assert.equal(mapping.existing_pair.last_seq,String(later.seq));assert.equal(mapping.existing_pair.effect_seq,'8100000002');
 assert.equal(mapping.completion_order.records[0].recorded_outcome,'applied');assert.equal(mapping.completion_order.records[0].current_view,'applied');assert.equal(mapping.completion_order.latest_recorded_applied_seq,'8100000002');
});

test('stale and removed replies do not become the applied effect or undo recorded outcomes',()=>{
 for(const [status,outcome]of [['stale','stale'],['applied','removed']]){
  const f=fixture();addPair(f);addCompletion(f,{status,outcome});if(outcome==='removed')both(f,e=>edit(e.rows.mirror_pairs[0],r=>{r.suppressed=true}));
  const result=assessed(f);assert.equal(result.ready,true,JSON.stringify(result.blockers));assert.equal(result.mappings[0].existing_pair.effect_seq,'8000000001');assert.equal(result.mappings[0].completion_order.latest_recorded_applied_seq,null);
  assert.equal(result.mappings[0].completion_order.records[0].recorded_outcome,outcome);
 }
});

test('superseded receipt needs a later or equal existing effect and never advances it',()=>{
 const f=fixture();addPair(f);addCompletion(f,{outcome:'superseded'});assert.ok(codes(assessed(f)).includes('ORDERING_CONFLICT'));
 const later=eventRow(f);later.seq=8200000001;later.idempotency_key='synthetic-later-applied';
 both(f,e=>{
  e.rows.source_events.push(image('public.akatsuki_requests',later));e.rows.mirror_receipts.push(image('ga_private.roadmap_mirror_receipts',{auth_user_id:e.owner_id,seq:later.seq,address:later.src_addr,payload:later.payload,created_at:later.created_at}));
  edit(e.rows.mirror_pairs[0],r=>{r.last_seq=later.seq;r.last_payload=later.payload;r.effect_seq=later.seq});
 });f.manifest.link_reviews[0].latest_event_seq=String(later.seq);const result=assessed(f);assert.equal(result.ready,true,JSON.stringify(result.blockers));assert.equal(result.mappings[0].completion_order.latest_recorded_applied_seq,null);assert.equal(result.mappings[0].completion_order.records[0].current_view,'superseded');
});

test('a saved request with no recorded receipt remains unresolved and is never a fabricated removed success',()=>{
 const f=fixture();addPair(f);addCompletion(f,{recorded:false});both(f,e=>edit(e.rows.mirror_pairs[0],r=>{r.suppressed=true}));const result=assessed(f);assert.equal(result.ready,true,JSON.stringify(result.blockers));
 assert.equal(result.counts.unresolvedCompletions,1);assert.equal(result.mappings[0].completion_order.records[0].recorded_outcome,null);assert.equal(result.mappings[0].completion_order.records[0].current_view,null);assert.ok(result.mappings[0].admissionBlockers.includes('COMPLETION_UNRESOLVED'));noAuthority(result);
});

test('an active held disposition binds the actual ledger and full original task beforeimage',()=>{
 const f=fixture(),taskId=f.manifest.dispositions[0].task_id,task=f.evidence.rows.tasks.find(r=>JSON.parse(r.before_image).id===taskId),decision=uuid(10001);
 both(f,e=>{
  e.rows.hold_decisions.push(image('ga_private.rm_recovery_hold_decisions',{decision_id:decision,owner_id:e.owner_id,task_id:taskId,row_digest:task.row_digest,before_image:JSON.parse(task.before_image),review_ref:'synthetic-preservation',held_at:new Date(now-1500).toISOString(),release_id:null,release_ref:null,released_at:null}));
  e.projection.records.find(r=>r.task_id===taskId).state='held';
 });f.manifest.dispositions[0].state='held';f.manifest.dispositions[0].hold_decision_id=decision;
 const result=assessed(f);assert.equal(result.ready,true,JSON.stringify(result.blockers));assert.equal(result.counts.heldCandidates,1);assert.equal(result.counts.unresolvedCandidates,68);noAuthority(result);
 both(f,e=>edit(e.rows.hold_decisions[0],r=>{r.before_image.title='changed original'}));assert.ok(codes(assessed(f)).includes('HOLD_CONFLICT'));
});

test('each of310 reviews is independent and exactly scoped; bulk, pending and duplicate reviews refuse',()=>{
 for(const change of [m=>{m.link_reviews.pop()},m=>{m.dispositions[0].review_state='pending'},m=>{m.dispositions[0].review_id=m.link_reviews[0].review_id},m=>{m.link_reviews[0].original_event_seq=m.link_reviews[1].original_event_seq},m=>{m.dispositions[0].task_id=m.dispositions[1].task_id}]){
  const f=fixture();change(f.manifest);const result=assessed(f);assert.equal(result.ready,false);assert.equal(result.reviewComplete,false);noAuthority(result);
 }
});

test('bigint source sequences and opaque numeric JSON stay exact and incompatible checked routes stay blocked',()=>{
 const f=fixture(),huge='9100000000000001';
 both(f,e=>{
  for(const row of [e.rows.source_events[0],e.rows.links[0]])row.before_image=row.before_image.replace('8000000001',huge).replace('"opaque":{"origin":"retained"}','"opaque":{"origin":"retained","n":9100000000000001,"exp":1e999}');
 });f.manifest.link_reviews[0].original_event_seq=huge;f.manifest.link_reviews[0].latest_event_seq=huge;
 const result=assessed(f);assert.equal(result.ready,true,JSON.stringify(result.blockers));assert.equal(result.mappings[0].original_event_seq,huge);assert.match(result.mappings[0].source_address,/9100000000000001/);assert.match(result.mappings[0].source_address,/1e999/);
 assert.equal(result.counts.incompatibleSequences,1);assert.ok(result.mappings[0].admissionBlockers.includes('CHECKED_SEQUENCE_INCOMPATIBLE'));noAuthority(result);
 f.manifest.link_reviews[0].original_event_seq='9100000000000000';assert.equal(assessed(f).ready,false);
});

test('raw parser retains exact huge/exponent lexemes and rejects non-JSON or duplicate escaped keys',()=>{
 const row=parseReconciliationJson('{"seq":9100000000000001,"x":-1.234567890123456789e999,"payload":{"n":1e999}}');
 assert.equal(row.fields.get('seq').raw,'9100000000000001');assert.equal(row.fields.get('x').raw,'-1.234567890123456789e999');assert.equal(row.fields.get('payload').raw,'{"n":1e999}');
 for(const bad of ['{"a":1,}','{"a":1//comment\n}','{"a":NaN}','{"a":0x10}','{"a":1,"\\u0061":2}','{"nested":{"a":1,"a":2}}','{"a":undefined}','{"a":Infinity}','[1,,2]','{"a":+1}'])assert.throws(()=>parseReconciliationJson(bad));
});

test('raw parser and assessor impose depth, node, row and source-address bounds',()=>{
 assert.throws(()=>parseReconciliationJson('['.repeat(65)+'0'+']'.repeat(65)));
 assert.throws(()=>parseReconciliationJson('['+'0,'.repeat(100000)+'0]'));
 assert.throws(()=>parseReconciliationJson(JSON.stringify({large:'x'.repeat(1048576)})));
 const f=fixture();both(f,e=>{for(const row of [e.rows.links[0],e.rows.source_events[0]])edit(row,r=>{(r.a_addr??r.src_addr).opaque.padding='x'.repeat(4096)})});assert.equal(assessed(f).ready,false);
});

test('projection, foreign references and admission switches cannot be smuggled into a ready report',()=>{
 for(const change of [e=>{e.projection.qualified=true},e=>{e.projection.records[0].row_digest=changedHash},e=>{e.projection.records.pop()},e=>{e.coverage.foreign_references=['private-exact-id']},e=>{e.admission.mirror_enabled=true}]){
  const f=fixture();both(f,change);const result=assessed(f);assert.equal(result.ready,false);assert.ok(!JSON.stringify(result.blockers).includes('private-exact-id'));noAuthority(result);
 }
});

test('the69 candidates are the full unlinked tagged set, and retained admission rows cannot contradict disabled gates',()=>{
 const extra=fixture();both(extra,e=>{edit(e.rows.tasks[400],r=>{r.tags=['wf']});e.projection.records.push({task_id:JSON.parse(e.rows.tasks[400].before_image).id,state:'unresolved',row_digest:hash})});
 assert.ok(codes(assessed(extra)).includes('INVENTORY_INVALID'));
 const gates=fixture();both(gates,e=>e.rows.retained_rows.push(image('ga_private.roadmap_hub_access',{auth_user_id:e.owner_id,enabled:true,review_ref:'synthetic-contradiction'})));
 assert.ok(codes(assessed(gates)).includes('ADMISSION_STATE_INVALID'));
 both(gates,e=>edit(e.rows.retained_rows[0],r=>{r.enabled=false}));assert.equal(assessed(gates).ready,true);
});

test('completion canonical self-alias is required, aliases cannot point at another request, and task identity cannot rely on a missing pair',()=>{
 const f=fixture();addPair(f);addCompletion(f,{recorded:false});assert.equal(assessed(f).ready,true);
 const missing=clone(f);both(missing,e=>{e.rows.done_aliases=[]});assert.ok(codes(assessed(missing)).includes('COMPLETION_BINDING_MISMATCH'));
 const other=clone(f);both(other,e=>edit(e.rows.done_aliases[0],r=>{r.canonical_id=uuid(999)}));assert.equal(assessed(other).ready,false);
 const unpaired=clone(f);both(unpaired,e=>{
  e.rows.mirror_pairs=[];e.rows.mirror_receipts=[];e.rows.hub_received=[];e.rows.hub_acknowledged=[];e.projection.records[0].state='unresolved';
  edit(e.rows.done_requests[0],r=>{r.task_id=uuid(999)});edit(e.rows.done_aliases[0],r=>{r.task_id=uuid(999)});
 });assert.ok(codes(assessed(unpaired)).includes('COMPLETION_BINDING_MISMATCH'));
});

test('request publication order cannot replace reply order, and a historical receipt cannot borrow another event reply sequence',()=>{
 const f=fixture();addPair(f);
 addCompletion(f,{eventSeq:8100000001,replySeq:8200000002,status:'applied',requestId:uuid(9001)});
 addCompletion(f,{eventSeq:8100000002,replySeq:8200000001,status:'stale',requestId:uuid(9002)});
 both(f,e=>edit(e.rows.mirror_pairs[0],r=>{r.effect_seq=8200000002}));const result=assessed(f);assert.equal(result.ready,true,JSON.stringify(result.blockers));
 assert.deepEqual(result.mappings[0].completion_order.records.map(r=>r.reply_seq),['8200000001','8200000002']);
 assert.equal(result.mappings[0].completion_order.records[0].recorded_outcome,'stale');assert.equal(result.mappings[0].completion_order.records[0].current_view,'superseded');
 const collision=clone(f);both(collision,e=>{
  e.rows.done_receipts.splice(1,1);edit(e.rows.done_requests[1],r=>{r.last_reply_seq=0;r.last_reply=null;r.outcome=null;r.closed=false});
  edit(e.rows.done_receipts[0],r=>{r.reply_seq=8200000001;r.outcome='stale';r.reply={status:'stale'}});
  edit(e.rows.done_requests[0],r=>{r.last_reply_seq=8200000001;r.last_reply={status:'stale'};r.outcome='stale'});
 });assert.ok(codes(assessed(collision)).includes('ORDERING_CONFLICT'));
});

test('source deletion flags follow a proven source or unknown effect; preserved older flags remain explicitly unproven',()=>{
 const f=fixture();addPair(f);both(f,e=>edit(e.rows.mirror_pairs[0],r=>{r.source_deleted=true}));assert.ok(codes(assessed(f)).includes('ORDERING_CONFLICT'));
 const unknown=fixture();addPair(unknown);addCompletion(unknown,{status:'unknown'});both(unknown,e=>edit(e.rows.mirror_pairs[0],r=>{r.effect_seq=8100000002}));assert.ok(codes(assessed(unknown)).includes('ORDERING_CONFLICT'));
 both(unknown,e=>edit(e.rows.mirror_pairs[0],r=>{r.source_deleted=true}));assert.equal(assessed(unknown).ready,true);
 const applied=fixture();addPair(applied);addCompletion(applied);both(applied,e=>edit(e.rows.mirror_pairs[0],r=>{r.effect_seq=8100000002}));assert.ok(assessed(applied).mappings[0].admissionBlockers.includes('SOURCE_STATE_UNPROVEN'));
});

test('nullable text clocks and orphan timestamps reject structurally impossible PostgreSQL row values',()=>{
 for(const change of [e=>{edit(e.rows.source_events[0],r=>{r.src_clock={not:'text'}});edit(e.rows.links[0],r=>{r.a_clock={not:'text'}})},e=>{edit(e.rows.links[0],r=>{r.orphaned_at=[]})}]){
  const f=fixture();both(f,change);assert.equal(assessed(f).ready,false);
 }
});

test('unpublished saved completion and unknown completion scope cannot disappear from the handoff',()=>{
 const f=fixture();addPair(f);addCompletion(f,{recorded:false});both(f,e=>{e.rows.completion_events=[]});const result=assessed(f);assert.equal(result.ready,true,JSON.stringify(result.blockers));
 assert.equal(result.counts.unresolvedCompletions,1);assert.equal(result.mappings[0].completion_order.records[0].event_seq,null);assert.equal(result.mappings[0].completion_order.records[0].request_id,uuid(9001));
 const outside=fixture();addPair(outside);addCompletion(outside,{recorded:false});both(outside,e=>edit(e.rows.completion_events[0],r=>{r.src_addr.sub_id='outside-reviewed-scope'}));assert.equal(assessed(outside).ready,false);
});

test('existing pair project and known current source effects must agree with the exact source contract',()=>{
 const f=fixture();addPair(f);assert.equal(assessed(f).ready,true);
 for(const change of [e=>{edit(e.rows.mirror_pairs[0],r=>{r.project='dx'})},e=>{edit(e.rows.tasks[4],r=>{r.title='not the applied source'})},e=>{edit(e.rows.tasks[4],r=>{r.tags=['wf','dx']})},e=>{edit(e.rows.tasks[4],r=>{r.done=true})}]){
  const broken=clone(f);both(broken,change);assert.equal(assessed(broken).ready,false);
 }
});

test('saved completion payload preserves the full opaque address and only overrides its original at/suggestion keys',()=>{
 const f=fixture();both(f,e=>{for(const row of [e.rows.source_events[0],e.rows.links[0]])edit(row,r=>{const address=r.src_addr??r.a_addr;address.at={opaque:'original'};address.suggestion_id={opaque:'source-value'}})});
 addPair(f);addCompletion(f,{recorded:false});assert.equal(assessed(f).ready,true);
 for(const change of [payload=>{payload.board_id='another-source'},payload=>{payload.at='invalid'},payload=>{payload.suggestion_id='not-saved'},payload=>{payload.extra='not-in-original-effect'}]){
  const broken=clone(f);both(broken,e=>{edit(e.rows.done_requests[0],r=>change(r.effect.payload));edit(e.rows.completion_events[0],r=>change(r.payload))});
  assert.ok(codes(assessed(broken)).includes('COMPLETION_BINDING_MISMATCH'));
 }
});

test('current applied/already and unknown outcomes require their known live task effects without inventing history',()=>{
 for(const status of ['applied','already','unknown']){
  const f=fixture();addPair(f);addCompletion(f,{status});both(f,e=>edit(e.rows.mirror_pairs[0],r=>{r.effect_seq=8100000002;if(status==='unknown')r.source_deleted=true}));assert.equal(assessed(f).ready,true);
  both(f,e=>edit(e.rows.tasks[4],r=>{if(status==='unknown')r.tags=r.tags.filter(tag=>tag!=='orphaned');else r.done=false}));assert.ok(codes(assessed(f)).includes('ORDERING_CONFLICT'));
 }
});

test('unrelated owner hub history is retained in full while specialized routes cannot be hidden in the generic bucket',()=>{
 const f=fixture(),source=eventRow(f),link=JSON.parse(f.evidence.rows.links[0].before_image);
 source.seq=8300000001;source.from_app='fixture-source';source.to_app='fixture-target';source.kind='fixture.retained';source.idempotency_key='unrelated-history';
 link.id=uuid(11001);link.a_app='fixture-source';link.b_app='fixture-target';link.kind='fixture.retained';link.seq=source.seq;
 both(f,e=>{e.rows.retained_rows.push(image('public.akatsuki_requests',source),image('public.akatsuki_links',link))});assert.equal(assessed(f).ready,true);
 const smuggled=clone(f);both(smuggled,e=>edit(e.rows.retained_rows[0],r=>{r.from_app='wf';r.to_app='rm';r.kind='task.upsert'}));assert.ok(codes(assessed(smuggled)).includes('SOURCE_SCOPE_UNREVIEWED'));
 const duplicate=clone(f);both(duplicate,e=>e.rows.retained_rows.push(clone(e.rows.retained_rows[0])));assert.ok(codes(assessed(duplicate)).includes('IDENTITY_MISMATCH'));
 const unreviewed=clone(f);both(unreviewed,e=>e.rows.retained_rows.push(image('ga_private.roadmap_shared_access',{auth_user_id:e.owner_id,enabled:false,review_ref:'retain-for-schema-review'})));
 assert.ok(codes(assessed(unreviewed)).includes('RETAINED_SCOPE_UNREVIEWED'));
});

test('retained answer and study history use the actual request and task/day keys',()=>{
 const f=fixture();both(f,e=>{
  for(let i=0;i<2;i++){
   e.rows.retained_rows.push(image('ga_private.roadmap_answer_receipts',{auth_user_id:e.owner_id,request_id:uuid(12001+i),seq:null,payload:{fixture:i},outcome:'skipped',effect:null,created_at:new Date(now-2000).toISOString()}));
   e.rows.retained_rows.push(image('ga_private.roadmap_study_report_pairs',{auth_user_id:e.owner_id,task_id:uuid(4001),day_key:'2026-12-0'+(i+1),last_seq:i+1,session_id:null,row_snapshot:null,managed:false}));
  }
 });assert.equal(assessed(f).ready,true);
 both(f,e=>e.rows.retained_rows.push(clone(e.rows.retained_rows[0])));assert.ok(codes(assessed(f)).includes('IDENTITY_MISMATCH'));
});

test('a retained unsafe bigint cannot masquerade as a checked private receipt or pair cursor',()=>{
 const f=fixture();addPair(f);both(f,e=>{
  for(const row of [e.rows.source_events[0],e.rows.links[0],e.rows.mirror_pairs[0],e.rows.mirror_receipts[0],e.rows.hub_received[0],e.rows.hub_acknowledged[0]])row.before_image=row.before_image.replaceAll('8000000001','9100000000000001');
 });f.manifest.link_reviews[0].original_event_seq='9100000000000001';f.manifest.link_reviews[0].latest_event_seq='9100000000000001';
 const result=assessed(f);assert.equal(result.ready,false);assert.equal(result.counts.originalReceiveReceipts,0);noAuthority(result);
});
