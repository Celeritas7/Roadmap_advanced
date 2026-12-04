import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {createCandidateAccountLifecycle} from '../client/account-lifecycle.ts';
import {createNativeCompletion,protocol,readRoute,writeRoute} from '../native-completion/controller.mjs';

const A='10000000-0000-4000-8000-000000000001',B='10000000-0000-4000-8000-000000000002';
const taskId='10000000-0000-4000-8000-000000000003',stamp='2026-12-04T01:02:03.123456+00:00',later='2026-12-04T01:02:04.123456+00:00';
export function memory(){const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k),m}}
export function ready(account,owner=A,token='synthetic-a'){
 if(account.owner()!==owner||account.snapshot().status==='loading'||!account.owner())account.observeSession({user:{id:owner},access_token:token});
 const l=account.beginRead();account.markReady(l);
}
export function transport(invoke){
 return {rpc(name,args){
  let bearer,signal;
  const builder={setHeader(k,v){assert.equal(k,'Authorization');bearer=v;return builder},abortSignal(s){signal=s;return builder},
   then(resolve,reject){return Promise.resolve().then(()=>{assert.ok(bearer&&signal&&!signal.aborted);return invoke(name,args,bearer)}).then(resolve,reject)}};
  return builder;
 }};
}
export function interlock(){
 let busy=false;
 return async(owner,work)=>{assert.ok(owner);if(busy)throw Error('Writer busy');busy=true;try{return await work()}finally{busy=false}};
}
const row=(done=false,updated_at=stamp)=>({id:taskId,parent_id:null,title:'Synthetic task',done,kind:'task',position:0,expanded:true,tags:[],streak:0,streak_day:null,created_at:stamp,updated_at});
function suggestion(doneAt=null){
 const before_image=JSON.stringify({id:'exact-suggestion',user_id:A,rm_task_id:taskId,task:{board_id:'rm',item_key:'rm:root',sub_id:taskId},done_at:doneAt,opaque:'KEEP'}).replace('"KEEP"','9007199254740993');
 return {id:'exact-suggestion',revision:createHash('sha256').update(before_image).digest('hex'),before_image};
}
function fixture(){
 const account=createCandidateAccountLifecycle(),storage=memory(),calls=[],applied=[],locks=interlock();
 ready(account);
 let current=row(),s=suggestion(),receipt=null,lose=false,refuseApply=false,mutateReply=null,blocked=false,rotate=false;
 const client=transport(async(name,args,bearer)=>{
  assert.equal(bearer,'Bearer synthetic-a');calls.push({name,args:structuredClone(args)});
  if(name===readRoute)return {error:null,data:{protocol,task:current,suggestion:args.p_suggestion_id===null?null:s}};
  assert.equal(name,writeRoute);
  const replayed=!!receipt&&receipt.p_request_id===args.p_request_id;
  if(replayed)assert.deepEqual(args,receipt);
  else{receipt=structuredClone(args);current=row(args.p_done,later);if(args.p_suggestion.mode==='exact')s=suggestion(later)}
  const result={protocol,request_id:args.p_request_id,replayed,original_task_changed:true,original_suggestion_changed:args.p_suggestion.mode==='exact',suggestion_mode:args.p_suggestion.mode,task:current,suggestion:args.p_suggestion.mode==='exact'?s:null};
  if(rotate){account.observeSession({user:{id:A},access_token:'new-token'},'TOKEN_REFRESHED')}
  if(lose){lose=false;throw Error('lost response')}
  return {data:mutateReply?mutateReply(result):result,error:null};
 });
 const create=()=>createNativeCompletion({account,client,storage,requestId:randomUUID,exclusive:locks,
  assertTarget(){if(blocked)throw Error('Protected target')},acceptCurrent(result){if(refuseApply)return false;applied.push(result);return true}});
 return {account,storage,calls,applied,create,setLose:()=>lose=true,setApply:value=>refuseApply=value,setReply:f=>mutateReply=f,
  setBlocked:v=>blocked=v,setRotate:()=>rotate=true,setCurrent:r=>current=r};
}
test('exact suggestion is explicitly reviewed, retained as opaque bytes, and persisted before any send',async()=>{
 const f=fixture(),c=f.create();
 await assert.rejects(()=>c.review(taskId),/not confirmed/);
 const review=await c.review(taskId,{mode:'exact',id:'exact-suggestion'});
 assert.match(review.suggestion.before_image,/9007199254740993/);
 await assert.rejects(()=>c.prepare(review,false));
 const p=await c.prepare(review,true);
 assert.equal(f.calls.length,1);
 assert.equal(p.suggestion.expected_revision,review.suggestion.revision);
 assert.equal(c.pending().requestId,p.requestId);
 assert.equal(f.storage.m.size,1);
 const result=await c.send(p.requestId);
 assert.equal(result.task.done,true);assert.equal(result.suggestion.doneAt,later);assert.equal(f.storage.m.size,0);
 assert.equal(f.applied.length,1);
});
test('uncertainty survives reload; retry sends exact bytes and accepts newer current state, never historical done',async()=>{
 const f=fixture(),c=f.create(),p=await c.prepare(await c.review(taskId,{mode:'none'}),true);
 const raw=[...f.storage.m.values()][0];f.setLose();
 await assert.rejects(()=>c.send(p.requestId),/lost response/);
 assert.equal([...f.storage.m.values()][0],raw);assert.equal(f.applied.length,0);
 f.setCurrent(row(false,'2026-12-04T01:02:05.654321+00:00'));ready(f.account);
 const reopened=f.create();assert.equal(reopened.pending().requestId,p.requestId);
 assert.equal(f.calls.length,2);
 const replay=await reopened.send(p.requestId);
 assert.equal(replay.replayed,true);assert.equal(replay.task.done,false);
 assert.deepEqual(f.calls[1],f.calls[2]);assert.equal(f.storage.m.size,0);
});
test('wrong receipt, failed current-state application, and blocked target retain original pending attempt',async()=>{
 const f=fixture(),c=f.create(),p=await c.prepare(await c.review(taskId,{mode:'none'}),true);
 const raw=[...f.storage.m.values()][0];
 f.setBlocked(true);await assert.rejects(()=>c.send(p.requestId));assert.equal(f.calls.length,1);
 f.setBlocked(false);ready(f.account);f.setReply(d=>({...d,request_id:randomUUID()}));
 await assert.rejects(()=>c.send(p.requestId));assert.equal(f.applied.length,0);
 assert.equal([...f.storage.m.values()][0],raw);
 ready(f.account);f.setReply(null);f.setApply(true);await assert.rejects(()=>c.send(p.requestId));
 assert.equal([...f.storage.m.values()][0],raw);
 ready(f.account);f.setApply(false);await c.send(p.requestId);assert.equal(f.storage.m.size,0);
});
test('token generation retirement and another owner cannot acknowledge the original saved attempt',async()=>{
 const f=fixture(),c=f.create(),p=await c.prepare(await c.review(taskId,{mode:'none'}),true);
 f.setRotate();await assert.rejects(()=>c.send(p.requestId));assert.equal(f.applied.length,0);assert.equal(f.storage.m.size,1);
 f.account.observeSession({user:{id:B},access_token:'synthetic-b'});
 assert.throws(()=>c.pending());await assert.rejects(()=>c.send(p.requestId));
 assert.equal(f.storage.m.size,1);
});
test('corrupt saved bytes, changed review generation, and storage failure stop before transmission',async()=>{
 const f=fixture(),c=f.create(),review=await c.review(taskId,{mode:'none'});
 f.account.invalidate('test');ready(f.account);await assert.rejects(()=>c.prepare(review,true));
 const next=await c.review(taskId,{mode:'none'}),p=await c.prepare(next,true);
 const key=[...f.storage.m.keys()][0];f.storage.setItem(key,f.storage.getItem(key).replace('"version":1','"version":1,"version":1'));
 await assert.rejects(()=>c.send(p.requestId));assert.equal(f.calls.length,2);
 const g=fixture(),cc=g.create(),r=await cc.review(taskId,{mode:'none'});g.storage.setItem=()=>{throw Error('quota')};
 await assert.rejects(()=>cc.prepare(r,true),/quota/);assert.equal(g.calls.length,1);
});
