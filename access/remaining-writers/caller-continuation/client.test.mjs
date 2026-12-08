// Exact WF source and real SDK; only the HTTP server is synthetic here.
// The separate signed PostgreSQL acceptance establishes database behavior.
import assert from 'node:assert/strict';
import test from 'node:test';
import {isDeepStrictEqual} from 'node:util';
import {loadWeeklyFocusCaller,loadPredecessorWeeklyFocusCaller} from './weekly-focus.mjs';

const owner='a5c00000-0000-4000-8000-000000000001';
const other='a5c00000-0000-4000-8000-000000000002';
const board='caller-board',item='app:caller-task',origin='http://127.0.0.1:43119';
const token='synthetic-owner-token',stamp='2026-12-01T00:00:00.000Z';
const queueKey='wf_outbox:'+owner+':'+board;
const confirmedKey='wf_task_confirmed:'+JSON.stringify([owner,board]);
const clone=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value));
const baseEntry=()=>({notes:'original note',opaque:{keep:['first','second']},subtasks:[
 {id:'leaf',t:'Caller task',done:false,lat:false,u:1,extension:{keep:true}},
 {id:'sibling',t:'Unchanged sibling',done:false,lat:false,u:2,history:[{at:'retained'}]},
]});
const opFor=(base,desired,extra={})=>({table:'weekly_focus_entries',
 row:{user_id:owner,board_id:board,item_key:item,payload:clone(desired)},
 taskOwner:owner,taskOpId:'a5c10000-0000-4000-8000-000000000001',taskBase:clone(base),...extra});
const storedOp=s=>JSON.parse(s.get(queueKey)??'{}')['entry:'+item];
const checkpoint=s=>JSON.parse(s.get(confirmedKey)??'null');

class ObservedStorage extends Map{
 constructor(rows){super();this.events=[];for(const [key,value] of rows??[])super.set(key,value)}
 set(key,value){this.events.push({kind:'set',key,value:String(value)});return super.set(key,String(value))}
 delete(key){
  this.events.push({kind:'delete',key});
  if(this.failRemove===key){this.failRemove=null;throw Error('Synthetic queue cleanup storage failure')}
  if(key===queueKey&&this.requireCheckpoint)assert.ok(checkpoint(this)?.rows[item],'Queue removed before durable checkpoint');
  return super.delete(key);
 }
}

function httpServer(payload){
 const state={row:{payload:clone(payload),updated_at:stamp},calls:[],patches:0,commits:0,afterGet:null,beforePatch:null,afterPatch:null};
 const response=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
 state.fetch=async(input,init)=>{
  const req=new Request(input,init),url=new URL(req.url),method=req.method;
  assert.equal(url.origin,origin);assert.equal(req.headers.get('authorization'),'Bearer '+token);
  const body=['GET','HEAD'].includes(method)?null:JSON.parse(await req.text());
  state.calls.push({method,path:url.pathname,search:url.search,body:clone(body)});
  assert.equal(url.pathname,'/weekly_focus_entries','No unchecked command, journal, or unrelated writer endpoint');
  for(const [field,value] of [['user_id',owner],['board_id',board],['item_key',item]])
   assert.equal(url.searchParams.get(field),'eq.'+value,'Every read/write must retain exact '+field);
  if(method==='GET'){
   const found=clone(state.row);
   if(state.afterGet)await state.afterGet();
   return response(found);
  }
  assert.equal(method,'PATCH','Ordinary edit uses conditional PATCH, never an upsert/delete');
  state.patches++;
  assert.deepEqual(Object.keys(body).sort(),['payload','updated_at']);
  assert.ok(Number.isFinite(Date.parse(body.updated_at)));
  assert.ok(url.searchParams.has('updated_at'),'Exact timestamp CAS is required');
  assert.ok(url.searchParams.has('payload'),'Exact JSONB before-image CAS is required');
  if(state.beforePatch)await state.beforePatch();
  assert.ok(url.searchParams.get('payload').startsWith('eq.'));
  const matches=state.row&&url.searchParams.get('updated_at')==='eq.'+state.row.updated_at&&
   isDeepStrictEqual(JSON.parse(url.searchParams.get('payload').slice(3)),state.row.payload);
  if(!matches)return response(null);
  state.row={payload:clone(body.payload),updated_at:body.updated_at};state.commits++;
  if(state.afterPatch)await state.afterPatch();
  return response(clone(state.row));
 };
 return state;
}

async function scenario(options={}){
 const base=clone(options.base??baseEntry());
 const desired=clone(options.desired??{...base,notes:'saved offline note'});
 const operation=options.op??opFor(base,desired);
 const foreignRows=[['wf_outbox:'+other+':'+board,'{ "foreign": "opaque bytes" }'],
  ['wf_outbox:'+owner+':another-board','[ "other board stays exact" ]'],
  ['akatsuki_outbox_wf','[{"legacy":"retained"}]']];
 const raw=options.raw??JSON.stringify({['entry:'+item]:operation});
 const storage=new ObservedStorage([...foreignRows,[queueKey,raw]]);
 const server=httpServer(options.remote??base),fault=options.fault??{},trace=[];
 const mount=await (options.predecessor?loadPredecessorWeeklyFocusCaller:loadWeeklyFocusCaller)({fetch:server.fetch});
 const caller=mount({origin,owner,token,board,item,entry:options.entry??base,storage,trace,fault,online:options.online??true});
 return {base,desired,operation,raw,foreignRows,storage,server,fault,trace,caller};
}

test('ordinary saved edit drains only after exact CAS and durable source checkpoint',async()=>{
 const s=await scenario();s.storage.requireCheckpoint=true;
 s.caller.restore();await s.caller.flush();
 assert.equal(s.server.patches,1);assert.equal(s.server.commits,1);
 assert.deepEqual(s.server.row.payload,s.desired);
 assert.deepEqual(s.server.row.payload.subtasks,s.base.subtasks);
 assert.deepEqual(s.server.row.payload.opaque,s.base.opaque);
 assert.equal(s.storage.has(queueKey),false);
 assert.deepEqual(s.caller.snapshot().outbox,{});
 assert.deepEqual(s.caller.entry(),s.desired);
 const record=checkpoint(s.storage).rows[item];
 assert.deepEqual(record.payload,s.desired);
 assert.deepEqual(record.before.entry,s.operation);
 assert.deepEqual(record.after,{entry:null,del:null});
 for(const [key,value] of s.foreignRows)assert.equal(s.storage.get(key),value);
});

test('response lost after ordinary commit replays from storage without a second PATCH',async()=>{
 const s=await scenario({fault:{loseOrdinaryWrite:true}});
 s.caller.restore();await s.caller.flush();
 assert.equal(s.server.commits,1);assert.equal(s.fault.ordinaryWriteLost,true);
 assert.deepEqual(storedOp(s.storage),s.operation);assert.equal(checkpoint(s.storage),null);
 const fresh=s.caller.reload({entry:s.server.row.payload});
 assert.ok(fresh.snapshot().outbox['entry:'+item]);
 await fresh.flush();
 assert.equal(s.server.patches,1);assert.equal(s.server.commits,1);
 assert.equal(s.storage.has(queueKey),false);
 assert.deepEqual(fresh.entry(),s.desired);
 assert.deepEqual(checkpoint(s.storage).rows[item].payload,s.desired);
});

test('checkpoint failure keeps committed ordinary work queued until reload confirms it',async()=>{
 const s=await scenario({fault:{failCheckpoint:true}});
 s.caller.restore();await s.caller.flush();
 assert.equal(s.fault.failedCheckpoint,true);assert.equal(s.server.commits,1);
 assert.deepEqual(storedOp(s.storage),s.operation);assert.equal(checkpoint(s.storage),null);
 const fresh=s.caller.reload({entry:s.server.row.payload});await fresh.flush();
 assert.equal(s.server.patches,1);assert.equal(s.storage.has(queueKey),false);
 assert.deepEqual(checkpoint(s.storage).rows[item].payload,s.desired);
});

test('offline cold reload retains pending work until the ordinary writer reconnects',async()=>{
 const s=await scenario({online:false});s.caller.restore();await s.caller.flush();
 assert.equal(s.server.calls.length,0);assert.deepEqual(storedOp(s.storage),s.operation);
 const fresh=s.caller.reload({online:false});await fresh.flush();
 assert.equal(s.server.calls.length,0);assert.deepEqual(storedOp(s.storage),s.operation);
 fresh.setOnline(true);await fresh.flush();
 assert.equal(s.server.commits,1);assert.equal(s.storage.has(queueKey),false);
 assert.deepEqual(checkpoint(s.storage).rows[item].payload,s.desired);
});

test('failed queue cleanup is repaired by the exact checkpoint on cold reload',async()=>{
 const s=await scenario();s.caller.restore();s.storage.failRemove=queueKey;
 await s.caller.flush();
 assert.equal(s.server.commits,1);assert.deepEqual(storedOp(s.storage),s.operation);
 assert.deepEqual(checkpoint(s.storage).rows[item].after,{entry:null,del:null});
 const network=s.server.calls.length,fresh=s.caller.reload({entry:s.base});
 assert.equal(s.server.calls.length,network,'Checkpoint repair must not invent a new server operation');
 assert.equal(s.storage.has(queueKey),false);assert.deepEqual(fresh.entry(),s.desired);
 await fresh.flush();assert.equal(s.server.patches,1);
});

test('confirmed board cleanup allows the following ordinary task to drain without a board request',async()=>{
 const base=baseEntry(),desired={...base,notes:'ordinary task after board recovery'},operation=opFor(base,desired);
 const boardPayload={meta:{theme:'blue'},targetOrder:[]};
 const boardOp={table:'weekly_focus_entries',
  row:{user_id:owner,board_id:board,item_key:'__board',payload:boardPayload},
  dk:['theme'],boardOpId:'a5c10000-0000-4000-8000-000000000007'};
 const s=await scenario({base,desired,op:operation,
  raw:JSON.stringify({'entry:__board':boardOp,['entry:'+item]:operation})});
 const boardKey='wf_board_confirmed:'+JSON.stringify([owner,board]);
 const boardProof=JSON.stringify({v:1,owner,board,snapshot:boardPayload,
  before:{op:boardOp,records:false},after:null});
 s.storage.set(boardKey,boardProof);s.storage.requireCheckpoint=true;
 s.caller.restore();
 assert.deepEqual(Object.keys(s.caller.snapshot().outbox),['entry:__board','entry:'+item]);
 await s.caller.flush();
 assert.deepEqual(s.server.calls.map(call=>call.method),['GET','PATCH']);
 assert.equal(s.server.patches,1);assert.equal(s.server.commits,1);
 assert.deepEqual(s.server.row.payload,desired);assert.deepEqual(s.caller.entry(),desired);
 assert.deepEqual(s.caller.snapshot().outbox,{});assert.equal(s.storage.has(queueKey),false);
 assert.equal(s.storage.get(boardKey),boardProof,'Repair must retain the original board confirmation');
 assert.deepEqual(checkpoint(s.storage).rows[item].before.entry,operation);
 assert.deepEqual(checkpoint(s.storage).rows[item].after,{entry:null,del:null});
 assert.equal(s.caller.snapshot().issue,null);
});

test('different baseline-less legacy snapshot is retained without invented baseline or mutation',async()=>{
 const base=baseEntry(),desired={...base,notes:'old snapshot without an observed baseline'},op=opFor(base,desired);
 delete op.taskBase;delete op.taskOpId;
 const s=await scenario({base,desired,op});s.caller.restore();await s.caller.flush();
 assert.equal(s.server.patches,0);assert.equal(s.server.commits,0);
 assert.deepEqual(s.server.row.payload,base);
 const retained=storedOp(s.storage);
 assert.deepEqual(retained.row,op.row);assert.equal(Object.hasOwn(retained,'taskBase'),false);
 assert.match(retained.taskOpId,/^[a-f0-9-]{36}$/);
 assert.match(s.caller.snapshot().issue,/no edit baseline/);
 assert.equal(checkpoint(s.storage),null);
});

test('baseline-less exact-current snapshot can confirm as no-op without PATCH',async()=>{
 const base=baseEntry(),op=opFor(base,base);delete op.taskBase;
 const s=await scenario({base,desired:base,op});s.caller.restore();await s.caller.flush();
 assert.equal(s.server.patches,0);assert.equal(s.server.commits,0);
 assert.equal(s.storage.has(queueKey),false);
 assert.deepEqual(checkpoint(s.storage).rows[item].payload,base);
 assert.deepEqual(checkpoint(s.storage).rows[item].before.entry,op);
});

test('foreign owner or board inside the current queue cannot cause a request or dequeue',async()=>{
 for(const bad of [{user_id:other},{board_id:'different-board'}]){
  const base=baseEntry(),op=opFor(base,{...base,notes:'foreign intent'});Object.assign(op.row,bad);
  const s=await scenario({op});s.caller.restore();await s.caller.flush();
  assert.equal(s.server.calls.length,0);assert.deepEqual(storedOp(s.storage),op);
  assert.equal(checkpoint(s.storage),null);
  for(const [key,value] of s.foreignRows)assert.equal(s.storage.get(key),value);
 }
});

test('unsupported task format and malformed durable queue stay unsent and retained',async()=>{
 const base=baseEntry(),future={...base,taskSchemaVersion:2},s=await scenario({base,desired:future});
 s.caller.restore();await s.caller.flush();
 assert.equal(s.server.calls.length,0);assert.deepEqual(storedOp(s.storage),s.operation);
 assert.match(s.caller.snapshot().issue,/newer app/);
 for(const raw of ['{malformed private queue','[1,2,3]']){
  const m=await scenario({raw});m.caller.restore();await m.caller.flush();
  assert.equal(m.server.calls.length,0);assert.equal(m.storage.get(queueKey),raw);
  assert.equal(checkpoint(m.storage),null);
 }
});

test('stale exact CAS preserves the competing server row and original pending operation',async()=>{
 const s=await scenario();s.caller.restore();
 const remote={...s.base,notes:'a concurrent confirmed edit'};
 s.server.beforePatch=()=>{s.server.row={payload:clone(remote),updated_at:'2026-12-01T00:00:01.000Z'}};
 await s.caller.flush();
 assert.equal(s.server.patches,1);assert.equal(s.server.commits,0);
 assert.deepEqual(s.server.row.payload,remote);assert.deepEqual(storedOp(s.storage),s.operation);
 assert.equal(checkpoint(s.storage),null);
});

test('retired owner/board scope rejects a late read without mutation or checkpoint',async()=>{
 const s=await scenario();s.caller.restore();s.server.afterGet=()=>s.caller.retireScope();
 await s.caller.flush();
 assert.equal(s.server.patches,0);assert.equal(s.server.commits,0);
 assert.equal(s.caller.snapshot().retired,true);
 assert.deepEqual(storedOp(s.storage),s.operation);assert.equal(checkpoint(s.storage),null);
});

test('scope retirement after server commit does not turn an old reply into local acknowledgment',async()=>{
 const s=await scenario();s.caller.restore();s.server.afterPatch=()=>s.caller.retireScope();
 await s.caller.flush();
 assert.equal(s.server.commits,1);assert.deepEqual(s.server.row.payload,s.desired);
 assert.deepEqual(storedOp(s.storage),s.operation);assert.equal(checkpoint(s.storage),null);
 assert.equal(s.caller.snapshot().retired,true);
});

test('checked apply waits behind the real restored ordinary queue without calling the server',async()=>{
 const s=await scenario();s.caller.restore();
 const command={seq:55,from_app:'rm',to_app:'wf',kind:'task.done',created_at:stamp,
  src_addr:{board_id:board,item_key:item,sub_id:'leaf'},payload:{at:stamp}};
 const result=await s.caller.apply(command,'done');
 assert.ok(result.defer);assert.equal(s.server.calls.length,0);
 assert.deepEqual(storedOp(s.storage),s.operation);assert.equal(checkpoint(s.storage),null);
});

test('predecessor control demonstrates the durable-only replacement loss in exact old source',async()=>{
 const s=await scenario({predecessor:true});s.caller.restore();
 const newer=opFor(s.desired,{...s.desired,notes:'newer predecessor control work'},
  {taskOpId:'a5c10000-0000-4000-8000-000000000009'});
 s.server.afterPatch=()=>s.storage.set(queueKey,JSON.stringify({['entry:'+item]:newer}));
 await s.caller.flush();
 assert.equal(s.server.commits,1);assert.deepEqual(s.server.row.payload,s.desired);
 assert.equal(s.storage.has(queueKey),false,'Pinned predecessor must reproduce the unsafe queue removal');
 assert.equal(checkpoint(s.storage).rows[item].before.entry.taskOpId,newer.taskOpId);
 assert.deepEqual(checkpoint(s.storage).rows[item].after,{entry:null,del:null});
});

test('durable queue change during authoritative read stops before conditional PATCH dispatch',async()=>{
 const s=await scenario();s.caller.restore();
 const newer=opFor(s.base,{...s.base,notes:'newer work before dispatch'},
  {taskOpId:'a5c10000-0000-4000-8000-000000000006'});
 s.server.afterGet=()=>s.storage.set(queueKey,JSON.stringify({['entry:'+item]:newer}));
 await s.caller.flush();
 assert.equal(s.server.calls.length,1);assert.equal(s.server.calls[0].method,'GET');
 assert.equal(s.server.patches,0);assert.equal(s.server.commits,0);
 assert.deepEqual(s.server.row.payload,s.base);assert.deepEqual(storedOp(s.storage),newer);
 assert.equal(checkpoint(s.storage),null);assert.match(s.caller.snapshot().issue,/changed while sending/);
});

test('newer durable-only operation arriving during PATCH is never adopted as the completed queue transition',async()=>{
 const s=await scenario();s.caller.restore();
 const newer=opFor(s.desired,{...s.desired,notes:'new work from another tab'},
  {taskOpId:'a5c10000-0000-4000-8000-000000000002'});
 s.server.afterPatch=()=>s.storage.set(queueKey,JSON.stringify({['entry:'+item]:newer}));
 await s.caller.flush();
 assert.equal(s.server.commits,1);assert.deepEqual(s.server.row.payload,s.desired);
 assert.deepEqual(storedOp(s.storage),newer,'An older HTTP reply must not consume the newer durable intent');
 const proof=checkpoint(s.storage)?.rows[item];
 assert.ok(!proof||proof.after.entry?.taskOpId===newer.taskOpId,
  'A checkpoint must not label unsubmitted newer work as already dequeued');
 s.server.afterPatch=null;
 const fresh=s.caller.reload({entry:s.server.row.payload});await fresh.flush();
 assert.equal(s.server.commits,2,'New intent must receive its own actual ordinary commit');
 assert.deepEqual(s.server.row.payload,newer.row.payload);
 assert.equal(s.storage.has(queueKey),false);
 assert.equal(checkpoint(s.storage).rows[item].before.entry.taskOpId,newer.taskOpId);
});

test('an unrelated durable slot added during PATCH survives whole-queue cleanup',async()=>{
 const s=await scenario();s.caller.restore();
 const newer=opFor(s.base,{...s.base,notes:'separate pending task'},
  {taskOpId:'a5c10000-0000-4000-8000-000000000003'});
 newer.row.item_key='app:other-pending';
 s.server.afterPatch=()=>s.storage.set(queueKey,JSON.stringify({
  ['entry:'+item]:s.operation,'entry:app:other-pending':newer,
 }));
 await s.caller.flush();
 assert.equal(s.server.commits,1);
 const durable=JSON.parse(s.storage.get(queueKey)??'{}');
 assert.deepEqual(durable['entry:app:other-pending'],newer,
  'Confirmation of one task must never replace an unrelated later durable slot');
});

test('queue drift stops the remaining drain before its next stale save can erase newer slots',async()=>{
 const base=baseEntry(),desired={...base,notes:'first original edit'},first=opFor(base,desired);
 const second=opFor(base,{...base,notes:'second original edit'},
  {taskOpId:'a5c10000-0000-4000-8000-000000000004'});
 second.row.item_key='app:second-original';
 const s=await scenario({base,desired,raw:JSON.stringify({['entry:'+item]:first,'entry:app:second-original':second})});
 s.caller.restore();
 const newer=opFor(base,{...base,notes:'new third-task work'},
  {taskOpId:'a5c10000-0000-4000-8000-000000000005'});
 newer.row.item_key='app:new-third-task';
 s.server.afterPatch=()=>s.storage.set(queueKey,JSON.stringify({
  ['entry:'+item]:first,'entry:app:second-original':second,'entry:app:new-third-task':newer,
 }));
 await s.caller.flush();
 const durable=JSON.parse(s.storage.get(queueKey)??'{}');
 assert.deepEqual(durable['entry:app:new-third-task'],newer);
 assert.deepEqual(durable['entry:app:second-original'],second);
 assert.equal(s.server.calls.length,2,'No next-slot read or write is permitted after durable queue drift');
 assert.equal(s.server.commits,1);
});
