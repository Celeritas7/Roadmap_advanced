// Offline metadata review only. No database client, credentials, network,
 // installer, deployer, migration or authority-bearing output.
import assert from 'node:assert/strict';
import {readFile,lstat,open} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {parseCatalogOutput,assessCatalogReview,CATALOG_MARKER} from '../readiness/catalog-review.mjs';
import {legacyDispatchSql} from '../minimum-callers/legacy-dispatch-fixture.mjs';
import {nativeSafetySql} from '../minimum-native-safety/session-source.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url));
export const MARKER='RM_A5C_INSTALL_CATALOG:';
export const limits=Object.freeze({roles:256,schemas:16,relations:32,columns:2048,routines:256,
 foreign_edges:2048,inheritance:1024,table_roles:4096,routine_roles:16384,schema_roles:1024,sequence_roles:1024});
const sha=s=>createHash('sha256').update(s).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const hex=/^[a-f0-9]{64}$/;
const fields={
 roles:'name superuser create_role login bypass_rls inherit',
 schemas:'name owner acl',
 relations:'schema_name relation_name kind owner rls force_rls is_partition persistence replica_identity acl options',
 columns:'schema_name relation_name number name type not_null identity generated dropped acl default_sha256',
 routines:'schema_name routine_name types owner language kind definer volatility parallel strict leakproof returns_set cost rows support_oid default_count acl arguments_sha256 result_sha256 config_sha256 body_sha256 definition_sha256',
 foreign_edges:'schema_name relation_name name target_schema target_relation validated update_action delete_action definition_sha256',
 inheritance:'schema_name relation_name parent_schema parent_relation position',
 table_roles:'role schema_name relation_name select_allowed insert_allowed update_allowed delete_allowed truncate_allowed trigger_allowed maintain_allowed references_allowed any_select any_insert any_update any_references grant_option column_grant_option inherits_owner can_set_owner',
 routine_roles:'role schema_name routine_name types execute_allowed grant_option inherits_owner can_set_owner',
 schema_roles:'role schema_name usage_allowed create_allowed grant_option can_set_owner',
 sequence_roles:'role schema_name relation_name usage_allowed select_allowed update_allowed grant_option can_set_owner'
};
const booleans=new Set('superuser create_role login bypass_rls inherit rls force_rls is_partition not_null dropped definer strict leakproof returns_set validated select_allowed insert_allowed update_allowed delete_allowed truncate_allowed trigger_allowed maintain_allowed references_allowed any_select any_insert any_update any_references grant_option column_grant_option inherits_owner can_set_owner execute_allowed usage_allowed create_allowed'.split(' '));
const numbers=new Set('number cost rows support_oid default_count position'.split(' '));
const nullable=new Set('acl options default_sha256 config_sha256 definition_sha256'.split(' '));
const exact=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const str=x=>typeof x==='string'&&Buffer.byteLength(x)<=16384;
const timestamp=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|\+00:00)$/.test(x)&&Number.isFinite(Date.parse(x));
const assertValid=x=>{if(!x)throw Error('invalid')};
const key=(r,fields)=>JSON.stringify(fields.map(f=>r[f]));
const relKey=['schema_name','relation_name'],procKey=['schema_name','routine_name','types'];
const scopeNames=['public.roadmap_tasks','public.roadmap_study_sessions','public.akatsuki_links','public.akatsuki_requests','public.akatsuki_cursors','public.akatsuki_seq','public.weekly_focus_entries','auth.users'];
const signature=r=>r.schema_name+'.'+r.routine_name+'('+r.types.replaceAll(', ', ',')+')';
const safeError=()=>Object.assign(Error('Metadata review input is invalid or incomplete. Retain the private evidence; no installation is authorized.'),{code:'RM_A5C_INSTALL_REVIEW_INPUT_INVALID'});
// Complete data matrices are mandatory. A changed count/digest cannot make a
// missing role/object cell look like an absence of effective privileges.
function decode(report){
 const keys='protocol capturedAt transactionAt serverVersion database currentUser sessionUser readOnly isolation complete counts limits catalogText catalogDigest productionQualified installationAuthorized'.split(' ');
 assertValid(exact(report,keys)&&report.protocol==='rm.a5c.install-catalog.v1'&&timestamp(report.capturedAt)&&timestamp(report.transactionAt)&&Number.isSafeInteger(report.serverVersion)&&str(report.database)&&str(report.currentUser)&&str(report.sessionUser)&&report.readOnly===true&&report.isolation==='repeatable read'&&report.productionQualified===false&&report.installationAuthorized===false&&typeof report.complete==='boolean');
 assertValid(exact(report.counts,Object.keys(limits))&&exact(report.limits,Object.keys(limits)));
 for(const [k,n] of Object.entries(limits))assertValid(report.limits[k]===n&&Number.isSafeInteger(report.counts[k])&&report.counts[k]>=0&&report.counts[k]<=n+1);
 if(report.complete===false&&report.catalogText===null&&report.catalogDigest===null)return null;
 assertValid(typeof report.catalogText==='string'&&Buffer.byteLength(report.catalogText)<=6291456&&hex.test(report.catalogDigest)&&sha(report.catalogText)===report.catalogDigest);
 const data=JSON.parse(report.catalogText);
 assertValid(exact(data,Object.keys(limits)));
 for(const [name,cap] of Object.entries(limits)){
  const rows=data[name],count=report.counts[name];
  if(count>cap){assertValid(!report.complete&&rows===null);continue}
  assertValid(Array.isArray(rows)&&rows.length===count);
  for(const r of rows){
   assertValid(exact(r,fields[name].split(' ')));
   for(const [f,v] of Object.entries(r)){
    if(v===null){assertValid(nullable.has(f));continue}
    if(booleans.has(f))assertValid(typeof v==='boolean');
    else if(numbers.has(f))assertValid(typeof v==='number'&&Number.isFinite(v));
    else if(f.endsWith('_sha256'))assertValid(typeof v==='string'&&hex.test(v));
    else if(f==='options')assertValid(Array.isArray(v)&&v.every(str));
    else assertValid(str(v));
   }
  }
 }
 if(!report.complete)return null;
 const identities={roles:['name'],schemas:['name'],relations:relKey,columns:[...relKey,'number'],routines:procKey,
  foreign_edges:[...relKey,'name'],inheritance:[...relKey,'parent_schema','parent_relation','position']};
 for(const [n,ks] of Object.entries(identities))assertValid(new Set(data[n].map(r=>key(r,ks))).size===data[n].length);
 const rels=new Set(data.relations.map(r=>key(r,relKey)));
 assertValid(data.columns.every(r=>rels.has(key(r,relKey)))&&data.relations.every(r=>scopeNames.includes(r.schema_name+'.'+r.relation_name)));
 const matrix=(name,objects,ks)=>{
  const expected=new Set(data.roles.flatMap(role=>objects.map(o=>JSON.stringify([role.name,...ks.map(k=>o[k])]))));
  const actual=data[name].map(r=>key(r,['role',...ks]));
  assertValid(actual.length===expected.size&&new Set(actual).size===actual.length&&actual.every(x=>expected.has(x)));
 };
 matrix('table_roles',data.relations.filter(r=>['r','p','v','m','f'].includes(r.kind)),relKey);
 matrix('sequence_roles',data.relations.filter(r=>r.kind==='S'),relKey);
 matrix('routine_roles',data.routines,procKey);
 matrix('schema_roles',data.schemas.map(r=>({schema_name:r.name})),['schema_name']);
 return data;
}
export function parseInstallCatalog(raw){
 try{
  assertValid(typeof raw==='string'&&Buffer.byteLength(raw)<=16*1024*1024);
  const lines=raw.trimEnd().split(/\r?\n/);
  assertValid(lines.length===2&&lines[0].startsWith(CATALOG_MARKER)&&lines[1].startsWith(MARKER));
  const broad=parseCatalogOutput(lines[0]);
  const supplement=JSON.parse(lines[1].slice(MARKER.length)),data=decode(supplement);
  assertValid(broad.serverVersion===supplement.serverVersion&&broad.readOnly===true&&broad.isolation==='repeatable read');
  assertValid(Date.parse(broad.capturedAt)>=Date.parse(supplement.transactionAt)&&Date.parse(supplement.capturedAt)>=Date.parse(broad.capturedAt)&&Date.parse(supplement.capturedAt)-Date.parse(broad.capturedAt)<=60000);
  return {broad,supplement,data};
 }catch{throw safeError()}
}
export async function verifySourceManifest(){
 const manifest=JSON.parse(await readFile(new URL('./source-manifest.json',import.meta.url),'utf8'));
 assert.equal(manifest.protocol,'rm-a5c-minimum-install-review-v1');
 assert.equal(manifest.sourceRevision,'53cd65d409f21d4075dfe865986e496c58ffc7f5');
 assert.ok(Object.values(manifest.authority).every(x=>x===false));
 const files=[];
 for(const [path,expected] of Object.entries(manifest.sourcePins)){
  assert.ok(!path.split('/').some(p=>!p||p==='.'||p==='..')&&/^(src\/|public\/|access\/|(?:index\.html|package(?:-lock)?\.json|vite\.config\.ts|tsconfig\.json|tailwind\.config\.ts|postcss\.config\.js)$)/.test(path));
  const name=join(root,path),stat=await lstat(name);assert.ok(stat.isFile()&&!stat.isSymbolicLink(),path);
  const b=await readFile(name);assert.equal(blob(b),expected,path);files.push({path,gitBlob:expected,sha256:sha(b)});
 }
 const prior=await readFile(join(root,'access/readiness/catalog-preflight.sql'),'utf8');
 assert.equal(sha(prior),manifest.priorObservation.sqlSha256,'Original reviewed SQL SHA changed');
 const sql=await readFile(new URL('./catalog-metadata.sql',import.meta.url),'utf8');
 assert.ok(sql.startsWith(prior.slice(0,prior.lastIndexOf('rollback;'))),'Prior metadata query changed');
 assert.equal(sql.split('rollback;').length,2);assert.ok(sql.endsWith('rollback;\n'));
 return {manifest,files,sqlSha256:sha(sql)};
}
export async function routineReferences(context){
 const dispatch=await legacyDispatchSql(context),sessions=await nativeSafetySql(context);
 return [...dispatch.plans.map(p=>({signature:p.signature,before:p.beforeBodyHash,after:p.afterBodyHash,owner:'postgres',language:'sql',definer:false,cost:100,rows:1000})),
 ...sessions.routines.map(p=>({...p,owner:'postgres',language:'plpgsql',definer:true,cost:100,rows:0}))];
}
const ALWAYS_HELD=['HOSTED_PROVENANCE_AND_CURRENT_FRESHNESS_REQUIRED','FULL_WRITER_CLOSURE_UNPROVEN','ACTUAL_AUTH_AND_DEPLOYED_CALLERS_UNQUALIFIED','PRIVATE_BACKUP_RESTORE_AND_BEFOREIMAGES_REQUIRED','EXACT_INSTALL_INVERSE_AND_SEPARATE_APPROVAL_REQUIRED','SUPERVISED_ACTUAL_SOURCE_CREATION_REQUIRED'];
export function summarizeInstallCatalog(capture,references){
 const {broad,supplement,data}=capture;
 const blockers=new Set(ALWAYS_HELD);
 const broadReview=assessCatalogReview(broad);
 if(!broadReview.metadataComplete||!data)blockers.add('METADATA_CAPTURE_INCOMPLETE');
 const routines=references.map(ref=>{
  const rows=data?.routines.filter(r=>signature(r)===ref.signature)??[];
  const r=rows.length===1?rows[0]:null;
  const meta=!!r&&r.owner===ref.owner&&r.language===ref.language&&r.definer===ref.definer&&r.cost===ref.cost&&r.rows===ref.rows&&r.support_oid===0;
  const state=!r?'missing':r.body_sha256===ref.before?'legacy-body':r.body_sha256===ref.after?'candidate-body':'different-body';
  if(state!=='legacy-body'||!meta)blockers.add('EXACT_LEGACY_ROUTINE_REVIEW_REQUIRED');
  const overloads=data?.routines.filter(x=>x.schema_name+'.'+x.routine_name===ref.signature.split('(')[0]).length??0;
  if(overloads!==1)blockers.add('ROUTINE_OVERLOAD_REVIEW_REQUIRED');
  return {signature:ref.signature,state,fixtureMetadataMatches:meta,overloads};
 });
 const missingRelations=scopeNames.filter(name=>!data?.relations.some(r=>r.schema_name+'.'+r.relation_name===name));
 if(missingRelations.length)blockers.add('REQUIRED_RELATION_MISSING');
 if(data?.relations.some(r=>r.kind!=='S'&&(r.kind!=='r'||r.is_partition))||data?.inheritance.length)blockers.add('RELATION_KIND_OR_INHERITANCE_REVIEW_REQUIRED');
 if(data?.schemas.some(r=>r.name==='ga_private')||data?.roles.some(r=>r.name==='rm_min_writer'))blockers.add('PREEXISTING_PRIVATE_SCHEMA_OR_ROLE_REVIEW_REQUIRED');
 const browserRoles=new Set(['anon','authenticated']);
 const effectiveBrowserWrites=data?.table_roles.filter(r=>browserRoles.has(r.role)&&(r.insert_allowed||r.update_allowed||r.delete_allowed||r.truncate_allowed||r.any_insert||r.any_update)).length??0;
 if(effectiveBrowserWrites)blockers.add('LEGACY_BROWSER_WRITER_REVIEW_REQUIRED');
 const extraOwnerPaths=data?.table_roles.filter(r=>browserRoles.has(r.role)&&(r.inherits_owner||r.can_set_owner||r.trigger_allowed||r.maintain_allowed||r.grant_option||r.column_grant_option)).length??0;
 if(extraOwnerPaths)blockers.add('BROWSER_EFFECTIVE_OWNER_OR_DDL_REVIEW_REQUIRED');
 if(data?.schema_roles.some(r=>browserRoles.has(r.role)&&(r.create_allowed||r.can_set_owner||r.grant_option)))blockers.add('BROWSER_SCHEMA_DDL_REVIEW_REQUIRED');
 // No catalog details/role names/row values are exported in this summary.
 return {protocol:'rm.a5c.install-review.v1',status:'HOLD',catalogDigest:broad.catalogDigest,focusedDigest:supplement.catalogDigest,
  metadataComplete:broadReview.metadataComplete&&!!data,serverVersion:supplement.serverVersion,
  routines,missingRelations,allRoleTableCells:data?.table_roles.length??0,allRoleRoutineCells:data?.routine_roles.length??0,
  effectiveBrowserWrites,extraOwnerPaths,blockers:[...blockers].sort(),productionQualified:false,
  installedClosureVerified:false,installationAuthorized:false,hostedExecutionAllowed:false,deploymentAllowed:false,admissionEnabled:false};
}
async function main(){
 const args=process.argv.slice(2);
 if(args.length===1&&args[0]==='--review-only'){
  const {manifest,files,sqlSha256}=await verifySourceManifest();
  console.log(JSON.stringify({protocol:manifest.protocol,sourceRevision:manifest.sourceRevision,companionPins:manifest.companionPins,
   sourceFiles:files.length,sourceManifestSha256:sha(JSON.stringify(files)),metadataSqlSha256:sqlSha256,
   priorObservation:manifest.priorObservation,status:'HOLD',...manifest.authority},null,2));return;
 }
 if(args.length===2&&args[0]==='--private-catalog'){
  await verifySourceManifest();
  // No URLs, no stdout raw report, no environment connection settings.
  const path=args[1],stat=await lstat(path);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>16*1024*1024)throw safeError();
  const f=await open(path,'r');let raw;
  try{raw=await f.readFile('utf8')}finally{await f.close()}
  const refs=await routineReferences({commonplaceRoot:process.env.RM_A5C_COMMONPLACE_ROOT,akatsukiRoot:process.env.RM_A5C_AKATSUKI_ROOT});
  console.log(JSON.stringify(summarizeInstallCatalog(parseInstallCatalog(raw),refs),null,2));return;
 }
 throw Error('Use --review-only or --private-catalog <local private report>. No database execution mode.');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{await main()}catch{console.error('RM_A5C_INSTALL_REVIEW_HELD: source or private metadata requires review. No installation authorized.');process.exitCode=1}
}
