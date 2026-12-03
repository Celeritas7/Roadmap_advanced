// Runs the complete pinned Commonplace C3C + companion D2D, then the unchanged
// Roadmap D2D and exact-ID D2E on that same disposable database.
import assert from 'node:assert/strict';
import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash,randomUUID} from 'node:crypto';
import {readFile,writeFile,unlink,realpath} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {rmA4d2dServerAcceptance} from './rm-a4d2d-server-local.mjs';
import {rmA4d2eServerAcceptance} from './rm-a4d2e-server-local.mjs';

export const PILOT_COMMONPLACE_COMMIT='c7e755a7b76e22ff98422b690afcd591a1b411f7';
export const PILOT_ROADMAP_COMMIT='99f2464347106028f64924a24d7c18aa07f7eea3';
export const pilotServerSourcePins=Object.freeze({
 'platform/acceptance/full-stack.mjs':'13c430682b14c2579ca1edc0df24233051bcd829',
 'platform/acceptance/rm-a4d2d-staging-ui-local.mjs':'bdc07396223bedfe9cec74cbb5d3fbeb7f9a94e9',
 'platform/acceptance/rm-a4d2c3c-integrated-local.mjs':'52ac9c98dd7fb557ffa733263ddd23d7d8890d17',
 'platform/tests/acceptance-fixture.mjs':'51f72ded76ec9a15d2a5594b9baae54184ae4914',
 'platform/package-lock.json':'fc9a3d2e49e461841ed90ad99e300dc80a95d203',
});
const pins=Object.freeze({roadmap_commit:PILOT_ROADMAP_COMMIT,commonplace_commit:PILOT_COMMONPLACE_COMMIT});
const exec=promisify(execFile);
const blob=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');

export async function verifyPilotServerSources(root){
 assert.equal(typeof root,'string');assert.ok(root.trim(),'A pinned Commonplace checkout is required');
 const checkout=await realpath(resolve(root));
 assert.equal((await exec('git',['rev-parse','HEAD'],{cwd:checkout})).stdout.trim(),PILOT_COMMONPLACE_COMMIT,'D2E requires the coordinated D2D checkpoint, not moving main');
 await exec('git',['diff','--quiet',PILOT_COMMONPLACE_COMMIT,'--','platform','Office_work/Excel_study'],{cwd:checkout});
 for(const [path,pin] of Object.entries(pilotServerSourcePins))assert.equal(blob(await readFile(join(checkout,path))),pin,'Changed server fixture: '+path);
 return {checkout,platform:join(checkout,'platform')};
}

export function adaptPilotSignedRunner(original,{d2dUrl,pilotUrl}){
 assert.equal(blob(Buffer.from(original)),pilotServerSourcePins['platform/acceptance/full-stack.mjs'],'Unreviewed D2E signed runner');
 const anchor="    console.log('D RESULT '+JSON.stringify(result));";
 const summary='    console.log(`PASS ${passed} RM-A4D2D staging client/server qualification groups; production remains NO-GO.`);';
 assert.equal(original.split(anchor).length,2,'The exact completed D2D continuation must be unique');
 assert.equal(original.split(summary).length,2,'The exact completed D2D summary must be unique');
 const addition=`    const roadmapD=await rmA4d2dServerAcceptance({mode:'signed-local',actors:[accounts.reviewClosureA,accounts.reviewClosureB],sql,check,data,c3cResult:result.server});
    requireThat(roadmapD.disposableAccepted===true&&roadmapD.productionQualified===false&&roadmapD.projectionQualified===false,"Roadmap D2D cannot authorize production");
    const pilot=await rmA4d2eServerAcceptance({mode:'signed-local',actors:[accounts.reviewClosureA,accounts.reviewClosureB],pilotActor:accounts.reviewExactA,sql,check,data,companionResult:result,d2dResult:roadmapD,pins:${JSON.stringify(pins)}});
    requireThat(pilot.disposableAccepted===true&&pilot.productionQualified===false&&pilot.projectionQualified===false&&pilot.hostedAuthorized===false&&pilot.admissionEnabled===false,"D2E cannot authorize production or admission");
    console.log('D2E RESULT '+JSON.stringify(pilot));
`;
 return 'import {rmA4d2dServerAcceptance} from '+JSON.stringify(d2dUrl)+';\n'+
  'import {rmA4d2eServerAcceptance} from '+JSON.stringify(pilotUrl)+';\n'+
  original.replace(anchor,addition+anchor).replace(summary,summary.replace('RM-A4D2D staging client/server','RM-A4D2D + Roadmap D2D + RM-A4D2E'));
}

export async function runPilotSqlQualification(root,{onGroup=()=>{}}={}){
 const {platform}=await verifyPilotServerSources(root);
 const {createAcceptanceDatabase,users}=await import(pathToFileURL(join(platform,'tests/acceptance-fixture.mjs')).href);
 const {rmA4d2dAcceptance}=await import(pathToFileURL(join(platform,'acceptance/rm-a4d2d-staging-ui-local.mjs')).href);
 const db=await createAcceptanceDatabase();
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
 const actors=[{id:users.a,client:client(users.a)},{id:users.b,client:client(users.b)}],pilotActor={id:users.admin,client:client(users.admin)};
 const data=(result,label)=>{assert.equal(result.error,null,label+' '+JSON.stringify(result.error));return result.data;};
 const check=async(name,run)=>{try{await run();groups++;onGroup(name);}catch(error){error.message=name+': '+error.message;throw error;}};
 try{
  const companionResult=await rmA4d2dAcceptance({mode:'sql-only',actors,revocationActor:{id:users.fresh,client:client(users.fresh)},sql,client,data,pause:async()=>{},check});
  const d2dResult=await rmA4d2dServerAcceptance({mode:'sql-only',actors,sql,check,data,c3cResult:companionResult.server});
  const result=await rmA4d2eServerAcceptance({mode:'sql-only',actors,pilotActor,sql,check,data,companionResult,d2dResult,pins});
  assert.equal(result.disposableAccepted,false,'SQL-only checks cannot establish signed/concurrent acceptance');
  return {result,groups,sqlCalls,rpcCalls,engine:'PostgreSQL 17 / PGlite; SQL-level RPC only'};
 }finally{await db.close();}
}

export async function runPilotSignedQualification(root){
 const {checkout,platform}=await verifyPilotServerSources(root);
 const original=await readFile(join(platform,'acceptance/full-stack.mjs'),'utf8');
 const path=join(platform,'acceptance','.rm-a4d2e-'+randomUUID()+'.mjs');
 const source=adaptPilotSignedRunner(original,{d2dUrl:new URL('./rm-a4d2d-server-local.mjs',import.meta.url).href,pilotUrl:new URL('./rm-a4d2e-server-local.mjs',import.meta.url).href});
 await writeFile(path,source,{flag:'wx',mode:0o600});
 try{
  const code=await new Promise((resolve,reject)=>{
   const child=spawn(process.execPath,['--experimental-strip-types',path,'--rm-a4d2d-fixture'],{cwd:platform,stdio:'inherit'});
   child.on('error',reject);child.on('exit',(code,signal)=>resolve(signal?1:code??1));
  });
  assert.equal(code,0,'Signed D2E qualification or its required disposable cleanup failed');
 }finally{await unlink(path);}
 await verifyPilotServerSources(checkout);
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [mode,root,...rest]=process.argv.slice(2);
 assert.ok(['--sql-only','--signed'].includes(mode)&&root&&rest.length===0,'Use --sql-only or --signed plus the pinned Commonplace checkout path');
 if(mode==='--signed')await runPilotSignedQualification(root);
 else console.log('D2E SQL RESULT '+JSON.stringify(await runPilotSqlQualification(root,{onGroup:name=>console.log('PASS '+name)})));
}
