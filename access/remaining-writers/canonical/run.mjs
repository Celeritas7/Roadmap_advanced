// Reconstruct public-source canonical candidates in an isolated PostgreSQL.
// This does not read a hosted catalog, invoke application routines, or qualify
// a candidate against the owner's private evidence. bind.py performs that
// separate, offline whole-definition comparison using independent input pins.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash,randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {setTimeout as pause} from 'node:timers/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

export const manifestSha256='81c9d19b3fb3561e9edca9ce20dd23f58bd97d354776d3d6d0f3158e24cd2652';
export const verifierSha256='5156b614c568400115caea316c6f90029a8d8d4479fd2364d961c4ab82aa797f';
export const sha=value=>createHash('sha256').update(value).digest('hex');
const identity=r=>[r.schema,r.name,r.types].join('\0');
const need=(ok,code)=>{if(!ok)throw Error(code)};
const identifier=s=>{need(/^[a-z_][a-z_0-9]*$/.test(s),'CANONICAL_IDENTIFIER_HOLD');return '"'+s+'"'};
const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?
 Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
export const serialize=packet=>JSON.stringify(stable(packet),null,2)+'\n';

async function sourceProof(cpRoot,akRoot){
 const manifestBytes=await readFile(new URL('../phase3a-sources.json',import.meta.url));
 const verifierBytes=await readFile(new URL('../phase3a-source.mjs',import.meta.url));
 need(sha(manifestBytes)===manifestSha256&&sha(verifierBytes)===verifierSha256,'CANONICAL_SOURCE_PIN_HOLD');
 const manifest=JSON.parse(manifestBytes);
 const {verifySources}=await import('../phase3a-source.mjs');
 const proof=await verifySources(cpRoot,akRoot);
 assert.deepEqual(proof.commonplace,manifest.commonplace);
 assert.deepEqual(proof.akatsuki,manifest.akatsuki);
 need(proof.routines.length===14&&proof.semantic_closure_verified===false&&
  proof.installation_authorized===false&&proof.activation_authorized===false,'CANONICAL_SOURCE_STATE_HOLD');
 return {manifest,proof};
}

function definition(r){
 const delimiter=r.source_header.match(/\bas\s+(\$[a-z_0-9]*\$)$/i)?.[1];
 need(delimiter&&!r.body.includes(delimiter)&&sha(r.body.replace(/\r/g,''))===r.after,'CANONICAL_SOURCE_BODY_HOLD');
 need(r.source_header.toLowerCase().startsWith('create ')&&!/\bdefault\b/i.test(r.source_header),
  'CANONICAL_SOURCE_HEADER_HOLD');
 // The unchanged verifier has already checked exact identities, argument
 // types, language, SECURITY DEFINER, source byte pins and body hashes.
 // No application function is evaluated: only the definition is created.
 const header=r.source_header.replace(/^create or replace function /i,'create function ');
 const signature=identifier(r.schema)+'.'+identifier(r.name)+'('+r.types+')';
 return header+r.body+delimiter+';\nalter function '+signature+' owner to '+identifier(r.owner)+';\n';
}

export async function reconstructCandidates(cpRoot,akRoot){
 const {manifest,proof}=await sourceProof(cpRoot,akRoot);
 const ordered=proof.routines.slice().sort((a,b)=>identity(a)<identity(b)?-1:1);
 need(new Set(ordered.map(identity)).size===14,'CANONICAL_SOURCE_SCOPE_HOLD');
 const db='rm-canonical-'+randomBytes(8).toString('hex');
 const database='rm_canonical_fixture';
 const docker=(args,input)=>execFileSync('docker',args,{input,encoding:'utf8',
  stdio:['pipe','pipe','pipe'],timeout:180000,maxBuffer:8*1024*1024}).trim();
 const sql=s=>docker(['exec','-i',db,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d',database],s);
 let created=false;
 try{
  docker(['run','-d','--name',db,'--network','none','-e','POSTGRES_DB='+database,
   '-e','POSTGRES_PASSWORD='+randomBytes(32).toString('hex'),'postgres:17.6']);created=true;
  let ready=false;
  for(let n=0;n<100;n++){
   try{ready=sql("select current_database()='"+database+"' and current_user='postgres' and current_setting('server_version_num')='170006';")==='t';if(ready)break}catch{}
   await pause(200);
  }
  need(ready,'CANONICAL_POSTGRES_17_6_HOLD');
  need(docker(['inspect','--format','{{.HostConfig.NetworkMode}}',db])==='none','CANONICAL_NETWORK_HOLD');
  sql("begin;\nset local search_path='';\nset local timezone='UTC';\nset local standard_conforming_strings=on;\n"+
   "set local check_function_bodies=off;\ncreate role cp_excel_owner nologin nosuperuser nocreatedb nocreaterole noinherit nobypassrls;\n"+
   "create schema cp_excel_private;\ncreate schema cp_excel_rpc_private;\n"+
   ordered.map(definition).join('\n')+'commit;\n');
  const query="begin read only;set local search_path='';set local timezone='UTC';set local standard_conforming_strings=on;\n"+
   "select coalesce(jsonb_agg(to_jsonb(x) order by schema collate \"C\",name collate \"C\",types collate \"C\"),'[]') from (\n"+
   " select n.nspname schema,p.proname name,pg_catalog.oidvectortypes(p.proargtypes) types,p.prokind kind,l.lanname language,\n"+
   " pg_catalog.pg_get_userbyid(p.proowner) owner,p.prosecdef definer,p.provolatile volatility,p.pronargdefaults default_count,p.proconfig reconstruction_proconfig,\n"+
   " pg_catalog.pg_get_functiondef(p.oid) canonical_definition,\n"+
   " encode(sha256(convert_to(pg_catalog.pg_get_functiondef(p.oid),'UTF8')),'hex') definition_sha256,\n"+
   " encode(sha256(convert_to(replace(p.prosrc,chr(13),''),'UTF8')),'hex') body_sha256\n"+
   " from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace join pg_catalog.pg_language l on l.oid=p.prolang\n"+
   " where n.nspname in ('public','cp_excel_private','cp_excel_rpc_private')\n"+
   ") x;rollback;";
  const first=sql(query),second=sql(query);
  need(first===second,'CANONICAL_RECONSTRUCTION_NONDETERMINISTIC');
  const routines=JSON.parse(first);
  need(routines.length===14,'CANONICAL_RECONSTRUCTION_SCOPE_HOLD');
  for(let i=0;i<routines.length;i++){
   const r=routines[i],s=ordered[i];
   need(identity(r)===identity(s)&&r.kind==='f'&&r.language===s.language&&r.owner===s.owner&&
    r.definer===true&&r.volatility==='v'&&r.default_count===0,'CANONICAL_RECONSTRUCTION_IDENTITY_HOLD');
   need(r.body_sha256===s.after&&sha(r.canonical_definition)===r.definition_sha256,
    'CANONICAL_RECONSTRUCTION_HASH_HOLD');
   const match=r.canonical_definition.match(/\bAS\s+(\$[a-z_0-9]*\$)([\s\S]*)\1\s*;?\s*$/i);
   need(match&&match[2].replace(/\r/g,'')===s.body.replace(/\r/g,''),'CANONICAL_RECONSTRUCTION_BODY_HOLD');
   r.source_header_sha256=sha(s.source_header);
   r.provenance='locally_reconstructed_candidate';
  }
  return {protocol:'rm.a5c.canonical-source-candidates.v1',status:'CANDIDATE_ONLY_NO_HOSTED_MATCH_CLAIMED',
   source_manifest_sha256:manifestSha256,source_verifier_sha256:verifierSha256,
   commonplace:manifest.commonplace,akatsuki:manifest.akatsuki,
   reconstruction:{server_version_num:'170006',network:'none',search_path:'',timezone:'UTC',
    check_function_bodies:false,application_routines_invoked:false,application_rows_created:false},
   routines,hosted_catalog_observed:false,private_semantic_writer_closure_verified:false,
   installation_authorized:false,activation_authorized:false};
 }finally{if(created)docker(['rm','-f',db]);}
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 try{
  const [mode,cpRoot,akRoot,outputFlag,outputPath,...rest]=process.argv.slice(2);
  need(mode==='--fixture'&&cpRoot&&akRoot&&!rest.length&&
   ((!outputFlag&&!outputPath)||(outputFlag==='--output'&&outputPath)),'CANONICAL_ARGUMENT_HOLD');
  const result=await reconstructCandidates(cpRoot,akRoot),payload=serialize(result);
  if(outputPath)await writeFile(resolve(outputPath),payload,{flag:'wx',mode:0o600});
  console.log(JSON.stringify({status:'PASS_CANONICAL_SOURCE_RECONSTRUCTION',routines:result.routines.length,
   candidate_sha256:sha(payload),postgres_version:'17.6',application_routines_invoked:false,
   hosted_catalog_observed:false,private_evidence_matched:false,installation_authorized:false,activation_authorized:false}));
 }catch(error){
  console.error(JSON.stringify({status:'HOLD_CANONICAL_RECONSTRUCTION_STOPPED',
   reason:/^[A-Z0-9_]+$/.test(error.message)?error.message:'CANONICAL_INPUT_OR_POSTGRES_HOLD',
   hosted_catalog_observed:false,installation_authorized:false,activation_authorized:false}));
  process.exitCode=1;
 }
}
