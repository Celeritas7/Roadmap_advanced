import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {adaptReconciliationSignedRunner,runReconciliationSqlQualification,verifyReconciliationServerSources,
 RECONCILIATION_COMMONPLACE_COMMIT,RECONCILIATION_ROADMAP_COMMIT} from '../acceptance/rm-a4d3-server.mjs';
import {parseReconciliationEvidence,MAX_RECONCILIATION_EVIDENCE_BYTES} from '../acceptance/rm-a4d3-server-local.mjs';

const root=process.env.RM_A4D3_COMMONPLACE_ROOT;
if(process.env.RM_A4D3_SERVER_REQUIRED==='1')assert.ok(root,'RM_A4D3_COMMONPLACE_ROOT is required for the integrated server job');

test('D3 evidence adapter preserves PostgreSQL row text through psql and SQL-only framing',()=>{
 const value={protocol:'rm-a4d3-reconciliation-evidence-v1',row:{before_image:'{"seq": 9100000000000001, "opaque": {"n": 9007199254740993}}'}},marker='D3_EVIDENCE:'+JSON.stringify(value);
 for(const output of [marker,'BEGIN\nSET\nSET\nSET\nSET\nDO\n'+marker+'\nROLLBACK\n','BEGIN\r\n'+marker+'\r\nROLLBACK\r\n'])assert.deepEqual(parseReconciliationEvidence(output),value);
 for(const output of ['',JSON.stringify(value),marker+'\n'+marker,marker+'\nD3_EVIDENCE:{}'])assert.throws(()=>parseReconciliationEvidence(output),/Exactly one D3 evidence result is required/);
 for(const value of ['null','[]','false','123','{broken'])assert.throws(()=>parseReconciliationEvidence('D3_EVIDENCE:'+value),/Malformed D3 evidence result/);
 assert.throws(()=>parseReconciliationEvidence('BEGIN\nD3_EVIDENCE_LIMIT:bytes\nROLLBACK'),/D3 evidence byte limit exceeded/);
 assert.throws(()=>parseReconciliationEvidence('é'.repeat(MAX_RECONCILIATION_EVIDENCE_BYTES/2+1)),/D3 evidence byte limit exceeded/);
});

test('D3 signed adaptation preserves the complete original D2E/C3C execution and cleanup bytes',{skip:!root},async()=>{
 const {platform}=await verifyReconciliationServerSources(root),original=await readFile(join(platform,'acceptance/full-stack.mjs'),'utf8');
 const urls={d2dUrl:'file:///synthetic/rm-a4d2d-server-local.mjs',pilotUrl:'file:///synthetic/rm-a4d2e-server-local.mjs',reconciliationUrl:'file:///synthetic/rm-a4d3-server-local.mjs',reportUrl:'file:///synthetic/render-rm-a4d3-reconciliation.mjs'};
 const adapted=adaptReconciliationSignedRunner(original,urls);
 assert.throws(()=>adaptReconciliationSignedRunner(original+'\n',urls),/Unreviewed D3 signed runner/);
 const importLines='import {rmA4d2dServerAcceptance} from '+JSON.stringify(urls.d2dUrl)+';\n'+
  'import {rmA4d2eServerAcceptance} from '+JSON.stringify(urls.pilotUrl)+';\n'+
  'import {rmA4d3ServerAcceptance} from '+JSON.stringify(urls.reconciliationUrl)+';\n'+
  'import {renderD3Report,parseD3Output,baseline as companionD3Baseline} from '+JSON.stringify(urls.reportUrl)+';\n';
 assert.ok(adapted.startsWith(importLines));
 const start=adapted.indexOf('    const roadmapD=await rmA4d2dServerAcceptance('),end=adapted.indexOf("    console.log('E RESULT '+JSON.stringify(result));",start);
 assert.ok(start>0&&end>start);
 const restored=(adapted.slice(0,start)+adapted.slice(end)).slice(importLines.length)
  .replace('Commonplace C3C/D2D/D2E/D3 report + Roadmap D2D/D2E/D3 qualification groups','RM-A4D2E exact-ID preservation qualification groups');
 assert.equal(restored,original,'Only the explicit continuation and accurate combined summary may change');
 assert.match(adapted,/c3cResult:result[.]server[.]server/);assert.match(adapted,/companionResult:result[.]server,d2dResult:roadmapD/);
 assert.match(adapted,/pilotActor:accounts[.]reviewExactA/);assert.match(adapted,/reconciliationActor:accounts[.]reviewExactB/);
 assert.match(adapted,/companionD3:\{renderD3Report,parseD3Output,baseline:companionD3Baseline\}/);
 for(const pin of [RECONCILIATION_COMMONPLACE_COMMIT,RECONCILIATION_ROADMAP_COMMIT,'99f2464347106028f64924a24d7c18aa07f7eea3','c7e755a7b76e22ff98422b690afcd591a1b411f7'])assert.ok(adapted.includes(pin));
});

test('full pinned C3C and both D2D/D2E qualifications continue into read-only D3 reconciliation',{skip:!root,timeout:360_000},async t=>{
 const result=await runReconciliationSqlQualification(root,{onGroup:name=>t.diagnostic(name)});
 assert.equal(result.result.phase,'RM-A4D3');assert.equal(result.result.groups,14);assert.equal(result.groups,101);
 assert.equal(result.result.actualServerBaseline,RECONCILIATION_COMMONPLACE_COMMIT);
 assert.equal(result.result.declaredPredecessorBaselines.roadmapD2E,'c7e755a7b76e22ff98422b690afcd591a1b411f7');
 assert.equal(result.result.disposableAccepted,false);assert.equal(result.result.productionQualified,false);assert.equal(result.result.projectionQualified,false);
 assert.equal(result.result.executionAuthorized,false);assert.equal(result.result.pairInstallationAuthorized,false);assert.equal(result.result.admissionEnabled,false);
 assert.equal(result.result.mappingsPrepared,241);assert.equal(result.result.individualDispositions,69);
 assert.equal(result.result.inventory.retainedUnrelatedRows,2);
 assert.equal(result.result.companionD3Report.status,'HOLD_REVIEW_ONLY');assert.equal(result.result.companionD3Report.mode,'checked');
 assert.equal(result.result.companionD3Report.missingCheckedPairs,241);assert.equal(result.result.companionD3Report.sourceBaseline,RECONCILIATION_COMMONPLACE_COMMIT);
 assert.equal(result.result.companionD3Report.declaredBaselines.commonplace,'5ec5e894614b1676b7943f4b1436e96a4c4b15ad');
 for(const flag of ['productionQualified','pairAdmissionAuthorized','receiptCreationAuthorized'])assert.equal(result.result.companionD3Report[flag],false);
 assert.equal(result.result.newPairs,0);assert.equal(result.result.newReceipts,0);assert.equal(result.result.newHolds,0);assert.equal(result.result.activeAdmissionRows,0);
 assert.equal(result.result.originalRowsPreserved,true);assert.equal(result.result.catalogUnchanged,true);
 t.diagnostic(JSON.stringify({groups:result.groups,sqlCalls:result.sqlCalls,rpcCalls:result.rpcCalls,productionQualified:false,executionAuthorized:false}));
});
