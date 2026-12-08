// End-to-end grouped owner-local runner qualification using only synthetic
// catalog packets and the exact already-public canonical source candidate.
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,mkdtemp,readdir,stat,rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {verifySources} from '../phase3a-source.mjs';

const here=fileURLToPath(new URL('.',import.meta.url));
const root=resolve(here,'../../..');
const sha=value=>createHash('sha256').update(value).digest('hex');
const need=(ok,reason)=>{if(!ok)throw Error(reason)};
const pin='e83ac42e408e7c25e97bd9f76383f38af80db6087a542e9fc127683e8226b33b';
let temporary,stage='ARGUMENTS';
try{
 const [mode,cpRoot,akRoot,candidatePath,...extra]=process.argv.slice(2);
 need(mode==='--fixture'&&cpRoot&&akRoot&&candidatePath&&!extra.length,'CONTINUATION_FIXTURE_ARGUMENT_HOLD');
 stage='PUBLIC_CANDIDATE';
 const candidate=await readFile(resolve(candidatePath));
 need(sha(candidate)===pin,'CONTINUATION_FIXTURE_CANDIDATE_PIN_HOLD');
 const proof=await verifySources(cpRoot,akRoot);
 temporary=await mkdtemp(join(tmpdir(),'rm-continuation-fixture-'));
 const proofPath=join(temporary,'source-proof-SYNTHETIC.json');
 await writeFile(proofPath,JSON.stringify(proof)+'\n',{flag:'wx',mode:0o600});
 const inputDir=join(temporary,'inputs');
 const env={...process.env,PYTHONDONTWRITEBYTECODE:'1'};
 const python=(args)=>execFileSync('python3',args,{cwd:root,env,encoding:'utf8',
  stdio:['pipe','pipe','pipe'],timeout:240000,maxBuffer:32*1024*1024});
 stage='SYNTHETIC_INPUTS';
 const prepared=python([join(here,'fixture_input.py'),'--synthetic-fixture-only',resolve(candidatePath),proofPath,inputDir]);
 need(prepared.includes('PASS_SYNTHETIC_CONTINUATION_INPUTS'),'CONTINUATION_FIXTURE_INPUTS_HOLD');
 const inputs=JSON.parse(await readFile(join(inputDir,'inputs.json'),'utf8'));
 const before=new Map();
 const args=[join(here,'run.py')];
 for(const name of ['overlay','review','prior-dispositions']){
  const record=inputs[name],raw=await readFile(record.path);
  need(sha(raw)===record.sha256,'CONTINUATION_FIXTURE_INPUT_PIN_HOLD');
  before.set(record.path,raw);
  args.push('--'+name,record.path,'--'+name+'-sha256',record.sha256);
 }
 const outputParent=join(temporary,'outputs');await mkdir(outputParent,{mode:0o700});
 args.push('--commonplace-root',resolve(cpRoot),'--akatsuki-root',resolve(akRoot),'--output-parent',outputParent);
 stage='GROUPED_RUNNER';
 const output=python(args);
 need(!output.includes('PRIVATE_FIXTURE_SENTINEL_DO_NOT_PRINT')&&!output.includes('fixture_opaque_extension')&&
  !output.includes('CREATE OR REPLACE FUNCTION'),'CONTINUATION_FIXTURE_OUTPUT_PRIVACY_HOLD');
 const created=await readdir(outputParent,{withFileTypes:true});
 need(created.length===1&&created[0].isDirectory(),'CONTINUATION_FIXTURE_EXCLUSIVE_DIRECTORY_HOLD');
 const folder=join(outputParent,created[0].name);
 const files=await readdir(folder);
 for(const name of ['canonical-candidates-PRIVATE.json','canonical-binding-PRIVATE.json','writer-continuation-PRIVATE.json','summary.json'])
  need(files.includes(name),'CONTINUATION_FIXTURE_OUTPUT_FILES_HOLD');
 need(((await stat(folder)).mode&0o777)===0o700,'CONTINUATION_FIXTURE_DIRECTORY_MODE_HOLD');
 for(const name of files)need(((await stat(join(folder,name))).mode&0o777)===0o600,'CONTINUATION_FIXTURE_FILE_MODE_HOLD');
 const binding=JSON.parse(await readFile(join(folder,'canonical-binding-PRIVATE.json'),'utf8'));
 const packet=JSON.parse(await readFile(join(folder,'writer-continuation-PRIVATE.json'),'utf8'));
 const summary=JSON.parse(await readFile(join(folder,'summary.json'),'utf8'));
 assert.equal(binding.source_only_bound,9);assert.equal(binding.controls_verified,5);
 assert.equal(binding.unbound_routines_unchanged,450);
 need(sha(await readFile(join(folder,'canonical-candidates-PRIVATE.json')))===pin,'CONTINUATION_FIXTURE_RECONSTRUCTION_HOLD');
 for(const field of ['private_semantic_writer_closure_verified','installation_authorized','activation_authorized']){
  need(packet[field]===false&&summary[field]===false,'CONTINUATION_FIXTURE_AUTHORIZATION_HOLD');
 }
 need(summary.hosted_database_connected===false&&summary.local_reconstruction_used===true,'CONTINUATION_FIXTURE_LOCAL_SCOPE_HOLD');
 const serialized=JSON.stringify(summary);
 need(!serialized.includes('PRIVATE_FIXTURE_SENTINEL_DO_NOT_PRINT')&&!serialized.includes('fixture_opaque_extension')&&
  !serialized.includes('CREATE OR REPLACE FUNCTION'),'CONTINUATION_FIXTURE_SUMMARY_PRIVACY_HOLD');
 stage='INPUT_PRESERVATION';
 for(const [path,raw] of before)assert.deepEqual(await readFile(path),raw);
 // A changed independent pin must stop before a new reconstruction/output.
 stage='INCORRECT_PIN';
 const rejected=[...args];rejected[rejected.indexOf('--overlay-sha256')+1]='0'.repeat(64);
 let refused=false;
 try{python(rejected)}catch(error){
  refused=error.status===1;
  const messages=String(error.stdout||'')+String(error.stderr||'');
  need(!messages.includes('PRIVATE_FIXTURE_SENTINEL_DO_NOT_PRINT')&&!messages.includes('CREATE OR REPLACE FUNCTION'),
   'CONTINUATION_FIXTURE_FAILURE_PRIVACY_HOLD');
 }
 need(refused,'CONTINUATION_FIXTURE_PIN_NOT_REFUSED');
 assert.deepEqual((await readdir(outputParent)).sort(),[created[0].name]);
 for(const [path,raw] of before)assert.deepEqual(await readFile(path),raw);
 console.log(JSON.stringify({status:'PASS_GROUPED_PRIVATE_CONTINUATION',canonicalDefinitionsBound:9,
  canonicalControls:5,syntheticCatalogRoutines:528,historicalDispositions:524,
  independentCandidatePin:true,realLocalReconstruction:true,sealedInputsPreserved:true,
  exclusivePrivateOutputs:true,sanitizedOutput:true,incorrectInputPinRefused:true,
  hostedDatabaseConnected:false,actualPrivateEvidenceMatched:false,
  installationAuthorized:false,activationAuthorized:false}));
}catch(error){
 let reason=/^[A-Z0-9_]+$/.test(error.message)?error.message:'CONTINUATION_FIXTURE_CHECK_HOLD';
 // Surface only the runner's fixed reason code, never its command arguments
 // or captured child stdout/stderr. The input packets contain sentinels.
 try{
  const child=JSON.parse(String(error.stdout||''));
  if(child.status==='HOLD_WRITER_CONTINUATION_STOPPED'&&/^(?:CONTINUATION|CANONICAL)_[A-Z0-9_]+$/.test(child.reason))
   reason=child.reason;
 }catch{}
 console.error(JSON.stringify({status:'HOLD_GROUPED_CONTINUATION_FIXTURE',stage,reason,
  installationAuthorized:false,activationAuthorized:false}));process.exitCode=1;
}finally{if(temporary)await rm(temporary,{recursive:true,force:true});}
