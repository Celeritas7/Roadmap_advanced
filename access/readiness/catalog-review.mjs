import {createHash} from 'node:crypto';
import ts from 'typescript';
import {CATALOG_AUTHORITY,NATIVE_SOURCE_PINS,NATIVE_ROUTE_CONTRACTS,NATIVE_GAPS} from './native-gaps.mjs';

export const CATALOG_PROTOCOL='rm.a5b.catalog.v1';
export const CATALOG_MARKER='RM_A5B_CATALOG:';
export const CATALOG_LIMITS=Object.freeze({schemas:16,roles:256,memberships:2048,default_acls:1024,
 relations:512,columns:4096,routines:1024,policies:2048,triggers:8192,constraints:8192,indexes:4096,
 rules:2048,dependencies:20000,table_privileges:4096,column_privileges:20000,routine_privileges:4096,
 schema_privileges:64,sequence_privileges:2048});
const envelopeKeys=['schemaVersion','protocol','capturedAt','serverVersion','readOnly','isolation','complete',
 'counts','limits','catalogText','catalogDigest','authority'];
const fields={
 schemas:'name owner acl',
 roles:'oid name superuser inherit create_role create_database login replication bypass_rls config_count config_sha256 connection_limit',
 memberships:'role member grantor admin_option inherit_option set_option',
 default_acls:'owner schema kind acl',
 relations:'oid schema name kind owner rls force_rls acl options persistence replica_identity partition primary_scope view_sha256 partition_sha256',
 columns:'schema relation number name type not_null identity generated dropped acl collation_oid default_sha256',
 routines:'oid schema name kind types arguments argument_modes result default_count defaults_sha256 owner language security_definer volatility parallel strict leakproof returns_set config config_sha256 acl support_oid body_sha256 definition_sha256 aggregate_sha256',
 policies:'schema relation name command permissive roles using_sha256 check_sha256',
 triggers:'schema relation name enabled internal type deferrable initially_deferred function_schema function_name function_types definition_sha256 function_body_sha256',
 constraints:'schema relation name type target_schema target_relation columns target_columns update_action delete_action match_type validated deferrable initially_deferred definition_sha256',
 indexes:'schema relation name unique primary valid ready live replica_identity definition_sha256',
 rules:'schema relation name enabled event_type instead definition_sha256',
 dependencies:'class object_oid subobject referenced_class referenced_oid referenced_subobject type dependent_relation_oid dependent_schema dependent_relation',
 table_privileges:'role schema relation select_allowed insert_allowed update_allowed delete_allowed truncate_allowed references_allowed trigger_allowed maintain_allowed grant_option inherits_owner',
 column_privileges:'role schema relation column select_allowed insert_allowed update_allowed references_allowed grant_option',
 routine_privileges:'role schema name types execute_allowed grant_option inherits_owner',
 schema_privileges:'role schema usage_allowed create_allowed grant_option',
 sequence_privileges:'role schema sequence usage_allowed select_allowed update_allowed grant_option',
};
const boolFields=new Set(('superuser inherit create_role create_database login replication bypass_rls admin_option inherit_option set_option '+
 'rls force_rls partition primary_scope not_null dropped security_definer strict leakproof returns_set permissive internal deferrable '+
 'initially_deferred validated unique primary valid ready live instead select_allowed insert_allowed update_allowed delete_allowed '+
 'truncate_allowed references_allowed trigger_allowed maintain_allowed grant_option inherits_owner execute_allowed usage_allowed create_allowed').split(' '));
const numericFields=new Set('oid connection_limit config_count number collation_oid default_count support_oid object_oid subobject referenced_oid referenced_subobject dependent_relation_oid'.split(' '));
const arrayFields=new Set('config options arguments argument_modes roles columns target_columns'.split(' '));
const nullableFields=new Set('acl config config_sha256 options view_sha256 partition_sha256 default_sha256 arguments argument_modes result defaults_sha256 definition_sha256 aggregate_sha256 using_sha256 check_sha256 target_schema target_relation columns target_columns dependent_relation_oid dependent_schema dependent_relation'.split(' '));
const hex=/^[0-9a-f]{64}$/;
const sha=value=>createHash('sha256').update(value,'utf8').digest('hex');
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
 (Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null)&&
 Object.values(Object.getOwnPropertyDescriptors(value)).every(d=>'value'in d);
const exact=(value,keys)=>plain(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const safeText=value=>typeof value==='string'&&Buffer.byteLength(value,'utf8')<=16384;
const ownerPolicySha=sha('(user_id = auth.uid())');
const browser=['anon','authenticated','service_role'];
const browserWriters=['anon','authenticated'];
const knownRoadmapRelations=new Set(['roadmap_tasks','roadmap_study_sessions','roadmap_comparison_items','roadmap_comparisons',
 'roadmap_contexts_map','roadmap_daily_logs','roadmap_projects','roadmap_role_locations','roadmap_roles',
 'roadmap_suggestion_answers','roadmap_suggestions','roadmap_task_resources','roadmap_user_settings']);
const knownTaskHistory=new Set(['roadmap_daily_receipts','roadmap_comparison_receipts','roadmap_import_receipts',
 'roadmap_reset_receipts','roadmap_task_edit_receipts','roadmap_log_receipts','roadmap_creation_receipts',
 'roadmap_creation_ids','roadmap_structure_receipts','roadmap_shared_receipts',
 'roadmap_mirror_pairs','roadmap_mirror_receipts','roadmap_done_requests','roadmap_done_aliases','roadmap_done_receipts',
 'rm_recovery_hold_decisions']);

// The already locked TypeScript parser checks object-key identity after strict
// JSON grammar validation. Bound bytes, nesting and tokens BEFORE either parser.
// No executable TypeScript is evaluated and no decoded private value is logged.
function strictJson(text,maximum=6291456){
 if(typeof text!=='string'||Buffer.byteLength(text,'utf8')>maximum)throw Error('invalid');
 let depth=0,nodes=0,string=false,escaped=false,primitive=false;
 for(const ch of text){
  if(string){if(escaped)escaped=false;else if(ch==='\\')escaped=true;else if(ch==='"')string=false;continue;}
  if(ch==='"'){string=true;primitive=false;nodes++;}
  else if(ch==='{'||ch==='['){primitive=false;nodes++;if(++depth>16)throw Error('invalid');}
  else if(ch==='}'||ch===']'){depth--;primitive=false;}
  else if(/[\s,:]/u.test(ch))primitive=false;
  else if(!primitive){primitive=true;nodes++;}
  if(nodes>600000||depth<0)throw Error('invalid');
 }
 if(depth!==0||string)throw Error('invalid');
 const result=JSON.parse(text),source=ts.parseJsonText('catalog-input.json',text);
 if(source.parseDiagnostics.length||source.statements.length!==1||!ts.isExpressionStatement(source.statements[0]))throw Error('invalid');
 function visit(node){
  if(ts.isObjectLiteralExpression(node)){
   const seen=new Set();
   for(const property of node.properties){
    if(!ts.isPropertyAssignment(property)||!ts.isStringLiteral(property.name)||seen.has(property.name.text))throw Error('invalid');
    seen.add(property.name.text);visit(property.initializer);
   }
  }else if(ts.isArrayLiteralExpression(node))for(const item of node.elements)visit(item);
 }
 visit(source.statements[0].expression);return result;
}

function exactTimestamp(value){
 if(typeof value!=='string')return false;
 const match=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(?:Z|\+00:00)$/.exec(value);
 if(!match)return false;
 const [y,m,d,h,min,s]=match.slice(1,7).map(Number);
 if(y<1970)return false;
 const date=new Date(Date.UTC(y,m-1,d,h,min,s));
 return Number.isFinite(+date)&&date.getUTCFullYear()===y&&date.getUTCMonth()===m-1&&date.getUTCDate()===d&&
  date.getUTCHours()===h&&date.getUTCMinutes()===min&&date.getUTCSeconds()===s;
}

function validateRow(key,row){
 if(!exact(row,fields[key].split(' ')))return false;
 for(const [field,value] of Object.entries(row)){
  if(value===null){if(!nullableFields.has(field))return false;continue;}
  if(field.endsWith('_sha256')){if(!hex.test(value))return false;continue;}
  if(key==='triggers'&&field==='type'){if(!Number.isSafeInteger(value)||value<0)return false;continue;}
  if(key==='indexes'&&field==='replica_identity'){if(typeof value!=='boolean')return false;continue;}
  if(boolFields.has(field)){if(typeof value!=='boolean')return false;continue;}
  if(numericFields.has(field)){if(!Number.isSafeInteger(value)||value< -1)return false;continue;}
  if(arrayFields.has(field)){
   if(!Array.isArray(value)||value.length>1024||value.some(v=>!safeText(v)&&!Number.isSafeInteger(v)))return false;
   continue;
  }
  if(!safeText(value))return false;
 }
 return true;
}

// Counts and a digest alone do not show that every role/object privilege cell
// was captured. Bind the complete matrices to the actual captured identities;
// replacing or removing a cell must fail even with recomputed counts/digest.
function validateCompleteCatalog(data){
 const key=(row,names)=>JSON.stringify(names.map(name=>row[name]));
 const unique=(rows,names)=>new Set(rows.map(row=>key(row,names))).size===rows.length;
 const identities={schemas:['name'],roles:['name'],memberships:['role','member','grantor'],default_acls:['owner','schema','kind'],
  relations:['schema','name'],columns:['schema','relation','number'],routines:['schema','name','types'],
  policies:['schema','relation','name'],triggers:['schema','relation','name'],constraints:['schema','relation','name'],
  indexes:['schema','relation','name'],rules:['schema','relation','name']};
 for(const [collection,names] of Object.entries(identities))if(!unique(data[collection],names))throw Error('invalid');
 for(const collection of ['roles','relations','routines'])if(!unique(data[collection],['oid']))throw Error('invalid');
 if(!unique(data.columns,['schema','relation','name']))throw Error('invalid');
 const relations=new Map(data.relations.map(row=>[key(row,['schema','name']),row]));
 for(const column of data.columns)if(!relations.has(JSON.stringify([column.schema,column.relation])))throw Error('invalid');
 for(const dependency of data.dependencies){
  const associated=[dependency.dependent_relation_oid,dependency.dependent_schema,dependency.dependent_relation];
  if(associated.some(value=>value===null)&&!associated.every(value=>value===null))throw Error('invalid');
 }
 const roles=data.roles.filter(row=>browser.includes(row.name)).map(row=>row.name);
 const matrix=(collection,objects,names,select)=>{
  const expected=new Set(roles.flatMap(role=>objects.map(object=>JSON.stringify([role,...select(object)]))));
  const observed=data[collection].map(row=>key(row,['role',...names]));
  if(observed.length!==expected.size||new Set(observed).size!==observed.length||observed.some(value=>!expected.has(value)))throw Error('invalid');
 };
 matrix('table_privileges',data.relations.filter(row=>row.kind!=='S'),['schema','relation'],row=>[row.schema,row.name]);
 matrix('column_privileges',data.columns.filter(row=>!row.dropped&&relations.get(JSON.stringify([row.schema,row.relation])).kind!=='S'),
  ['schema','relation','column'],row=>[row.schema,row.relation,row.name]);
 matrix('routine_privileges',data.routines,['schema','name','types'],row=>[row.schema,row.name,row.types]);
 matrix('schema_privileges',data.schemas,['schema'],row=>[row.name]);
 matrix('sequence_privileges',data.relations.filter(row=>row.kind==='S'),['schema','sequence'],row=>[row.schema,row.name]);
}

function decode(report){
 if(!exact(report,envelopeKeys)||report.schemaVersion!==1||report.protocol!==CATALOG_PROTOCOL||
  !exactTimestamp(report.capturedAt)||!Number.isSafeInteger(report.serverVersion)||typeof report.readOnly!=='boolean'||
  !safeText(report.isolation)||typeof report.complete!=='boolean'||
  !exact(report.authority,Object.keys(CATALOG_AUTHORITY))||Object.values(report.authority).some(v=>v!==false)||
  !exact(report.counts,Object.keys(CATALOG_LIMITS))||!exact(report.limits,Object.keys(CATALOG_LIMITS)))throw Error('invalid');
 for(const [key,limit] of Object.entries(CATALOG_LIMITS)){
  if(report.limits[key]!==limit||!Number.isInteger(report.counts[key])||report.counts[key]<0||report.counts[key]>limit+1)throw Error('invalid');
 }
 if(report.catalogText===null&&report.catalogDigest===null&&report.complete===false)return null;
 if(typeof report.catalogText!=='string'||Buffer.byteLength(report.catalogText,'utf8')>6291456||
  !hex.test(report.catalogDigest)||sha(report.catalogText)!==report.catalogDigest)throw Error('invalid');
 const data=strictJson(report.catalogText);
 if(!exact(data,Object.keys(CATALOG_LIMITS)))throw Error('invalid');
 for(const [key,limit] of Object.entries(CATALOG_LIMITS)){
  const rows=data[key],count=report.counts[key];
  if(count>limit){if(report.complete||rows!==null)throw Error('invalid');continue;}
  if(!Array.isArray(rows)||rows.length!==count||rows.some(row=>!validateRow(key,row)))throw Error('invalid');
  const serialized=rows.map(row=>JSON.stringify(row));
  // pg_depend legitimately contains repeated dependency edges. Keep that exact
  // multiset and count; do not collapse it into a fabricated distinct catalog.
  if(key!=='dependencies'&&new Set(serialized).size!==serialized.length)throw Error('invalid');
 }
 if(report.complete)validateCompleteCatalog(data);
 return data;
}

// Narrow psql/PGlite framing only. No global stripping of command tags and no
// raw input is included in a failure message. Duplicate/missing markers fail.
export function parseCatalogOutput(output){
 try{
  if(typeof output!=='string'||Buffer.byteLength(output,'utf8')>8*1024*1024)throw Error('invalid');
  const lines=output.split(/\r?\n/).filter(line=>line!==''),marked=lines.filter(line=>line.startsWith(CATALOG_MARKER));
  if(marked.length!==1||output.split(CATALOG_MARKER).length!==2)throw Error('invalid');
  if(lines.length!==1&&!same(lines.map(line=>line.startsWith(CATALOG_MARKER)?CATALOG_MARKER:line),
   ['BEGIN','SET','SET','SET','SET',CATALOG_MARKER,'ROLLBACK']))throw Error('invalid');
  const report=strictJson(marked[0].slice(CATALOG_MARKER.length),8*1024*1024);decode(report);return report;
 }catch{throw Object.assign(Error('Catalog evidence could not be parsed; retain the original private input for review.'),{code:'A5B_CATALOG_OUTPUT_INVALID'});}
}

const baseResult=()=>({schemaVersion:1,protocol:'rm.a5b.catalog-review.v1',sourcePins:NATIVE_SOURCE_PINS,
 validReport:false,metadataComplete:false,fresh:false,reportDigest:null,observedNativeContracts:[],
 legacyWriterExposure:[],overloads:[],unreviewedDependencies:[],missingProtectionPrerequisites:[],
 missingNativeContracts:NATIVE_GAPS.map(g=>g.id),blockers:[],authority:CATALOG_AUTHORITY,...CATALOG_AUTHORITY});

// Imported metadata can be internally consistent and still be fabricated, from
// another environment, or obsolete. No caller-provided provenance or source pin
// is accepted here as installed evidence. There is intentionally no GO result.
export function assessCatalogReview(report,{now=Date.now(),maxAgeMs=300000}={}){
 const result=baseResult();
 if(report===null||report===undefined){result.blockers=['MISSING_CATALOG_EVIDENCE','INSTALLED_WRITER_CLOSURE_NOT_VERIFIED'];return result;}
 let data;
 try{data=decode(report);}catch{result.blockers=['INVALID_CATALOG_EVIDENCE','INSTALLED_WRITER_CLOSURE_NOT_VERIFIED'];return result;}
 result.validReport=true;result.metadataComplete=report.complete&&data!==null;
 result.reportDigest=report.catalogDigest;
 const blocks=new Set(['CATALOG_OBSERVATION_REQUIRES_INDEPENDENT_PROVENANCE','INSTALLED_WRITER_CLOSURE_NOT_VERIFIED',
  'SOURCE_AND_CALLER_CLOSURE_REVIEW_REQUIRED','NATIVE_CONTRACTS_UNRESOLVED','CURRENT_D2E_D3_EVIDENCE_REQUIRED']);
 const at=Date.parse(report.capturedAt),age=now-at;
 result.fresh=Number.isFinite(now)&&Number.isFinite(at)&&Number.isFinite(maxAgeMs)&&maxAgeMs>0&&maxAgeMs<=300000&&age>=0&&age<=maxAgeMs;
 if(!result.fresh)blocks.add('CATALOG_FRESHNESS_REVIEW_REQUIRED');
 if(Math.floor(report.serverVersion/10000)!==17)blocks.add('CATALOG_ENGINE_REVIEW_REQUIRED');
 if(!report.readOnly||report.isolation!=='repeatable read')blocks.add('CATALOG_READ_ONLY_SNAPSHOT_REQUIRED');
 if(!result.metadataComplete){blocks.add('CATALOG_CAPTURE_INCOMPLETE');result.blockers=[...blocks].sort();return result;}
 const roleNames=new Set(data.roles.map(r=>r.name));
 if(browser.some(name=>!roleNames.has(name)))blocks.add('CATALOG_BROWSER_ROLE_MISSING');
 if(data.roles.some(r=>browserWriters.includes(r.name)&&(r.superuser||r.bypass_rls||r.create_role)))blocks.add('BROWSER_ROLE_AUTHORITY_DRIFT');
 if(data.roles.some(r=>r.name==='service_role'))blocks.add('PRIVILEGED_CUSTODY_REVIEW_REQUIRED');
 if(data.schema_privileges.some(p=>['anon','authenticated'].includes(p.role)&&(p.create_allowed||p.grant_option)))blocks.add('BROWSER_SCHEMA_DDL_EXPOSED');

 for(const expected of NATIVE_ROUTE_CONTRACTS){
  const matches=data.routines.filter(r=>r.schema==='public'&&r.name===expected.name);
  const entry=matches.find(r=>r.types===expected.types);
  const signatureCompatible=!!entry&&entry.kind==='f'&&same(entry.arguments,expected.arguments)&&entry.argument_modes===null&&
   entry.result===expected.result&&entry.default_count===expected.defaultCount;
  const metadataCompatible=signatureCompatible&&entry.owner===expected.owner&&entry.language==='plpgsql'&&
   entry.security_definer===true&&entry.volatility==='v'&&entry.parallel==='u'&&!entry.strict&&!entry.leakproof&&!entry.returns_set&&
   entry.support_oid===0&&same(entry.config,expected.config)&&entry.defaults_sha256===(expected.defaultCount?sha("'roadmap'::text"):null);
  const originalDefinitionMatches=metadataCompatible&&entry.body_sha256===expected.bodySha256&&entry.definition_sha256===expected.definitionSha256;
  const permissions=data.routine_privileges.filter(p=>p.schema==='public'&&p.name===expected.name&&p.types===expected.types);
  const browserAuthorityCompatible=permissions.length===3&&browser.every(role=>permissions.some(p=>p.role===role&&
   p.execute_allowed===(role==='authenticated')&&!p.grant_option&&!p.inherits_owner));
  result.observedNativeContracts.push({id:expected.name,present:!!entry,overloadCount:matches.length,
   signatureCompatible,metadataCompatible,originalDefinitionMatches,browserAuthorityCompatible});
  if(!entry)blocks.add('NATIVE_ROUTE_MISSING');
  if(matches.length>1){result.overloads.push({id:expected.name,count:matches.length});blocks.add('NATIVE_ROUTE_OVERLOAD_REVIEW_REQUIRED');}
  if(entry&&!originalDefinitionMatches)blocks.add('NATIVE_ROUTE_DEFINITION_REVIEW_REQUIRED');
  if(entry&&!browserAuthorityCompatible)blocks.add('NATIVE_ROUTE_AUTHORITY_DRIFT');
 }
 for(const relation of data.relations.filter(r=>r.schema==='public'&&knownRoadmapRelations.has(r.name))){
  const policies=data.policies.filter(p=>p.schema===relation.schema&&p.relation===relation.name);
  if(!relation.rls||policies.length!==1||!policies.every(p=>p.command==='*'&&p.permissive&&same(p.roles,['authenticated'])&&
   p.using_sha256===ownerPolicySha&&p.check_sha256===ownerPolicySha))blocks.add('NATIVE_OWNER_POLICY_REVIEW_REQUIRED');
 }
 if([...knownRoadmapRelations].some(name=>!data.relations.some(r=>r.schema==='public'&&r.name===name)))blocks.add('NATIVE_RELATION_MISSING');
 for(const entry of data.table_privileges){
  if(!['anon','authenticated'].includes(entry.role))continue;
  const writes=['insert','update','delete','truncate','references','trigger','maintain'].filter(k=>entry[k+'_allowed']);
  if(writes.length)result.legacyWriterExposure.push({kind:'table',role:entry.role,schema:entry.schema,relation:entry.relation,privileges:writes});
  if(entry.grant_option||entry.inherits_owner)blocks.add('BROWSER_EFFECTIVE_PRIVILEGE_REVIEW_REQUIRED');
  if(entry.schema==='ga_private'&&(entry.select_allowed||writes.length))blocks.add('PRIVATE_BROWSER_EXPOSURE');
 }
 // Column-only grants can survive revocation of a table grant. Include them
 // independently; table-level inheritance is represented by has_column_privilege.
 for(const entry of data.column_privileges){
  if(!['anon','authenticated'].includes(entry.role))continue;
  const writes=['insert','update','references'].filter(k=>entry[k+'_allowed']);
  const table=data.table_privileges.find(p=>p.role===entry.role&&p.schema===entry.schema&&p.relation===entry.relation);
  const extra=writes.filter(k=>!table?.[k+'_allowed']);
  if(extra.length)result.legacyWriterExposure.push({kind:'column',role:entry.role,schema:entry.schema,relation:entry.relation,column:entry.column,privileges:extra});
  if(entry.grant_option)blocks.add('BROWSER_EFFECTIVE_PRIVILEGE_REVIEW_REQUIRED');
  if(entry.schema==='ga_private'&&(entry.select_allowed||writes.length))blocks.add('PRIVATE_BROWSER_EXPOSURE');
 }
 if(result.legacyWriterExposure.length)blocks.add('LEGACY_DIRECT_WRITERS_EXPOSED');
 if(data.triggers.some(t=>!t.internal&&t.enabled!=='O'&&t.enabled!=='A'))blocks.add('DISABLED_OR_REPLICA_ONLY_TRIGGER_REVIEW_REQUIRED');
 for(const c of data.constraints){
  if(c.type!=='f'||c.target_schema!=='public'||!knownRoadmapRelations.has(c.target_relation))continue;
  if((c.schema==='public'&&knownRoadmapRelations.has(c.relation))||(c.schema==='ga_private'&&knownTaskHistory.has(c.relation)))continue;
  result.unreviewedDependencies.push({schema:c.schema,relation:c.relation,target:c.target_relation});
 }
 const relationIds=new Set(data.relations.map(row=>row.oid)),routineIds=new Set(data.routines.map(row=>row.oid)),unresolved=new Set();
 const associatedClasses=new Set(['pg_catalog.pg_class','pg_catalog.pg_attrdef','pg_catalog.pg_constraint',
  'pg_catalog.pg_trigger','pg_catalog.pg_rewrite','pg_catalog.pg_policy']);
 for(const d of data.dependencies){
  const inbound=(d.referenced_class==='pg_catalog.pg_class'&&relationIds.has(d.referenced_oid))||
   (d.referenced_class==='pg_catalog.pg_proc'&&routineIds.has(d.referenced_oid));
  if(!inbound)continue;
  const outside=d.dependent_relation_oid!==null&&!relationIds.has(d.dependent_relation_oid);
  const routineOutside=d.class==='pg_catalog.pg_proc'&&!routineIds.has(d.object_oid);
  const unresolvedObject=associatedClasses.has(d.class)?d.dependent_relation_oid===null:
   !['pg_catalog.pg_proc','pg_catalog.pg_type'].includes(d.class);
  if(!outside&&!routineOutside&&!unresolvedObject)continue;
  const identity=JSON.stringify([d.class,d.object_oid]);if(unresolved.has(identity))continue;unresolved.add(identity);
  result.unreviewedDependencies.push({kind:'catalog-dependent-object',class:d.class,objectOid:d.object_oid,
   schema:d.dependent_schema,relation:d.dependent_relation,referencedClass:d.referenced_class,referencedOid:d.referenced_oid});
 }
 if(unresolved.size)blocks.add('UNRESOLVED_CATALOG_DEPENDENT_OBJECT');
 if(result.unreviewedDependencies.length)blocks.add('UNREVIEWED_NATIVE_DEPENDENCY');
 const required=[['public','ga_roadmap_recovery_hold_projection'],['ga_private','rm_hold_c2_catalog'],
  ['ga_private','rm_hold_c3b3_preflight'],['ga_private','rm_hold_c3b3_catalog']];
 result.missingProtectionPrerequisites=required.filter(([schema,name])=>!data.routines.some(r=>r.schema===schema&&r.name===name))
  .map(([schema,name])=>schema+'.'+name);
 if(result.missingProtectionPrerequisites.length)blocks.add('PROTECTION_CATALOG_INCOMPLETE');
 // Presence, definitions and inherited metadata still cannot prove dynamic
 // definer writers, actual deployed callers or a coordinated current cutover.
 blocks.add('PROTECTION_SUCCESSOR_AND_INSTALLATION_REVIEW_REQUIRED');
 result.blockers=[...blocks].sort();return result;
}
