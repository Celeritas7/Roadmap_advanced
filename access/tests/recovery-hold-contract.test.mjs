import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {classifyRecoveryEvidence as classify,evaluateRecoveryIntent as intent,presentationState} from '../acceptance/rm-a4d2b-recovery-contract.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
const addr=n=>({board_id:'fixture',item_key:'app:synthetic',sub_id:String(n),opaque:{version:1}});
const task=(id,tags=[],parentId=null,kind='task',owner='fixture-owner')=>({id,owner,kind,parentId,tags,rowDigest:hash(id)});
const link=n=>({id:'link-'+n,owner:'fixture-owner',taskId:'linked-'+n,address:addr(n),seq:n,orphaned:false,eventVerified:true});
const pair=n=>({owner:'fixture-owner',taskId:'linked-'+n',linkId:'link-'+n,address:addr(n),seq:n,evidenceVerified:true});
function fixture(){
 const tasks=[task('dx',['dx'],null,'group'),task('dx-retained',[],null,'group'),task('lang',['lang'],null,'group'),task('lang-retained',[],null,'group')];
 for(let n=1;n<=241;n++)tasks.push(task('linked-'+n,['wf',n<=229?'dx':'lang'],n<=229?'dx':'lang'));
 for(let n=1;n<=69;n++)tasks.push(task('candidate-'+n,['wf','dx'],n<=54?'dx':'dx-retained'));
 for(let n=1;n<=298;n++)tasks.push(task('personal-'+n,[],n%2?'lang-retained':'dx-retained'));
 tasks.push(task('other-owner-task',['wf'],null,'task','other-owner'));
 return {owner:'fixture-owner',snapshotVerified:true,writersFenced:true,guardsQualified:true,folderSelectionVerified:true,
 activationAuthorized:false,tasks,links:Array.from({length:241},(_,i)=>link(i+1)),pairs:[],holds:[]};
}
function hold(n){return {owner:'fixture-owner',taskId:'candidate-'+n,disposition:'preserve-only',approved:true,decisionId:'synthetic-decision-'+n,expectedDigest:hash('candidate-'+n),evidenceVerified:true,dependenciesClear:true,linkFree:true}}
const allPairs=()=>Array.from({length:241},(_,i)=>pair(i+1));
const allHolds=()=>Array.from({length:69},(_,i)=>hold(i+1));
const count=(r,state)=>[...r.states.values()].filter(x=>x===state).length;
const request=(kind,targetIds,extra={})=>({kind,targetIds,targetResolutionVerified:true,revisionVerified:true,...extra});
test('legacy links alone never qualify as checked pairs; all 310 tagged rows hold admission',()=>{
 const f=fixture(),before=structuredClone(f),r=classify(f);
 assert.equal(r.states.size,612);assert.equal(count(r,'unresolved'),310);assert.equal(count(r,'ordinary'),302);
 assert.equal(r.coverageReady,false);assert.equal(r.deliveryAllowed,false);assert.deepEqual(f,before);
});
test('single approved pilot preserves original row and leaves 68 unresolved even after all 241 hypothetical pairs',()=>{
 const f=fixture();f.pairs=allPairs();f.holds=[hold(1)];const before=structuredClone(f),r=classify(f);
 assert.equal(count(r,'paired'),241);assert.equal(count(r,'held'),1);assert.equal(count(r,'unresolved'),68);
 assert.equal(r.coverageReady,false);assert.equal(r.deliveryAllowed,false);
 assert.equal(presentationState(f,'candidate-1'),'read-only-preserved');
 assert.equal(presentationState(f,'candidate-2'),'read-only-reconciliation-required');
 assert.deepEqual(f,before);
});
test('hypothetical fully reviewed coverage is necessary but not activation; no automatic approval inferred',()=>{
 const f=fixture();f.pairs=allPairs();f.holds=allHolds();const r=classify(f);
 assert.equal(r.coverageReady,true);assert.equal(r.deliveryAllowed,false);
 for(const flag of ['writersFenced','guardsQualified','folderSelectionVerified']){
  assert.equal(classify({...f,activationAuthorized:true,[flag]:false}).deliveryAllowed,false,flag);
 }
 assert.equal(classify({...f,activationAuthorized:true}).deliveryAllowed,true);
 assert.equal(classify({...f,activationAuthorized:true,holds:f.holds.slice(1)}).deliveryAllowed,false);
});
test('held row refuses wrong owner, stale fingerprint, missing approval, dependencies, duplicate hold or fabricated source claims',()=>{
 for(const patch of [{owner:'other-owner'},{expectedDigest:hash('wrong')},{approved:false},{decisionId:''},{dependenciesClear:false},
 {linkFree:false},{evidenceVerified:false},{address:addr(1)},{sourceSeq:1},{pairId:'guessed'}]){
  const f=fixture();f.pairs=allPairs();f.holds=[{...hold(1),...patch}];assert.notEqual(classify(f).states.get('candidate-1'),'held',JSON.stringify(patch));
 }
 const f=fixture();f.holds=[hold(1),hold(1)];assert.equal(classify(f).states.get('candidate-1'),'conflict');
});
test('new authoritative link or private pair on a held task is a conflict; exact full address is required',()=>{
 const f=fixture();f.pairs=allPairs();f.holds=[hold(1)];
 f.links.push({...link(242),taskId:'candidate-1'});assert.equal(classify(f).states.get('candidate-1'),'conflict');
 f.links.pop();f.pairs.push({...pair(242),taskId:'candidate-1'});assert.equal(classify(f).states.get('candidate-1'),'conflict');
 f.pairs.pop();f.pairs[0]={...f.pairs[0],address:{...addr(1),opaque:{version:2}}};assert.equal(classify(f).states.get('linked-1'),'conflict');
});
test('foreign target, invalid link, duplicate source and missing owned target deny admission and writes',()=>{
 const f=fixture();f.pairs=allPairs();f.holds=allHolds();f.activationAuthorized=true;
 for(const bad of [{...link(242),owner:'other-owner',taskId:'candidate-1'},{...link(242),taskId:'absent'},
 {...link(242),address:addr(1)},{...link(242),address:{}},{...link(242),id:'link-1'}]){
  const broken={...f,links:[...f.links,bad]},r=classify(broken);
  assert.equal(r.deliveryAllowed,false);assert.equal(r.ordinaryWritesReady,false);
 }
});
test('ordinary edits and reference writes refuse protected targets, mixed batches, unknown targets and stale revisions',()=>{
 const f=fixture();f.pairs=allPairs();f.holds=[hold(1)];
 for(const kind of ['ordinary-write','reference-write']){
  assert.equal(intent(f,request(kind,['personal-1'])).allowed,true);
  for(const id of ['candidate-1','candidate-2','linked-1','other-owner-task','absent']){
   assert.equal(intent(f,request(kind,['personal-1',id])).allowed,false,id);
  }
 }
 assert.equal(intent(f,request('ordinary-write',['personal-1'],{revisionVerified:false})).allowed,false);
 assert.equal(intent(f,request('reference-write',['personal-1'],{targetResolutionVerified:false})).allowed,false);
});
test('folder move/delete and destination guards refuse protected descendants and foreign children',()=>{
 const f=fixture();f.pairs=allPairs();f.holds=[hold(1)];
 assert.equal(intent(f,request('structure-write',['dx'])).allowed,false);
 assert.equal(intent(f,request('structure-write',['dx-retained'])).allowed,false);
 assert.equal(intent(f,request('structure-write',['personal-1'],{destinationId:'candidate-1'})).allowed,false);
 assert.equal(intent(f,request('structure-write',['lang-retained'])).allowed,true);
 f.tasks.push(task('foreign-child',[],'lang-retained','task','other-owner'));
 assert.equal(intent(f,request('structure-write',['lang-retained'])).allowed,false);
});
test('checked mirror operations do not accept held task, native task, unresolved target or unauthorized activation',()=>{
 const f=fixture();f.pairs=allPairs();f.holds=allHolds();
 assert.equal(intent(f,request('checked-mirror-write',['linked-1'])).allowed,false);
 f.activationAuthorized=true;
 assert.equal(intent(f,request('checked-mirror-write',['linked-1'])).allowed,true);
 for(const id of ['candidate-1','personal-1','absent'])assert.equal(intent(f,request('checked-mirror-write',[id])).allowed,false);
 assert.equal(intent(f,request('ordinary-write',['linked-1'])).allowed,false);
});
test('offline or missing hold evidence never becomes an ordinary actionable task',()=>{
 const f=fixture();f.holds=[hold(1)];
 for(const changed of [{snapshotVerified:false},{holds:undefined},{guardsQualified:false},{writersFenced:false}]){
  const bad={...f,...changed};
  assert.equal(intent(bad,request('ordinary-write',['personal-1'])).allowed,false);
  assert.equal(presentationState(bad,'candidate-1'),'read-only-evidence-unavailable');
 }
});
test('pinned Roadmap consumer and rehearsal source blobs remain unchanged',async()=>{
 const pins=JSON.parse(await readFile(new URL('../acceptance/rm-a4d2b-source-pins.json',import.meta.url),'utf8'));
 for(const [path,expected] of Object.entries(pins.roadmap)){
  const bytes=await readFile(new URL('../../'+path,import.meta.url));
  const actual=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
  assert.equal(actual,expected,path+' changed: review the hold guard matrix before updating pin');
 }
});
