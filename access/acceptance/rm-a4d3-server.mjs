// Full pinned Commonplace C3C/D2D/D2E, unchanged Roadmap D2D/D2E, then
// read-only reconciliation assessment on the same disposable database.
import assert from 'node:assert/strict';
import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash,randomUUID} from 'node:crypto';
import {readFile,writeFile,unlink,realpath} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {rmA4d2dServerAcceptance} from './rm-a4d2d-server-local.mjs';
import {rmA4d2eServerAcceptance} from './rm-a4d2e-server-local.mjs';
import {PILOT_SOURCE_PINS} from './rm-a4d2e-pilot-plan.mjs';
import {rmA4d3ServerAcceptance} from './rm-a4d3-server-local.mjs';

export const RECONCILIATION_COMMONPLACE_COMMIT='335f347f43e8e9760ef5bd9bd6528b612a9bbb14';
export const RECONCILIATION_ROADMAP_COMMIT='32db85d710701d9be2d032d19d83eca05dc8db30';
export const reconciliationServerSourcePins=Object.freeze({
 'platform/acceptance/full-stack.mjs':'9706b63c6fd6c9d889fd341af78defe2ea05976d',
 'platform/acceptance/rm-a4d2e-pilot-local.mjs':'30bca012c26a298e06ca72a0db9aa012ab54a412',
 'platform/acceptance/rm-a4d2e-pilot-manifest.mjs':'475a85f42c1494c867d2ef0b156e299f33532796',
 'platform/acceptance/rm-a4d2e-pilot-transaction.mjs':'759b1fcb638f7f5f2f83e512eedcd6ed30a8e8e5',
 'platform/acceptance/rm-a4d2d-staging-ui-local.mjs':'cb256b418b9f4b775fcc70ca9bc9c8a06028a0e8',
 'platform/acceptance/rm-a4d2c3c-integrated-local.mjs':'52ac9c98dd7fb557ffa733263ddd23d7d8890d17',
 'platform/acceptance/render-rm-a4d3-reconciliation.mjs':'5fbf095f3c3e20d08b058157bae51ffa2218bff1',
 'platform/acceptance/rm-a4d3-checked-review.sql':'06e45208999119665383e34b53eaea4e19c2ecc6',
 'platform/acceptance/rm-a4d3-reconciliation-query.sql':'4da78fbec1de69096597d7fe40ff695e6aee0666',
 'platform/tests/rm-a4d3-reconciliation.test.mjs':'0c608006d8e80c7352575b0116f398fd56962e0e',
 'platform/tests/acceptance-fixture.mjs':'51f72ded76ec9a15d2a5594b9baae54184ae4914',
 'platform/package-lock.json':'fc9a3d2e49e461841ed90ad99e300dc80a95d203',
});
const pins=Object.freeze({roadmap_commit:RECONCILIATION_ROADMAP_COMMIT,commonplace_commit:RECONCILIATION_COMMONPLACE_COMMIT});
const exec=promisify(execFile);
const blob=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');

export async function verifyReconciliationServerSources(root){
 assert.equal(typeof root,'string');assert.ok(root.trim(),'A pinned Commonplace checkout is required');
 const checkout=await realpath(resolve(root));
 assert.equal((await exec('git',['rev-parse','HEAD'],{cwd:checkout})).stdout.trim(),RECONCILIATION_COMMONPLACE_COMMIT,'D3 requires the coordinated companion report checkpoint, not moving main');
 await exec('git',['diff','--quiet',RECONCILIATION_COMMONPLACE_COMMIT,'--','platform','Office_work/Excel_study'],{cwd:checkout});
 for(const [path,pin] of Object.entries(reconciliationServerSourcePins))assert.equal(blob(await readFile(join(checkout,path))),pin,'Changed server fixture: '+path);
 return {checkout,platform:join(checkout,'platform')};
}

export function adaptReconciliationSignedRunner(original,{d2dUrl,pilotUrl,reconciliationUrl,reportUrl}){
 assert.equal(blob(Buffer.from(original)),reconciliationServerSourcePins['platform/acceptance/full-stack.mjs'],'Unreviewed D3 signed runner');
 const anchor="    console.log('E RESULT '+JSON.stringify(result));";
 const summary='    console.log(`PASS ${passed} RM-A4D2E exact-ID preservation qualification groups; production remains NO-GO.`);';
 assert.equal(original.split(anchor).length,2,'The exact completed companion D2E continuation must be unique');
 assert.equal(original.split(summary).length,2,'The exact completed companion D2E summary must be unique');
 const addition=`    const roadmapD=await rmA4d2dServerAcceptance({mode:'signed-local',actors:[accounts.reviewClosureA,accounts.reviewClosureB],sql,check,data,c3cResult:result.server.server});
    requireThat(roadmapD.disposableAccepted===true&&roadmapD.productionQualified===false&&roadmapD.projectionQualified===false,"Roadmap D2D cannot authorize production");
    const roadmapE=await rmA4d2eServerAcceptance({mode:'signed-local',actors:[accounts.reviewClosureA,accounts.reviewClosureB],pilotActor:accounts.reviewExactA,sql,check,data,companionResult:result.server,d2dResult:roadmapD,pins:${JSON.stringify(PILOT_SOURCE_PINS)}});
    requireThat(roadmapE.disposableAccepted===true&&roadmapE.productionQualified===false&&roadmapE.projectionQualified===false&&roadmapE.hostedAuthorized===false&&roadmapE.admissionEnabled===false,"Roadmap D2E cannot authorize production or admission");
    const reconciliation=await rmA4d3ServerAcceptance({mode:'signed-local',actors:[accounts.reviewClosureA,accounts.reviewClosureB],reconciliationActor:accounts.reviewExactB,sql,check,data,companionResult:result,d2dResult:roadmapD,pilotResult:roadmapE,companionD3:{renderD3Report,parseD3Output,baseline:companionD3Baseline},pins:${JSON.stringify(pins)}});
    requireThat(reconciliation.disposableAccepted===true&&reconciliation.productionQualified===false&&reconciliation.projectionQualified===false&&reconciliation.executionAuthorized===false&&reconciliation.admissionEnabled===false,"D3 cannot authorize production, pair installation or admission");
    console.log('D3 RESULT '+JSON.stringify(reconciliation));
`;
 return 'import {rmA4d2dServerAcceptance} from '+JSON.stringify(d2dUrl)+';\n'+
  'import {rmA4d2eServerAcceptance} from '+JSON.stringify(pilotUrl)+';\n'+
  'import {rmA4d3ServerAcceptance} from '+JSON.stringify(reconciliationUrl)+';\n'+
  'import {renderD3Report,parseD3Output,baseline as companionD3Baseline} from '+JSON.stringify(reportUrl)+';\n'+
  original.replace(anchor,addition+anchor).replace(summary,summary.replace('RM-A4D2E exact-ID preservation','Commonplace C3C/D2D/D2E/D3 report + Roadmap D2D/D2E/D3'));
}

export async function runReconciliationSqlQualification(root,{onGroup=()=>{}}={}){
 const {platform}=await verifyReconciliationServerSources(root);
 const {createAcceptanceDatabase,users}=await import(pathToFileURL(join(platform,'tests/acceptance-fixture.mjs')).href);
 const {rmA4d2eAcceptance}=await import(pathToFileURL(join(platform,'acceptance/rm-a4d2e-pilot-local.mjs')).href);
 const companionD3=await import(pathToFileURL(join(platform,'acceptance/render-rm-a4d3-reconciliation.mjs')).href);
 const db=await createAcceptanceDatabase();
 const reconciliationId='10000000-0000-4000-8000-000000000005';
 // Create the fifth SQL fixture identity before the original full qualification
 // snapshots identities. Signed mode uses its already-created reviewExactB.
 await db.query('insert into auth.users(id,email_confirmed_at,email) values($1,now(),$2)',[reconciliationId,'reconciliation@example.invalid']);
 const format=value=>value===null?'':typeof value==='boolean'?(value?'t':'f'):typeof value==='object'?JSON.stringify(value):String(value);
 let sqlCalls=0,rpcCalls=0,groups=0;
 const reset=()=>db.exec('rollback;reset role;reset all;set search_path=public;');
 const sql=async query=>{
  await reset();sqlCalls++;
  try{return (await db.exec(query)).flatMap(result=>result.rows).map(row=>Object.values(row).map(format).join('|')).join('\n');}
  catch(error){await reset();throw Object.assign(new Error(error.message),{code:error.code});}
 };
 const client=(owner=null)=>({async rpc(name,args={}){
  assert.match(name,/^[a-z][a-z0-9_]+$/);rpcCalls++;await reset();
  await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
   [owner||'',JSON.stringify({sub:owner,role:owner?'authenticated':'anon',is_anonymous:false})]);
  await db.exec('set role '+(owner?'authenticated':'anon'));
  const entries=Object.entries(args),params=entries.map(([,value])=>value&&typeof value==='object'?JSON.stringify(value):value);
  const query='select public.'+name+'('+entries.map(([key],i)=>{assert.match(key,/^[a-z_]+$/);return key+'=> $'+(i+1);}).join(',')+') data';
  try{return {error:null,data:(await db.query(query,params)).rows[0]?.data};}
  catch(error){return {data:null,error:{code:error.code,message:error.message}};}
 }});
 const actors=[{id:users.a,client:client(users.a)},{id:users.b,client:client(users.b)}];
 const pilotActor={id:users.admin,client:client(users.admin)},reconciliationActor={id:reconciliationId,client:client(reconciliationId)};
 const data=(result,label)=>{assert.equal(result.error,null,label+' '+JSON.stringify(result.error));return result.data;};
 const check=async(name,run)=>{try{await run();groups++;onGroup(name);}catch(error){error.message=name+': '+error.message;throw error;}};
 try{
  const companionResult=await rmA4d2eAcceptance({mode:'sql-only',actors,revocationActor:{id:users.fresh,client:client(users.fresh)},sql,client,data,pause:async()=>{},check});
  const d2dResult=await rmA4d2dServerAcceptance({mode:'sql-only',actors,sql,check,data,c3cResult:companionResult.server.server});
  const pilotResult=await rmA4d2eServerAcceptance({mode:'sql-only',actors,pilotActor,sql,check,data,companionResult:companionResult.server,d2dResult,pins:PILOT_SOURCE_PINS});
  const result=await rmA4d3ServerAcceptance({mode:'sql-only',actors,reconciliationActor,sql,check,data,companionResult,d2dResult,pilotResult,companionD3,pins});
  assert.equal(result.disposableAccepted,false,'SQL-only checks cannot establish signed/concurrent acceptance');
  return {result,groups,sqlCalls,rpcCalls,engine:'PostgreSQL 17 / PGlite; SQL-level RPC only'};
 }finally{await db.close();}
}

export async function runReconciliationSignedQualification(root){
 const {checkout,platform}=await verifyReconciliationServerSources(root);
 const original=await readFile(join(platform,'acceptance/full-stack.mjs'),'utf8');
 const path=join(platform,'acceptance','.rm-a4d3-'+randomUUID()+'.mjs');
 const source=adaptReconciliationSignedRunner(original,{d2dUrl:new URL('./rm-a4d2d-server-local.mjs',import.meta.url).href,
  pilotUrl:new URL('./rm-a4d2e-server-local.mjs',import.meta.url).href,reconciliationUrl:new URL('./rm-a4d3-server-local.mjs',import.meta.url).href,
  reportUrl:pathToFileURL(join(platform,'acceptance/render-rm-a4d3-reconciliation.mjs')).href});
 await writeFile(path,source,{flag:'wx',mode:0o600});
 try{
  const code=await new Promise((resolve,reject)=>{
   const child=spawn(process.execPath,['--experimental-strip-types',path,'--rm-a4d2e-fixture'],{cwd:platform,stdio:'inherit'});
   child.on('error',reject);child.on('exit',(code,signal)=>resolve(signal?1:code??1));
  });
  assert.equal(code,0,'Signed D3 qualification or its required disposable cleanup failed');
 }finally{await unlink(path);}
 await verifyReconciliationServerSources(checkout);
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [mode,root,...rest]=process.argv.slice(2);
 assert.ok(['--sql-only','--signed'].includes(mode)&&root&&rest.length===0,'Use --sql-only or --signed plus the pinned Commonplace checkout path');
 if(mode==='--signed')await runReconciliationSignedQualification(root);
 else console.log('D3 SQL RESULT '+JSON.stringify(await runReconciliationSqlQualification(root,{onGroup:name=>console.log('PASS '+name)})));
}
