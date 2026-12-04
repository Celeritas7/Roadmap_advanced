import test from 'node:test';
import assert from 'node:assert/strict';
import {createReviewedStreamClient} from '../stream-compatibility/client.ts';
import {createCandidateAccountLifecycle} from '../client/account-lifecycle.ts';
const owner='a5b50000-0000-4000-8000-000000000001',task='a5b50000-0000-4000-8000-000000000002';
const parent='a5b50000-0000-4000-8000-000000000003';
const stamp='2026-12-04T00:00:00+00:00';
const address={board_id:'synthetic',item_key:'task:fixture',sub_id:'one'};
const payload={title:'Reviewed update',done:true},seq=102;
const base={parent_id:null,title:'Folder',kind:'group',done:false,expanded:true,tags:['dx'],position:0,streak:0,streak_day:null,created_at:stamp,updated_at:stamp};
const group={...base,id:parent},row={...base,id:task,parent_id:parent,title:payload.title,done:true,kind:'task',tags:['wf','dx']};
const report=()=>({protocol:'rm-a5b-stream-v1',owner_id:owner,scope:'established-source',task_id:task,
 event_text:JSON.stringify({seq,address,payload}),productionQualified:false});
function fixture(){
 const account=createCandidateAccountLifecycle(),data=new Map(),calls=[];
 const storage={get length(){return data.size},key:i=>[...data.keys()][i]??null,getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k),clear:()=>data.clear()};
 account.observeSession({user:{id:owner},access_token:'fixture'});
 const ready=()=>{const l=account.beginRead();account.markReady(l)};ready();
 let reply=report(),rows=[],retire=false,failAck=false;
 const rpc={async rpc(name,args){
  calls.push({name,args});
  if(name==='ga_roadmap_stream_next')return {data:reply,error:null};
  if(name==='ga_roadmap_receive_task_event'){
   assert.equal(storage.length,1);if(retire)account.observeSession({user:{id:owner},access_token:'new'},'TOKEN_REFRESHED');
   return {error:null,data:{seq,address,payload,from_app:'wf',to_app:'rm',kind:'task.upsert',replayed:false,last_seq:seq,task_id:task,suppressed:false,source_deleted:false,tasks:[group,row]}};
  }
  assert.equal(name,'ga_roadmap_ack_task_event');
  if(failAck)throw Error('ack lost');
  return {error:null,data:{seq,address,status:'delivered',outcome:'paired',replayed:false}};
 }};
 const make=()=>createReviewedStreamClient({account,rpc,storage,currentRows:()=>rows,exclusive:async(_owner,fn)=>fn()});
 return {account,data,calls,ready,storage,make,reply:r=>reply=r,show:()=>rows=[{...group,user_id:owner},{...row,user_id:owner}],retire:()=>retire=true,failAck:()=>failAck=true};
}
test('saved exact delivery waits for current owner readback and survives recreation',async()=>{
 const f=fixture(),c=f.make();
 assert.equal((await c.step()).status,'refresh');const raw=[...f.data.values()][0];assert.ok(raw);
 assert.equal(f.calls.length,2);assert.equal(f.account.snapshot().canWrite,false);
 f.show();f.ready();assert.equal((await f.make().step()).status,'confirmed');
 assert.deepEqual(f.calls.map(c=>c.name),['ga_roadmap_stream_next','ga_roadmap_receive_task_event','ga_roadmap_receive_task_event','ga_roadmap_ack_task_event']);
 assert.equal(f.data.size,0);
});
test('malformed queue, opaque lossy number and old saved deliveries cannot send',async()=>{
 for(const change of [r=>r.owner_id=task,r=>r.productionQualified=true,
  r=>r.event_text=r.event_text.replace('"done":true','"done":true,"unsafe":9007199254740993'),
  r=>r.event_text=r.event_text.replace('"done":true','"done":true,"decimal":1.0000000000000000001')]){
  const f=fixture(),r=report();change(r);f.reply(r);await assert.rejects(()=>f.make().step());assert.equal(f.calls.length,1);assert.equal(f.data.size,0);
 }
 const f=fixture();f.storage.setItem('rm-mirror-v1:'+owner+':99','older bytes');
 await assert.rejects(()=>f.make().step(),/older mirror delivery/);assert.equal(f.calls.length,0);assert.equal(f.data.size,1);
});
test('token retirement and acknowledgement failure preserve original saved bytes',async()=>{
 const f=fixture();f.show();f.retire();
 await assert.rejects(()=>f.make().step());assert.equal(f.data.size,1);assert.equal(f.calls.length,2);
 const g=fixture();g.show();g.failAck();
 await assert.rejects(()=>g.make().step(),/ack lost/);assert.equal(g.data.size,1);assert.equal(g.calls.length,3);
});
