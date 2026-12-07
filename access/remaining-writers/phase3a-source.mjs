// Source-only verification. No database client, SQL execution, or hosted action.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
const manifest=JSON.parse(await readFile(new URL('./phase3a-sources.json',import.meta.url),'utf8'));
const hash=s=>createHash('sha256').update(s).digest('hex');
const bodyHash=s=>hash(s.replace(/\r/g,''));
function need(ok,code){if(!ok)throw Error(code);}
function cleanRoot(root,revision){
 const p=resolve(root);
 const git=(...args)=>execFileSync('git',['-C',p,...args],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
 need(git('rev-parse','HEAD')===revision&&git('status','--porcelain','--untracked-files=all')==='','SOURCE_CHECKOUT_HOLD');
 return p;
}
function definitions(sql,r){
 const name=r.schema+'.'+r.name;
 const matches=[...sql.matchAll(new RegExp('^create (?:or replace )?function '+name.replaceAll('.','\\.')+'\\s*\\(','gim'))];
 return matches.map(m=>{
  const tail=sql.slice(m.index);
  const d=tail.match(/\bas\s+(\$[a-z_0-9]*\$)/i);
  need(d,'SOURCE_DELIMITER_HOLD');
  const from=d.index+d[0].length,to=tail.indexOf(d[1],from);
  need(to>=from,'SOURCE_DELIMITER_HOLD');
  const header=tail.slice(0,from),sig=header.match(/function\s+[.\w]+\s*\(([\s\S]*?)\)\s*returns\b/i);
  need(sig,'SOURCE_SIGNATURE_HOLD');
  const types=sig[1].trim()?sig[1].split(',').map(arg=>arg.trim().split(/\s+/).slice(1).join(' ').toLowerCase()).join(', '):'';
  need(types===r.types&&new RegExp('\\blanguage\\s+'+r.language+'\\b','i').test(header)&&/\bsecurity definer\b/i.test(header),'SOURCE_SIGNATURE_HOLD');
  return {header,body:tail.slice(from,to)};
 });
}
function finalDefinition(sql,r){const defs=definitions(sql,r);need(defs.length>=1,'SOURCE_ROUTINE_MISSING');return defs.at(-1);}
function proof(r,d){
 need(bodyHash(d.body)===r.after,'SOURCE_AFTER_HASH_HOLD');
 // A source-level lexical review is not a SQL parser or transitive closure proof.
 // Retain the exact body separately for the next private dependency review.
 const refs=[...new Set(d.body.match(/\b(?:public|auth|ga_private|cp_excel_private|cp_excel_rpc_private|pg_catalog)\.[a-z_][a-z_0-9]*/gi)||[])].sort();
 const dynamic=/\bexecute\b/i.test(d.body);
 need(!dynamic,'SOURCE_DYNAMIC_REVIEW_HOLD');
 need(refs.every(x=>r.schema==='public'?(x==='auth.uid'||/^public\.akatsuki_contract_/.test(x)||x.startsWith('pg_catalog.')):/^(?:cp_excel_private|cp_excel_rpc_private|pg_catalog)\./.test(x)),'SOURCE_DIRECT_SCOPE_HOLD');
 return {...r,body:d.body,source_header:d.header,qualified_reference_leads:refs,dynamic_lexical_lead:dynamic};
}
export async function verifySources(cpRoot,akRoot){
 need(manifest.routines.length===14,'SOURCE_MANIFEST_SCOPE');
 const cp=cleanRoot(cpRoot,manifest.commonplace.revision),ak=cleanRoot(akRoot,manifest.akatsuki.revision);
 const {prepareOperationalUpgrade}=await import(pathToFileURL(join(cp,'platform/acceptance/ea-5r7-operational-upgrade.mjs')).href);
 const p=await prepareOperationalUpgrade({mode:'review-only',from:'baseline',target:'packages'});
 need(hash(p.forward)===manifest.commonplace.forward_sha256&&hash(p.rollback)===manifest.commonplace.rollback_sha256&&p.hostedInstallationAuthorized===false,'COMMONPLACE_INSTALLED_PACKET_PIN_HOLD');
 const out=[];
 for(const r of manifest.routines.filter(r=>r.schema!=='public')){
  const d=finalDefinition(p.forward,r);
  if(r.before!==null)need(bodyHash(finalDefinition(p.rollback,r).body)===r.before,'COMMONPLACE_BEFORE_HASH_HOLD');
  out.push(proof(r,d));
 }
 const base=await readFile(join(ak,'sql/release/akatsuki-contract-registry-b6a.sql'),'utf8');
 const correction=await readFile(join(ak,'sql/akatsuki_contract_registry_b6c_e1.sql'),'utf8');
 need(hash(base)===manifest.akatsuki.release_sha256&&hash(correction)===manifest.akatsuki.correction_sha256,'AKATSUKI_PACKAGE_PIN_HOLD');
 const changes=[...correction.matchAll(/\('public\.(\w+)\(([^)]*)\)',\s*'([a-f0-9]{64})',\s*'([a-f0-9]{64})',(\d+),(true|false)\)/g)];
 need(changes.length===5,'AKATSUKI_CORRECTION_SCOPE');
 for(const r of manifest.routines.filter(r=>r.schema==='public')){
  const entry=changes.filter(m=>m[1]===r.name&&m[2].replaceAll(',',', ')===r.types);
  need(entry.length===1&&entry[0][3]===r.before&&entry[0][4]===r.after&&Number(entry[0][5])===r.sites&&(entry[0][6]==='true')===r.browser_execute,'AKATSUKI_CORRECTION_MANIFEST_HOLD');
  const d=finalDefinition(base,r);
  need(bodyHash(d.body)===r.before&&d.body.split("errcode='40001'").length-1===r.sites,'AKATSUKI_BEFORE_HASH_HOLD');
  out.push(proof(r,{...d,body:d.body.replaceAll("errcode='40001'","errcode='PT409'")}));
 }
 need(out.length===14&&new Set(out.map(r=>[r.schema,r.name,r.types].join('\0'))).size===14,'SOURCE_PROOF_SCOPE_HOLD');
 cleanRoot(cp,manifest.commonplace.revision);cleanRoot(ak,manifest.akatsuki.revision);
 return {protocol:manifest.protocol,commonplace:manifest.commonplace,akatsuki:manifest.akatsuki,routines:out,semantic_closure_verified:false,installation_authorized:false,activation_authorized:false};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 try{
  const [cp,ak,mode,...rest]=process.argv.slice(2);
  need(cp&&ak&&['--summary','--private-proof'].includes(mode)&&!rest.length,'SOURCE_ARGUMENT_HOLD');
  const result=await verifySources(cp,ak);
  // --private-proof is only consumed by the owner-local offline binder; do not paste its output.
  console.log(JSON.stringify(mode==='--private-proof'?result:{status:'PASS_EXACT_SOURCE_FINGERPRINTS',commonplace:9,akatsuki:5,added:4,changed:10,semantic_closure_verified:false,installation_authorized:false,activation_authorized:false}));
 }catch(e){console.error(JSON.stringify({status:'HOLD_SOURCE_VERIFICATION',reason:/^[A-Z_]+$/.test(e.message)?e.message:'SOURCE_INPUT_HOLD'}));process.exitCode=1;}
}
