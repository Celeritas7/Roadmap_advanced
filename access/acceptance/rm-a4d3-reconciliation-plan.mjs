import {parseReconciliationJson} from './reconciliation-json.mjs';

// RM-A4D3 OFFLINE FACT REVIEW ONLY. No network, filesystem, SQL, operations,
// mutation descriptors, pair adoption, receipt synthesis or admission changes.
// A caller-supplied internally consistent witness is not database provenance.
// The separately qualified collector must establish the full catalog/scope and
// PostgreSQL row/set digests. This module never hashes JavaScript substitutes.
export const RECONCILIATION_SOURCE_PINS=Object.freeze({
 roadmap_commit:'32db85d710701d9be2d032d19d83eca05dc8db30',
 commonplace_commit:'335f347f43e8e9760ef5bd9bd6528b612a9bbb14',
});
export const RECONCILIATION_PLAN_PROTOCOL='rm-a4d3-reconciliation-plan-v1';
export const RECONCILIATION_EVIDENCE_PROTOCOL='rm-a4d3-reconciliation-evidence-v1';
export const RECONCILIATION_MAX_AGE_MS=300000;
export const RECONCILIATION_EXPECTED_COUNTS=Object.freeze({tasks:612,legacyLinks:241,candidates:69,roots:4});
export const RECONCILIATION_SCHEMA=Object.freeze({
 manifest:Object.freeze(['protocol','environment','owner_id','pins','reviewed_revision','reviewed_witness_digest','reviewed_evidence','link_reviews','dispositions']),
 pins:Object.freeze(['roadmap_commit','commonplace_commit','catalog_digest','dependency_digest']),
 evidence:Object.freeze(['protocol','captured_at','complete','owner_id','pins','witness_digest','inventory','rows','projection','admission','coverage']),
 inventory:Object.freeze(['task_ids','link_ids','candidate_ids','root_ids','task_set_digest']),
 rows:Object.freeze(['tasks','links','source_events','completion_events','mirror_pairs','mirror_receipts','hub_received','hub_acknowledged','done_requests','done_aliases','done_receipts','hold_decisions','retained_rows']),
 row:Object.freeze(['table','columns','before_image','row_digest']),
 coverage:Object.freeze(['owner_verified','catalog_qualified','dependency_scope_complete','source_history_complete','completion_history_complete','foreign_references','unknown_dependencies','source_conflicts']),
 link_review:Object.freeze(['link_id','task_id','original_event_seq','latest_event_seq','review_id','review_ref','reviewed_at','review_state']),
 disposition:Object.freeze(['task_id','state','hold_decision_id','review_id','review_ref','reviewed_at','review_state']),
 counts:Object.freeze(['tasks','legacyLinks','linkReviews','mappingsPrepared','candidates','dispositionReviews','heldCandidates','unresolvedCandidates','existingPairs','originalReceiveReceipts','originalAckReceipts','pendingSourceEvents','completionEvents','unresolvedCompletions','incompatibleSequences']),
});
const messages=Object.freeze({
 PLAN_SCHEMA_INVALID:'The planning manifest has missing, malformed or unreviewed fields.',
 INPUT_LIMIT_EXCEEDED:'The offline JSON evidence exceeds the bounded review format.',
 OWNER_MISMATCH:'Every row and reference must belong to the exact reviewed owner.',
 SOURCE_PINS_UNREVIEWED:'The source pins do not match this reviewed phase.',
 FINGERPRINTS_MISSING:'Opaque PostgreSQL catalog, dependency and complete-set fingerprints are required.',
 FINGERPRINT_DRIFT:'The reviewed catalog, dependency scope or complete task set changed.',
 REVIEW_EVIDENCE_MISSING:'Complete privately retained reviewed evidence is required.',
 CURRENT_EVIDENCE_MISSING:'A separate current evidence capture is required.',
 EVIDENCE_INCOMPLETE:'The full owner inventory and complete source and completion histories require review.',
 EVIDENCE_CLOCK_INVALID:'The capture, review or verification timestamp could not be confirmed.',
 EVIDENCE_STALE:'The reviewed or current capture expired; a fresh separately authorized verification is required.',
 EVIDENCE_DRIFT:'Current full beforeimages or bound evidence differ from the reviewed witness.',
 ROW_IMAGE_INVALID:'A complete PostgreSQL row image, catalog column list and opaque digest are required.',
 ROW_IMAGE_INCOMPLETE:'A row image omits catalog columns or independently required fields.',
 RETAINED_SCOPE_UNREVIEWED:'The complete owner capture contains a retained table outside this bounded reviewed schema; keep its rows for a separate schema review.',
 IDENTITY_MISMATCH:'An exact row identity is missing, duplicated or inconsistent.',
 INVENTORY_INVALID:'The exact complete task, link, candidate and retained-root sets require review.',
 ANCESTRY_INVALID:'Owned parent chains must end in the four retained roots without missing parents or cycles.',
 SOURCE_BINDING_MISMATCH:'A link and its exact original source event do not match the full address, sequence or route.',
 SOURCE_EVENT_INVALID:'A source event does not satisfy the retained source contract.',
 SOURCE_SCOPE_UNREVIEWED:'A complete source history contains an address outside the reviewed link set.',
 SOURCE_IDENTITY_CONFLICT:'A full opaque source address conflicts with another mapping or partial address identity.',
 RECEIPT_BINDING_MISMATCH:'Existing receive or acknowledgement evidence does not bind the exact original event.',
 PAIR_BINDING_MISMATCH:'An existing private pair does not match its exact task and full source address.',
 COMPLETION_BINDING_MISMATCH:'Retained completion requests, aliases or receipts disagree with their exact original evidence.',
 ORDERING_CONFLICT:'Source progress, recorded completion outcomes and the applied effect clock disagree.',
 HOLD_CONFLICT:'An existing hold or individual disposition disagrees with its exact retained beforeimage.',
 PROJECTION_INVALID:'The owner projection, protected set or row digests do not match the full inventory.',
 PROJECTION_DRIFT:'The reviewed projection revision changed; a revision is never authorization or a monotonic clock.',
 DEPENDENCIES_UNRESOLVED:'A foreign reference, unknown dependency or source conflict requires review.',
 ADMISSION_STATE_INVALID:'This read-only phase requires all admission gates to remain disabled.',
 REVIEW_PENDING:'Every legacy link and each unlinked candidate needs an individual planning review.',
 REVIEW_INVALID:'An individual review has a missing, duplicate, stale or mismatched exact identity.',
});
const admissionMessages=Object.freeze({
 ADMISSION_DISABLED:'Mirror, hub and completion admission remain disabled.',
 ACTIVATION_OUT_OF_SCOPE:'A planning handoff cannot authorize activation, pair adoption or receipt creation.',
 CREATION_IDENTITY_UNPROVEN:'Historical links and holds do not establish independent original creation identity.',
 CHECKED_PAIR_MISSING:'At least one legacy mapping has no original checked private pair.',
 ORIGINAL_RECEIVE_MISSING:'At least one original linked event lacks exact private receive and mirror receipt evidence.',
 ORIGINAL_ACK_MISSING:'At least one delivered legacy event lacks an original private acknowledgement receipt.',
 PAIR_PROGRESS_UNPROVEN:'Existing pair progress lacks complete matching consumed source receipt evidence.',
 APPLIED_EFFECT_UNPROVEN:'An applied effect clock lacks a matching source receipt or applied completion outcome.',
 SOURCE_STATE_UNPROVEN:'The retained completion effect preserves a prior source deletion state whose application order remains unproven.',
 UNPAIRED_CANDIDATES:'Individually reviewed held or unresolved candidates remain outside the existing mirror gate.',
 HELD_MAPPING:'An existing recovery hold keeps a legacy mapping read-only.',
 SOURCE_WORK_PENDING:'Newer or pending source work remains unapplied or unacknowledged.',
 COMPLETION_UNRESOLVED:'Retained completion work lacks an exact saved request or recorded current reply outcome.',
 CHECKED_SEQUENCE_INCOMPATIBLE:'A retained bigint sequence exceeds the current checked client/server sequence range.',
});
const tableFor=Object.freeze({tasks:'public.roadmap_tasks',links:'public.akatsuki_links',source_events:'public.akatsuki_requests',completion_events:'public.akatsuki_requests',
 mirror_pairs:'ga_private.roadmap_mirror_pairs',mirror_receipts:'ga_private.roadmap_mirror_receipts',hub_received:'ga_private.roadmap_hub_received',hub_acknowledged:'ga_private.roadmap_hub_acknowledged',
 done_requests:'ga_private.roadmap_done_requests',done_aliases:'ga_private.roadmap_done_aliases',done_receipts:'ga_private.roadmap_done_receipts',hold_decisions:'ga_private.rm_recovery_hold_decisions'});
const columns=Object.freeze({
 tasks:['id','user_id','parent_id','title','kind','position','expanded','tags','done','streak','streak_day','created_at','updated_at'],
 links:['id','user_id','a_app','a_addr','a_clock','b_app','b_addr','kind','seq','orphaned_at'],
 source_events:['seq','user_id','from_app','to_app','kind','src_addr','src_clock','payload','status','reply','reply_seq','created_at','delivered_at','idempotency_key'],
 mirror_pairs:['auth_user_id','address_hash','address','task_id','project','last_seq','last_payload','suppressed','source_deleted','effect_seq'],
 mirror_receipts:['auth_user_id','seq','address','payload','created_at'],
 hub_received:['auth_user_id','seq','evidence','received_at'],hub_acknowledged:['auth_user_id','seq','result','acknowledged_at'],
 done_requests:['auth_user_id','request_id','task_id','suggestion_id','effect','last_reply_seq','last_reply','outcome','closed','created_at'],
 done_aliases:['auth_user_id','request_id','canonical_id','task_id','suggestion_id'],
 done_receipts:['auth_user_id','reply_seq','request_id','hub_seq','reply','outcome','created_at'],
 hold_decisions:['decision_id','owner_id','task_id','row_digest','before_image','review_ref','held_at','release_id','release_ref','released_at'],
});
const retainedTables=new Set(['public.akatsuki_state','public.akatsuki_cursors','public.akatsuki_links','public.akatsuki_requests','public.roadmap_daily_logs','public.roadmap_study_sessions','public.roadmap_task_resources','public.roadmap_comparisons','public.roadmap_comparison_items','public.roadmap_suggestions','public.roadmap_suggestion_answers',
 'public.akatsuki_tasks','public.akatsuki_broadcasts','public.akatsuki_broadcast_rules','public.akatsuki_task_conditions','public.akatsuki_task_events',
 ...['roadmap_study_report_receipts','roadmap_study_report_pairs','roadmap_answer_receipts','roadmap_consumer_received','roadmap_consumer_acknowledged','roadmap_publication_receipts','roadmap_daily_receipts','roadmap_comparison_receipts','roadmap_import_receipts','roadmap_reset_receipts','roadmap_task_edit_receipts','roadmap_log_receipts','roadmap_creation_receipts','roadmap_creation_ids','roadmap_structure_receipts','roadmap_shared_receipts','roadmap_mirror_access','roadmap_hub_access','roadmap_completion_access'].map(name=>'ga_private.'+name)]);
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,keys)=>object(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const id=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const digest=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const nonempty=x=>typeof x==='string'&&x.trim().length>0;
const bytes=x=>new TextEncoder().encode(x).byteLength;
const field=(r,k)=>r?.fields?.get(k),value=(r,k)=>field(r,k)?.value,raw=(r,k)=>field(r,k)?.raw,isNull=(r,k)=>field(r,k)?.kind==='null';
const bool=(r,k)=>raw(r,k)==='true';
const fail=code=>{throw Object.assign(new Error(messages[code]),{reconciliationCode:code})};
const need=(ok,code)=>{if(!ok)fail(code)};
const freeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x)}return x};
const same=(a,b)=>a===b||(Array.isArray(a)&&Array.isArray(b)?a.length===b.length&&a.every((x,i)=>same(x,b[i])):
 object(a)&&object(b)&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&same(a[k],b[k])));
const stamp=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(x)&&Number.isFinite(Date.parse(x))?Date.parse(x):NaN;
const seq=(x,zero=false)=>typeof x==='string'&&(zero?/^(?:0|[1-9]\d{0,18})$/:/^[1-9]\d{0,18}$/).test(x)&&BigInt(x)<=9223372036854775807n;
const compatible=x=>BigInt(x)<=9007199254740991n;
const compareSeq=(a,b)=>BigInt(a)<BigInt(b)?-1:BigInt(a)>BigInt(b)?1:0;
const maximum=values=>values.reduce((max,x)=>max===null||compareSeq(x,max)>0?x:max,null);
const sortIds=entries=>[...entries].sort((a,b)=>a.localeCompare(b,'en'));
const mirrorTagged=row=>field(row,'tags')?.kind==='array'&&field(row,'tags').items.some(t=>t.kind==='string'&&['wf','orphaned','wf-orphan'].includes(t.value));
const requestEffectKeys=['from_app','to_app','kind','src_addr','src_clock','payload','idempotency_key'];
const outcomes=['applied','already','unknown','stale','removed','superseded'];

function boundedInput(input){
 let count=0,size=0;const active=new Set();
 function visit(x,depth){
  need(++count<=1000000&&depth<=64,'INPUT_LIMIT_EXCEEDED');
  if(typeof x==='string'){size+=bytes(x);need(size<=67108864,'INPUT_LIMIT_EXCEEDED');return}
  if(x===null||typeof x==='boolean'||typeof x==='number'&&Number.isFinite(x))return;
  need(typeof x==='object'&&!active.has(x),'PLAN_SCHEMA_INVALID');active.add(x);
  for(const [key,val]of Object.entries(x)){size+=bytes(key);visit(val,depth+1)}active.delete(x);
 }
 visit(input,0);
}
function pinsOf(p){
 need(exact(p,RECONCILIATION_SCHEMA.pins),'FINGERPRINTS_MISSING');
 need(p.roadmap_commit===RECONCILIATION_SOURCE_PINS.roadmap_commit&&p.commonplace_commit===RECONCILIATION_SOURCE_PINS.commonplace_commit,'SOURCE_PINS_UNREVIEWED');
 need(digest(p.catalog_digest)&&digest(p.dependency_digest),'FINGERPRINTS_MISSING');
}
function rawJson(text,cache){
 if(cache.has(text))return cache.get(text);
 let parsed;try{parsed=parseReconciliationJson(text)}catch{fail('ROW_IMAGE_INVALID')}
 cache.set(text,parsed);return parsed;
}
function taskShape(row){
 const nullable=(key,test)=>isNull(row,key)||test(field(row,key));
 const boolean=n=>n?.kind==='boolean',numeric=n=>n?.kind==='number'&&Number.isFinite(Number(n.raw));
 const timestamp=n=>n?.kind==='string'&&Number.isFinite(stamp(n.value));
 const day=n=>n?.kind==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(n.value)&&Number.isFinite(Date.parse(n.value))&&new Date(n.value).toISOString().slice(0,10)===n.value;
 need(id(value(row,'id'))&&(isNull(row,'parent_id')||id(value(row,'parent_id')))&&typeof value(row,'title')==='string'&&['task','group'].includes(value(row,'kind'))&&
  nullable('position',numeric)&&nullable('expanded',boolean)&&nullable('done',boolean)&&nullable('tags',n=>n?.kind==='array'&&n.items.every(t=>t.kind==='string'||t.kind==='null'))&&
  field(row,'streak')?.kind==='number'&&/^-?(?:0|[1-9]\d*)$/.test(raw(row,'streak'))&&BigInt(raw(row,'streak'))>=-2147483648n&&BigInt(raw(row,'streak'))<=2147483647n&&
  nullable('streak_day',day)&&nullable('created_at',timestamp)&&nullable('updated_at',timestamp),'ROW_IMAGE_INVALID');
}
function rowOf(envelope,table,owner,minimum,cache){
 // A supplied column list cannot prove catalog provenance. Independent required
 // fields prevent a reduced beforeimage declaring its own reduced schema full.
 need(exact(envelope,RECONCILIATION_SCHEMA.row)&&envelope.table===table&&digest(envelope.row_digest)&&Array.isArray(envelope.columns)&&
  envelope.columns.length>0&&envelope.columns.length<=512&&envelope.columns.every(nonempty)&&new Set(envelope.columns).size===envelope.columns.length,'ROW_IMAGE_INVALID');
 const row=rawJson(envelope.before_image,cache);
 need(row.kind==='object'&&row.fields.size===envelope.columns.length&&envelope.columns.every(k=>row.fields.has(k))&&minimum.every(k=>row.fields.has(k)),'ROW_IMAGE_INCOMPLETE');
 const owners=['user_id','auth_user_id','owner_id'].filter(k=>row.fields.has(k));need(owners.length&&owners.every(k=>value(row,k)===owner),'OWNER_MISMATCH');
 if(table===tableFor.tasks)taskShape(row);
 return {node:row,envelope};
}
function rowKey(table,row){
 const composite=keys=>{need(keys.every(k=>typeof value(row,k)==='string'),'ROW_IMAGE_INCOMPLETE');return keys.map(k=>raw(row,k)).join('|')};
 if(table==='public.akatsuki_state')return table+':'+composite(['doc','path','item_key']);
 if(table==='public.akatsuki_cursors')return table+':'+composite(['app']);
 if(table==='ga_private.roadmap_answer_receipts')return table+':'+composite(['request_id']);
 if(table==='ga_private.roadmap_study_report_pairs')return table+':'+composite(['task_id','day_key']);
 if(table===tableFor.mirror_pairs)return table+':'+composite(['address_hash']);
 if(table===tableFor.done_receipts)return table+':'+raw(row,'reply_seq');
 for(const key of ['id','decision_id','seq','request_id','task_id'])if(row.fields.has(key))return table+':'+key+':'+raw(row,key);
 if(table.endsWith('_access'))return table+':owner';
 fail('ROW_IMAGE_INCOMPLETE');
}
function addressOf(address){
 need(address?.kind==='object'&&bytes(address.raw)<=4096&&['board_id','item_key','sub_id'].every(k=>nonempty(value(address,k))),'SOURCE_EVENT_INVALID');return address.raw;
}
function payloadOf(payload){
 need(payload?.kind==='object'&&bytes(payload.raw)<=16384&&!payload.fields.has('deleted')&&['done','del','lat'].every(k=>!payload.fields.has(k)||field(payload,k).kind==='boolean')&&
  ['title','t'].every(k=>!payload.fields.has(k)||field(payload,k).kind==='string'&&bytes(value(payload,k))<=4096),'SOURCE_EVENT_INVALID');
 need(bool(payload,'del')||nonempty(value(payload,'title')??value(payload,'t')),'SOURCE_EVENT_INVALID');
}
function eventOf(entry,completion=false){
 const r=entry.node,s=raw(r,'seq');
 need(seq(s)&&nonempty(value(r,'idempotency_key'))&&(isNull(r,'src_clock')||typeof value(r,'src_clock')==='string')&&Number.isFinite(stamp(value(r,'created_at'))),'SOURCE_EVENT_INVALID');
 need(value(r,'from_app')===(completion?'rm':'wf')&&value(r,'to_app')===(completion?'wf':'rm')&&value(r,'kind')===(completion?'task.done':'task.upsert'),'SOURCE_EVENT_INVALID');
 addressOf(field(r,'src_addr'));
 need(['pending','delivered'].includes(value(r,'status')),'SOURCE_EVENT_INVALID');
 if(value(r,'status')==='delivered')need(Number.isFinite(stamp(value(r,'delivered_at')))&&stamp(value(r,'delivered_at'))>=stamp(value(r,'created_at')),'SOURCE_EVENT_INVALID');
 if(!completion){payloadOf(field(r,'payload'));need(isNull(r,'reply')&&isNull(r,'reply_seq'),'SOURCE_EVENT_INVALID')}
 else{
  need(field(r,'payload')?.kind==='object'&&bytes(raw(r,'payload'))<=16384,'COMPLETION_BINDING_MISMATCH');
  if(isNull(r,'reply'))need(isNull(r,'reply_seq'),'COMPLETION_BINDING_MISMATCH');
  else need(field(r,'reply')?.kind==='object'&&bytes(raw(r,'reply'))<=16384&&['applied','already','unknown','stale'].includes(value(field(r,'reply'),'status'))&&seq(raw(r,'reply_seq'))&&compareSeq(raw(r,'reply_seq'),s)>0,'COMPLETION_BINDING_MISMATCH');
 }
 return {...entry,seq:s,address:raw(r,'src_addr')};
}
function evidenceOf(e,now,maxAgeMs,cache){
 need(exact(e,RECONCILIATION_SCHEMA.evidence)&&e.protocol===RECONCILIATION_EVIDENCE_PROTOCOL&&e.complete===true&&id(e.owner_id)&&digest(e.witness_digest),'EVIDENCE_INCOMPLETE');
 const captured=stamp(e.captured_at);need(Number.isFinite(captured)&&captured<=now,'EVIDENCE_CLOCK_INVALID');need(now-captured<maxAgeMs,'EVIDENCE_STALE');pinsOf(e.pins);
 need(exact(e.coverage,RECONCILIATION_SCHEMA.coverage)&&['owner_verified','catalog_qualified','dependency_scope_complete','source_history_complete','completion_history_complete'].every(k=>e.coverage[k]===true),'EVIDENCE_INCOMPLETE');
 need(['foreign_references','unknown_dependencies','source_conflicts'].every(k=>Array.isArray(e.coverage[k])&&e.coverage[k].length===0),'DEPENDENCIES_UNRESOLVED');
 need(exact(e.admission,['mirror_enabled','hub_enabled','completion_enabled'])&&Object.values(e.admission).every(x=>x===false),'ADMISSION_STATE_INVALID');
 const inventory=e.inventory;need(exact(inventory,RECONCILIATION_SCHEMA.inventory)&&digest(inventory.task_set_digest),'INVENTORY_INVALID');
 for(const [key,n]of [['task_ids',612],['link_ids',241],['candidate_ids',69],['root_ids',4]])need(Array.isArray(inventory[key])&&inventory[key].length===n&&inventory[key].every(id)&&new Set(inventory[key]).size===n,'INVENTORY_INVALID');
 need(exact(e.rows,RECONCILIATION_SCHEMA.rows)&&Object.values(e.rows).every(rows=>Array.isArray(rows)&&rows.length<=20000),'EVIDENCE_INCOMPLETE');
 need(e.rows.tasks.length===612&&e.rows.links.length===241,'INVENTORY_INVALID');
 const rowIds=new Set(),sets={};
 for(const bucket of RECONCILIATION_SCHEMA.rows){
  sets[bucket]=e.rows[bucket].map(envelope=>{
   const table=bucket==='retained_rows'?envelope?.table:tableFor[bucket];
   // The collector retains all owned rows. Unreviewed tables must remain an
   // explicit blocker, never be dropped or accepted through a generic prefix.
   need(bucket!=='retained_rows'||retainedTables.has(table),'RETAINED_SCOPE_UNREVIEWED');
   const minimum=bucket==='completion_events'?columns.source_events:columns[bucket]??
    (table===tableFor.links?columns.links:table===tableFor.source_events?columns.source_events:
     table==='public.akatsuki_state'?['user_id','doc','path','item_key','owner_app','value','updated_at','updated_by','deleted_at']:table==='public.akatsuki_cursors'?['user_id','app','last_seq']:
     table==='ga_private.roadmap_answer_receipts'?['auth_user_id','request_id','seq','payload','outcome','effect','created_at']:
     table==='ga_private.roadmap_study_report_pairs'?['auth_user_id','task_id','day_key','last_seq','session_id','row_snapshot','managed']:table.endsWith('_access')?['auth_user_id','enabled','review_ref']:[]);
   const entry=rowOf(envelope,table,e.owner_id,minimum,cache),key=rowKey(table,entry.node);
   need(!rowIds.has(key),'IDENTITY_MISMATCH');rowIds.add(key);return entry;
  });
 }
 for(const entry of sets.retained_rows){
  const r=entry.node,table=entry.envelope.table;
  if(table.endsWith('_access'))need(raw(r,'enabled')==='false'&&nonempty(value(r,'review_ref')),'ADMISSION_STATE_INVALID');
  if(table===tableFor.links)need(id(value(r,'id'))&&nonempty(value(r,'a_app'))&&nonempty(value(r,'b_app'))&&!(value(r,'a_app')==='wf'&&value(r,'b_app')==='rm'),'SOURCE_SCOPE_UNREVIEWED');
  if(table===tableFor.source_events)need(seq(raw(r,'seq'))&&nonempty(value(r,'from_app'))&&nonempty(value(r,'to_app'))&&nonempty(value(r,'kind'))&&
   !(value(r,'from_app')==='wf'&&value(r,'to_app')==='rm'&&value(r,'kind')==='task.upsert')&&!(value(r,'from_app')==='rm'&&value(r,'to_app')==='wf'&&value(r,'kind')==='task.done'),'SOURCE_SCOPE_UNREVIEWED');
 }
 const tasks=new Map(sets.tasks.map(t=>[value(t.node,'id'),t])),roots=new Set(inventory.root_ids),candidates=new Set(inventory.candidate_ids);
 need(inventory.task_ids.every(k=>tasks.has(k))&&inventory.candidate_ids.every(k=>tasks.has(k)&&value(tasks.get(k).node,'kind')==='task'&&mirrorTagged(tasks.get(k).node)),'INVENTORY_INVALID');
 for(const [key,t]of tasks){
  if(roots.has(key))need(value(t.node,'kind')==='group'&&isNull(t.node,'parent_id')&&!mirrorTagged(t.node),'ANCESTRY_INVALID');
  let cursor=key;const path=new Set();
  while(!roots.has(cursor)){
   need(!path.has(cursor)&&tasks.has(cursor),'ANCESTRY_INVALID');path.add(cursor);
   const parent=value(tasks.get(cursor).node,'parent_id');need(tasks.has(parent)&&value(tasks.get(parent).node,'kind')==='group','ANCESTRY_INVALID');cursor=parent;
  }
 }
 need([...roots].every(k=>tasks.has(k)&&!candidates.has(k)),'INVENTORY_INVALID');
 const events=new Map(),sourceByAddress=new Map(),eventKeys=new Set(),sequenceClock=new Set();
 for(const entry of sets.source_events){const event=eventOf(entry);need(!events.has(event.seq)&&!eventKeys.has(value(event.node,'idempotency_key')),'IDENTITY_MISMATCH');events.set(event.seq,event);eventKeys.add(value(event.node,'idempotency_key'));sequenceClock.add(event.seq);const list=sourceByAddress.get(event.address)??[];list.push(event);sourceByAddress.set(event.address,list)}
 const completions=new Map(),completionByKey=new Map(),replyOwner=new Map();
 for(const entry of sets.completion_events){
  const event=eventOf(entry,true),key=value(event.node,'idempotency_key');need(!events.has(event.seq)&&!completions.has(event.seq)&&!eventKeys.has(key),'IDENTITY_MISMATCH');
  completions.set(event.seq,event);completionByKey.set(key,event);eventKeys.add(key);need(!sequenceClock.has(event.seq),'ORDERING_CONFLICT');sequenceClock.add(event.seq);
 }
 for(const event of completions.values())if(!isNull(event.node,'reply_seq')){const reply=raw(event.node,'reply_seq');need(!sequenceClock.has(reply),'ORDERING_CONFLICT');sequenceClock.add(reply);replyOwner.set(reply,event.seq)}
 const links=new Map(),linkByAddress=new Map(),linkedTasks=new Set(),partialAddresses=new Map();
 for(const entry of sets.links){
  const r=entry.node,key=value(r,'id'),target=field(r,'b_addr'),taskId=value(target,'id'),address=addressOf(field(r,'a_addr')),source=events.get(raw(r,'seq'));
  need(id(key)&&inventory.link_ids.includes(key)&&!links.has(key)&&value(r,'a_app')==='wf'&&value(r,'b_app')==='rm'&&value(r,'kind')==='task.upsert'&&seq(raw(r,'seq'))&&target?.kind==='object'&&target.fields.size===1&&id(taskId)&&
   (isNull(r,'a_clock')||typeof value(r,'a_clock')==='string')&&(isNull(r,'orphaned_at')||Number.isFinite(stamp(value(r,'orphaned_at')))),'SOURCE_BINDING_MISMATCH');
  need(tasks.has(taskId)&&value(tasks.get(taskId).node,'kind')==='task'&&mirrorTagged(tasks.get(taskId).node)&&!candidates.has(taskId)&&!linkedTasks.has(taskId),'INVENTORY_INVALID');
  need(source&&source.address===address&&value(source.node,'status')==='delivered'&&raw(source.node,'src_clock')===raw(r,'a_clock'),'SOURCE_BINDING_MISMATCH');
  const partial=JSON.stringify(['board_id','item_key','sub_id'].map(k=>value(field(r,'a_addr'),k)));
  need(!linkByAddress.has(address)&&!partialAddresses.has(partial),'SOURCE_IDENTITY_CONFLICT');partialAddresses.set(partial,address);
  const item={...entry,id:key,taskId,address,original:source,latest:maximum(sourceByAddress.get(address).map(x=>x.seq))};links.set(key,item);linkByAddress.set(address,item);linkedTasks.add(taskId);
 }
 need(inventory.link_ids.every(k=>links.has(k))&&[...sourceByAddress.keys()].every(k=>linkByAddress.has(k))&&[...completions.values()].every(event=>linkByAddress.has(event.address)),'SOURCE_SCOPE_UNREVIEWED');
 const unlinkedTagged=[...tasks].filter(([taskId,t])=>mirrorTagged(t.node)&&!linkedTasks.has(taskId)).map(([taskId])=>taskId);
 need(unlinkedTagged.length===candidates.size&&unlinkedTagged.every(taskId=>candidates.has(taskId)),'INVENTORY_INVALID');
 const pairs=new Map(),pairByTask=new Map();
 for(const entry of sets.mirror_pairs){
  const r=entry.node,address=addressOf(field(r,'address')),taskId=value(r,'task_id'),link=linkByAddress.get(address);
  need(typeof value(r,'address_hash')==='string'&&/^[0-9a-f]{32}$/.test(value(r,'address_hash'))&&link&&taskId===link.taskId&&!pairs.has(address)&&!pairByTask.has(taskId)&&
   value(r,'project')===(value(field(r,'address'),'item_key').split(':')[0]==='study'?'lang':'dx')&&
   ['suppressed','source_deleted'].every(k=>field(r,k)?.kind==='boolean')&&seq(raw(r,'last_seq'))&&compatible(raw(r,'last_seq'))&&seq(raw(r,'effect_seq'),true)&&compatible(raw(r,'effect_seq')),'PAIR_BINDING_MISMATCH');payloadOf(field(r,'last_payload'));
  const source=events.get(raw(r,'last_seq'));
  need(source&&source.address===address&&raw(source.node,'payload')===raw(r,'last_payload')&&compareSeq(raw(r,'effect_seq'),raw(r,'last_seq'))>=0&&compareSeq(raw(link.node,'seq'),raw(r,'effect_seq'))<=0,'ORDERING_CONFLICT');
  pairs.set(address,entry);pairByTask.set(taskId,entry);
 }
 const receipts=new Map(),received=new Map(),acknowledged=new Map();
 for(const entry of sets.mirror_receipts){const r=entry.node,s=raw(r,'seq'),event=events.get(s);need(seq(s)&&compatible(s)&&event&&raw(r,'address')===event.address&&raw(r,'payload')===raw(event.node,'payload')&&Number.isFinite(stamp(value(r,'created_at'))),'RECEIPT_BINDING_MISMATCH');receipts.set(s,entry)}
 for(const entry of sets.hub_received){
  const r=entry.node,s=raw(r,'seq'),event=events.get(s),evidence=field(r,'evidence');
  need(seq(s)&&compatible(s)&&event&&receipts.has(s)&&evidence?.kind==='object'&&evidence.fields.size===requestEffectKeys.length&&requestEffectKeys.every(k=>raw(evidence,k)===raw(event.node,k))&&Number.isFinite(stamp(value(r,'received_at'))),'RECEIPT_BINDING_MISMATCH');received.set(s,entry);
 }
 for(const entry of sets.hub_acknowledged){
  const r=entry.node,s=raw(r,'seq'),event=events.get(s),result=field(r,'result');
  // Stored ACK result has exactly these five fields in the pinned 21B contract.
  need(seq(s)&&compatible(s)&&event&&value(event.node,'status')==='delivered'&&received.has(s)&&receipts.has(s)&&result?.kind==='object'&&result.fields.size===5&&
   ['seq','address','status','outcome','replayed'].every(k=>result.fields.has(k))&&raw(result,'seq')===s&&raw(result,'address')===event.address&&value(result,'status')==='delivered'&&
   ['paired','orphaned','unpaired','superseded'].includes(value(result,'outcome'))&&raw(result,'replayed')==='false'&&Number.isFinite(stamp(value(r,'acknowledged_at'))),'RECEIPT_BINDING_MISMATCH');
  acknowledged.set(s,entry);
 }
 const requests=new Map(),requestByEffect=new Map(),doneReceipts=new Map(),completionFacts=new Map();
 for(const entry of sets.done_requests){
  const r=entry.node,key=value(r,'request_id'),taskId=value(r,'task_id'),effect=field(r,'effect');
  need(id(key)&&id(taskId)&&!requests.has(key)&&effect?.kind==='object'&&effect.fields.size===requestEffectKeys.length&&requestEffectKeys.every(k=>effect.fields.has(k))&&
   value(effect,'from_app')==='rm'&&value(effect,'to_app')==='wf'&&value(effect,'kind')==='task.done'&&value(effect,'idempotency_key')==='rm:done:'+key&&isNull(effect,'src_clock')&&
   field(effect,'payload')?.kind==='object'&&bytes(raw(effect,'payload'))<=16384&&seq(raw(r,'last_reply_seq'),true)&&compatible(raw(r,'last_reply_seq'))&&field(r,'closed')?.kind==='boolean'&&Number.isFinite(stamp(value(r,'created_at')))&&
   (isNull(r,'suggestion_id')||nonempty(value(r,'suggestion_id'))&&bytes(value(r,'suggestion_id'))<=200),'COMPLETION_BINDING_MISMATCH');
  const address=addressOf(field(effect,'src_addr')),pair=pairs.get(address);need(linkByAddress.get(address)?.taskId===taskId&&(!pair||value(pair.node,'task_id')===taskId),'COMPLETION_BINDING_MISMATCH');
  const payload=field(effect,'payload'),source=field(effect,'src_addr'),payloadKeys=new Set([...source.fields.keys(),'at','suggestion_id']);
  // Candidate19 preserves the full opaque address, then deliberately overrides
  // at/suggestion_id. Those keys may legitimately exist in the original address.
  need(payload.fields.size===payloadKeys.size&&[...payloadKeys].every(k=>payload.fields.has(k))&&[...source.fields.keys()].every(k=>['at','suggestion_id'].includes(k)||raw(payload,k)===raw(source,k))&&
   Number.isFinite(stamp(value(payload,'at')))&&stamp(value(payload,'at'))<=captured&&raw(payload,'suggestion_id')===raw(r,'suggestion_id'),'COMPLETION_BINDING_MISMATCH');
  const event=completionByKey.get(value(effect,'idempotency_key'))??null;
  if(event)need(requestEffectKeys.every(k=>raw(effect,k)===raw(event.node,k)),'COMPLETION_BINDING_MISMATCH');
  requests.set(key,{...entry,id:key,taskId,address,event});requestByEffect.set(value(effect,'idempotency_key'),key);
 }
 const canonicalAliases=new Set();
 for(const entry of sets.done_aliases){
  const r=entry.node,aliasId=value(r,'request_id'),original=requests.get(value(r,'canonical_id'));
  need(id(aliasId)&&original&&(!requests.has(aliasId)||aliasId===original.id)&&value(r,'task_id')===original.taskId&&
   (isNull(r,'suggestion_id')||nonempty(value(r,'suggestion_id'))&&bytes(value(r,'suggestion_id'))<=200),'COMPLETION_BINDING_MISMATCH');
  if(aliasId===original.id){need(raw(r,'suggestion_id')===raw(original.node,'suggestion_id'),'COMPLETION_BINDING_MISMATCH');canonicalAliases.add(aliasId)}
 }
 need([...requests.keys()].every(key=>canonicalAliases.has(key)),'COMPLETION_BINDING_MISMATCH');
 for(const entry of sets.done_receipts){
  const r=entry.node,s=raw(r,'reply_seq'),request=requests.get(value(r,'request_id')),event=completions.get(raw(r,'hub_seq')),reply=field(r,'reply'),outcome=value(r,'outcome');
  need(seq(s)&&compatible(s)&&seq(raw(r,'hub_seq'))&&compatible(raw(r,'hub_seq'))&&request&&event&&request.event===event&&compareSeq(s,event.seq)>0&&reply?.kind==='object'&&bytes(reply.raw)<=16384&&['applied','already','unknown','stale'].includes(value(reply,'status'))&&outcomes.includes(outcome)&&Number.isFinite(stamp(value(r,'created_at')))&&!doneReceipts.has(s),'COMPLETION_BINDING_MISMATCH');
  need(!isNull(event.node,'reply_seq')&&compareSeq(s,raw(event.node,'reply_seq'))<=0&&(s!==raw(event.node,'reply_seq')||reply.raw===raw(event.node,'reply')),'COMPLETION_BINDING_MISMATCH');
  need(!events.has(s)&&!completions.has(s)&&(!replyOwner.has(s)||replyOwner.get(s)===event.seq)&&(!['applied','already','unknown','stale'].includes(outcome)||outcome===value(reply,'status')),'ORDERING_CONFLICT');
  const pair=pairs.get(request.address);need(pair,'PAIR_BINDING_MISMATCH');
  if(['applied','already','unknown'].includes(outcome))need(compareSeq(s,raw(pair.node,'effect_seq'))<=0,'ORDERING_CONFLICT');
  if(outcome==='superseded')need(compareSeq(s,raw(pair.node,'effect_seq'))<=0,'ORDERING_CONFLICT');
  doneReceipts.set(s,{...entry,request,event,seq:s,outcome});
 }
 for(const request of requests.values()){
  const own=[...doneReceipts.values()].filter(r=>r.request.id===request.id),last=maximum(own.map(r=>r.seq)),r=request.node;
  if(last===null)need(raw(r,'last_reply_seq')==='0'&&isNull(r,'last_reply')&&isNull(r,'outcome')&&!bool(r,'closed'),'COMPLETION_BINDING_MISMATCH');
  else{const receipt=doneReceipts.get(last);need(raw(r,'last_reply_seq')===last&&raw(r,'last_reply')===raw(receipt.node,'reply')&&value(r,'outcome')===receipt.outcome&&bool(r,'closed'),'COMPLETION_BINDING_MISMATCH')}
 }
 const holds=new Map();
 for(const entry of sets.hold_decisions){
  const r=entry.node,taskId=value(r,'task_id'),before=field(r,'before_image');
  need(id(value(r,'decision_id'))&&id(taskId)&&digest(value(r,'row_digest'))&&nonempty(value(r,'review_ref'))&&Number.isFinite(stamp(value(r,'held_at')))&&stamp(value(r,'held_at'))<=captured&&
   before?.kind==='object'&&columns.tasks.every(k=>before.fields.has(k))&&value(before,'user_id')===e.owner_id&&value(before,'id')===taskId,'HOLD_CONFLICT');taskShape(before);
  if(isNull(r,'release_id')){
   need(isNull(r,'release_ref')&&isNull(r,'released_at')&&!holds.has(taskId)&&tasks.has(taskId)&&value(r,'row_digest')===tasks.get(taskId).envelope.row_digest&&before.raw===tasks.get(taskId).envelope.before_image&&
    value(before,'kind')==='task'&&mirrorTagged(before)&&raw(before,'done')==='false'&&raw(before,'streak')==='0'&&isNull(before,'streak_day'),'HOLD_CONFLICT');holds.set(taskId,entry);
  }else need(id(value(r,'release_id'))&&value(r,'release_id')!==value(r,'decision_id')&&nonempty(value(r,'release_ref'))&&stamp(value(r,'released_at'))>=stamp(value(r,'held_at'))&&stamp(value(r,'released_at'))<=captured,'HOLD_CONFLICT');
 }
 const p=e.projection;need(exact(p,['owner_id','qualified','revision','records'])&&p.owner_id===e.owner_id&&p.qualified===false&&digest(p.revision)&&Array.isArray(p.records)&&p.records.length<=612,'PROJECTION_INVALID');
 const projection=new Map();
 for(const r of p.records){need(exact(r,['task_id','state','row_digest'])&&tasks.has(r.task_id)&&!projection.has(r.task_id)&&digest(r.row_digest)&&r.row_digest===tasks.get(r.task_id).envelope.row_digest&&['held','unresolved','conflict','paired-review-required'].includes(r.state),'PROJECTION_INVALID');projection.set(r.task_id,r)}
 for(const [taskId,t]of tasks){
  const protectedRow=holds.has(taskId)||mirrorTagged(t.node),expected=holds.has(taskId)?'held':pairByTask.has(taskId)?'paired-review-required':'unresolved';
  need(protectedRow?projection.get(taskId)?.state===expected:!projection.has(taskId),'PROJECTION_INVALID');
 }
 for(const taskId of candidates)need(!pairByTask.has(taskId)&&['held','unresolved'].includes(projection.get(taskId)?.state),'HOLD_CONFLICT');
 const incompatibleSequences=new Set();
 for(const s of sequenceClock)if(!compatible(s))incompatibleSequences.add(s);
 for(const entry of sets.done_receipts)if(!compatible(raw(entry.node,'reply_seq')))incompatibleSequences.add(raw(entry.node,'reply_seq'));
 for(const [address,link]of linkByAddress){
  const pair=pairs.get(address)??null,pairNode=pair?.node,source=sourceByAddress.get(address),consumed=source.filter(x=>receipts.has(x.seq)),maxConsumed=maximum(consumed.map(x=>x.seq));
  if(pair&&maxConsumed)need(compareSeq(maxConsumed,raw(pairNode,'last_seq'))<=0,'ORDERING_CONFLICT');
  const completed=[...doneReceipts.values()].filter(x=>x.request.address===address),applied=completed.filter(x=>['applied','already','unknown'].includes(x.outcome));
  const effectSource=pair&&receipts.has(raw(pairNode,'effect_seq'))?events.get(raw(pairNode,'effect_seq')):null,effectCompletion=pair?applied.find(x=>x.seq===raw(pairNode,'effect_seq')):null;
  const proof=effectSource?.address===address||!!effectCompletion;
  // A source effect sets deletion directly; an unknown completion sets it true.
  // Applied/already retain prior state. Receipt sequence alone cannot prove
  // whether an older source was applied before or consumed after that reply.
  const deletionProven=!!effectSource||effectCompletion?.outcome==='unknown';
  if(effectSource)need(bool(pairNode,'source_deleted')===bool(field(effectSource.node,'payload'),'del'),'ORDERING_CONFLICT');
  if(effectCompletion?.outcome==='unknown')need(bool(pairNode,'source_deleted'),'ORDERING_CONFLICT');
  if(pair&&!bool(pairNode,'suppressed')){
   const task=tasks.get(value(pairNode,'task_id')).node,tags=field(task,'tags'),hasTag=tag=>tags?.kind==='array'&&tags.items.some(item=>item.value===tag);
   if(effectSource){
    const payload=field(effectSource.node,'payload'),deleted=bool(payload,'del'),title=(value(payload,'title')??value(payload,'t')??'').replace(/^ +| +$/g,'');
    need(tags?.kind==='array'&&tags.items.every(t=>t.kind==='string')&&hasTag('wf')&&hasTag(value(pairNode,'project'))&&hasTag('orphaned')===deleted&&!hasTag('wf-orphan')&&hasTag('parked')===bool(payload,'lat')&&
     (deleted||value(task,'title')===title)&&(!payload.fields.has('done')||deleted||raw(task,'done')===raw(payload,'done')),'ORDERING_CONFLICT');
   }
   if(effectCompletion&&['applied','already'].includes(effectCompletion.outcome))need(raw(task,'done')==='true','ORDERING_CONFLICT');
   if(effectCompletion?.outcome==='unknown')need(hasTag('wf')&&hasTag('orphaned'),'ORDERING_CONFLICT');
  }
  function fact(event,s,requestId,receipt){
   const recorded=receipt?.outcome??null;
   // Current display is distinct from the immutable receipt outcome. Equality
   // preserves the recorded outcome; only a STRICTLY later effect supersedes.
   const current=recorded===null?null:pairNode&&(bool(pairNode,'suppressed')||!tasks.has(value(pairNode,'task_id')))?'removed':pairNode&&compareSeq(raw(pairNode,'effect_seq'),s)>0?'superseded':recorded;
   return {event_seq:event?.seq??null,reply_seq:s,request_id:requestId,recorded_outcome:recorded,current_view:current};
  }
  const facts=completed.map(receipt=>fact(receipt.event,receipt.seq,receipt.request.id,receipt));
  for(const event of completions.values())if(event.address===address){
   const s=isNull(event.node,'reply_seq')?null:raw(event.node,'reply_seq');
   if(s===null||!doneReceipts.has(s))facts.push(fact(event,s,requestByEffect.get(value(event.node,'idempotency_key'))??null,null));
  }
  for(const request of requests.values())if(request.address===address&&!request.event)facts.push(fact(null,null,request.id,null));
  const nullableSeq=(a,b)=>a===null?(b===null?0:1):b===null?-1:compareSeq(a,b);
  facts.sort((a,b)=>nullableSeq(a.reply_seq,b.reply_seq)||nullableSeq(a.event_seq,b.event_seq)||(a.request_id??'').localeCompare(b.request_id??'','en'));
  completionFacts.set(address,{facts,latestReply:maximum(facts.filter(x=>x.reply_seq!==null).map(x=>x.reply_seq)),latestApplied:maximum(applied.map(x=>x.seq)),effectProven:!!proof,deletionProven,progressProven:!!pair&&maxConsumed===raw(pairNode,'last_seq')});
 }
 return {e,captured,tasks,roots,candidates,events,completions,links,pairs,receipts,received,acknowledged,requests,doneReceipts,holds,projection,sourceByAddress,completionFacts,incompatibleSequences};
}

/** A complete planning handoff is not an admission-ready or executable plan.
 * Counts describe validated input rows/reviews, never current production totals.
 * All errors are bounded fixed messages with no copied private identifiers.
 */
export function assessReconciliationPlan(manifest,currentEvidence,options={}){
 const blockers=new Map(),admissionBlockers=new Map();
 const add=code=>blockers.set(code,{code,message:messages[code]});
 const admit=code=>admissionBlockers.set(code,{code,message:admissionMessages[code]});
 const check=fn=>{try{return fn()}catch(error){add(Object.hasOwn(messages,error?.reconciliationCode)?error.reconciliationCode:'PLAN_SCHEMA_INVALID');return null}};
 const counts=Object.fromEntries(RECONCILIATION_SCHEMA.counts.map(k=>[k,0]));
 let evidenceReady=false,reviewComplete=false,mappings=[],dispositions=[];
 admit('ADMISSION_DISABLED');admit('ACTIVATION_OUT_OF_SCOPE');admit('CREATION_IDENTITY_UNPROVEN');
 const now=options?.now??Date.now(),maxAgeMs=options?.maxAgeMs??RECONCILIATION_MAX_AGE_MS;
 const validClock=Number.isFinite(now)&&Number.isFinite(maxAgeMs)&&maxAgeMs>0&&maxAgeMs<=RECONCILIATION_MAX_AGE_MS;
 if(!validClock)add('EVIDENCE_CLOCK_INVALID');
 const shape=check(()=>{boundedInput(manifest);if(currentEvidence!==undefined)boundedInput(currentEvidence);need(exact(manifest,RECONCILIATION_SCHEMA.manifest)&&manifest.protocol===RECONCILIATION_PLAN_PROTOCOL&&['synthetic-disposable','private-draft'].includes(manifest.environment)&&id(manifest.owner_id),'PLAN_SCHEMA_INVALID');return true});
 if(shape){
  const pins=check(()=>{pinsOf(manifest.pins);return true}),cache=new Map();
  if(!Array.isArray(manifest.link_reviews)||manifest.link_reviews.length!==241||!Array.isArray(manifest.dispositions)||manifest.dispositions.length!==69)add('REVIEW_PENDING');
  if(manifest.reviewed_evidence===null||manifest.reviewed_evidence===undefined)add('REVIEW_EVIDENCE_MISSING');
  if(currentEvidence===null||currentEvidence===undefined)add('CURRENT_EVIDENCE_MISSING');
  const reviewed=manifest.reviewed_evidence!==null&&manifest.reviewed_evidence!==undefined&&validClock?check(()=>evidenceOf(manifest.reviewed_evidence,now,maxAgeMs,cache)):null;
  const current=currentEvidence!==null&&currentEvidence!==undefined&&validClock?check(()=>evidenceOf(currentEvidence,now,maxAgeMs,cache)):null;
  if(reviewed&&current&&pins)evidenceReady=!!check(()=>{
   const old=reviewed.e,fresh=current.e;need(old.owner_id===manifest.owner_id&&fresh.owner_id===manifest.owner_id,'OWNER_MISMATCH');
   need(same(old.pins,manifest.pins)&&same(fresh.pins,manifest.pins)&&old.inventory.task_set_digest===fresh.inventory.task_set_digest,'FINGERPRINT_DRIFT');
   need(digest(manifest.reviewed_revision)&&manifest.reviewed_revision===old.projection.revision&&manifest.reviewed_revision===fresh.projection.revision,'PROJECTION_DRIFT');
   need(digest(manifest.reviewed_witness_digest)&&manifest.reviewed_witness_digest===old.witness_digest&&manifest.reviewed_witness_digest===fresh.witness_digest,'EVIDENCE_DRIFT');
   need(current.captured>=reviewed.captured,'EVIDENCE_CLOCK_INVALID');
   const {captured_at:_old,...oldBound}=old,{captured_at:_current,...freshBound}=fresh;need(same(oldBound,freshBound),'EVIDENCE_DRIFT');return true;
  });
  if(evidenceReady){
   counts.tasks=current.tasks.size;counts.legacyLinks=current.links.size;counts.candidates=current.candidates.size;counts.existingPairs=current.pairs.size;
   counts.pendingSourceEvents=[...current.events.values()].filter(x=>value(x.node,'status')==='pending').length;counts.completionEvents=current.completions.size;counts.incompatibleSequences=current.incompatibleSequences.size;
   const reviewIds=new Set(),linkReviews=new Map(),candidateReviews=new Map();
   function reviewOf(r,keys){
    need(exact(r,keys)&&['pending','reviewed-for-planning'].includes(r.review_state),'REVIEW_INVALID');
    if(r.review_state==='pending'){add('REVIEW_PENDING');return false}
    need(id(r.review_id)&&!reviewIds.has(r.review_id)&&nonempty(r.review_ref)&&r.review_ref===r.review_ref.trim()&&r.review_ref.length<=512&&Number.isFinite(stamp(r.reviewed_at))&&stamp(r.reviewed_at)>=reviewed.captured&&stamp(r.reviewed_at)<=now,'REVIEW_INVALID');reviewIds.add(r.review_id);return true;
   }
   check(()=>{
    need(Array.isArray(manifest.link_reviews)&&manifest.link_reviews.length===241&&Array.isArray(manifest.dispositions)&&manifest.dispositions.length===69,'REVIEW_PENDING');
    for(const r of manifest.link_reviews){const reviewedRow=reviewOf(r,RECONCILIATION_SCHEMA.link_review),link=current.links.get(r.link_id);need(link&&r.task_id===link.taskId&&r.original_event_seq===link.original.seq&&r.latest_event_seq===link.latest&&!linkReviews.has(r.link_id),'REVIEW_INVALID');linkReviews.set(r.link_id,reviewedRow);if(reviewedRow)counts.linkReviews++}
    for(const r of manifest.dispositions){const reviewedRow=reviewOf(r,RECONCILIATION_SCHEMA.disposition),hold=current.holds.get(r.task_id);need(current.candidates.has(r.task_id)&&!candidateReviews.has(r.task_id)&&['held','unresolved'].includes(r.state)&&r.state===current.projection.get(r.task_id).state&&
     (r.state==='held'?id(r.hold_decision_id)&&r.hold_decision_id===value(hold?.node,'decision_id'):r.hold_decision_id===null&&!hold),'HOLD_CONFLICT');candidateReviews.set(r.task_id,reviewedRow);if(reviewedRow)counts.dispositionReviews++}
    reviewComplete=counts.linkReviews===241&&counts.dispositionReviews===69;return true;
   });
   for(const linkId of sortIds(current.links.keys())){
    const link=current.links.get(linkId),pair=current.pairs.get(link.address),p=pair?.node,completion=current.completionFacts.get(link.address),codes=[];
    const receive=current.received.has(link.original.seq)&&current.receipts.has(link.original.seq),ack=current.acknowledged.has(link.original.seq),source=current.sourceByAddress.get(link.address);
    const flag=code=>{codes.push(code);admit(code)};
    if(!pair)flag('CHECKED_PAIR_MISSING');else{if(!completion.progressProven)flag('PAIR_PROGRESS_UNPROVEN');if(!completion.effectProven)flag('APPLIED_EFFECT_UNPROVEN');else if(!completion.deletionProven)flag('SOURCE_STATE_UNPROVEN')}
    if(!receive)flag('ORIGINAL_RECEIVE_MISSING');else counts.originalReceiveReceipts++;
    if(!ack)flag('ORIGINAL_ACK_MISSING');else counts.originalAckReceipts++;
    if(current.holds.has(link.taskId))flag('HELD_MAPPING');
    if(source.some(event=>value(event.node,'status')==='pending')||pair&&compareSeq(link.latest,raw(p,'last_seq'))>0)flag('SOURCE_WORK_PENDING');
    const unresolved=completion.facts.filter(f=>f.request_id===null||f.reply_seq===null||f.recorded_outcome===null).length;counts.unresolvedCompletions+=unresolved;if(unresolved)flag('COMPLETION_UNRESOLVED');
    if(source.some(event=>!compatible(event.seq))||completion.facts.some(f=>f.event_seq!==null&&!compatible(f.event_seq)||f.reply_seq!==null&&!compatible(f.reply_seq)))flag('CHECKED_SEQUENCE_INCOMPATIBLE');
    const prepared=linkReviews.get(linkId)===true;if(prepared)counts.mappingsPrepared++;
    mappings.push({link_id:linkId,task_id:link.taskId,source_address:link.address,original_event_seq:link.original.seq,latest_event_seq:link.latest,
     original_event_digest:link.original.envelope.row_digest,latest_event_digest:current.events.get(link.latest).envelope.row_digest,mappingPrepared:prepared,
     existing_pair:pair?{row_digest:pair.envelope.row_digest,last_seq:raw(p,'last_seq'),last_payload:raw(p,'last_payload'),effect_seq:raw(p,'effect_seq'),suppressed:bool(p,'suppressed'),source_deleted:bool(p,'source_deleted')}:null,
     completion_order:{latest_reply_seq:completion.latestReply,latest_recorded_applied_seq:completion.latestApplied,records:completion.facts},admissionBlockers:codes});
   }
   for(const taskId of sortIds(current.candidates)){
    const state=current.projection.get(taskId).state;counts[state==='held'?'heldCandidates':'unresolvedCandidates']++;
    dispositions.push({task_id:taskId,state,hold_decision_id:current.holds.has(taskId)?value(current.holds.get(taskId).node,'decision_id'):null,reviewedForPlanning:candidateReviews.get(taskId)===true});
   }
   if(current.candidates.size)admit('UNPAIRED_CANDIDATES');
   if(current.incompatibleSequences.size)admit('CHECKED_SEQUENCE_INCOMPATIBLE');
  }
 }
 return freeze({protocol:'rm-a4d3-reconciliation-result-v1',ready:evidenceReady&&reviewComplete&&blockers.size===0,evidenceReady,reviewComplete,counts,mappings,dispositions,blockers:[...blockers.values()],admissionBlockers:[...admissionBlockers.values()],
  authorized:false,executionAllowed:false,hostedExecutionAllowed:false,productionQualified:false,activationAllowed:false,sourceIdentityEstablished:false,pairAdoptionAllowed:false,receiptSynthesisAllowed:false,admissionEnabled:false,checkedPairsEstablished:false});
}
