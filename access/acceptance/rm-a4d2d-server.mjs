// Runs the unchanged Commonplace C3C suite, then Roadmap staging clients on its
// same disposable database. The only signed-run adaptation is an added callback.
import assert from 'node:assert/strict';
import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash,randomUUID} from 'node:crypto';
import {readFile,writeFile,unlink,realpath} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {rmA4d2dServerAcceptance} from './rm-a4d2d-server-local.mjs';

export const COMMONPLACE_COMMIT='f6b13af844d612cd69bed29e5bdf420b0dba270b';
export const serverSourcePins=Object.freeze({
 'platform/acceptance/full-stack.mjs':'03ee59769f5cf1843b3eb3ed717d08c7ee6963ce',
 'platform/acceptance/rm-a4d2c3c-integrated-local.mjs':'4aaa810596d4c4fc249fa8e6219515d3616adbee',
 'platform/tests/acceptance-fixture.mjs':'51f72ded76ec9a15d2a5594b9baae54184ae4914',
 'platform/package-lock.json':'fc9a3d2e49e461841ed90ad99e300dc80a95d203',
});
const exec=promisify(execFile);
const blob=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
export async function verifyServerSources(root){
 assert.equal(typeof root,'string');assert.ok(root.trim(),'A pinned Commonplace checkout is required');
 const checkout=await realpath(resolve(root));
 const head=(await exec('git',['rev-parse','HEAD'],{cwd:checkout})).stdout.trim();
 assert.equal(head,COMMONPLACE_COMMIT,'D2D requires the reviewed Commonplace commit, not moving main');
 await exec('git',['diff','--quiet',COMMONPLACE_COMMIT,'--','platform','Office_work/Excel_study'],{cwd:checkout});
 for(const [path,pin] of Object.entries(serverSourcePins))assert.equal(blob(await readFile(join(checkout,path))),pin,'Changed server fixture: '+path);
 return {checkout,platform:join(checkout,'platform')};
}

export function adaptSignedRunner(original,continuationUrl){
 assert.equal(blob(Buffer.from(original)),serverSourcePins['platform/acceptance/full-stack.mjs'],'Unreviewed signed runner');
 const anchor="    console.log('C3C RESULT '+JSON.stringify(result));";
 assert.equal(original.split(anchor).length,2,'The exact C3C continuation must be unique');
 const summary='    console.log(`PASS ${passed} RM-A4D2C3C integrated qualification groups; production remains NO-GO.`);';
 assert.equal(original.split(summary).length,2,'The exact C3C summary must be unique');
 const addition=`    const d2d=await rmA4d2dServerAcceptance({mode:'signed-local',actors:[accounts.reviewClosureA,accounts.reviewClosureB],sql,check,data,c3cResult:result});
    requireThat(d2d.disposableAccepted===true&&d2d.productionQualified===false&&d2d.projectionQualified===false,"D2D cannot authorize production");
    console.log('D2D RESULT '+JSON.stringify(d2d));
`;
 // Retain every original check, source pin, Auth/concurrency group and finally
 // cleanup. No candidate, original harness or configuration file is overwritten.
 return 'import {rmA4d2dServerAcceptance} from '+JSON.stringify(continuationUrl)+';\n'+original.replace(anchor,addition+anchor)
  .replace(summary,summary.replace('RM-A4D2C3C integrated','RM-A4D2C3C + RM-A4D2D integrated'));
}

export async function runSqlQualification(root,{onGroup=()=>{}}={}){
 const {platform}=await verifyServerSources(root);
 const {createAcceptanceDatabase,users}=await import(pathToFileURL(join(platform,'tests/acceptance-fixture.mjs')).href);
 const {rmA4d2c3cAcceptance}=await import(pathToFileURL(join(platform,'acceptance/rm-a4d2c3c-integrated-local.mjs')).href);
 const db=await createAcceptanceDatabase();
 const format=value=>value===null?'':typeof value==='boolean'?(value?'t':'f'):typeof value==='object'?JSON.stringify(value):String(value);
 let sqlCalls=0,rpcCalls=0,groups=0;
 const reset=()=>db.exec('rollback;reset role;reset all;set search_path=public;');
 const sql=async query=>{
  await reset();sqlCalls++;
  try{return (await db.exec(query)).flatMap(result=>result.rows).map(row=>Object.values(row).map(format).join('|')).join('\n');}
  catch(error){await reset();throw error;}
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
 const data=(result,label)=>{assert.equal(result.error,null,label+' '+JSON.stringify(result.error));return result.data;};
 const check=async(name,run)=>{try{await run();groups++;onGroup(name);}catch(error){error.message=name+': '+error.message;throw error;}};
 try{
  const c3cResult=await rmA4d2c3cAcceptance({mode:'sql-only',actors,revocationActor:{id:users.fresh,client:client(users.fresh)},sql,client,data,pause:async()=>{},check});
  const result=await rmA4d2dServerAcceptance({mode:'sql-only',actors,sql,check,data,c3cResult});
  assert.equal(result.disposableAccepted,false,'SQL-only checks cannot establish signed/concurrent acceptance');
  return {result,groups,sqlCalls,rpcCalls,engine:'PostgreSQL 17 / PGlite; SQL-level RPC only'};
 }finally{await db.close();}
}

export async function runSignedQualification(root){
 const {checkout,platform}=await verifyServerSources(root);
 const original=await readFile(join(platform,'acceptance/full-stack.mjs'),'utf8');
 const path=join(platform,'acceptance','.rm-a4d2d-'+randomUUID()+'.mjs');
 const source=adaptSignedRunner(original,new URL('./rm-a4d2d-server-local.mjs',import.meta.url).href);
 await writeFile(path,source,{flag:'wx',mode:0o600});
 try{
  const code=await new Promise((resolve,reject)=>{
   const child=spawn(process.execPath,['--experimental-strip-types',path,'--rm-a4d2c3c-fixture'],{cwd:platform,stdio:'inherit'});
   child.on('error',reject);child.on('exit',(code,signal)=>resolve(signal?1:code??1));
  });
  assert.equal(code,0,'Signed D2D integration or its required disposable cleanup failed');
 }finally{await unlink(path);}
 await verifyServerSources(checkout);
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [mode,root,...rest]=process.argv.slice(2);
 assert.ok(['--sql-only','--signed'].includes(mode)&&root&&rest.length===0,'Use --sql-only or --signed plus the pinned Commonplace checkout path');
 if(mode==='--signed')await runSignedQualification(root);
 else console.log('D2D SQL RESULT '+JSON.stringify(await runSqlQualification(root,{onGroup:name=>console.log('PASS '+name)})));
}
