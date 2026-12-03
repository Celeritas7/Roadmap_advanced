import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {adaptPilotSignedRunner,runPilotSqlQualification,verifyPilotServerSources,PILOT_COMMONPLACE_COMMIT} from '../acceptance/rm-a4d2e-server.mjs';
import {readPilotCatalogDigest,pilotCatalogDigestExpression} from '../acceptance/rm-a4d2e-server-witness.mjs';

const root=process.env.RM_A4D2E_COMMONPLACE_ROOT;
if(process.env.RM_A4D2E_SERVER_REQUIRED==='1')assert.ok(root,'RM_A4D2E_COMMONPLACE_ROOT is required for the integrated server job');

test('D2E catalog digest adapter accepts one exact result from psql and SQL-only output',async()=>{
 const digest='a1'.repeat(32),marker='D2E_CATALOG:'+digest;
 const expectedQuery="begin;set local timezone='UTC';set local search_path='';select 'D2E_CATALOG:'||"+pilotCatalogDigestExpression+';rollback;';
 for(const output of [marker,'BEGIN\nSET\nSET\n'+marker+'\nROLLBACK\n','BEGIN\r\nSET\r\nSET\r\n'+marker+'\r\nROLLBACK\r\n']){
  let calls=0;
  const result=await readPilotCatalogDigest(async query=>{calls++;assert.equal(query,expectedQuery);return output});
  assert.equal(result,digest);assert.equal(calls,1);
 }
});

test('D2E catalog digest adapter rejects missing, duplicate and malformed results',async()=>{
 const digest='a1'.repeat(32),marker='D2E_CATALOG:'+digest;
 for(const output of ['', 'BEGIN\nSET\nSET\n'+digest+'\nROLLBACK',marker+'\n'+marker,
  marker+'\nD2E_CATALOG:'+'b2'.repeat(32),marker+'\nD2E_CATALOG:invalid']){
  await assert.rejects(()=>readPilotCatalogDigest(async()=>output),/Exactly one D2E catalog digest result is required/);
 }
 for(const value of ['',digest.slice(1),digest+'0',digest.toUpperCase(),'g'.repeat(64),digest+' trailing-data']){
  await assert.rejects(()=>readPilotCatalogDigest(async()=>'BEGIN\nSET\nSET\nD2E_CATALOG:'+value+'\nROLLBACK'),/Malformed D2E catalog digest result/);
 }
 const transportError=new Error('Synthetic SQL transport failure');
 await assert.rejects(()=>readPilotCatalogDigest(async()=>{throw transportError}),error=>error===transportError);
});

test('D2E signed adaptation retains every original coordinated D2D check and cleanup byte',{skip:!root},async()=>{
 const {platform}=await verifyPilotServerSources(root),original=await readFile(join(platform,'acceptance/full-stack.mjs'),'utf8');
 const d2dUrl='file:///synthetic/rm-a4d2d-server-local.mjs',pilotUrl='file:///synthetic/rm-a4d2e-server-local.mjs';
 const adapted=adaptPilotSignedRunner(original,{d2dUrl,pilotUrl});
 assert.throws(()=>adaptPilotSignedRunner(original+'\n',{d2dUrl,pilotUrl}),/Unreviewed D2E signed runner/);
 const importLines='import {rmA4d2dServerAcceptance} from '+JSON.stringify(d2dUrl)+';\n'+'import {rmA4d2eServerAcceptance} from '+JSON.stringify(pilotUrl)+';\n';
 assert.ok(adapted.startsWith(importLines));
 const start=adapted.indexOf('    const roadmapD=await rmA4d2dServerAcceptance('),end=adapted.indexOf("    console.log('D RESULT '+JSON.stringify(result));",start);
 assert.ok(start>0&&end>start);
 const restored=(adapted.slice(0,start)+adapted.slice(end)).slice(importLines.length)
  .replace('RM-A4D2D + Roadmap D2D + RM-A4D2E qualification groups','RM-A4D2D staging client/server qualification groups');
 assert.equal(restored,original,'Only the explicit same-database continuation and accurate summary label may change');
 assert.match(adapted,/pilotActor:accounts[.]reviewExactA/);
 assert.match(adapted,new RegExp(PILOT_COMMONPLACE_COMMIT));
});

test('full pinned C3C and both D2D qualifications continue into actual guarded D2E preserve/release',{skip:!root,timeout:240_000},async t=>{
 const result=await runPilotSqlQualification(root,{onGroup:name=>t.diagnostic(name)});
 assert.equal(result.result.phase,'RM-A4D2E');assert.equal(result.result.groups,13);
 assert.equal(result.groups,78);assert.equal(result.result.disposableAccepted,false);
 assert.equal(result.result.productionQualified,false);assert.equal(result.result.projectionQualified,false);assert.equal(result.result.hostedAuthorized,false);
 assert.equal(result.result.admissionEnabled,false);assert.equal(result.result.activeHolds,0);assert.equal(result.result.finalCandidateState,'unresolved');
 assert.equal(result.result.originalRowsPreserved,true);assert.equal(result.result.catalogUnchanged,true);
 assert.equal(result.result.inventory.otherCandidatesUntouched,68);
 t.diagnostic(JSON.stringify({groups:result.groups,sqlCalls:result.sqlCalls,rpcCalls:result.rpcCalls,productionQualified:false}));
});
