// RM-A4D2E OFFLINE PLANNING ONLY. No network, storage, SQL or task mutation.
// A consistent caller-supplied witness is not trustworthy provenance by itself.
// Only the separately qualified collector/transaction can establish that the
// pinned catalog, complete dependency scope and row digests describe a database.
// This module never hashes JavaScript row objects as PostgreSQL substitutes.
export const PILOT_SOURCE_PINS=Object.freeze({
 roadmap_commit:'99f2464347106028f64924a24d7c18aa07f7eea3',
 commonplace_commit:'c7e755a7b76e22ff98422b690afcd591a1b411f7',
});
export const PILOT_PLAN_PROTOCOL='rm-a4d2e-pilot-plan-v1';
export const PILOT_EVIDENCE_PROTOCOL='rm-a4d2e-pilot-evidence-v1';
export const PILOT_MAX_AGE_MS=300000;

// Row = {table,columns,before_image,row_digest}. before_image and the scope's
// source_address are full PostgreSQL JSONB TEXT, not reconstructed objects.
// source_seq is canonical positive bigint decimal TEXT, including values >2^53.
//
// Evidence = {protocol,captured_at,complete,scope,pins,witness_digest,candidate,
// anchor,roots,ancestors,retained_rows,link,source_event,hold,projection,inventory,
// coverage}. A hold is null or the complete active private ledger row.
//
// Manifest = {protocol,environment,scope,pins,origin,reviewed_revision,
// reviewed_witness_digest,reviewed_evidence,decision}. A release uses a NEW
// manifest and independent decision_id, binding the original hold_decision_id.
// Missing creation proof remains explicit and does not prohibit preservation;
// correlation never becomes source identity, a checked pair, receipt or consent.
export const PILOT_PLAN_SCHEMA=Object.freeze({
 manifest:Object.freeze(['protocol','environment','scope','pins','origin','reviewed_revision','reviewed_witness_digest','reviewed_evidence','decision']),
 scope:Object.freeze(['owner_id','candidate_id','anchor_id','link_id','source_seq','source_address']),
 pins:Object.freeze(['roadmap_commit','commonplace_commit','catalog_digest','dependency_digest']),
 decision:Object.freeze(['kind','decision_id','hold_decision_id','review_ref','reviewed_at','review_state']),
 evidence:Object.freeze(['protocol','captured_at','complete','scope','pins','witness_digest','candidate','anchor','roots','ancestors','retained_rows','link','source_event','hold','projection','inventory','coverage']),
 row:Object.freeze(['table','columns','before_image','row_digest']),
 inventory:Object.freeze(['task_count','authoritative_link_count','unlinked_candidate_count','root_ids','other_candidate_ids','task_set_digest']),
 coverage:Object.freeze(['owner_verified','catalog_qualified','dependency_scope_complete','candidate_references','foreign_references','unknown_dependencies','source_conflicts']),
});
const messages=Object.freeze({
 PLAN_SCHEMA_INVALID:'The planning manifest is missing fields or contains unreviewed fields.',
 SCOPE_INVALID:'The exact owner, candidate, anchor, link, full source address and sequence require review.',
 SCOPE_MISMATCH:'Current evidence does not match the exact reviewed scope.',
 SOURCE_PINS_UNREVIEWED:'The repository source pins do not match the reviewed phase.',
 FINGERPRINTS_MISSING:'Current catalog and complete dependency fingerprints are required.',
 FINGERPRINT_DRIFT:'The reviewed catalog, dependencies or complete task set changed.',
 ORIGIN_CLAIM_FORBIDDEN:'This phase permits preservation with unresolved origin only; it cannot establish source identity or a creation receipt.',
 REVIEW_EVIDENCE_MISSING:'Complete privately retained reviewed evidence and full beforeimages are required.',
 CURRENT_EVIDENCE_MISSING:'A separate current evidence capture is required.',
 EVIDENCE_INCOMPLETE:'Evidence scope or completeness was not confirmed.',
 ROW_IMAGE_INVALID:'A complete PostgreSQL row image, catalog column list and opaque row digest are required.',
 ROW_IMAGE_INCOMPLETE:'A row image omits catalog columns or required identity fields.',
 OWNER_MISMATCH:'A row or reference does not belong to the exact reviewed owner.',
 IDENTITY_MISMATCH:'A row does not match its exact reviewed identity or is duplicated.',
 SOURCE_BINDING_MISMATCH:'The original link and delivered event do not match the full source JSON and exact sequence.',
 CANDIDATE_NOT_PRESERVABLE:'The candidate does not satisfy the unchanged preservation preconditions.',
 ANCESTRY_INVALID:'Complete owned parent chains must terminate in the four retained roots without gaps or cycles.',
 INVENTORY_INVALID:'The complete task set, original links, remaining candidates and four roots require review.',
 DEPENDENCIES_UNRESOLVED:'A dependency, foreign reference, unknown relationship or source conflict requires review.',
 PROJECTION_INVALID:'The current owner projection is incomplete, malformed or not in the required preservation state.',
 PROJECTION_DRIFT:'The reviewed projection revision changed; it is a snapshot and never an authorization token.',
 EVIDENCE_STALE:'The reviewed or current evidence expired; obtain a fresh separately authorized verification.',
 EVIDENCE_CLOCK_INVALID:'Evidence timestamps or the verification clock could not be confirmed.',
 EVIDENCE_DRIFT:'The full reviewed beforeimages or bound evidence changed; preserve the existing records for review.',
 REVIEW_PENDING:'A separate exact preservation or release planning decision is still required.',
 REVIEW_INVALID:'The exact decision, review reference, timestamp or reviewed evidence binding is invalid.',
 HOLD_CONFLICT:'The current hold does not match the independently reviewed preservation or release decision.',
});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const digest=/^[0-9a-f]{64}$/;
const isId=x=>typeof x==='string'&&uuid.test(x),isDigest=x=>typeof x==='string'&&digest.test(x);
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,keys)=>object(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const nonempty=x=>typeof x==='string'&&x.trim().length>0;
const freeze=x=>{if(x&&typeof x==='object'){for(const value of Object.values(x))freeze(value);Object.freeze(x)}return x};
const same=(a,b)=>{
 if(a===b)return true;
 if(Array.isArray(a)||Array.isArray(b))return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((x,i)=>same(x,b[i]));
 return object(a)&&object(b)&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]));
};
const fail=code=>{throw Object.assign(new Error(messages[code]),{planCode:code})};
const requireThat=(condition,code)=>{if(!condition)fail(code)};
const timestamp=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)&&Number.isFinite(Date.parse(value))?Date.parse(value):NaN;

// A bounded raw JSON parser retains every numeric token and nested source byte.
// JSON.parse of a full row could silently round PostgreSQL bigint/opaque JSON.
// String tokens alone use JSON.parse to validate escapes; no numeric conversion.
function rawJson(text){
 requireThat(typeof text==='string'&&text.length>0&&text.length<=1048576&&text===text.trim(),'ROW_IMAGE_INVALID');
 let at=0,nodes=0;
 const ws=()=>{while(/[ \t\r\n]/.test(text[at]??'x'))at++};
 function string(){
  const start=at++;let escaped=false;
  while(at<text.length){const ch=text[at++];if(escaped){escaped=false;continue}if(ch==='\\'){escaped=true;continue}if(ch==='"'){
   try{return {kind:'string',raw:text.slice(start,at),value:JSON.parse(text.slice(start,at))}}catch{fail('ROW_IMAGE_INVALID')}
  }}fail('ROW_IMAGE_INVALID');
 }
 function node(depth=0){
  requireThat(depth<=64&&++nodes<=100000,'ROW_IMAGE_INVALID');ws();const start=at,ch=text[at];let out;
  if(ch==='"')return string();
  if(ch==='{'){
   at++;ws();const fields=new Map();
   if(text[at]!=='}')for(;;){requireThat(text[at]==='"','ROW_IMAGE_INVALID');const key=string().value;ws();requireThat(text[at++]===':'&&!fields.has(key),'ROW_IMAGE_INVALID');fields.set(key,node(depth+1));ws();if(text[at]===','){at++;ws();continue}break}
   requireThat(text[at++]==='}','ROW_IMAGE_INVALID');out={kind:'object',fields};
  }else if(ch==='['){
   at++;ws();const items=[];
   if(text[at]!==']')for(;;){items.push(node(depth+1));ws();if(text[at]===','){at++;continue}break}
   requireThat(text[at++]===']','ROW_IMAGE_INVALID');out={kind:'array',items};
  }else{
   const token=text.slice(at).match(/^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/)?.[0];
   requireThat(!!token,'ROW_IMAGE_INVALID');at+=token.length;out={kind:token==='null'?'null':token==='true'||token==='false'?'boolean':'number'};
  }
  out.raw=text.slice(start,at);return out;
 }
 const result=node();ws();requireThat(at===text.length,'ROW_IMAGE_INVALID');return result;
}
const field=(row,key)=>row.fields.get(key);
const value=(row,key)=>field(row,key)?.value;
const raw=(row,key)=>field(row,key)?.raw;
const isNull=(row,key)=>field(row,key)?.kind==='null';
function scopeOf(s){
 requireThat(exact(s,PILOT_PLAN_SCHEMA.scope)&&['owner_id','candidate_id','anchor_id','link_id'].every(k=>isId(s[k]))&&s.candidate_id!==s.anchor_id&&
  typeof s.source_seq==='string'&&/^[1-9]\d{0,18}$/.test(s.source_seq)&&BigInt(s.source_seq)<=9223372036854775807n,'SCOPE_INVALID');
 requireThat(typeof s.source_address==='string'&&new TextEncoder().encode(s.source_address).byteLength<=4096,'SCOPE_INVALID');
 let address;try{address=rawJson(s.source_address)}catch{fail('SCOPE_INVALID')}
 requireThat(address.kind==='object'&&['board_id','item_key','sub_id'].every(k=>nonempty(value(address,k))),'SCOPE_INVALID');return s;
}
function pinsOf(p){
 requireThat(exact(p,PILOT_PLAN_SCHEMA.pins),'FINGERPRINTS_MISSING');
 requireThat(p.roadmap_commit===PILOT_SOURCE_PINS.roadmap_commit&&p.commonplace_commit===PILOT_SOURCE_PINS.commonplace_commit,'SOURCE_PINS_UNREVIEWED');
 requireThat(isDigest(p.catalog_digest)&&isDigest(p.dependency_digest),'FINGERPRINTS_MISSING');return p;
}
const taskColumns=['id','user_id','parent_id','title','kind','position','expanded','tags','done','streak','streak_day','created_at','updated_at'];
const linkColumns=['id','user_id','a_app','a_addr','a_clock','b_app','b_addr','kind','seq','orphaned_at'];
const eventColumns=['seq','user_id','from_app','to_app','kind','src_addr','src_clock','payload','status','reply','reply_seq','created_at','delivered_at'];
const holdColumns=['decision_id','owner_id','task_id','row_digest','before_image','review_ref','held_at','release_id','release_ref','released_at'];
const retainedMinimum={
 'public.roadmap_tasks':taskColumns,'public.akatsuki_links':linkColumns,'public.akatsuki_requests':eventColumns,
 'public.akatsuki_state':['user_id','doc','path','item_key','owner_app','value','updated_at','updated_by','deleted_at'],
};
const retainedTables=new Set([
 'public.roadmap_tasks','public.akatsuki_links','public.akatsuki_requests','public.akatsuki_state',
 'public.roadmap_daily_logs','public.roadmap_study_sessions','public.roadmap_task_resources',
 'public.roadmap_comparisons','public.roadmap_comparison_items','public.roadmap_suggestions','public.roadmap_suggestion_answers',
 'public.akatsuki_tasks','public.akatsuki_broadcasts','public.akatsuki_broadcast_rules','public.akatsuki_task_conditions','public.akatsuki_task_events',
 ...['roadmap_mirror_pairs','roadmap_done_requests','roadmap_done_aliases','roadmap_done_receipts',
  'roadmap_study_report_receipts','roadmap_study_report_pairs','roadmap_answer_receipts',
  'roadmap_consumer_received','roadmap_consumer_acknowledged','roadmap_publication_receipts',
  'roadmap_daily_receipts','roadmap_comparison_receipts','roadmap_import_receipts','roadmap_reset_receipts',
  'roadmap_task_edit_receipts','roadmap_log_receipts','roadmap_creation_receipts','roadmap_creation_ids',
  'roadmap_structure_receipts','roadmap_shared_receipts'].map(name=>'ga_private.'+name),
]);
function taskShape(row){
 const nullable=(key,valid)=>isNull(row,key)||valid(field(row,key));
 const number=node=>node?.kind==='number'&&Number.isFinite(Number(node.raw));
 const boolean=node=>node?.kind==='boolean';
 const tags=node=>node?.kind==='array'&&node.items.every(t=>t.kind==='string'||t.kind==='null');
 const stamp=node=>node?.kind==='string'&&Number.isFinite(timestamp(node.value));
 const day=node=>node?.kind==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(node.value)&&Number.isFinite(Date.parse(node.value))&&new Date(node.value).toISOString().slice(0,10)===node.value;
 // The reviewed task schema permits null in these legacy columns. Shape
 // validation must not turn a numeric position into an invented integer-only
 // policy, nor replace nullable original data. Candidate safety is separate.
 requireThat(isId(value(row,'id'))&&(isNull(row,'parent_id')||isId(value(row,'parent_id')))&&typeof value(row,'title')==='string'&&
  ['task','group'].includes(value(row,'kind'))&&nullable('position',number)&&nullable('done',boolean)&&nullable('expanded',boolean)&&nullable('tags',tags)&&
  field(row,'streak')?.kind==='number'&&/^-?(?:0|[1-9]\d*)$/.test(raw(row,'streak'))&&BigInt(raw(row,'streak'))>=-2147483648n&&BigInt(raw(row,'streak'))<=2147483647n&&
  nullable('streak_day',day)&&nullable('created_at',stamp)&&nullable('updated_at',stamp),'ROW_IMAGE_INVALID');
}
function rowOf(envelope,table,owner,required=[]){
 // Independent minimums prevent a reduced image from declaring itself full.
 // The complete column list still requires separately qualified catalog
 // provenance; caller-provided names cannot establish a trustworthy schema.
 requireThat(exact(envelope,PILOT_PLAN_SCHEMA.row)&&envelope.table===table&&isDigest(envelope.row_digest)&&Array.isArray(envelope.columns)&&
  envelope.columns.length>0&&envelope.columns.length<=512&&envelope.columns.every(nonempty)&&new Set(envelope.columns).size===envelope.columns.length,'ROW_IMAGE_INVALID');
 const row=rawJson(envelope.before_image);
 requireThat(row.kind==='object'&&row.fields.size===envelope.columns.length&&envelope.columns.every(k=>row.fields.has(k))&&required.every(k=>row.fields.has(k)),'ROW_IMAGE_INCOMPLETE');
 const owners=['user_id','owner_id','auth_user_id'].filter(k=>row.fields.has(k));
 requireThat(owners.length>0&&owners.every(k=>value(row,k)===owner),'OWNER_MISMATCH');
 if(table==='public.roadmap_tasks')taskShape(row);return row;
}
function rowKey(table,row){
 if(table==='public.akatsuki_state'){
  requireThat(['doc','path','item_key'].every(k=>typeof value(row,k)==='string'),'ROW_IMAGE_INCOMPLETE');
  return table+':'+JSON.stringify(['doc','path','item_key'].map(k=>value(row,k)));
 }
 for(const key of ['id','decision_id','seq','request_id'])if(row.fields.has(key))return table+':'+key+':'+raw(row,key);
 if(table==='ga_private.roadmap_mirror_pairs'&&isId(value(row,'task_id')))return table+':task_id:'+value(row,'task_id');
 fail('ROW_IMAGE_INCOMPLETE');
}
function projectionOf(p,scope,inventory,candidate,anchor){
 requireThat(exact(p,['owner_id','qualified','revision','records'])&&p.owner_id===scope.owner_id&&p.qualified===false&&isDigest(p.revision)&&Array.isArray(p.records)&&p.records.length<=20000,'PROJECTION_INVALID');
 const seen=new Map();
 for(const r of p.records){requireThat(exact(r,['task_id','state','row_digest'])&&isId(r.task_id)&&isDigest(r.row_digest)&&['held','unresolved','conflict','paired-review-required'].includes(r.state)&&!seen.has(r.task_id),'PROJECTION_INVALID');seen.set(r.task_id,r)}
 // These are original legacy links, not fabricated checked mirror pairs.
 requireThat(seen.get(scope.candidate_id)?.row_digest===candidate.row_digest&&seen.get(scope.anchor_id)?.row_digest===anchor.row_digest&&
  seen.get(scope.anchor_id)?.state==='unresolved'&&inventory.other_candidate_ids.every(id=>seen.get(id)?.state==='unresolved'),'PROJECTION_INVALID');return seen;
}
function evidenceOf(e,now,maxAgeMs){
 requireThat(exact(e,PILOT_PLAN_SCHEMA.evidence)&&e.protocol===PILOT_EVIDENCE_PROTOCOL&&e.complete===true&&isDigest(e.witness_digest),'EVIDENCE_INCOMPLETE');
 const captured=timestamp(e.captured_at);requireThat(Number.isFinite(captured)&&captured<=now,'EVIDENCE_CLOCK_INVALID');requireThat(now-captured<maxAgeMs,'EVIDENCE_STALE');
 const s=scopeOf(e.scope);pinsOf(e.pins);
 requireThat(exact(e.coverage,PILOT_PLAN_SCHEMA.coverage)&&['owner_verified','catalog_qualified','dependency_scope_complete'].every(k=>e.coverage[k]===true),'EVIDENCE_INCOMPLETE');
 requireThat(['candidate_references','foreign_references','unknown_dependencies','source_conflicts'].every(k=>Array.isArray(e.coverage[k])&&e.coverage[k].length===0),'DEPENDENCIES_UNRESOLVED');
 const inventory=e.inventory;
 requireThat(exact(inventory,PILOT_PLAN_SCHEMA.inventory)&&inventory.task_count===612&&inventory.authoritative_link_count===241&&inventory.unlinked_candidate_count===69&&
  isDigest(inventory.task_set_digest)&&Array.isArray(inventory.root_ids)&&inventory.root_ids.length===4&&inventory.root_ids.every(isId)&&new Set(inventory.root_ids).size===4&&
  Array.isArray(inventory.other_candidate_ids)&&inventory.other_candidate_ids.length===68&&inventory.other_candidate_ids.every(isId)&&new Set(inventory.other_candidate_ids).size===68&&
  inventory.other_candidate_ids.every(id=>id!==s.candidate_id&&id!==s.anchor_id&&!inventory.root_ids.includes(id)),'INVENTORY_INVALID');
 requireThat(Array.isArray(e.roots)&&e.roots.length===4&&Array.isArray(e.ancestors)&&e.ancestors.length<=612&&Array.isArray(e.retained_rows)&&e.retained_rows.length<=20000,'EVIDENCE_INCOMPLETE');
 const unique=new Set(),tasks=new Map();
 const add=(envelope,table,columns)=>{const row=rowOf(envelope,table,s.owner_id,columns),key=rowKey(table,row);requireThat(!unique.has(key),'IDENTITY_MISMATCH');unique.add(key);return row};
 const candidate=add(e.candidate,'public.roadmap_tasks',taskColumns),anchor=add(e.anchor,'public.roadmap_tasks',taskColumns);
 requireThat(value(candidate,'id')===s.candidate_id&&value(anchor,'id')===s.anchor_id,'IDENTITY_MISMATCH');
 const tags=field(candidate,'tags');
 requireThat(value(candidate,'kind')==='task'&&value(anchor,'kind')==='task'&&tags?.kind==='array'&&tags.items.some(t=>t.kind==='string'&&['wf','orphaned','wf-orphan'].includes(t.value))&&
  raw(candidate,'done')==='false'&&raw(candidate,'streak')==='0'&&isNull(candidate,'streak_day'),'CANDIDATE_NOT_PRESERVABLE');
 requireThat(field(anchor,'tags')?.kind==='array'&&field(anchor,'tags').items.some(t=>t.kind==='string'&&['wf','orphaned','wf-orphan'].includes(t.value)),'PROJECTION_INVALID');
 for(const row of [candidate,anchor])tasks.set(value(row,'id'),row);
 const roots=new Set();
 for(const envelope of e.roots){const row=add(envelope,'public.roadmap_tasks',taskColumns),id=value(row,'id');requireThat(isId(id)&&value(row,'kind')==='group'&&isNull(row,'parent_id')&&inventory.root_ids.includes(id),'ANCESTRY_INVALID');roots.add(id);tasks.set(id,row)}
 requireThat(roots.size===4,'ANCESTRY_INVALID');
 for(const envelope of e.ancestors){const row=add(envelope,'public.roadmap_tasks',taskColumns),id=value(row,'id');requireThat(isId(id)&&value(row,'kind')==='group'&&!roots.has(id),'ANCESTRY_INVALID');tasks.set(id,row)}
 const traversed=new Set();
 for(const start of [s.candidate_id,s.anchor_id]){let cursor=start;const path=new Set();for(;;){
  requireThat(!path.has(cursor)&&tasks.has(cursor),'ANCESTRY_INVALID');path.add(cursor);traversed.add(cursor);if(roots.has(cursor))break;
  cursor=value(tasks.get(cursor),'parent_id');requireThat(isId(cursor),'ANCESTRY_INVALID');
 }}
 requireThat(e.ancestors.every(row=>traversed.has(value(rawJson(row.before_image),'id'))),'ANCESTRY_INVALID');
 requireThat(inventory.other_candidate_ids.every(id=>!tasks.has(id)),'INVENTORY_INVALID');
 const link=add(e.link,'public.akatsuki_links',linkColumns),event=add(e.source_event,'public.akatsuki_requests',eventColumns),destination=field(link,'b_addr'),payload=field(event,'payload');
 requireThat(value(link,'id')===s.link_id&&value(link,'a_app')==='wf'&&value(link,'b_app')==='rm'&&value(link,'kind')==='task.upsert'&&isNull(link,'orphaned_at')&&
  raw(link,'seq')===s.source_seq&&raw(link,'a_addr')===s.source_address&&destination?.kind==='object'&&destination.fields.size===1&&value(destination,'id')===s.anchor_id&&
  raw(event,'seq')===s.source_seq&&value(event,'from_app')==='wf'&&value(event,'to_app')==='rm'&&value(event,'kind')==='task.upsert'&&raw(event,'src_addr')===s.source_address&&
  raw(event,'src_clock')===raw(link,'a_clock')&&value(event,'status')==='delivered'&&isNull(event,'reply')&&isNull(event,'reply_seq')&&
  payload?.kind==='object'&&(field(payload,'title')?.kind==='string'||field(payload,'t')?.kind==='string')&&!payload.fields.has('deleted')&&(!payload.fields.has('del')||raw(payload,'del')==='false')&&
  Number.isFinite(timestamp(value(event,'created_at')))&&timestamp(value(event,'delivered_at'))>=timestamp(value(event,'created_at')),'SOURCE_BINDING_MISMATCH');
 for(const envelope of e.retained_rows){
  requireThat(object(envelope)&&retainedTables.has(envelope.table),'ROW_IMAGE_INVALID');
  const row=add(envelope,envelope.table,retainedMinimum[envelope.table]??[]);
  requireThat(!['task_id','rm_task_id'].some(k=>value(row,k)===s.candidate_id)&&!(envelope.table==='public.roadmap_tasks'&&value(row,'parent_id')===s.candidate_id),'DEPENDENCIES_UNRESOLVED');
 }
 const hold=e.hold===null?null:add(e.hold,'ga_private.rm_recovery_hold_decisions',holdColumns);
 if(hold)requireThat(value(hold,'task_id')===s.candidate_id&&value(hold,'row_digest')===e.candidate.row_digest&&raw(hold,'before_image')===e.candidate.before_image&&
  isId(value(hold,'decision_id'))&&nonempty(value(hold,'review_ref'))&&Number.isFinite(timestamp(value(hold,'held_at')))&&timestamp(value(hold,'held_at'))<=captured&&
  ['release_id','release_ref','released_at'].every(k=>isNull(hold,k)),'HOLD_CONFLICT');
 return {scope:s,captured,hold,projection:projectionOf(e.projection,s,inventory,e.candidate,e.anchor)};
}

/** Mechanically compare an offline plan and a separate fresh witness.
 * ready never grants authorization. The inert operation descriptor is not SQL
 * and must not be executed without the independent same-transaction witness
 * and separately scoped operator authorization. No input values enter errors.
 */
export function assessPilotPlan(manifest,currentEvidence,{now=Date.now(),maxAgeMs=PILOT_MAX_AGE_MS}={}){
 const blockers=new Map();
 const add=code=>blockers.set(code,{code,message:messages[code]});
 const check=fn=>{try{return fn()}catch(error){add(Object.hasOwn(messages,error?.planCode)?error.planCode:'PLAN_SCHEMA_INVALID');return null}};
 let operation=null;
 const validClock=Number.isFinite(now)&&Number.isFinite(maxAgeMs)&&maxAgeMs>0&&maxAgeMs<=PILOT_MAX_AGE_MS;
 if(!validClock)add('EVIDENCE_CLOCK_INVALID');
 const shape=check(()=>{requireThat(exact(manifest,PILOT_PLAN_SCHEMA.manifest)&&manifest.protocol===PILOT_PLAN_PROTOCOL&&['synthetic-disposable','private-draft'].includes(manifest.environment),'PLAN_SCHEMA_INVALID');return true});
 if(shape){
  const scope=check(()=>scopeOf(manifest.scope)),pins=check(()=>pinsOf(manifest.pins));
  check(()=>requireThat(exact(manifest.origin,['status','independent_creation_receipt'])&&manifest.origin.status==='unresolved'&&manifest.origin.independent_creation_receipt===null,'ORIGIN_CLAIM_FORBIDDEN'));
  if(manifest.reviewed_evidence===null||manifest.reviewed_evidence===undefined)add('REVIEW_EVIDENCE_MISSING');
  if(currentEvidence===null||currentEvidence===undefined)add('CURRENT_EVIDENCE_MISSING');
  const reviewed=manifest.reviewed_evidence!==null&&manifest.reviewed_evidence!==undefined&&validClock?check(()=>evidenceOf(manifest.reviewed_evidence,now,maxAgeMs)):null;
  const current=currentEvidence!==null&&currentEvidence!==undefined&&validClock?check(()=>evidenceOf(currentEvidence,now,maxAgeMs)):null;
  const decision=check(()=>{
   const d=manifest.decision;requireThat(exact(d,PILOT_PLAN_SCHEMA.decision)&&['preserve-only','release-only'].includes(d.kind)&&['pending','reviewed-for-planning'].includes(d.review_state),'REVIEW_INVALID');
   if(d.review_state==='pending'){add('REVIEW_PENDING');return null}
   requireThat(isId(d.decision_id)&&nonempty(d.review_ref)&&d.review_ref.trim()===d.review_ref&&d.review_ref.length<=512&&Number.isFinite(timestamp(d.reviewed_at))&&timestamp(d.reviewed_at)<=now,'REVIEW_INVALID');
   requireThat(d.kind==='preserve-only'?d.hold_decision_id===null:isId(d.hold_decision_id)&&d.hold_decision_id!==d.decision_id,'HOLD_CONFLICT');return d;
  });
  if(reviewed&&current&&scope&&pins)check(()=>{
   const old=manifest.reviewed_evidence,fresh=currentEvidence;
   requireThat(same(scope,old.scope)&&same(scope,fresh.scope),'SCOPE_MISMATCH');
   requireThat(same(pins,old.pins)&&same(pins,fresh.pins)&&old.inventory.task_set_digest===fresh.inventory.task_set_digest,'FINGERPRINT_DRIFT');
   requireThat(isDigest(manifest.reviewed_revision)&&manifest.reviewed_revision===old.projection.revision&&manifest.reviewed_revision===fresh.projection.revision,'PROJECTION_DRIFT');
   requireThat(isDigest(manifest.reviewed_witness_digest)&&manifest.reviewed_witness_digest===old.witness_digest&&manifest.reviewed_witness_digest===fresh.witness_digest,'EVIDENCE_DRIFT');
   requireThat(current.captured>=reviewed.captured,'EVIDENCE_CLOCK_INVALID');
   const {captured_at:_old,...oldBound}=old,{captured_at:_current,...currentBound}=fresh;
   requireThat(same(oldBound,currentBound),'EVIDENCE_DRIFT');
  });
  if(decision&&reviewed&&current&&scope)check(()=>{
   requireThat(timestamp(decision.reviewed_at)>=reviewed.captured,'REVIEW_INVALID');
   const state=current.projection.get(scope.candidate_id)?.state;
   if(decision.kind==='preserve-only')requireThat(current.hold===null&&state==='unresolved','HOLD_CONFLICT');
   else requireThat(current.hold!==null&&value(current.hold,'decision_id')===decision.hold_decision_id&&state==='held'&&timestamp(decision.reviewed_at)>=timestamp(value(current.hold,'held_at')),'HOLD_CONFLICT');
  });
  if(!blockers.size&&decision&&scope&&pins&&reviewed&&current){
   const base=[scope.owner_id,scope.candidate_id];
   operation=decision.kind==='preserve-only'?{kind:decision.kind,routine:'ga_private.rm_hold_preserve',args:[...base,decision.decision_id,currentEvidence.candidate.row_digest,decision.review_ref]}:
    {kind:decision.kind,routine:'ga_private.rm_hold_release',args:[...base,decision.hold_decision_id,decision.decision_id,currentEvidence.candidate.row_digest,decision.review_ref]};
  }
 }
 return freeze({protocol:'rm-a4d2e-pilot-result-v1',ready:blockers.size===0&&operation!==null,blockers:[...blockers.values()],operation,
  authorized:false,executionAllowed:false,hostedExecutionAllowed:false,productionQualified:false,
  activationAllowed:false,sourceIdentityEstablished:false,independentCreationProof:false});
}
