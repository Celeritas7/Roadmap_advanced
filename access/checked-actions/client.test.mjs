import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createCandidateAccountLifecycle} from '../client/account-lifecycle.ts';
import {createCheckedActions} from './client.ts';
import {actionDelta} from './prepare.mjs';
const id=n=>'a5c10000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(1),other=id(2),taskId=id(3),requestId=id(4),canonicalId=id(5),at='2026-12-06T15:00:00.000Z';
const address={board_id:'synthetic',item_key:'app:fixture',sub_id:'leaf'};
const input={taskId,baseSeq:201,kind:'task.done',suggestionId:null,reason:null};
const oldKey='rm-ak-pending-done',oldRaw='{"legacy":"retain exactly"}',key='rm-checked-action-v1:'+owner+':'+taskId;
function memory(){
 const values=new Map([[oldKey,oldRaw]]);
 return {get length(){return values.size},key:i=>[...values.keys()][i]??null,getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k),clear:()=>values.clear()};
}
const ok=data=>({data,error:null});
function harness(){
 const storage=memory(),calls=[],account=createCandidateAccountLifecycle();
 account.observeSession({user:{id:owner},access_token:'token-A'});
 const ready=()=>account.markReady(account.beginRead());ready();
 let state='prepared',projection=false,lost=false,hold=null,badPrepare=false,badStatus=false,readback=false;
 let savedInput;
 const task=()=>({id:taskId,parent_id:id(7),kind:'task',title:'Fixture',done:projection,position:0,expanded:true,tags:['wf','dx'],streak:0,streak_day:null,created_at:at,updated_at:at});
 const client={rpc(name,args){
  let auth='',signal;const req={setHeader(k,v){assert.equal(k,'Authorization');auth=v;return req},abortSignal(s){signal=s;return req},then(resolve,reject){
   return Promise.resolve().then(async()=>{
    assert.equal(auth,'Bearer token-A');assert.ok(signal);calls.push({name,args:structuredClone(args)});
    if(hold&&hold.name===name){const h=hold;hold=null;h.hit();await h.wait}
    if(name==='ga_roadmap_prepare_action'){
     savedInput=args;
     const p={protocol:'rm-a5c-action-v1',owner_id:owner,requested_id:args.p_request_id,request_id:canonicalId,task_id:taskId,base_seq:201,
      effect:{from_app:'rm',to_app:'wf',kind:args.p_kind,src_addr:address,src_clock:null,idempotency_key:'rm:checked:'+canonicalId,
       payload:{...address,at,suggestion_id:args.p_suggestion_id,...(args.p_kind==='task.skipped'?{reason:args.p_reason}:{})}}};
     if(badPrepare)p.effect.payload.at='not-a-date';return ok(p);
    }
    if(name==='ga_roadmap_action_status'){
     assert.equal(args.p_request_id,canonicalId);
     const p={protocol:'rm-a5c-action-v1',owner_id:owner,request_id:canonicalId,task_id:taskId,base_seq:201,kind:savedInput.p_kind,
      seq:state==='prepared'?null:220,reply:['prepared','pending'].includes(state)?null:{status:state==='unknown'||state==='stale'?state:'applied',at},
      state,task:task()};
     if(badStatus)p.owner_id=other;return ok(p);
    }
    if(name==='akatsuki_publish'){
     assert.equal(args.p.idempotency_key,'rm:checked:'+canonicalId);
     state='pending';if(lost){lost=false;throw Error('simulated lost response after server commit')}
     return ok([{seq:220,status:'pending',code:null,delivery:'pending',reply:null}]);
    }
    throw Error(name);
   }).then(resolve,reject);
  }};return req;
 }};
 const actions=createCheckedActions({account,client,storage,uuid:()=>requestId,exclusive:async(_owner,work)=>work(),
  assertTarget:(p,o)=>{assert.equal(o,owner);assert.equal(p.taskId,taskId);assert.equal(p.baseSeq,201)},
  acceptCurrent:r=>readback&&r.task.done===projection});
 return {account,actions,storage,calls,ready,complete(s,done){state=s;projection=done},readback(v=true){readback=v},
  badPrepare(){badPrepare=true},badStatus(){badStatus=true},lose(){lost=true},
  hold(name){let hit,release;const seen=new Promise(r=>hit=r),wait=new Promise(r=>release=r);hold={name,hit,wait};return {seen,release}}};
}
test('save is durable before send; check-only does not publish; successful terminal status needs current readback',async()=>{
 const h=harness();await h.actions.save(input);const raw=h.storage.getItem(key);
 assert.ok(raw);assert.equal(h.calls.length,0);
 assert.equal((await h.actions.run(taskId)).state,'prepared');
 assert.equal(h.calls.filter(c=>c.name==='akatsuki_publish').length,0);
 assert.equal((await h.actions.run(taskId,true)).state,'pending');
 assert.equal(h.storage.getItem(key),raw);
 h.complete('awaiting-projection',false);assert.equal((await h.actions.run(taskId)).state,'awaiting-projection');
 assert.equal(h.storage.getItem(key),raw);
 h.complete('confirmed',true);assert.equal((await h.actions.run(taskId)).state,'confirmed');
 assert.equal(h.storage.getItem(key),raw);
 h.readback();assert.equal((await h.actions.run(taskId)).state,'confirmed');
 assert.equal(h.storage.getItem(key),null);assert.equal(h.storage.getItem(oldKey),oldRaw);
});
test('lost publish response retains identical original request; status retry never sends a second event',async()=>{
 const h=harness();await h.actions.save(input);const raw=h.storage.getItem(key);
 h.lose();await assert.rejects(h.actions.run(taskId,true),/lost response/);
 assert.equal(h.storage.getItem(key),raw);h.ready();
 assert.equal((await h.actions.run(taskId,true)).state,'pending');
 assert.equal(h.calls.filter(c=>c.name==='akatsuki_publish').length,1);
 assert.ok(h.calls.filter(c=>c.name==='ga_roadmap_prepare_action').every(c=>c.args.p_request_id===requestId));
 h.complete('superseded',false);h.readback();
 assert.equal((await h.actions.run(taskId)).task.done,false);assert.equal(h.storage.getItem(key),null);
});
test('older response cannot clear a replacement intent or a different account queue',async t=>{
 await t.test('changed original bytes',async()=>{
  const h=harness();await h.actions.save(input);h.complete('confirmed',true);h.readback();
  const hold=h.hold('ga_roadmap_action_status'),running=h.actions.run(taskId);await hold.seen;
  const newer=JSON.stringify({...JSON.parse(h.storage.getItem(key)),requestId:id(88)});
  h.storage.setItem(key,newer);hold.release();await assert.rejects(running,/retained/);
  assert.equal(h.storage.getItem(key),newer);
 });
 await t.test('changed account',async()=>{
  const h=harness();await h.actions.save(input);const raw=h.storage.getItem(key);
  h.complete('confirmed',true);h.readback();const hold=h.hold('ga_roadmap_action_status'),running=h.actions.run(taskId);
  await hold.seen;h.account.observeSession({user:{id:other},access_token:'token-B'});
  hold.release();await assert.rejects(running,/Account or connection changed/);
  assert.equal(h.storage.getItem(key),raw);assert.equal(h.storage.getItem(oldKey),oldRaw);
 });
});
test('invalid response and incompatible saved action are refused without deleting any data',async()=>{
 for(const mutate of [h=>h.badPrepare(),h=>h.badStatus()]){
  const h=harness();await h.actions.save(input);const raw=h.storage.getItem(key);mutate(h);
  await assert.rejects(h.actions.run(taskId,true),/retained/);assert.equal(h.storage.getItem(key),raw);
  assert.equal(h.calls.filter(c=>c.name==='akatsuki_publish').length,0);
 }
 const h=harness();await h.actions.save(input);const raw=h.storage.getItem(key);
 await assert.rejects(h.actions.save({...input,kind:'task.skipped',reason:'later'}),/retained/);
 assert.equal(h.storage.getItem(key),raw);
});
test('source-pinned command delta preserves the exact legacy and receiver guards',async()=>{
 const sql=await actionDelta();
 assert.ok(sql.indexOf('RM_CHECKED_ACTIONS_DISPOSABLE_ONLY')<sql.indexOf('create table ga_private.rm_min_commands'));
 assert.match(sql,/RM_CHECKED_ACTIONS_SOURCE_DRIFT/);assert.match(sql,/not ga_private\.rm_min_command_matches\(p_actor,q,s.id\)/);
 assert.match(sql,/RM_MIN_CHECKED_WRITER_REQUIRED/);assert.match(sql,/rm_min_command_journal\(actor,p_new\)/);
 assert.match(sql,/p\.ack_seq<=e.seq/);assert.match(sql,/revoke rm_min_writer from postgres granted by postgres/);
});
