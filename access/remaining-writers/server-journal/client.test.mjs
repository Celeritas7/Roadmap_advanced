import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {renderServerHandler} from './prepare-client.mjs';
const {handler,original,source}=await renderServerHandler();
const owner='synthetic-owner',board='synthetic-board',item='app:task',seq='123',at='2026-12-01T00:00:00.000Z';
const intent={seq,board,item,sub:'1',kind:'task.done'};
const reply={status:'applied',at};
const receipt={protocol:'rm-wf-server-receipt-v1',owner_id:owner,seq:123,board,item,reply};
function mount(overrides={}){
 const trace=[],ctx={owner,board,token:'synthetic-token',client:{rpc(name,args){
  trace.push(['rpc',name,args]);return {name,args};
 }}};
 const env={STALE:false,previewSync:null,akNotReady:()=>'',rmDefer:defer=>({defer}),
  rmScope:()=>ctx,rmIdentity:()=>intent,rmAssertScope:()=>{},taskReadStoredQueue:()=>({}),
  rmPending:()=>false,taskWriteIssue:()=>'',taskObject:x=>!!x&&typeof x==='object'&&!Array.isArray(x),
  rmValidReceipt:x=>!!x.reply&&Number.isFinite(Date.parse(x.reply.at)),
  rmQuery:async()=>({data:receipt,error:null}),rmConfirmIncoming:async(c,i,r)=>{
   trace.push(['checkpoint',c.owner,i.seq,r.reply]);return {reply:r.reply};
  },...overrides};
 const c=vm.createContext(env);vm.runInContext(handler,c);
 return {trace,run:async()=>JSON.parse(JSON.stringify(await c.rmApply({},'done'))),c};
}
test('paired source only replaces legacy apply body, keeps isolated preview branch',()=>{
 assert.match(source,/async function rmApply/);assert.notEqual(original,handler);
 assert.ok(handler.includes('previewSync.roadmapWriter.handle(enrolledIntent)'));
 assert.ok(handler.includes('rmConfirmIncoming(ctx,intent,receipt)'));
 assert.ok(!handler.includes('rmStore(')&&!handler.includes('RM_MARKERS'));
});
test('only exact owner/board/seq RPC then existing checkpoint',async()=>{
 const m=mount();assert.deepEqual(await m.run(),{reply});
 assert.deepEqual(JSON.parse(JSON.stringify(m.trace)),[['rpc','ga_weekly_focus_apply_roadmap_command',{p_seq:seq,p_board:board}],['checkpoint',owner,seq,reply]]);
});
test('holds in-memory, durable pending, unsupported and stale without sending',async()=>{
 for(const overrides of [{rmPending:()=>true},{taskReadStoredQueue:()=>({['entry:'+item]:{pending:true}})},
  {taskReadStoredQueue:()=>({['del:'+item]:{pending:true}})},{taskReadStoredQueue:()=>{throw Error('storage')}},
  {taskWriteIssue:()=> 'unsupported'},{STALE:true},{akNotReady:()=> 'not ready'}]){
  const m=mount(overrides);assert.ok((await m.run()).defer);assert.equal(m.trace.length,0);
 }
});
test('wrong receipt identities, malformed reply and lost response hold without legacy fallback',async()=>{
 for(const data of [{...receipt,owner_id:'other'},{...receipt,board:'other'},{...receipt,seq:124},
  {...receipt,item:'app:other'},{...receipt,reply:{status:'unknown',at}},{...receipt,reply:{...reply,extra:true}},
  {...receipt,protocol:'legacy'},null]){
  const m=mount({rmQuery:async()=>({data})});assert.ok((await m.run()).defer);
  assert.equal(m.trace.length,1);
 }
 const m=mount({rmQuery:async()=>({error:{code:'response lost'}})});
 assert.ok((await m.run()).defer);assert.equal(m.trace.length,1);
});
test('scope switch and checkpoint failure never acknowledge',async()=>{
 let n=0;
 const m=mount({rmAssertScope:()=>{if(++n===2)throw Error('account changed')}});
 assert.ok((await m.run()).defer);assert.equal(m.trace.length,1);
 const q=mount({rmConfirmIncoming:async()=>{throw Error('quota')}});
 assert.ok((await q.run()).defer);assert.equal(q.trace.length,1);
});
