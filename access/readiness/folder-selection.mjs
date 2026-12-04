import {parseReconciliationJson} from '../acceptance/reconciliation-json.mjs';

// RM-A5B offline prerequisite review only. No I/O, SQL, installation, operations
// or mutation descriptors. Matching caller-supplied witnesses establishes only
// internal consistency. It does not prove database capture, provenance, source
// identity, a canonical folder, a checked pair, receipts, or permission to act.
export const FOLDER_SOURCE_PINS=Object.freeze({
 roadmap_commit:'27545b2930e46184e784d6e94a34f5f146c22c99',
 commonplace_commit:'335f347f43e8e9760ef5bd9bd6528b612a9bbb14',
});
export const FOLDER_PLAN_PROTOCOL='rm-a5b-folder-selection-plan-v1';
export const FOLDER_EVIDENCE_PROTOCOL='rm-a5b-folder-selection-evidence-v1';
export const FOLDER_RESULT_PROTOCOL='rm-a5b-folder-selection-result-v1';
export const FOLDER_MAX_AGE_MS=300000;
export const FOLDER_LIMITS=Object.freeze({bytes:67108864,depth:64,nodes:1000000,tasks:5000,dependencies:20000});
const categories=[
 ['shopping','Shopping','shop'],['places','Places','place'],['app-dev','App dev','dx'],
 ['languages','Languages','lang'],['office','Office','work'],['home','Home','house'],['other','Other',null],
];
export const FOLDER_PURPOSES=Object.freeze([
 'mirror-dx','mirror-lang','capture-root',...categories.map(([key])=>'capture-'+key),'legacy-comparison',
]);
const freeze=x=>{if(x&&typeof x==='object'&&!Object.isFrozen(x)){Object.values(x).forEach(freeze);Object.freeze(x)}return x};
export const FOLDER_SELECTION_SCHEMA=freeze({
 manifest:['protocol','environment','owner_id','pins','reviewed_revision','reviewed_witness_digest','reviewed_evidence','original_root_ids','decisions'],
 pins:['roadmap_commit','commonplace_commit','catalog_digest','dependency_digest'],
 evidence:['protocol','captured_at','complete','owner_id','pins','witness_digest','inventory','tasks','projection','dependencies'],
 inventory:['task_count','task_ids','task_set_digest','original_root_ids'],
 row:['table','columns','before_image','row_digest'],
 dependency_record:['table','columns','before_image','row_digest','task_ids'],
 dependencies:['owner_verified','catalog_qualified','scope_complete','foreign_references','unknown_dependencies','reference_set_digest','records'],
 decision:['purpose','mode','folder_id','expected_row_digest','review_id','review_ref','reviewed_at','review_state'],
 projection:['owner_id','qualified','revision','records'],
 projection_record:['task_id','state','row_digest'],
});
export const FOLDER_AUTHORITY=Object.freeze({
 authorized:false,executionAllowed:false,installationAllowed:false,deploymentAllowed:false,
 activationAllowed:false,hostedExecutionAllowed:false,productionQualified:false,
 admissionEnabled:false,pairAdoptionAllowed:false,receiptSynthesisAllowed:false,
 sourceIdentityEstablished:false,checkedPairsEstablished:false,canonicalFoldersEstablished:false,
});
const messages=Object.freeze({
 INPUT_INVALID:'The offline review contains malformed or unreviewed fields.',
 INPUT_LIMIT_EXCEEDED:'The offline review exceeds its bounded input format.',
 OWNER_REQUIRED:'An exact reviewed owner is required.',
 OWNER_MISMATCH:'All retained rows and references must belong to the exact reviewed owner.',
 SOURCE_PINS_UNREVIEWED:'The source pins do not match this reviewed candidate chain.',
 FINGERPRINTS_MISSING:'Opaque PostgreSQL catalog, dependency and complete-set fingerprints are required.',
 REVIEW_EVIDENCE_MISSING:'Privately retained complete reviewed evidence is required.',
 CURRENT_EVIDENCE_MISSING:'A separate complete current evidence capture is required.',
 EVIDENCE_INCOMPLETE:'The complete owner task graph and dependency scope require review.',
 EVIDENCE_CLOCK_INVALID:'The capture, decision or verification timestamp could not be confirmed.',
 EVIDENCE_STALE:'The reviewed or current evidence expired; obtain a fresh separately authorized verification.',
 EVIDENCE_DRIFT:'Current full row images, exact identity sets or bound fingerprints differ from the reviewed witness.',
 ROW_IMAGE_INVALID:'A complete bounded PostgreSQL row image and opaque row digest are required.',
 ROW_IMAGE_INCOMPLETE:'A row image omits required catalog columns or contains unreviewed columns.',
 INVENTORY_INVALID:'The complete exact owner task set and counts do not agree.',
 ORIGINAL_ROOTS_INVALID:'All four exact original root groups must remain present and unchanged.',
 ANCESTRY_INVALID:'The owner graph has a missing parent, a non-group parent or a cycle.',
 PROJECTION_INVALID:'The owner protection projection does not match the complete retained task graph.',
 DEPENDENCIES_UNRESOLVED:'Foreign references, unknown dependencies or incomplete dependency coverage require review.',
 DEPENDENCY_SCOPE_UNREVIEWED:'A dependency table or relationship is outside the bounded reviewed shapes; retain its evidence for separate review.',
 DEPENDENCY_REFERENCE_INVALID:'A retained dependency does not bind its exact current owned task references.',
 REVIEW_PENDING:'Every folder purpose needs a separate explicit planning decision.',
 REVIEW_INVALID:'A planning decision has a missing, duplicate, stale or mismatched exact identity.',
 DESTINATION_UNAVAILABLE:'A selected destination must be an existing exact owned group with a complete reviewed version.',
 DESTINATION_PROTECTED:'A selected destination or its ancestor remains protected and read-only.',
 DESTINATION_RELATION_INVALID:'Mirror destinations must be retained original roots and capture categories must use the exact selected capture root.',
 DESTINATION_OVERLAP:'Distinct folder purposes cannot silently share one selected identity in this bounded review.',
 LEGACY_COMPARISON_SELECTION_UNSUPPORTED:'The legacy comparison writer cannot be approved as an exact-folder route.',
});
const routingMessages=Object.freeze({
 AUTOMATIC_ROUTES_UNAVAILABLE:'Automatic mirror and capture routes remain unavailable; a folder review does not enable delivery.',
 CURRENT_ROUTE_USES_INFERENCE:'The current route infers its destination and does not accept this proposed exact folder identity.',
 ROUTE_AMBIGUOUS:'The current route matches multiple folders before checking eligibility.',
 ROUTE_INELIGIBLE:'The current route matches a folder that fails its reuse or returned-row requirements.',
 ROUTE_WOULD_CREATE:'The current route can create a folder whose identity has not been selected in this review.',
 ROUTE_BLOCKED_BY_ROOT:'The category route cannot resolve an existing destination before its capture root is resolved.',
 ROUTE_SELECTION_MISMATCH:'The current route would not reuse the exact proposed destination.',
 LEGACY_COMPARISON_UNAVAILABLE:'The legacy comparison writer also infers task identity and orders folder matches; it stays unavailable.',
 PRESERVED_HISTORY_NOT_RECONCILIATION:'Preserved roots and reviewed destinations do not establish source identity, pairs, receipts or admission.',
});
const taskColumns=['id','user_id','parent_id','title','done','kind','position','expanded','tags','created_at','updated_at','streak','streak_day'];
// These are retained reference shapes, not a generic collector or an installer.
// Additional tables/columns/opaque address forms need a separately reviewed scope.
const dependencyShapes=freeze({
 'public.roadmap_daily_logs':{columns:['id','user_id','task_id','log_date','context','duration_minutes','notes','created_at'],ref:'task_id'},
 'public.roadmap_study_sessions':{columns:['id','user_id','task_id','day_key','source','started_at','completed_at','duration_min','feedback','verification','created_at'],ref:'task_id'},
 'public.roadmap_task_resources':{columns:['id','user_id','task_id','label','url','kind','position','created_at'],ref:'task_id',required:true},
 'public.roadmap_comparisons':{columns:['id','user_id','task_id','title','need','weights','source','notes','chosen_item','created_at','updated_at'],ref:'task_id'},
 'public.roadmap_comparison_items':{columns:['id','user_id','comparison_id','name','brand','model','image_url','url','shop','price','currency','quality','life_years','warranty_months','size','rating','review_count','pros','cons','extra','notes','position','created_at'],relation:'comparison'},
 'public.roadmap_suggestions':{columns:['id','user_id','task','rm_task_id','title','level','ctx','tone_step','say','made_at','until','answer','reason','answer_app','answered_at','missed','done_at'],ref:'rm_task_id',textKey:true},
 'public.roadmap_suggestion_answers':{columns:['id','user_id','seq','suggestion_id','from_app','action','reason','answered_at_app','received_at'],relation:'suggestion',integerKey:true},
 'public.akatsuki_links':{columns:['id','user_id','a_app','a_addr','a_clock','b_app','b_addr','b_clock','kind','seq','source','orphaned_at','last_synced_at'],relation:'link'},
 'ga_private.roadmap_mirror_pairs':{columns:['auth_user_id','address_hash','address','task_id','project','last_seq','last_payload','suppressed','source_deleted','effect_seq'],owner:'auth_user_id',key:'address_hash',textKey:true,ref:'task_id'},
 'ga_private.roadmap_done_requests':{columns:['auth_user_id','request_id','task_id','suggestion_id','effect','last_reply_seq','last_reply','outcome','closed','created_at'],owner:'auth_user_id',key:'request_id',ref:'task_id',required:true},
 'ga_private.roadmap_done_aliases':{columns:['auth_user_id','request_id','canonical_id','task_id','suggestion_id'],owner:'auth_user_id',key:'request_id',ref:'task_id',required:true,relation:'alias'},
 'ga_private.roadmap_done_receipts':{columns:['auth_user_id','reply_seq','request_id','hub_seq','reply','outcome','created_at'],owner:'auth_user_id',key:'reply_seq',integerKey:true,relation:'completion'},
 'ga_private.rm_recovery_hold_decisions':{columns:['decision_id','owner_id','task_id','row_digest','before_image','review_ref','held_at','release_id','release_ref','released_at'],owner:'owner_id',key:'decision_id',ref:'task_id',required:true},
});
export const FOLDER_DEPENDENCY_TABLES=Object.freeze(Object.keys(dependencyShapes));
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&[Object.prototype,null].includes(Object.getPrototypeOf(x));
const exact=(x,keys)=>object(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const digest=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const nonempty=x=>typeof x==='string'&&x.trim().length>0;
const bytes=x=>new TextEncoder().encode(x).byteLength;
const field=(row,key)=>row.fields.get(key);
const value=(row,key)=>field(row,key)?.value;
const raw=(row,key)=>field(row,key)?.raw;
const isNull=(row,key)=>field(row,key)?.kind==='null';
const day=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const stamp=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(x)&&
 day(x.slice(0,10))&&Number.isFinite(Date.parse(x))?Date.parse(x):NaN;
const sorted=xs=>[...xs].sort();
const sameSet=(a,b)=>{if(a.length!==b.length)return false;const left=sorted(a),right=sorted(b);return left.every((x,i)=>x===right[i])};
const ids=x=>Array.isArray(x)&&x.every(uuid)&&new Set(x).size===x.length;
const fail=code=>{throw Object.assign(new Error(messages[code]),{folderCode:code})};
const need=(ok,code)=>{if(!ok)fail(code)};
const mirrorTags=['wf','orphaned','wf-orphan'];
const has=(row,tag)=>Array.isArray(row.tags)&&row.tags.includes(tag);
const tagged=row=>mirrorTags.some(tag=>has(row,tag));
const canonical=x=>JSON.stringify(x,(_key,item)=>object(item)?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
const intToken=(node,{zero=true,signed=false}={})=>{
 if(node?.kind!=='number'||!(signed?/^-?(?:0|[1-9]\d*)$/:zero?/^(?:0|[1-9]\d*)$/:/^[1-9]\d*$/).test(node.raw))return false;
 const n=BigInt(node.raw);return n<=9223372036854775807n&&n>=(signed?-9223372036854775808n:0n);
};
const int32=node=>intToken(node,{signed:true})&&BigInt(node.raw)>=-2147483648n&&BigInt(node.raw)<=2147483647n;
function dependencyShape(row,table){
 const check=(keys,test,nullable=false)=>keys.every(key=>nullable&&isNull(row,key)||test(field(row,key)));
 const text=node=>node?.kind==='string',timestamp=node=>text(node)&&Number.isFinite(stamp(node.value)),date=node=>text(node)&&day(node.value);
 const identifier=node=>text(node)&&uuid(node.value),boolean=node=>node?.kind==='boolean',numeric=node=>node?.kind==='number';
 const texts=node=>node?.kind==='array'&&node.items.every(item=>item.kind==='string'||item.kind==='null');
 let valid=true;
 if(table==='public.roadmap_daily_logs')valid=check(['log_date'],date,true)&&check(['context','notes'],text,true)&&check(['duration_minutes'],int32,true)&&check(['created_at'],timestamp,true);
 else if(table==='public.roadmap_study_sessions')valid=check(['day_key','source','verification'],text)&&check(['started_at','completed_at'],timestamp,true)&&check(['duration_min'],int32,true)&&check(['created_at'],timestamp);
 else if(table==='public.roadmap_task_resources')valid=check(['label','url'],text)&&['web','app'].includes(value(row,'kind'))&&check(['position'],int32)&&check(['created_at'],timestamp);
 else if(table==='public.roadmap_comparisons')valid=check(['title'],text)&&check(['need','source','notes'],text,true)&&check(['chosen_item'],identifier,true)&&check(['created_at','updated_at'],timestamp);
 else if(table==='public.roadmap_comparison_items')valid=check(['name','currency'],text)&&check(['brand','model','image_url','url','shop','size','notes'],text,true)&&
  check(['price','quality','life_years','rating'],numeric,true)&&check(['warranty_months','review_count'],int32,true)&&check(['position'],int32)&&check(['pros','cons'],texts)&&check(['created_at'],timestamp);
 else if(table==='public.roadmap_suggestions')valid=check(['title','say'],text)&&check(['level','answer','reason','answer_app'],text,true)&&check(['tone_step'],int32)&&
  check(['made_at','until'],timestamp)&&check(['answered_at','done_at'],timestamp,true)&&check(['missed'],boolean,true);
 else if(table==='public.roadmap_suggestion_answers')valid=check(['suggestion_id','from_app','action'],text)&&check(['reason','answered_at_app'],text,true)&&
  check(['seq'],node=>intToken(node,{signed:true}),true)&&check(['received_at'],timestamp);
 else if(table==='public.akatsuki_links')valid=check(['a_app','b_app','kind'],text)&&check(['a_clock','b_clock','source'],text,true)&&check(['orphaned_at'],timestamp,true)&&check(['last_synced_at'],timestamp);
 else if(table==='ga_private.roadmap_done_requests')valid=check(['suggestion_id','outcome'],text,true)&&check(['closed'],boolean)&&check(['created_at'],timestamp);
 else if(table==='ga_private.roadmap_done_aliases')valid=check(['canonical_id'],identifier)&&check(['suggestion_id'],text,true);
 else if(table==='ga_private.roadmap_done_receipts')valid=check(['request_id'],identifier)&&check(['outcome'],text)&&check(['created_at'],timestamp);
 need(valid,'DEPENDENCY_REFERENCE_INVALID');
}

function cloneBounded(input){
 let nodes=0,size=0;const active=new Set();
 function visit(x,depth){
  need(++nodes<=FOLDER_LIMITS.nodes&&depth<=FOLDER_LIMITS.depth,'INPUT_LIMIT_EXCEEDED');
  if(typeof x==='string'){size+=bytes(x);need(size<=FOLDER_LIMITS.bytes,'INPUT_LIMIT_EXCEEDED');return x}
  if(x===null||typeof x==='boolean'||typeof x==='number'&&Number.isFinite(x))return x;
  need((Array.isArray(x)||object(x))&&!active.has(x),'INPUT_INVALID');
  active.add(x);
  const descriptors=Object.getOwnPropertyDescriptors(x),keys=Reflect.ownKeys(x);
  need(keys.every(key=>typeof key==='string'),'INPUT_INVALID');
  if(Array.isArray(x))need(Object.getPrototypeOf(x)===Array.prototype&&keys.length===x.length+1&&
   keys.every(key=>key==='length'||/^(?:0|[1-9]\d*)$/.test(key)&&Number(key)<x.length),'INPUT_INVALID');
  const out=Array.isArray(x)?[]:{};
  for(const key of keys){
   if(Array.isArray(x)&&key==='length')continue;
   const descriptor=descriptors[key];
   need(descriptor.enumerable&&Object.hasOwn(descriptor,'value')&&!['__proto__','constructor','prototype'].includes(key),'INPUT_INVALID');
   size+=bytes(key);need(size<=FOLDER_LIMITS.bytes,'INPUT_LIMIT_EXCEEDED');
   out[key]=visit(descriptor.value,depth+1);
  }
  active.delete(x);return out;
 }
 return visit(input,0);
}
function pinsOf(pins){
 need(exact(pins,FOLDER_SELECTION_SCHEMA.pins),'INPUT_INVALID');
 need(pins.roadmap_commit===FOLDER_SOURCE_PINS.roadmap_commit&&pins.commonplace_commit===FOLDER_SOURCE_PINS.commonplace_commit,'SOURCE_PINS_UNREVIEWED');
 need(digest(pins.catalog_digest)&&digest(pins.dependency_digest),'FINGERPRINTS_MISSING');
}
function fresh(text,now,maxAge){
 const at=stamp(text);need(Number.isFinite(at)&&at<=now,'EVIDENCE_CLOCK_INVALID');
 need(now-at<=maxAge,'EVIDENCE_STALE');return at;
}
function rowOf(envelope,table,columns,owner,cache,dependency=false,ownerKey='user_id'){
 need(exact(envelope,dependency?FOLDER_SELECTION_SCHEMA.dependency_record:FOLDER_SELECTION_SCHEMA.row)&&envelope.table===table&&
  digest(envelope.row_digest)&&Array.isArray(envelope.columns)&&new Set(envelope.columns).size===envelope.columns.length&&sameSet(envelope.columns,columns),'ROW_IMAGE_INCOMPLETE');
 need(typeof envelope.before_image==='string','ROW_IMAGE_INVALID');
 let row=cache.get(envelope.before_image);
 if(!row){try{row=parseReconciliationJson(envelope.before_image)}catch{fail('ROW_IMAGE_INVALID')}cache.set(envelope.before_image,row)}
 need(row.kind==='object'&&row.fields.size===columns.length&&columns.every(key=>row.fields.has(key)),'ROW_IMAGE_INCOMPLETE');
 need(value(row,ownerKey)===owner,'OWNER_MISMATCH');
 return row;
}
function taskOf(envelope,owner,cache){
 const row=rowOf(envelope,'public.roadmap_tasks',taskColumns,owner,cache);
 const nullable=(key,test)=>isNull(row,key)||test(field(row,key));
 const integer=node=>intToken(node,{signed:true})&&BigInt(node.raw)>=-2147483648n&&BigInt(node.raw)<=2147483647n;
 const timestamp=node=>node?.kind==='string'&&Number.isFinite(stamp(node.value));
 need(uuid(value(row,'id'))&&(isNull(row,'parent_id')||uuid(value(row,'parent_id')))&&typeof value(row,'title')==='string'&&
  ['task','group'].includes(value(row,'kind'))&&nullable('position',integer)&&nullable('expanded',n=>n?.kind==='boolean')&&nullable('done',n=>n?.kind==='boolean')&&
  nullable('tags',n=>n?.kind==='array'&&n.items.every(t=>t.kind==='string'||t.kind==='null'))&&integer(field(row,'streak'))&&
  nullable('streak_day',n=>n?.kind==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(n.value)&&Number.isFinite(Date.parse(n.value))&&new Date(n.value).toISOString().slice(0,10)===n.value)&&
  nullable('created_at',timestamp)&&nullable('updated_at',timestamp),'ROW_IMAGE_INVALID');
 return {id:value(row,'id'),parent_id:isNull(row,'parent_id')?null:value(row,'parent_id'),title:value(row,'title'),kind:value(row,'kind'),
  tags:isNull(row,'tags')?null:field(row,'tags').items.map(n=>n.kind==='null'?null:n.value),
  created_at:isNull(row,'created_at')?null:value(row,'created_at'),updated_at:isNull(row,'updated_at')?null:value(row,'updated_at'),row,envelope};
}
function dependencyRows(deps,owner,tasks,projection,cache){
 need(exact(deps,FOLDER_SELECTION_SCHEMA.dependencies)&&Array.isArray(deps.records)&&deps.records.length<=FOLDER_LIMITS.dependencies&&
  digest(deps.reference_set_digest),'EVIDENCE_INCOMPLETE');
 need(deps.owner_verified===true&&deps.catalog_qualified===true&&deps.scope_complete===true&&
  deps.foreign_references===0&&deps.unknown_dependencies===0,'DEPENDENCIES_UNRESOLVED');
 const entries=[],byTable=new Map(),keys=new Set();
 for(const envelope of deps.records){
  const shape=dependencyShapes[envelope?.table];need(shape,'DEPENDENCY_SCOPE_UNREVIEWED');
  const row=rowOf(envelope,envelope.table,shape.columns,owner,cache,true,shape.owner??'user_id'),key=shape.key??'id',node=field(row,key);
  dependencyShape(row,envelope.table);
  need(shape.integerKey?intToken(node,{zero:false}):shape.textKey?nonempty(node?.value):uuid(node?.value),'DEPENDENCY_REFERENCE_INVALID');
  const identity=node.kind==='number'?node.raw:node.value,unique=envelope.table+':'+identity;
  need(!keys.has(unique),'DEPENDENCY_REFERENCE_INVALID');keys.add(unique);
  need(ids(envelope.task_ids),'DEPENDENCY_REFERENCE_INVALID');
  const entry={envelope,row,shape,identity,refs:null};
  if(!byTable.has(envelope.table))byTable.set(envelope.table,new Map());
  byTable.get(envelope.table).set(identity,entry);entries.push(entry);
 }
 const related=(table,key)=>{const entry=byTable.get(table)?.get(key);need(entry,'DEPENDENCY_REFERENCE_INVALID');return entry};
 function direct(entry){
  if(entry.refs)return entry.refs;
  const {row,shape,envelope}=entry;let refs=[];
  if(shape.ref){
   need(!isNull(row,shape.ref)||!shape.required,'DEPENDENCY_REFERENCE_INVALID');
   if(!isNull(row,shape.ref)){need(uuid(value(row,shape.ref)),'DEPENDENCY_REFERENCE_INVALID');refs=[value(row,shape.ref)]}
  }
  if(shape.relation==='comparison'){
   need(uuid(value(row,'comparison_id')),'DEPENDENCY_REFERENCE_INVALID');
   refs=direct(related('public.roadmap_comparisons',value(row,'comparison_id')));
  }else if(shape.relation==='suggestion'){
   refs=direct(related('public.roadmap_suggestions',value(row,'suggestion_id')));
  }else if(shape.relation==='completion'){
   need(intToken(field(row,'hub_seq'),{zero:false}),'DEPENDENCY_REFERENCE_INVALID');
   refs=direct(related('ga_private.roadmap_done_requests',value(row,'request_id')));
  }else if(shape.relation==='alias'){
   const canonicalRequest=related('ga_private.roadmap_done_requests',value(row,'canonical_id'));
   need(sameSet(refs,direct(canonicalRequest))&&raw(row,'suggestion_id')===raw(canonicalRequest.row,'suggestion_id'),'DEPENDENCY_REFERENCE_INVALID');
  }else if(shape.relation==='link'){
   if(!isNull(row,'seq'))need(intToken(field(row,'seq'),{zero:false}),'DEPENDENCY_REFERENCE_INVALID');
   let road=false;
   for(const side of ['a','b'])if(value(row,side+'_app')==='rm'){
    road=true;const address=field(row,side+'_addr');
    if(address?.kind==='null'){need(side==='b'&&Number.isFinite(stamp(value(row,'orphaned_at'))),'DEPENDENCY_REFERENCE_INVALID');continue}
    need(address?.kind==='object'&&address.fields.size===1&&uuid(address.fields.get('id')?.value),'DEPENDENCY_SCOPE_UNREVIEWED');
    refs.push(address.fields.get('id').value);
   }
   need(road,'DEPENDENCY_SCOPE_UNREVIEWED');
  }
  if(envelope.table==='ga_private.roadmap_mirror_pairs'){
   need(digest(value(row,'address_hash'))&&intToken(field(row,'last_seq'),{zero:false})&&intToken(field(row,'effect_seq'))&&
    ['dx','lang'].includes(value(row,'project'))&&field(row,'address')?.kind==='object'&&field(row,'last_payload')?.kind==='object'&&
    field(row,'suppressed')?.kind==='boolean'&&field(row,'source_deleted')?.kind==='boolean','DEPENDENCY_REFERENCE_INVALID');
  }
  if(envelope.table==='ga_private.roadmap_done_requests')need(intToken(field(row,'last_reply_seq')),'DEPENDENCY_REFERENCE_INVALID');
  refs=sorted(new Set(refs));need(refs.every(id=>tasks.has(id))&&sameSet(refs,envelope.task_ids),'DEPENDENCY_REFERENCE_INVALID');
  entry.refs=refs;return refs;
 }
 for(const entry of entries)direct(entry);
 for(const entry of entries){
  const {row,envelope}=entry;
  if(envelope.table==='public.roadmap_comparisons'&&!isNull(row,'chosen_item')){
   const item=related('public.roadmap_comparison_items',value(row,'chosen_item'));
   need(value(item.row,'comparison_id')===entry.identity,'DEPENDENCY_REFERENCE_INVALID');
  }
  if(envelope.table==='ga_private.rm_recovery_hold_decisions'){
   const task=tasks.get(value(row,'task_id')),image=field(row,'before_image'),held=stamp(value(row,'held_at'));
   need(Number.isFinite(held)&&nonempty(value(row,'review_ref'))&&bytes(value(row,'review_ref'))<=512&&digest(value(row,'row_digest'))&&
    image?.kind==='object'&&image.fields.size===taskColumns.length,'DEPENDENCY_REFERENCE_INVALID');
   const retained=taskOf({table:'public.roadmap_tasks',columns:taskColumns,before_image:image.raw,row_digest:value(row,'row_digest')},owner,cache);
   need(retained.id===task.id,'DEPENDENCY_REFERENCE_INVALID');
   if(isNull(row,'release_id'))need(isNull(row,'release_ref')&&isNull(row,'released_at')&&
    value(row,'row_digest')===task.envelope.row_digest&&taskColumns.every(key=>image.fields.get(key)?.raw===raw(task.row,key))&&
    projection.get(task.id)?.state==='held','DEPENDENCY_REFERENCE_INVALID');
   else need(uuid(value(row,'release_id'))&&nonempty(value(row,'release_ref'))&&bytes(value(row,'release_ref'))<=512&&
    Number.isFinite(stamp(value(row,'released_at')))&&stamp(value(row,'released_at'))>=held,'DEPENDENCY_REFERENCE_INVALID');
  }
 }
 return entries.sort((a,b)=>(a.envelope.table+':'+a.identity).localeCompare(b.envelope.table+':'+b.identity));
}
function evidenceOf(evidence,manifest,now,maxAge,cache){
 need(exact(evidence,FOLDER_SELECTION_SCHEMA.evidence)&&evidence.protocol===FOLDER_EVIDENCE_PROTOCOL&&evidence.complete===true,'EVIDENCE_INCOMPLETE');
 need(evidence.owner_id===manifest.owner_id,'OWNER_MISMATCH');pinsOf(evidence.pins);
 need(canonical(evidence.pins)===canonical(manifest.pins)&&digest(evidence.witness_digest),'EVIDENCE_DRIFT');
 const captured=fresh(evidence.captured_at,now,maxAge),inventory=evidence.inventory;
 need(exact(inventory,FOLDER_SELECTION_SCHEMA.inventory)&&ids(inventory.task_ids)&&inventory.task_ids.length<=FOLDER_LIMITS.tasks&&
  Number.isInteger(inventory.task_count)&&inventory.task_count===inventory.task_ids.length&&digest(inventory.task_set_digest)&&
  Array.isArray(evidence.tasks)&&evidence.tasks.length===inventory.task_count,'INVENTORY_INVALID');
 need(ids(inventory.original_root_ids)&&inventory.original_root_ids.length===4&&sameSet(inventory.original_root_ids,manifest.original_root_ids),'ORIGINAL_ROOTS_INVALID');
 const tasks=new Map();
 for(const envelope of evidence.tasks){const task=taskOf(envelope,manifest.owner_id,cache);need(!tasks.has(task.id),'INVENTORY_INVALID');tasks.set(task.id,task)}
 need(sameSet([...tasks.keys()],inventory.task_ids),'INVENTORY_INVALID');
 for(const id of inventory.original_root_ids)need(tasks.get(id)?.kind==='group'&&tasks.get(id)?.parent_id===null,'ORIGINAL_ROOTS_INVALID');
 const roots=new Map(),children=new Map();
 for(const task of tasks.values()){
  if(task.parent_id!==null){need(tasks.get(task.parent_id)?.kind==='group','ANCESTRY_INVALID');const list=children.get(task.parent_id)??[];list.push(task.id);children.set(task.parent_id,list)}
  const path=[],seen=new Set();let row=task;
  while(!roots.has(row.id)){
   need(!seen.has(row.id),'ANCESTRY_INVALID');seen.add(row.id);path.push(row.id);
   if(row.parent_id===null){roots.set(row.id,row.id);break}
   row=tasks.get(row.parent_id);need(row?.kind==='group','ANCESTRY_INVALID');
  }
  for(const id of path)roots.set(id,roots.get(row.id));
 }
 const projection=evidence.projection,protectedRows=new Map();
 need(exact(projection,FOLDER_SELECTION_SCHEMA.projection)&&projection.owner_id===manifest.owner_id&&projection.qualified===false&&digest(projection.revision)&&
  Array.isArray(projection.records)&&projection.records.length<=tasks.size,'PROJECTION_INVALID');
 for(const record of projection.records){
  need(exact(record,FOLDER_SELECTION_SCHEMA.projection_record)&&uuid(record.task_id)&&['held','unresolved','conflict','paired-review-required'].includes(record.state)&&
   digest(record.row_digest)&&!protectedRows.has(record.task_id)&&tasks.get(record.task_id)?.envelope.row_digest===record.row_digest,'PROJECTION_INVALID');
  protectedRows.set(record.task_id,record);
 }
 need([...tasks.values()].every(task=>!tagged(task)||protectedRows.has(task.id)),'PROJECTION_INVALID');
 const dependencies=dependencyRows(evidence.dependencies,manifest.owner_id,tasks,protectedRows,cache);
 const envelope=row=>({...row,columns:sorted(row.columns),...(Object.hasOwn(row,'task_ids')?{task_ids:sorted(row.task_ids)}:{})});
 const bound={...evidence,captured_at:null,inventory:{...inventory,task_ids:sorted(inventory.task_ids),original_root_ids:sorted(inventory.original_root_ids)},
  tasks:[...tasks.values()].sort((a,b)=>a.id.localeCompare(b.id)).map(task=>envelope(task.envelope)),
  projection:{...projection,records:[...protectedRows.values()].sort((a,b)=>a.task_id.localeCompare(b.task_id))},
  dependencies:{...evidence.dependencies,records:dependencies.map(entry=>envelope(entry.envelope))}};
 return {evidence,captured,tasks,roots,children,protectedRows,dependencies,bound};
}
function descendants(view,id){
 const out=[],todo=[...(view.children.get(id)??[])];
 while(todo.length){const next=todo.pop();out.push(next);todo.push(...(view.children.get(next)??[]))}
 return sorted(out);
}
const returnedCaptureShape=task=>Array.isArray(task.tags)&&task.tags.every(tag=>typeof tag==='string')&&task.created_at!==null&&task.updated_at!==null&&
 ['position','expanded','done'].every(key=>!isNull(task.row,key));
function routeFacts(view,decisions){
 const groups=[...view.tasks.values()].filter(row=>row.kind==='group'),roots=groups.filter(row=>row.parent_id===null),routes=[],routing=[];
 const add=(code,purpose=null)=>{if(!routing.some(b=>b.code===code&&b.purpose===purpose))routing.push({code,purpose,message:routingMessages[code]})};
 add('AUTOMATIC_ROUTES_UNAVAILABLE');add('PRESERVED_HISTORY_NOT_RECONCILIATION');
 function route(purpose,kind,matches,eligible,{capture=false,blocked=false,creating=false}={}){
  const usable=capture?eligible.filter(returnedCaptureShape):eligible;
  const outcome=blocked?'blocked-by-root':creating?'would-create-under-new-root':matches.length>1?'reject-ambiguous':matches.length===0?'would-create':
   usable.some(row=>row.id===matches[0].id)?'reuse-existing':'reject-ineligible';
  const decision=decisions.get(purpose),selected=decision?.mode==='select-exact'?decision.folder_id:null;
  const reused=outcome==='reuse-existing'?matches[0].id:null;
  routes.push({purpose,route:kind,assessmentScope:'folder-predicates-only',independentServerGuardsRequired:true,exactIdArgumentSupported:false,
   outcome,match_ids:sorted(matches.map(row=>row.id)),protected_match_ids:sorted(matches.filter(row=>view.protectedRows.has(row.id)).map(row=>row.id)),
   reuse_eligible_ids:sorted(eligible.map(row=>row.id)),returned_shape_compatible_ids:sorted(usable.map(row=>row.id)),
   selected_id:selected,matchesSelected:selected===null?null:reused===selected});
  if(outcome==='reject-ambiguous')add('ROUTE_AMBIGUOUS',purpose);
  if(outcome==='reject-ineligible')add('ROUTE_INELIGIBLE',purpose);
  if(outcome.startsWith('would-create'))add('ROUTE_WOULD_CREATE',purpose);
  if(outcome==='blocked-by-root')add('ROUTE_BLOCKED_BY_ROOT',purpose);
  if(selected!==null){add('CURRENT_ROUTE_USES_INFERENCE',purpose);if(reused!==selected)add('ROUTE_SELECTION_MISMATCH',purpose)}
  return {outcome,reused};
 }
 for(const [project,label]of [['dx','DX Engineer'],['lang','Languages']]){
  const matches=roots.filter(row=>has(row,project)||row.title.startsWith(label));
  route('mirror-'+project,'candidate-19-through-21b',matches,matches.filter(row=>has(row,project)&&!tagged(row)));
 }
 const captureMatches=roots.filter(row=>row.title==='Captured');
 const captureRoot=route('capture-root','candidate-15-capture',captureMatches,captureMatches.filter(row=>has(row,'inbox')&&!tagged(row)),{capture:true});
 for(const [key,title,tag]of categories){
  const matches=captureRoot.reused?groups.filter(row=>row.parent_id===captureRoot.reused&&row.title===title):[];
  route('capture-'+key,'candidate-15-capture',matches,matches.filter(row=>Array.isArray(row.tags)&&(tag===null||has(row,tag))&&!tagged(row)),
   {capture:true,blocked:!captureRoot.reused&&captureRoot.outcome!=='would-create',creating:captureRoot.outcome==='would-create'});
 }
 const legacyRoots=roots.filter(row=>row.title==='Captured'&&has(row,'inbox'));
 routes.push({purpose:'legacy-comparison',route:'legacy-roadmap-save-comparison',assessmentScope:'folder-predicates-only',independentServerGuardsRequired:true,exactIdArgumentSupported:false,
  outcome:legacyRoots.length?'legacy-order-dependent':'would-create',match_ids:sorted(legacyRoots.map(row=>row.id)),
  shopping_matches:legacyRoots.map(root=>({root_id:root.id,match_ids:sorted(groups.filter(row=>row.parent_id===root.id&&row.title==='Shopping').map(row=>row.id))})).sort((a,b)=>a.root_id.localeCompare(b.root_id)),
  taskIdentityResolution:'exact-task-or-title-inference',selected_id:null,matchesSelected:null});
 add('LEGACY_COMPARISON_UNAVAILABLE','legacy-comparison');
 return {routes,routing};
}
function decisionReview(manifest,reviewed,current,now,maxAge,add){
 const result=[],decisions=new Map(),purposes=new Set(),reviewIds=new Set(),selectedIds=new Set();
 if(!Array.isArray(manifest.decisions)||manifest.decisions.length!==FOLDER_PURPOSES.length){add('REVIEW_PENDING');return {result,decisions,complete:false}}
 let complete=true;
 for(const decision of manifest.decisions){
  try{
   need(exact(decision,FOLDER_SELECTION_SCHEMA.decision)&&FOLDER_PURPOSES.includes(decision.purpose)&&!purposes.has(decision.purpose)&&
    ['select-exact','keep-unavailable'].includes(decision.mode)&&['pending','reviewed-for-planning'].includes(decision.review_state),'REVIEW_INVALID');
   purposes.add(decision.purpose);
   if(decision.review_state==='pending'){add('REVIEW_PENDING');complete=false;continue}
   need(uuid(decision.review_id)&&!reviewIds.has(decision.review_id)&&nonempty(decision.review_ref)&&bytes(decision.review_ref)<=1024,'REVIEW_INVALID');
   reviewIds.add(decision.review_id);const at=fresh(decision.reviewed_at,now,maxAge);
   if(reviewed)need(at>=reviewed.captured,'REVIEW_INVALID');
   if(current)need(at<=current.captured,'REVIEW_INVALID');
   if(decision.mode==='keep-unavailable'){
    need(decision.folder_id===null&&decision.expected_row_digest===null,'REVIEW_INVALID');
    decisions.set(decision.purpose,decision);
    result.push({...decision,descendant_ids:[],protected_descendant_ids:[]});continue;
   }
   need(decision.purpose!=='legacy-comparison','LEGACY_COMPARISON_SELECTION_UNSUPPORTED');
   need(uuid(decision.folder_id)&&digest(decision.expected_row_digest),'REVIEW_INVALID');
   need(!selectedIds.has(decision.folder_id),'DESTINATION_OVERLAP');selectedIds.add(decision.folder_id);
   need(reviewed&&current,'REVIEW_PENDING');
   const selected=current.tasks.get(decision.folder_id),old=reviewed.tasks.get(decision.folder_id);
   need(selected?.kind==='group'&&old?.kind==='group'&&selected.updated_at!==null&&
    selected.envelope.row_digest===decision.expected_row_digest&&old.envelope.row_digest===decision.expected_row_digest&&
    Array.isArray(selected.tags)&&selected.tags.every(tag=>typeof tag==='string'),'DESTINATION_UNAVAILABLE');
   let ancestor=selected;
   while(ancestor){need(!current.protectedRows.has(ancestor.id)&&!tagged(ancestor),'DESTINATION_PROTECTED');ancestor=ancestor.parent_id===null?null:current.tasks.get(ancestor.parent_id)}
   if(decision.purpose.startsWith('mirror-'))need(selected.parent_id===null&&manifest.original_root_ids.includes(selected.id),'DESTINATION_RELATION_INVALID');
   else if(decision.purpose==='capture-root')need(selected.parent_id===null,'DESTINATION_RELATION_INVALID');
   const children=descendants(current,selected.id);
   decisions.set(decision.purpose,decision);
   result.push({...decision,descendant_ids:children,protected_descendant_ids:children.filter(id=>current.protectedRows.has(id))});
  }catch(error){add(error?.folderCode??'REVIEW_INVALID');complete=false}
 }
 for(const decision of decisions.values())if(decision.mode==='select-exact'&&decision.purpose.startsWith('capture-')&&decision.purpose!=='capture-root'){
  const root=decisions.get('capture-root');
  if(root?.mode!=='select-exact'||current?.tasks.get(decision.folder_id)?.parent_id!==root.folder_id){add('DESTINATION_RELATION_INVALID');complete=false}
 }
 if(decisions.size!==FOLDER_PURPOSES.length||result.length!==FOLDER_PURPOSES.length)complete=false;
 return {result:result.sort((a,b)=>FOLDER_PURPOSES.indexOf(a.purpose)-FOLDER_PURPOSES.indexOf(b.purpose)),decisions,complete};
}

/** Unknown evidence stays null. This draft contains no sample or actual IDs. */
export function createPendingFolderSelection(){
 return {manifest:{protocol:FOLDER_PLAN_PROTOCOL,environment:'private-draft',owner_id:null,
  pins:{...FOLDER_SOURCE_PINS,catalog_digest:null,dependency_digest:null},reviewed_revision:null,reviewed_witness_digest:null,
  reviewed_evidence:null,original_root_ids:null,decisions:[]},currentEvidence:null};
}

/**
 * ready is offline reviewed-handoff completeness only. routingBlockers remain
 * independent even when ready is true. Every authority flag is always false.
 * Exact identities/full evidence belong only in private input and result files.
 */
export function assessFolderSelection(manifestInput,currentInput,options={}){
 const blockers=[],add=code=>{if(!blockers.some(b=>b.code===code))blockers.push({code,message:messages[code]??messages.INPUT_INVALID})};
 let manifest,current=null,reviewed=null,review={result:[],decisions:new Map(),complete:false},evidenceReady=false;
 const output=()=>{const routing=current?routeFacts(current,review.decisions):null;return freeze({protocol:FOLDER_RESULT_PROTOCOL,ready:evidenceReady&&review.complete&&blockers.length===0,evidenceReady,reviewComplete:review.complete,
  evidenceProvenance:'externally-unverified',databaseCaptureVerified:false,sourceCodeOnly:true,
  counts:{expectedOriginalRoots:4,tasks:current?.tasks.size??null,groups:current?[...current.tasks.values()].filter(row=>row.kind==='group').length:null,
   originalRoots:current?.evidence.inventory.original_root_ids.length??null,protectedTasks:current?.protectedRows.size??null,
   dependencies:current?.dependencies.length??null,reviewedDecisions:review.result.length,selectedDestinations:review.result.filter(d=>d.mode==='select-exact').length},
  originalRoots:current?sorted(current.evidence.inventory.original_root_ids).map(id=>({id,row_digest:current.tasks.get(id).envelope.row_digest,
   descendant_ids:descendants(current,id)})):[],
  decisions:review.result,routeAssessments:routing?.routes??[],
  blockers,routingBlockers:routing?.routing??[
   {code:'AUTOMATIC_ROUTES_UNAVAILABLE',purpose:null,message:routingMessages.AUTOMATIC_ROUTES_UNAVAILABLE},
   {code:'PRESERVED_HISTORY_NOT_RECONCILIATION',purpose:null,message:routingMessages.PRESERVED_HISTORY_NOT_RECONCILIATION}],
  nativeExplicitParentCreation:{route:'candidate-15-task',oneTaskOnly:true,exactParentSupported:true,approvalGranted:false},
  checkedComparisonImport:{route:'candidate-11-import',existingExactTaskAndComparison:true,choosesFolders:false,approvalGranted:false},
  ...FOLDER_AUTHORITY})};
 try{
  const input=cloneBounded({manifest:manifestInput,currentEvidence:currentInput,options});manifest=input.manifest;
  need(exact(input.options,Object.keys(input.options))&&Object.keys(input.options).every(key=>['now','maxAgeMs'].includes(key)),'INPUT_INVALID');
  const now=Object.hasOwn(input.options,'now')?input.options.now:Date.now(),maxAge=Object.hasOwn(input.options,'maxAgeMs')?input.options.maxAgeMs:FOLDER_MAX_AGE_MS;
  need(Number.isSafeInteger(now)&&now>=0&&Number.isSafeInteger(maxAge)&&maxAge>0&&maxAge<=FOLDER_MAX_AGE_MS,'EVIDENCE_CLOCK_INVALID');
  need(exact(manifest,FOLDER_SELECTION_SCHEMA.manifest)&&manifest.protocol===FOLDER_PLAN_PROTOCOL&&
   ['synthetic-disposable','private-draft'].includes(manifest.environment),'INPUT_INVALID');
  if(!uuid(manifest.owner_id))add('OWNER_REQUIRED');
  try{pinsOf(manifest.pins)}catch(error){add(error?.folderCode??'INPUT_INVALID')}
  if(!ids(manifest.original_root_ids)||manifest.original_root_ids.length!==4)add('ORIGINAL_ROOTS_INVALID');
  if(manifest.reviewed_evidence===null)add('REVIEW_EVIDENCE_MISSING');
  if(input.currentEvidence===null)add('CURRENT_EVIDENCE_MISSING');
  const cache=new Map(),canParse=uuid(manifest.owner_id)&&ids(manifest.original_root_ids)&&manifest.original_root_ids.length===4&&
   exact(manifest.pins,FOLDER_SELECTION_SCHEMA.pins)&&digest(manifest.pins.catalog_digest)&&digest(manifest.pins.dependency_digest);
  if(manifest.reviewed_evidence!==null){
   if(canParse)try{reviewed=evidenceOf(manifest.reviewed_evidence,manifest,now,maxAge,cache)}catch(error){add(error?.folderCode??'INPUT_INVALID')}
   else add('EVIDENCE_INCOMPLETE');
  }
  if(input.currentEvidence!==null){
   if(canParse)try{current=evidenceOf(input.currentEvidence,manifest,now,maxAge,cache)}catch(error){add(error?.folderCode??'INPUT_INVALID')}
   else add('EVIDENCE_INCOMPLETE');
  }
  if(reviewed&&current){
   if(!digest(manifest.reviewed_revision)||!digest(manifest.reviewed_witness_digest)||
    manifest.reviewed_revision!==reviewed.evidence.projection.revision||manifest.reviewed_witness_digest!==reviewed.evidence.witness_digest||
    current.captured<reviewed.captured||canonical(reviewed.bound)!==canonical(current.bound))add('EVIDENCE_DRIFT');
   else evidenceReady=true;
  }
  review=decisionReview(manifest,reviewed,current,now,maxAge,add);
 }catch(error){add(error?.folderCode??'INPUT_INVALID')}
 return output();
}
