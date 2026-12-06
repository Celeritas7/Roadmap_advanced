// Offline candidate preparation. Never connects to PostgreSQL or executes SQL.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {lstat,readFile,mkdir,writeFile,realpath} from 'node:fs/promises';
import {resolve,dirname,relative,isAbsolute} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {descriptors} from '../minimum-privilege-scope/acceptance.mjs';

const sha=x=>createHash('sha256').update(x).digest('hex');
const blob=x=>createHash('sha1').update('blob '+x.length+'\0').update(x).digest('hex');
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const identity=r=>JSON.stringify([r.schema,r.name,r.types]);
const focusedName=r=>r.schema_name+'.'+r.relation_name;
const browser=['anon','authenticated'];
const chars={TRUNCATE:'D',TRIGGER:'t',MAINTAIN:'m',REFERENCES:'x',UPDATE:'w'};
const captured=Object.freeze({
 raw:'1b03483355bbea9021e9a7be566e25a2e3dcdd63088f5840d00233520a6ce4a8',
 broad:'4977bed933c1dfc384b3473e146d24776c2eca745d24342e59f7e33db81f3dbd',
 focused:'64a3594a34277a0938e216a2b078f43506832d08e02a960ceb080babc8ff525a'
});
// Cross-check the independently retained broad-catalog observation before any private input is opened.
export function assertCaptureManifest(manifest){
 assert.equal(manifest.priorObservation.catalogDigest,captured.broad,'Broad capture pin differs from reviewed source manifest');
}
const authority=Object.freeze({productionQualified:false,installedClosureVerified:false,installationAuthorized:false,
 hostedExecutionAllowed:false,deploymentAllowed:false,admissionEnabled:false,activationAllowed:false});
const requireOne=(rows,fn)=>{const a=rows.filter(fn);assert.equal(a.length,1);return a[0];};

// Intentionally accept only the ordinary unquoted ACL form in this candidate.
// An escaped, quoted, inherited or otherwise unfamiliar shape is a HOLD, not
// a reason to guess at grantor identity. Preserve the complete original ACL.
export function parseSimpleAcl(acl){
 assert.equal(typeof acl,'string');
 assert.match(acl,/^\{[^{}"\\]*\}$/);
 const entries=acl.slice(1,-1).split(',');
 assert.ok(entries.length&&entries.every(Boolean));
 const cells=[];
 for(const entry of entries){
  const m=/^([a-z_][a-z0-9_]*|)=([arwdDxtmU]*[arwdDxtmU*]*)\/([a-z_][a-z0-9_]*)$/.exec(entry);
  assert.ok(m&&m[2].length);
  const seen=new Set();
  for(const p of m[2].match(/[arwdDxtmU]\*?/g)??[]){
   assert.ok(!seen.has(p[0]));seen.add(p[0]);
   cells.push({role:m[1]||'PUBLIC',grantor:m[3],code:p[0],grantOption:p.endsWith('*')});
  }
  assert.equal((m[2].match(/[arwdDxtmU]\*?/g)??[]).join(''),m[2]);
 }
 const keys=cells.map(x=>JSON.stringify([x.role,x.grantor,x.code]));
 assert.equal(new Set(keys).size,keys.length);
 return cells;
}

export function prepareAcl(capture){
 assert.ok(capture.broad.complete&&capture.supplement.complete&&capture.data);
 const b=JSON.parse(capture.broad.catalogText),f=capture.data;
 assert.equal(descriptors.length,30);
 const relations=[];
 const forward=[];
 for(const name of [...new Set(descriptors.map(d=>d.schema+'.'+d.relation))].sort()){
  const r=requireOne(f.relations,x=>focusedName(x)===name);
  const ds=descriptors.filter(d=>d.schema+'.'+d.relation===name);
  const isSeq=ds[0].kind==='SEQUENCE';
  assert.equal(r.owner,'postgres');
  assert.equal(r.kind,isSeq?'S':'r');
  assert.equal(r.is_partition,false);
  // Weekly Focus is not necessarily in the earlier bounded broad relation
  // scope. If it is present, two independent metadata projections must agree.
  const other=b.relations.filter(x=>x.schema+'.'+x.name===name);
  assert.ok(other.length<=1);
  if(other.length)assert.deepEqual([other[0].owner,other[0].kind,other[0].acl],[r.owner,r.kind,r.acl]);
  const cells=parseSimpleAcl(r.acl),changed=new Set();
  const effective=(isSeq?f.sequence_roles:f.table_roles).filter(x=>focusedName(x)===name);
  assert.equal(effective.length,f.roles.length);
  for(const d of ds){
   const code=chars[d.privilege];
   const matching=cells.filter(x=>x.role===d.role&&x.code===code);
   assert.equal(matching.length,1);
   assert.equal(matching[0].grantor,r.owner);
   assert.equal(matching[0].grantOption,false);
   const e=requireOne(effective,x=>x.role===d.role);
   assert.equal(e[d.privilege.toLowerCase()+'_allowed'],true);
   assert.equal(e.grant_option,false);
   assert.equal(e.can_set_owner,false);
   if(!isSeq){assert.equal(e.inherits_owner,false);assert.equal(e.column_grant_option,false);}
   // A grant from PUBLIC or from a role whose authority may flow into the
   // browser requires separate review. Don't predict the effective delta.
   const alternate=cells.filter(x=>x.code===code&&x.role!==d.role);
   assert.ok(!alternate.some(x=>x.role==='PUBLIC'));
   changed.add(JSON.stringify(matching[0]));
   forward.push({...d,grantor:r.owner,grantOption:false,operation:'REVOKE_RESTRICT'});
  }
  const after=cells.filter(x=>!changed.has(JSON.stringify(x)));
  assert.equal(cells.length-after.length,ds.length);
  const inverseCells=cells.filter(x=>changed.has(JSON.stringify(x)));
  const sorted=a=>a.map(x=>JSON.stringify(x)).sort();
  assert.deepEqual(sorted([...after,...inverseCells]),sorted(cells));
  relations.push({relation:name,originalAcl:r.acl,before:cells,expectedDirectAfter:after,
   effectiveBefore:effective,expectedEffectiveDeltaVerified:false});
 }
 assert.equal(forward.length,30);
 return {forward,inverse:forward.map(x=>({...x,operation:'GRANT_NO_OPTION'})),relations,
  directInverseReconstructed:true,effectiveDeltaVerified:false,sqlEmitted:false};
}

export function browserRoots(capture){
 const b=JSON.parse(capture.broad.catalogText);
 return b.routines.filter(r=>r.schema==='public'&&r.security_definer&&b.routine_privileges.some(p=>
  identity(p)===identity(r)&&browser.includes(p.role)&&p.execute_allowed)).map(r=>{
   const grants=b.routine_privileges.filter(p=>identity(p)===identity(r)&&browser.includes(p.role));
   return {identity:JSON.parse(identity(r)),bodySha256:r.body_sha256,definitionSha256:r.definition_sha256,
    definitionMetadataSha256:sha(JSON.stringify(r)),privilegesSha256:sha(JSON.stringify(grants)),
    browserExecuteRoles:grants.filter(p=>p.execute_allowed).map(p=>p.role).sort(),
    // Only catalog-observed associations. PL/pgSQL, dynamic SQL and
    // trigger paths can be absent from pg_depend; retain this limitation.
    catalogDependencies:b.dependencies.filter(x=>(x.class==='pg_catalog.pg_proc'&&x.object_oid===r.oid)||
      (x.referenced_class==='pg_catalog.pg_proc'&&x.referenced_oid===r.oid)).map(x=>sha(JSON.stringify(x))),
    triggerAssociations:b.triggers.filter(t=>t.function_schema===r.schema&&t.function_name===r.name&&t.function_types===r.types)
      .map(x=>({relation:x.schema+'.'+x.relation,definitionSha256:x.definition_sha256,functionBodySha256:x.function_body_sha256}))};
  }).sort((a,b)=>JSON.stringify(a.identity).localeCompare(JSON.stringify(b.identity)));
}

// All claims are derived from exact source bytes, not from a reported match
// count. The input may be adapted from the retained private source records.
// An attestation or matching body is never a full definition or closure proof.
export function bindPrivateEvidence(roots,records){
 assert.ok(Array.isArray(records)&&records.length<=4096);
 const byId=new Map(roots.map(r=>[JSON.stringify(r.identity),r]));
 const evidence=new Map();
 for(const record of records){
  assert.ok(record&&Array.isArray(record.identity)&&record.identity.length===3&&record.identity.every(x=>typeof x==='string'));
  const k=JSON.stringify(record.identity);
  assert.ok(byId.has(k)&&!evidence.has(k));
  const r=byId.get(k);
  assert.equal(typeof record.body,'string');
  assert.equal(sha(record.body.replaceAll('\r','')),r.bodySha256);
  const definitionMatched=typeof record.definition==='string'&&sha(record.definition)===r.definitionSha256;
  if(record.definition!==undefined&&record.definition!==null)assert.equal(definitionMatched,true);
  evidence.set(k,{bodyMatched:true,definitionMatched});
 }
 return roots.map(r=>({...r,...(evidence.get(JSON.stringify(r.identity))??{bodyMatched:false,definitionMatched:false}),
  disposition:'REVIEW_REQUIRED',indirectClosureVerified:false}));
}

// Consume retained private body JSON and original SQL source files without
// re-asking the operator to copy 68 bodies into a new format. Match the bytes
// to observed fingerprints, not a lexical match or an asserted hash. A match
// shared by two signatures is evidence of the bytes only, not of identity,
// definition, grants or safety. No evidence body is emitted in the packet.
export function collectExactEvidence(roots,inputs){
 const byBody=new Set(roots.map(r=>r.bodySha256)),byDefinition=new Set(roots.map(r=>r.definitionSha256));
 const bodies=new Map(),definitions=new Map();
 const consider=s=>{
  const h=sha(s.replaceAll('\r',''));
  if(byBody.has(h))bodies.set(h,s);
  const d=sha(s);
  if(byDefinition.has(d))definitions.set(d,s);
 };
 const sql=s=>{
  consider(s);
  // Exact dollar-quoted text, without interpreting or executing SQL.
  const pattern=/\$[A-Za-z_][A-Za-z_0-9]*\$|\$\$/g;
  let m;
  while((m=pattern.exec(s))){
   const end=s.indexOf(m[0],pattern.lastIndex);
   if(end===-1)break;
   consider(s.slice(pattern.lastIndex,end));
   pattern.lastIndex=end+m[0].length;
  }
 };
 let visited=0;
 for(const input of inputs){
  assert.equal(typeof input,'string');
  assert.ok(Buffer.byteLength(input)<=32*1024*1024);
  const trimmed=input.trimStart();
  if(trimmed.startsWith('{')||trimmed.startsWith('[')){
   let value;
   try{value=JSON.parse(input)}catch{throw Error('Invalid retained evidence JSON');}
   const stack=[value];
   while(stack.length){
    const v=stack.pop();assert.ok(++visited<=1000000);
    if(typeof v==='string')sql(v);
    else if(v&&typeof v==='object')for(const child of Object.values(v))stack.push(child);
   }
  }else sql(input);
 }
 return roots.filter(r=>bodies.has(r.bodySha256)).map(r=>({
  identity:r.identity,body:bodies.get(r.bodySha256),
  ...(definitions.has(r.definitionSha256)?{definition:definitions.get(r.definitionSha256)}:{})
 }));
}

// Source-reviewed registry routes: preserve existing registry behavior. The
// newer Akatsuki pin is evidence only; it is NOT a substitute compatibility pin.
export const registryPin=Object.freeze({
 revision:'fc1e57bbf6d29b8f09909710b27ecbe15ddf677b',
 registrationBlob:'f509d971978a06df6d5beac967b489876acab1a8',
 releaseBlob:'93bb50e801ae511328556c8a8c954bdd04832f5d'
});
const registry='akatsuki_contract_';
const reg=(name,types,writes,calls=[],root=true,reads=[])=>({name:registry+name,types,writes:writes.map(x=>registry+x),reads:reads.map(x=>registry+x),calls:calls.map(x=>registry+x),root});
export const registryRoutes=Object.freeze([
 reg('register','text, jsonb',['apps','services']),
 reg('version_change_text','text, text, text, text, integer, text',[],['version_change'],true,['services','versions']),
 reg('request_change','text, uuid, integer, jsonb',['requests','request_events'],[],true,['requests','apps','services','versions']),
 reg('dependency_change','text, integer, jsonb',['dependencies','dependency_events'],[],true,['dependencies','apps','services']),
 reg('health_report','integer, jsonb',['health','health_events'],[],true,['health','apps','services','dependencies','versions']),
 reg('version_change','text, text, text, text, integer, jsonb',['versions','version_events'],[],false,['services','versions']),
 reg('version_immutable','',[],[],false)
]);
function lastBody(sql,name){
 const pattern=new RegExp('create(?: or replace)? function public\\.'+name+'\\s*\\([\\s\\S]*?\\bas\\s+\\$\\$([\\s\\S]*?)\\$\\$;','gi');
 const found=[...sql.matchAll(pattern)];
 assert.ok(found.length);
 return found.at(-1)[1].replaceAll('\r','');
}
export function registryWitness(broad,registrationBytes,releaseBytes){
 assert.equal(blob(registrationBytes),registryPin.registrationBlob);
 assert.equal(blob(releaseBytes),registryPin.releaseBlob);
 const b=JSON.parse(broad.catalogText),registration=registrationBytes.toString('utf8'),release=releaseBytes.toString('utf8');
 return registryRoutes.map(route=>{
  const r=requireOne(b.routines,x=>x.schema==='public'&&x.name===route.name&&x.types===route.types);
  const body=lastBody(route.name===registry+'register'?registration:release,route.name);
  assert.equal(sha(body),r.body_sha256);
  assert.equal(r.language,'plpgsql');
  assert.equal(r.security_definer,route.name!==registry+'version_immutable');
  // Full definition equality is not inferred from body and selected fields.
  const touched=new Set(route.writes);
  const mentioned=new Set([...route.writes,...route.reads]);
  const observedRelations=b.relations.filter(x=>x.schema==='public'&&mentioned.has(x.name));
  const triggers=b.triggers.filter(x=>x.schema==='public'&&touched.has(x.relation));
  const foreignKeys=b.constraints.filter(x=>x.type==='f'&&
    ((x.schema==='public'&&touched.has(x.relation))||(x.target_schema==='public'&&touched.has(x.target_relation))));
  return {...route,bodyMatched:true,observedRelations:observedRelations.length,
   missingRelations:[...mentioned].filter(x=>!observedRelations.some(r=>r.name===x)),
   triggerFingerprints:triggers.map(x=>({relation:x.schema+'.'+x.relation,name:x.name,enabled:x.enabled,internal:x.internal,functionIdentity:[x.function_schema,x.function_name,x.function_types],definitionSha256:x.definition_sha256,functionBodySha256:x.function_body_sha256})),
   foreignKeyFingerprints:foreignKeys.map(x=>({relation:x.schema+'.'+x.relation,name:x.name,target:x.target_schema+'.'+x.target_relation,
    deleteAction:x.delete_action,updateAction:x.update_action,definitionSha256:x.definition_sha256})),
   sourceDisposition:'REGISTRY_SCOPE_ONLY_PENDING_INSTALLED_DEPENDENCIES',installedClosureVerified:false};
 });
}

async function privateFile(path,cap){
 const info=await lstat(path);assert.ok(info.isFile()&&!info.isSymbolicLink()&&info.size<=cap);
 return readFile(path);
}
async function main(){
 const [mode,rawPath,registrationPath,releasePath,outPath,...evidencePaths]=process.argv.slice(2);
 assert.ok(mode==='--private'&&rawPath&&registrationPath&&releasePath&&outPath&&evidencePaths.length&&evidencePaths.length<=256);
 const {parseInstallCatalog,verifySourceManifest}=await import('../minimum-install-review/review.mjs');
 const {manifest,sqlSha256}=await verifySourceManifest();
 assertCaptureManifest(manifest);
 assert.equal(sqlSha256,'2b80b6a836c66197bdda3c45dc78569f23ef9ca1833705f74a6f33216e09d783');
 const raw=await privateFile(rawPath,16*1024*1024);
 assert.equal(sha(raw),captured.raw);
 const c=parseInstallCatalog(raw.toString('utf8'));
 assert.equal(c.broad.catalogDigest,captured.broad);assert.equal(c.supplement.catalogDigest,captured.focused);
 const roots=browserRoots(c);assert.equal(roots.length,68);
 const registrationBytes=await privateFile(registrationPath,4*1024*1024),releaseBytes=await privateFile(releasePath,4*1024*1024);
 const inputs=[registrationBytes.toString('utf8'),releaseBytes.toString('utf8')];
 let total=registrationBytes.length+releaseBytes.length;
 for(const path of evidencePaths){
  const bytes=await privateFile(path,32*1024*1024);total+=bytes.length;
  assert.ok(total<=128*1024*1024);inputs.push(bytes.toString('utf8'));
 }
 const records=collectExactEvidence(roots,inputs);
 const dispositions=bindPrivateEvidence(roots,records);
 const acl=prepareAcl(c);
 const registry=registryWitness(c.broad,registrationBytes,releaseBytes);
 const base=fileURLToPath(new URL('../../',import.meta.url));
 const parent=await realpath(dirname(resolve(outPath)));
 const output=resolve(parent,resolve(outPath).split(/[/\\]/).at(-1));
 const rel=relative(await realpath(base),output);
 assert.ok(rel==='..'||rel.startsWith('../')||rel.startsWith('..\\')||isAbsolute(rel),'Private output must be outside the checkout');
 await mkdir(output,{mode:0o700});
 const packet={protocol:'rm.a5c.consolidated-closure-preparation.v1',captured,acl,dispositions,registry,
  status:'HOLD',...authority};
 const bytes=JSON.stringify(packet,null,2)+'\n';
 await writeFile(resolve(output,'preparation.private.json'),bytes,{flag:'wx',mode:0o600});
 console.log(JSON.stringify({status:'HOLD',captureDigestVerified:true,browserRoots:roots.length,
  exactBodyEvidence:dispositions.filter(x=>x.bodyMatched).length,exactDefinitionEvidence:dispositions.filter(x=>x.definitionMatched).length,
  registrySourceBodies:registry.length,registryBrowserRoots:registry.filter(x=>x.root).length,
  forwardDescriptors:acl.forward.length,inverseDescriptors:acl.inverse.length,privatePacketSha256:sha(bytes),
  fullWriterReviewRequired:true,sqlEmitted:false,...authority},null,2));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{await main()}catch{console.error('RM_A5C_PREPARATION_HELD: private evidence or exact source requires review. No SQL executed or authorized.');process.exitCode=1;}
}
