// A review of prerequisites. This module has no installation or network adapter.
import {CUTOVER_SOURCE_PINS} from './source-verification.mjs';
import {assessCatalogReview} from './catalog-review.mjs';
import {assessFolderSelection,createPendingFolderSelection} from './folder-selection.mjs';
import {NATIVE_GAPS,NATIVE_INSTALLATION_ORDER} from './native-gaps.mjs';

export const CUTOVER_AUTHORITY=Object.freeze({
  productionQualified:false,hostedExecutionAllowed:false,executionAllowed:false,
  installationAllowed:false,deploymentAllowed:false,activationAllowed:false,
  pairAdoptionAllowed:false,receiptSynthesisAllowed:false,admissionEnabled:false,
});
const falseKeys=new Set([...Object.keys(CUTOVER_AUTHORITY),'authorized','approvalGranted',
  'installedClosureVerified','hostedCatalogVerified','sourceIdentityEstablished',
  'checkedPairsEstablished','pairInstallationAuthorized','receiptCreationAuthorized']);
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&
  [Object.prototype,null].includes(Object.getPrototypeOf(x))&&Object.values(Object.getOwnPropertyDescriptors(x)).every(d=>'value'in d);
const exact=(value,keys)=>object(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const freeze=value=>{if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value)}return value};
const pinsMatch=p=>object(p)&&p.roadmap===CUTOVER_SOURCE_PINS.roadmap&&p.commonplace===CUTOVER_SOURCE_PINS.commonplace&&Object.keys(p).length===2;
const count=n=>Number.isSafeInteger(n)&&n>=0&&n<=100000;
const countKeys=['productionFiles','handoffFiles','candidateFiles','productionSites','handoffSites','candidateSites',
  'externalScriptSites','reviewedFiles','unreviewedFiles'];
const safeCounts=value=>exact(value,countKeys)&&countKeys.every(key=>count(value[key]));
const sourceKeys=['schemaVersion','sourcePins','sourceContractSha256','roadmapInputCount','commonplaceInputCount',
  'sourceFilesVerified','hostedCatalogVerified','installedClosureVerified'];
const writerKeys=['schemaVersion','phase','sourcePins','sourceReviewComplete','installedClosureVerified','authority',
  'counts','files','reviewBlockers','cutoverBlockers'];
const writerAuthorityKeys=Object.keys(CUTOVER_AUTHORITY).filter(key=>key!=='executionAllowed');
function noAuthority(value){
  const seen=new Set();let nodes=0;
  function visit(x,depth){
    if(depth>64||++nodes>100000)return false;
    if(x===null||typeof x!=='object')return true;
    if(seen.has(x))return false;seen.add(x);
    for(const [key,item]of Object.entries(x)){
      if(falseKeys.has(key)&&item!==false)return false;
      if(!visit(item,depth+1))return false;
    }
    seen.delete(x);return true;
  }
  return visit(value,0);
}

export const CUTOVER_REVIEW_STAGES=freeze([
  {id:'source-review',label:'Review the exact candidate and prerequisite sources',dependsOn:[],files:[]},
  {id:'current-catalog',label:'Separately approve and capture current metadata',dependsOn:['source-review'],files:['access/readiness/catalog-preflight.sql']},
  {id:'native-contracts',label:'Implement and qualify additive native contracts and recovery guards',dependsOn:['source-review'],files:[]},
  {id:'caller-and-folder-review',label:'Resolve actual callers and explicit destination contracts',dependsOn:['current-catalog','native-contracts'],files:[]},
  {id:'private-recovery-evidence',label:'Review current D2E and D3 facts and individual dispositions',dependsOn:['current-catalog'],files:[]},
  {id:'installation-candidate',label:'Prepare one exact compatible installation and containment candidate',dependsOn:['caller-and-folder-review','private-recovery-evidence'],files:[]},
  {id:'backup-and-quiescence',label:'Verify recovery evidence and contain affected in-flight writers',dependsOn:['installation-candidate'],files:[]},
  {id:'explicit-cutover-approval',label:'Obtain approval of exact operations, order and stop conditions',dependsOn:['backup-and-quiescence'],files:[]},
  {id:'approved-a5c-operations',label:'Perform only individually approved recovery, installation and deployment',dependsOn:['explicit-cutover-approval'],files:[]},
  {id:'device-and-roundtrip-acceptance',label:'Complete A6 devices and A7 completion, reminder and final decision',dependsOn:['approved-a5c-operations'],files:[]},
]);

/** Dependency review only. Accepted arrays never become executable plans. */
export function validateReviewStages(stages){
  if(!Array.isArray(stages)||!stages.length||stages.length>64)return false;
  const ids=new Set();
  for(const stage of stages){
    if(!object(stage)||Object.keys(stage).sort().join(',')!=='dependsOn,files,id,label'||
      typeof stage.id!=='string'||!/^[a-z][a-z0-9-]{0,80}$/.test(stage.id)||ids.has(stage.id)||
      typeof stage.label!=='string'||!stage.label.trim()||stage.label.length>240||
      !Array.isArray(stage.dependsOn)||new Set(stage.dependsOn).size!==stage.dependsOn.length||
      !Array.isArray(stage.files)||stage.files.some(path=>typeof path!=='string'||path.startsWith('/')||path.includes('\\')||path.split('/').some(part=>!part||part==='.'||part==='..')))return false;
    ids.add(stage.id);
  }
  const ordered=new Set();
  for(const stage of stages){
    if(stage.dependsOn.some(id=>!ordered.has(id)))return false;
    ordered.add(stage.id);
  }
  return true;
}

const messages=Object.freeze({
  REVIEW_INPUT_INVALID:'The review inputs contain missing, malformed or unreviewed fields.',
  SOURCE_EVIDENCE_REQUIRED:'Verify the pinned repository inputs before preparing the review package.',
  WRITER_REVIEW_REQUIRED:'Every in-scope source file and discovered call site needs its exact reviewed disposition.',
  AUTHORITY_CLAIM_REFUSED:'An input claimed authority that this review cannot grant.',
  CATALOG_CAPTURE_REQUIRED:'Current separately approved hosted metadata has not been established.',
  CATALOG_OBSERVATION_ONLY:'Imported catalog bytes are an unverified observation, not proof of installation.',
  NATIVE_CONTRACTS_MISSING:'The five native operation gaps require additive contracts, history and guard qualification.',
  INSTALLED_WRITER_CLOSURE_UNPROVEN:'Old clients, effective privileges, dynamic or privileged writers and live external scripts remain unqualified.',
  EXACT_FOLDER_ROUTES_REQUIRED:'Private destination choices need exact server routing contracts; existing title/tag inference remains.',
  PRIVATE_RECOVERY_EVIDENCE_REQUIRED:'Real D2E pilot and all D3 link/disposition evidence remain separately required.',
  INSTALLATION_CANDIDATE_REQUIRED:'The disposable protection prototypes and reference SQL are not an approved production installer.',
  EXPLICIT_APPROVAL_REQUIRED:'Exact hosted operations and their stop conditions require a separate approval.',
  DEVICE_ACCEPTANCE_REQUIRED:'A6 and A7 device, completion and reminder acceptance remain open.',
  REVIEW_ORDER_INVALID:'The source dependency review changed or has an unresolved ordering dependency.',
});

export function assessCutoverReadiness(input={},options={}){
  const inputValid=object(input)&&Object.keys(input).every(key=>['sourceEvidence','writerReview','catalogReport','folderManifest','folderEvidence'].includes(key));
  const {sourceEvidence=null,writerReview=null,catalogReport=null,folderManifest=null,folderEvidence=null}=inputValid?input:{};
  const blockers=new Map(),add=code=>blockers.set(code,{code,message:messages[code]});
  if(!inputValid)add('REVIEW_INPUT_INVALID');
  let sourceReady=false,writerReady=false,authoritySafe=true;
  try{
    authoritySafe=inputValid&&noAuthority({sourceEvidence,writerReview,catalogReport,folderManifest,folderEvidence});
    if(!authoritySafe)add('AUTHORITY_CLAIM_REFUSED');
    sourceReady=authoritySafe&&exact(sourceEvidence,sourceKeys)&&sourceEvidence.schemaVersion===1&&pinsMatch(sourceEvidence.sourcePins)&&
      sourceEvidence.sourceFilesVerified===true&&sourceEvidence.hostedCatalogVerified===false&&sourceEvidence.installedClosureVerified===false&&
      typeof sourceEvidence.sourceContractSha256==='string'&&/^[a-f0-9]{64}$/.test(sourceEvidence.sourceContractSha256)&&
      count(sourceEvidence.roadmapInputCount)&&sourceEvidence.roadmapInputCount>0&&count(sourceEvidence.commonplaceInputCount)&&sourceEvidence.commonplaceInputCount>0;
    writerReady=authoritySafe&&exact(writerReview,writerKeys)&&writerReview.schemaVersion===1&&writerReview.phase==='RM-A5B'&&pinsMatch(writerReview.sourcePins)&&
      writerReview.sourceReviewComplete===true&&writerReview.installedClosureVerified===false&&
      exact(writerReview.authority,writerAuthorityKeys)&&writerAuthorityKeys.every(key=>writerReview.authority[key]===false)&&
      safeCounts(writerReview.counts)&&writerReview.counts.unreviewedFiles===0&&
      Array.isArray(writerReview.files)&&Array.isArray(writerReview.reviewBlockers)&&writerReview.reviewBlockers.length===0&&Array.isArray(writerReview.cutoverBlockers);
  }catch{authoritySafe=false;add('AUTHORITY_CLAIM_REFUSED')}
  if(!sourceReady)add('SOURCE_EVIDENCE_REQUIRED');if(!writerReady)add('WRITER_REVIEW_REQUIRED');
  const pending=createPendingFolderSelection();
  let folderReview,catalogReview;
  try{folderReview=assessFolderSelection(authoritySafe?(folderManifest??pending.manifest):pending.manifest,authoritySafe?folderEvidence:null,options)}
  catch{folderReview=assessFolderSelection(pending.manifest,null,{now:NaN})}
  try{catalogReview=assessCatalogReview(authoritySafe?catalogReport:null,options)}
  catch{catalogReview=assessCatalogReview(null,{now:NaN})}
  add(catalogReview.validReport?'CATALOG_OBSERVATION_ONLY':'CATALOG_CAPTURE_REQUIRED');
  for(const code of ['NATIVE_CONTRACTS_MISSING','INSTALLED_WRITER_CLOSURE_UNPROVEN','EXACT_FOLDER_ROUTES_REQUIRED',
    'PRIVATE_RECOVERY_EVIDENCE_REQUIRED','INSTALLATION_CANDIDATE_REQUIRED','EXPLICIT_APPROVAL_REQUIRED','DEVICE_ACCEPTANCE_REQUIRED'])add(code);
  const orderingValid=validateReviewStages(CUTOVER_REVIEW_STAGES)&&validateReviewStages(NATIVE_INSTALLATION_ORDER);
  if(!orderingValid)add('REVIEW_ORDER_INVALID');
  const packageReadyForReview=sourceReady&&writerReady&&orderingValid;
  // Child assessments are deliberately reduced here. Private account/root/row
  // identities remain in their separately retained inputs and private reports.
  return freeze({
    schemaVersion:1,phase:'RM-A5B',protocol:'rm-a5b-cutover-review-v1',sourcePins:CUTOVER_SOURCE_PINS,
    profile:'repository-prerequisite-review',status:'NO_GO',packageReadyForReview,
    sourceReview:{verified:sourceReady,roadmapInputs:sourceReady?sourceEvidence.roadmapInputCount:0,commonplaceInputs:sourceReady?sourceEvidence.commonplaceInputCount:0},
    writers:{sourceReviewComplete:writerReady,counts:writerReady?Object.fromEntries(countKeys.map(key=>[key,writerReview.counts[key]])):{},installedClosureVerified:false},
    catalog:{validReport:catalogReview.validReport===true,metadataComplete:catalogReview.metadataComplete===true,provenance:'not-established',installedClosureVerified:false},
    folders:{evidenceReady:folderReview.evidenceReady===true,reviewComplete:folderReview.reviewComplete===true,
      exactRoutingImplemented:false,privateIdentitiesIncluded:false},
    nativeGaps:NATIVE_GAPS,referenceDependencyStages:NATIVE_INSTALLATION_ORDER,reviewStages:CUTOVER_REVIEW_STAGES,
    blockers:[...blockers.values()],approvalGranted:false,readyForCutover:false,authority:CUTOVER_AUTHORITY,
  });
}
