import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assessCutoverReadiness,CUTOVER_AUTHORITY,CUTOVER_REVIEW_STAGES,validateReviewStages} from '../readiness/cutover-plan.mjs';
import {CUTOVER_SOURCE_PINS} from '../readiness/source-verification.mjs';

const source=()=>({schemaVersion:1,sourcePins:{...CUTOVER_SOURCE_PINS},sourceContractSha256:'a'.repeat(64),
  roadmapInputCount:246,commonplaceInputCount:234,sourceFilesVerified:true,hostedCatalogVerified:false,installedClosureVerified:false});
const writers=()=>({schemaVersion:1,phase:'RM-A5B',sourcePins:{...CUTOVER_SOURCE_PINS},sourceReviewComplete:true,
  installedClosureVerified:false,authority:Object.fromEntries(Object.entries(CUTOVER_AUTHORITY).filter(([key])=>key!=='executionAllowed')),counts:{productionFiles:2,handoffFiles:1,candidateFiles:2,
    productionSites:3,handoffSites:1,candidateSites:3,externalScriptSites:2,reviewedFiles:5,unreviewedFiles:0},
  files:[],reviewBlockers:[],cutoverBlockers:[{code:'INSTALLED_CLOSURE_UNVERIFIED'}]});
const prepared=()=>({sourceEvidence:source(),writerReview:writers()});
function remainsClosed(result){
  assert.equal(result.status,'NO_GO');assert.equal(result.readyForCutover,false);assert.equal(result.approvalGranted,false);
  assert.ok(Object.values(result.authority).every(value=>value===false));
  assert.equal(result.writers.installedClosureVerified,false);assert.equal(result.catalog.installedClosureVerified,false);
  assert.equal(result.folders.exactRoutingImplemented,false);
}

test('A5B missing inputs stay blocked and a source-complete package is still never cutover approval',()=>{
  const missing=assessCutoverReadiness();remainsClosed(missing);assert.equal(missing.packageReadyForReview,false);
  assert.ok(missing.blockers.some(x=>x.code==='SOURCE_EVIDENCE_REQUIRED'));
  const result=assessCutoverReadiness(prepared());remainsClosed(result);assert.equal(result.packageReadyForReview,true);
  assert.deepEqual(result.nativeGaps.map(gap=>gap.id),['ordinary-completion','resources','log-deletion','settings','explicit-capture']);
  for(const code of ['CATALOG_CAPTURE_REQUIRED','NATIVE_CONTRACTS_MISSING','INSTALLED_WRITER_CLOSURE_UNPROVEN',
    'EXACT_FOLDER_ROUTES_REQUIRED','PRIVATE_RECOVERY_EVIDENCE_REQUIRED','EXPLICIT_APPROVAL_REQUIRED','DEVICE_ACCEPTANCE_REQUIRED'])
    assert.ok(result.blockers.some(x=>x.code===code),code);
  assert.ok(Object.isFrozen(result)&&Object.isFrozen(result.nativeGaps)&&Object.isFrozen(result.reviewStages));
});

test('source changes, unknown sites and invalid count evidence cannot become completed repository review',()=>{
  const changes=[
    value=>{value.sourceEvidence.sourcePins.commonplace='f'.repeat(40)},
    value=>{value.sourceEvidence.sourceContractSha256=null},
    value=>{value.writerReview.sourcePins.roadmap='0'.repeat(40)},
    value=>{value.writerReview.reviewBlockers.push({code:'EXTRA_SOURCE'})},
    value=>{value.writerReview.counts.unreviewedFiles=1},
    value=>{value.writerReview.counts.productionSites=Infinity},
    value=>{value.writerReview.sourceReviewComplete=false},
  ];
  for(const change of changes){const input=prepared();change(input);const result=assessCutoverReadiness(input);remainsClosed(result);assert.equal(result.packageReadyForReview,false)}
});

test('every forged authority flag, nested claim and cyclic input refuses without retaining private input',()=>{
  for(const flag of [...Object.keys(CUTOVER_AUTHORITY),'authorized','installedClosureVerified','sourceIdentityEstablished']){
    const input=prepared();input.catalogReport={authority:{[flag]:true},private:'DO_NOT_COPY_PRIVATE_INPUT'};
    const result=assessCutoverReadiness(input);remainsClosed(result);assert.equal(result.packageReadyForReview,false);
    assert.ok(result.blockers.some(x=>x.code==='AUTHORITY_CLAIM_REFUSED'));
    assert.ok(!JSON.stringify(result).includes('DO_NOT_COPY_PRIVATE_INPUT'));
  }
  const cycle={};cycle.self=cycle;
  const result=assessCutoverReadiness({...prepared(),folderEvidence:cycle});remainsClosed(result);
  assert.equal(result.packageReadyForReview,false);
  for(const options of [null,false,{now:NaN},{maxAgeMs:Infinity}])remainsClosed(assessCutoverReadiness(prepared(),options));
});

test('installation review rejects missing, duplicate, circular and reordered prerequisite stages',()=>{
  assert.equal(validateReviewStages(CUTOVER_REVIEW_STAGES),true);
  const copy=()=>structuredClone(CUTOVER_REVIEW_STAGES);
  const variants=[];
  let stages=copy();stages[0].dependsOn=['approved-a5c-operations'];variants.push(stages);
  stages=copy();stages[1].id=stages[0].id;variants.push(stages);
  stages=copy();stages[2].dependsOn=['unknown'];variants.push(stages);
  stages=copy();[stages[7],stages[8]]=[stages[8],stages[7]];variants.push(stages);
  stages=copy();stages[0].files=['../../unreviewed.sql'];variants.push(stages);
  stages=copy();stages[8].execute=true;variants.push(stages);
  for(const variant of variants)assert.equal(validateReviewStages(variant),false);
  assert.equal(validateReviewStages([]),false);
});

test('a summary never copies supplied folder identities or mutates reviewed source data',()=>{
  const input=prepared(),before=structuredClone(input);
  const result=assessCutoverReadiness({...input,folderManifest:{owner_id:'a5b00000-0000-4000-8000-000000009999',private:'PRIVATE_FOLDER_TITLE'}});
  remainsClosed(result);assert.equal(result.folders.privateIdentitiesIncluded,false);
  assert.ok(!JSON.stringify(result).includes('a5b00000-0000-4000-8000-000000009999'));
  assert.ok(!JSON.stringify(result).includes('PRIVATE_FOLDER_TITLE'));
  assert.deepEqual(input,before);assert.equal(Object.isFrozen(input.writerReview.counts),false);
});

test('unknown numeric count keys and unknown report fields refuse without leaking private keys',()=>{
  const changes=[
    input=>{input.writerReview.counts.SYNTHETIC_PRIVATE_IDENTIFIER=1},
    input=>{input.writerReview.SYNTHETIC_PRIVATE_IDENTIFIER=1},
    input=>{input.sourceEvidence.SYNTHETIC_PRIVATE_IDENTIFIER=1},
    input=>{input.SYNTHETIC_PRIVATE_IDENTIFIER=1},
  ];
  for(const change of changes){const input=prepared();change(input);const result=assessCutoverReadiness(input);
    remainsClosed(result);assert.equal(result.packageReadyForReview,false);assert.ok(!JSON.stringify(result).includes('SYNTHETIC_PRIVATE_IDENTIFIER'))}
  for(const input of [null,false,[],42]){const result=assessCutoverReadiness(input);remainsClosed(result);assert.equal(result.packageReadyForReview,false)}
});
