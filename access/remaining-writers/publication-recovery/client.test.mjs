import {after,test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,copyFile,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {createHubAccounts} from '../../staging/hub-account.ts';
import {renderPublicationRecoveryContract} from './prepare-client.mjs';

// Execute the transformed real controller, with its original shared validator.
// The transport below isolates refusal proof handling; signed SQL/UI cases are
// separately qualified by the full package acceptance.
const workspace=await mkdtemp(join(tmpdir(),'rm-publication-recovery-contract-'));
after(()=>rm(workspace,{recursive:true,force:true}));
await writeFile(join(workspace,'publication-contract.ts'),await renderPublicationRecoveryContract());
await copyFile(new URL('../../staging/shared-writer-contract.ts',import.meta.url),join(workspace,'shared-writer-contract.ts'));
const {createPublications,PublicationRejected,publicationTarget}=await import(pathToFileURL(join(workspace,'publication-contract.ts')).href);
const A='38000000-0000-4000-8000-000000000001',B='38000000-0000-4000-8000-000000000002',task='38000000-0000-4000-8000-000000000003';
const storedKey='rm-publication-v1:'+A,foreignKey='rm-publication-v1:'+B;
const expectedRefusals=[
 'publication task changed','publication mirror changed','publication native address changed',
 'original suggestion cannot be replaced','live suggestion must be retained or explicitly replaced',
 'no live suggestion to synchronize','existing banner requires reconciliation','suggestion identity already used',
];
const reviewed={protocol:'roadmap.publication.v1',owner:A,revision:'00000000000000000000000000000001',suggestion:null,
 banner:{protocol:'roadmap.shared.v1',owner:A,target:publicationTarget,revision:null,record:null}};
const change={op:'publish',replace_reason:null,suggestion:{
 id:'publication-recovery-original',task:{board_id:'wf',item_key:'study/日本語',sub_id:'one',opaque:{keep:['original',null]}},
 rm_task_id:task,task_updated_at:'2026-12-08T00:00:00Z',title:'Original 日本語',level:'attacker',
 ctx:{nested:{original:true}},tone_step:1,say:'Keep the original request',until:'2026-12-08T01:00:00Z',
}};
function deferred(){let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}}
function fixture(){
 const values=new Map([[foreignKey,'foreign original bytes'],['rm-banner-legacy','legacy original bytes']]);
 const storage={get length(){return values.size},key:i=>[...values.keys()][i],getItem:k=>values.get(k)??null,
  setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
 const accounts=createHubAccounts();accounts.bind(A);
 let tail=Promise.resolve(),counter=10;
 let response=async()=>({data:null,error:{code:'PT409',message:expectedRefusals[0]}});
 const writes=[];
 const client={rpc:async(name,args)=>{
  if(name==='ga_roadmap_publication_read')return {data:structuredClone(reviewed),error:null};
  assert.equal(name,'ga_roadmap_publication_write');writes.push(structuredClone(args));return response();
 }};
 const locks={request:(_name,_options,work)=>{const p=tail.then(work);tail=p.catch(()=>{});return p}};
 const make=()=>createPublications({scope:accounts.scope(),client,storage,locks,legacyPending:()=>false,
  newId:()=> '38000000-0000-4000-8000-'+String(++counter).padStart(12,'0')});
 const api=make();
 return {api,make,accounts,values,storage,writes,response:fn=>response=fn,
  error:(code,message)=>response=async()=>({data:null,error:{code,message}}),
  raw:()=>storage.getItem(storedKey),all:()=>[...values.entries()],
  prepare:async()=>api.prepare(await api.read(),change)};
}
async function rejected(api,p){
 let refusal;await assert.rejects(api.run(p),error=>{refusal=error;return error instanceof PublicationRejected});return refusal;
}

test('publication recovery accepts only the eight named PT409 refusals and waits for explicit archive',async()=>{
 for(const message of expectedRefusals){
  const f=fixture(),p=await f.prepare();
  // A previous archived request and noncanonical original bytes must survive
  // the refusal. Only the explicit archive may serialize the updated slot.
  const prior={intent:{...structuredClone(p),requestId:'38000000-0000-4000-8000-000000000004'},resolution:'rejected'};
  const slot=JSON.parse(f.raw());slot.history=[prior];f.storage.setItem(storedKey,JSON.stringify(slot,null,2));
  const before=f.all();f.error('PT409',message);const refusal=await rejected(f.api,p);
  assert.equal(refusal.message,message);assert.deepEqual(f.all(),before);assert.deepEqual(f.api.pending(),p);
  assert.deepEqual(f.writes,[{p_expected_revision:p.expectedRevision,p_change:p.change,p_request_id:p.requestId}]);
  await f.api.keepRejected(refusal);
  assert.equal(f.api.pending(),null);assert.deepEqual(f.api.history(),[prior,{intent:p,resolution:'rejected'}]);
  assert.equal(f.values.get(foreignKey),'foreign original bytes');assert.equal(f.values.get('rm-banner-legacy'),'legacy original bytes');
  assert.equal(f.writes.length,1,'explicit archive must not send a replacement');
 }
});

test('publication recovery retains exact predecessor pairs without accepting generic serialization or near matches',async()=>{
 for(const [code,message] of [
  ...expectedRefusals.map(message=>['40001',message]),
  ['22023','invalid publication input bounds'],['22023','suggestion time requires review'],
 ]){
  const f=fixture(),p=await f.prepare(),before=f.all();f.error(code,message);
  await rejected(f.api,p);assert.deepEqual(f.all(),before);
 }
 for(const [code,message] of [
  ['40001','could not serialize access due to concurrent update'],['40001','publication receipt was not saved'],
  ['PT409','publication receipt was not saved'],['PT409','publication task changed '],['PT409','Publication task changed'],
  ['23505','publication task changed'],['PT409','suggestion time requires review'],['40001','legacy normalized answer requires reconciliation'],
 ]){
  const f=fixture(),p=await f.prepare(),before=f.all();f.error(code,message);
  await assert.rejects(f.api.run(p),error=>!(error instanceof PublicationRejected)&&/not confirmed/.test(error.message));
  await assert.rejects(f.api.keepRejected(new PublicationRejected(message)),/Exact publication rejection required/);
  assert.deepEqual(f.all(),before);assert.equal(f.writes.length,1);
 }
});

test('publication refusal proof cannot be forged, cloned or adopted by a reloaded controller',async()=>{
 const f=fixture(),p=await f.prepare(),before=f.all(),refusal=await rejected(f.api,p);
 for(const forged of [new PublicationRejected(refusal.message),Object.assign(new Error(refusal.message),{name:'PublicationRejected'}),{...refusal}])
  await assert.rejects(f.api.keepRejected(forged),/Exact publication rejection required/);
 const reload=f.make();await assert.rejects(reload.keepRejected(refusal),/Exact publication rejection required/);
 assert.deepEqual(f.all(),before);assert.deepEqual(reload.pending(),p);
 const freshProof=await rejected(reload,reload.pending());
 assert.deepEqual(f.writes[0],f.writes[1]);await reload.keepRejected(freshProof);
 assert.deepEqual(reload.history(),[{intent:p,resolution:'rejected'}]);
});

test('a refusal cannot archive saved bytes changed during the request or after the response',async()=>{
 const f=fixture(),p=await f.prepare(),entered=deferred(),release=deferred();
 f.response(async()=>{entered.resolve();await release.promise;return {data:null,error:{code:'PT409',message:expectedRefusals[0]}}});
 const flight=f.api.run(p);await entered.promise;
 const changed=f.raw()+'\n';f.storage.setItem(storedKey,changed);const afterExternalChange=f.all();release.resolve();
 await assert.rejects(flight,error=>!(error instanceof PublicationRejected)&&/Saved publication changed/.test(error.message));
 assert.deepEqual(f.all(),afterExternalChange);assert.deepEqual(f.api.pending(),p);
 f.error('PT409',expectedRefusals[0]);const refusal=await rejected(f.api,p);
 f.storage.setItem(storedKey,f.raw()+' ');const afterSecondChange=f.all();
 await assert.rejects(f.api.keepRejected(refusal),/Saved publication changed/);assert.deepEqual(f.all(),afterSecondChange);
});

test('account retirement during a refusal or before its archive retains the original owner slot',async()=>{
 const f=fixture(),p=await f.prepare(),before=f.all(),entered=deferred(),release=deferred();
 f.response(async()=>{entered.resolve();await release.promise;return {data:null,error:{code:'PT409',message:expectedRefusals[0]}}});
 const flight=f.api.run(p);await entered.promise;f.accounts.bind(B);f.accounts.bind(A);release.resolve();
 await assert.rejects(flight,error=>!(error instanceof PublicationRejected)&&/Account work stopped/.test(error.message));
 assert.deepEqual(f.all(),before);const resumed=f.make();assert.deepEqual(resumed.pending(),p);
 f.error('PT409',expectedRefusals[0]);const refusal=await rejected(resumed,p);
 f.accounts.bind(null);assert.throws(()=>resumed.keepRejected(refusal),/Account work stopped/);
 f.accounts.bind(A);await assert.rejects(f.make().keepRejected(refusal),/Exact publication rejection required/);
 assert.deepEqual(f.all(),before);
});

test('lost responses never grant rejection authority and reload retries the identical saved request',async()=>{
 for(const response of [
  async()=>{throw new TypeError('Failed to fetch')},
  async()=>({data:null,error:{code:'504',message:'Gateway timeout'}}),
 ]){
  const f=fixture(),p=await f.prepare(),before=f.all();f.response(response);
  await assert.rejects(f.api.run(p),error=>!(error instanceof PublicationRejected));
  assert.deepEqual(f.all(),before);await assert.rejects(f.api.keepRejected(new PublicationRejected(expectedRefusals[0])),/Exact publication rejection required/);
  const reload=f.make();assert.deepEqual(reload.pending(),p);f.error('PT409',expectedRefusals[0]);
  const proof=await rejected(reload,p);assert.deepEqual(f.writes[0],f.writes[1]);assert.deepEqual(f.all(),before);
  await reload.keepRejected(proof);assert.deepEqual(reload.history(),[{intent:p,resolution:'rejected'}]);
 }
});

test('publication renderer refuses any drift in its retained controller',async()=>{
 const retained=await readFile(new URL('../../staging/publication-contract.ts',import.meta.url),'utf8');
 await assert.rejects(renderPublicationRecoveryContract(retained+'\n'),/Retained publication contract drift/);
});
