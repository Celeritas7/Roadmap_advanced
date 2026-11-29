import {test} from 'node:test';import assert from 'node:assert/strict';
import {createHubAccounts} from '../staging/hub-account.ts';import {createSharedWriters,sharedCanonical,sharedInputBytes,SharedInputRejection,SharedPlaceNameCollision} from '../staging/shared-writer-contract.ts';
const A='23000000-0000-4000-8000-000000000001',B='23000000-0000-4000-8000-000000000002',target={kind:'document',doc:'task_tags',path:'rm',key:'one/日本語'};
const rev=n=>String(n).padStart(32,'0'),intentId=n=>'23000000-0000-4000-8000-'+String(n+10).padStart(12,'0');
function fixture(){
 const values=new Map(),storage={get length(){return values.size},key:i=>[...values.keys()][i],getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)},accounts=createHubAccounts();accounts.bind(A);
 let tail=Promise.resolve(),counter=0,revision=0,current=null,mode='ok',finish,mutate=x=>x;
 const locks={request:(_name,_opts,work)=>{const f=tail.then(work);tail=f.catch(()=>{});return f}},receipts=new Map(),calls=[];
 const snapshot=()=>({protocol:'roadmap.shared.v1',owner:A,target,revision:current?rev(revision):null,record:current?structuredClone(current):null});
 const setValue=value=>{revision++;current={user_id:A,doc:target.doc,path:target.path,item_key:target.key,owner_app:'rm',seq:revision,deleted_at:null,value}}
 const client={rpc:async(name,args)=>{
  calls.push({name,args:structuredClone(args)});if(name==='ga_roadmap_shared_read')return {error:null,data:snapshot()};
  if(mode==='bounds'||mode==='generic22023'||mode==='hold-reject'){
   if(mode==='hold-reject')await new Promise(r=>finish=r);
   return {data:null,error:{code:'22023',message:mode==='generic22023'?'invalid shared change':'shared input bounds rejected'}}
  }
  const prior=receipts.get(args.p_request_id),result={protocol:'roadmap.shared.v1',owner:A,request_id:args.p_request_id,target,expected_revision:args.p_expected_revision,change:args.p_change,replayed:!!prior,status:prior||snapshot().revision===args.p_expected_revision?'saved':'conflict'};
  if(result.status==='saved'){if(!prior){setValue(args.p_change.value);receipts.set(args.p_request_id,rev(revision))}result.applied_revision=receipts.get(args.p_request_id)}result.current=snapshot();
  if(mode==='hold')await new Promise(r=>finish=r);if(mode==='lost')return {error:{code:'504'},data:null};return {error:null,data:mutate(result)}
 }};
 const make=()=>createSharedWriters({scope:accounts.scope(),client,storage,locks,newId:()=>intentId(++counter)});
 const api=make();return {api,make,accounts,values,storage,client,calls,locks,setValue,snapshot,mode:x=>mode=x,finish:()=>finish(),mutate:x=>mutate=x};
}
async function prepared(f,value={nested:{keep:'draft'}}){return f.api.prepare(await f.api.read(target),{op:'put',value})}
test('shared draft is durable before send, exact confirmation is required, and resolving saves keeps history',async()=>{
 const f=fixture(),p=await prepared(f);assert.equal(f.calls.length,1);assert.deepEqual(f.api.list(),[p]);
 const r=await f.api.run(p);assert.equal(f.api.list().length,1);await assert.rejects(f.api.acknowledge({...r}),/confirmation/);
 await f.api.acknowledge(r);assert.equal(f.api.list().length,0);const slot=JSON.parse([...f.values.values()][0]);assert.deepEqual(slot.history[0].intent,p);assert.equal(slot.history[0].resolution,'saved');
});
test('lost reply survives reconstruction and replay preserves a newer server value',async()=>{
 const f=fixture(),p=await prepared(f);f.mode('lost');await assert.rejects(f.api.run(p),/not confirmed/);f.setValue({nested:{keep:'newer'}});f.mode('ok');
 const restarted=f.make(),r=await restarted.run(restarted.list()[0]);assert.equal(r.replayed,true);assert.equal(r.current.record.value.nested.keep,'newer');await restarted.acknowledge(r);assert.equal(restarted.list().length,0);
});
test('conflicts keep draft; explicit rebase records original request and cannot silently overwrite another later edit',async()=>{
 const f=fixture(),p=await prepared(f);f.setValue('someone else');const r=await f.api.run(p);assert.equal(r.status,'conflict');await assert.rejects(f.api.acknowledge(r),/conflict/);
 const latest=await f.api.read(target),next=await f.api.resolve(r,latest,true);assert.notEqual(next.requestId,p.requestId);assert.equal(next.expectedRevision,latest.revision);assert.deepEqual(next.change,p.change);
 assert.equal(JSON.parse([...f.values.values()][0]).history[0].intent.requestId,p.requestId);
 f.setValue('changed again');const again=await f.api.run(next);assert.equal(again.status,'conflict');assert.equal(f.snapshot().record.value,'changed again');assert.deepEqual(f.api.list(),[next]);
});
test('keeping current archives the conflicting draft without sending another mutation',async()=>{
 const f=fixture(),p=await prepared(f);f.setValue('new');const r=await f.api.run(p),before=f.calls.length;
 await f.api.resolve(r,r.current,false);assert.equal(f.api.list().length,0);assert.equal(f.calls.length,before);assert.deepEqual(JSON.parse([...f.values.values()][0]).history[0].intent,p);
});
test('read proof is bound to the account, exact snapshot and target; a changed snapshot cannot prepare a save',async()=>{
 const f=fixture(),s=await f.api.read(target);await assert.rejects(f.api.prepare({...s},{op:'put',value:1}),/review/);s.revision=rev(9);await assert.rejects(f.api.prepare(s,{op:'put',value:1}),/review/);assert.equal(f.api.list().length,0);
});
test('two controllers serialize preparation and identical target slots never lose an older pending draft',async()=>{
 const f=fixture(),b=f.make(),[aRead,bRead]=await Promise.all([f.api.read(target),b.read(target)]);
 const replies=await Promise.allSettled([f.api.prepare(aRead,{op:'put',value:'A'}),b.prepare(bRead,{op:'put',value:'B'})]);assert.equal(replies.filter(x=>x.status==='fulfilled').length,1);assert.equal(f.api.list().length,1);assert.equal(f.calls.filter(c=>c.name==='ga_roadmap_shared_write').length,0);
});
test('retries single-flight and changed saved bytes during acknowledgement cannot be cleared',async()=>{
 const f=fixture(),p=await prepared(f);f.mode('hold');const flight=f.api.run(p);assert.equal(f.api.run(p),flight);await new Promise(setImmediate);
 const k=f.storage.key(0);f.storage.setItem(k,f.storage.getItem(k)+' ');f.finish();await assert.rejects(flight,/draft changed/);assert.equal(f.api.list().length,1);
});
test('A–B–A transition rejects the old response and retains account A history',async()=>{
 const f=fixture(),p=await prepared(f);f.mode('hold');const flight=f.api.run(p);await new Promise(setImmediate);f.accounts.bind(B);assert.equal(f.make().list().length,0);f.accounts.bind(A);f.finish();await assert.rejects(flight,/stopped/);assert.deepEqual(f.make().list(),[p]);
});
test('mismatched request, expected version, nested change, owner and invalid receipts cannot confirm',async()=>{
 for(const mutate of [r=>({...r,request_id:intentId(99)}),r=>({...r,expected_revision:rev(4)}),r=>({...r,change:{op:'put',value:{nested:{keep:'wrong'}}}}),r=>({...r,owner:B}),r=>({...r,applied_revision:null}),r=>({...r,current:{...r.current,record:{...r.current.record,user_id:B}}})]){
  const f=fixture(),p=await prepared(f);f.mutate(mutate);await assert.rejects(f.api.run(p));assert.deepEqual(f.api.list(),[p]);
 }
});
test('quota failures and absent Web Locks preserve pending drafts and never send unpersisted changes',async()=>{
 const f=fixture(),s=await f.api.read(target);f.storage.setItem=()=>{throw Error('quota')};await assert.rejects(f.api.prepare(s,{op:'put',value:1}),/quota/);assert.equal(f.calls.length,1);
 const paused=createSharedWriters({scope:f.accounts.scope(),client:f.client,storage:f.storage,locks:undefined});const read=await paused.read(target);assert.throws(()=>paused.prepare(read,{op:'put',value:1}),/Web Locks/);
});
test('invalid and non-JSON drafts are rejected before persistence or RPC; legacy storage remains untouched',async()=>{
 const f=fixture(),s=await f.api.read(target);f.storage.setItem('offline-pack','keep');f.storage.setItem('akatsuki_outbox_rm','legacy');
 for(const value of [{op:'put',value:undefined},{op:'put',value:NaN},{op:'put',value:'日'.repeat(12000)},{op:'remove',value:'extra'}])await assert.rejects(f.api.prepare(s,value));
 assert.equal(f.storage.getItem('offline-pack'),'keep');assert.equal(f.storage.getItem('akatsuki_outbox_rm'),'legacy');assert.equal(f.calls.length,1);
});

const slotKey=t=>'rm-shared-write-v1:'+A+':'+sharedCanonical(t);
const draft=(t,n,value='retained')=>({owner:A,target:t,requestId:intentId(n),expectedRevision:null,change:{op:'put',value}});
const slot=(t,history=[],active=null)=>({version:1,owner:A,target:t,history,active});
const archived=p=>({intent:p,resolution:'saved'});
const size=x=>Buffer.byteLength(x,'utf8');
const writes=f=>f.calls.filter(c=>c.name==='ga_roadmap_shared_write').length;
const historyOf=(t,n)=>Array.from({length:n},(_,i)=>archived(draft(t,1000+i)));
const nested=n=>{let v='leaf';for(let i=0;i<n;i++)v={next:v};return v};
// Build valid compact legacy JSON at a requested byte size using real
// <=32 KiB changes, rather than whitespace or an invalid oversized draft.
function sizedSlot(t,limit,active=null){
 const h=[];let i=0;
 while(true){
  const before=sharedCanonical(slot(t,h,active)),entry=archived(draft(t,5000+i,'x'.repeat(30000)));
  const after=sharedCanonical(slot(t,[...h,entry],active));
  if(size(after)<=limit){h.push(entry);i++;continue}
  const remaining=limit-size(before);
  const blank=archived(draft(t,5000+i,''));
  const overhead=size(sharedCanonical(slot(t,[...h,blank],active)))-size(before);
  if(remaining<overhead)return before+' '.repeat(remaining);
  h.push(archived(draft(t,5000+i,'x'.repeat(remaining-overhead))));
  const raw=sharedCanonical(slot(t,h,active));assert.equal(size(raw),limit);return raw;
 }
}
test('C2: 200th completion succeeds; new 201st intent is blocked before any write or history loss',async()=>{
 const f=fixture(),k=slotKey(target);f.values.set(k,sharedCanonical(slot(target,historyOf(target,199))));
 const p=await prepared(f,'200th'),r=await f.api.run(p);await f.api.acknowledge(r);
 assert.equal(f.api.history().length,200);assert.equal(f.api.list().length,0);const before=f.values.get(k),n=writes(f);
 await assert.rejects(prepared(f,'201st'),/history storage is full/);assert.equal(writes(f),n);assert.equal(f.values.get(k),before);
 assert.equal(f.make().history().length,200);
});
test('C2: old 200-history active slot can retry a committed lost reply and close as entry 201',async()=>{
 const f=fixture(),k=slotKey(target),p=draft(target,201,'original'),h=historyOf(target,200);
 f.values.set(k,sharedCanonical(slot(target,h,p)));f.mode('lost');await assert.rejects(f.api.run(p),/not confirmed/);
 const retained=f.values.get(k);f.accounts.bind(B);assert.equal(f.make().list().length,0);assert.equal(f.make().history().length,0);
 f.accounts.bind(A);assert.equal(f.values.get(k),retained);f.mode('ok');const reopened=f.make(),r=await reopened.run(reopened.list()[0]);assert.equal(r.replayed,true);
 await reopened.acknowledge(r);assert.deepEqual(reopened.history(),[...h,archived(p)]);assert.deepEqual(reopened.list(),[]);
 assert.equal(f.make().history().length,201);const before=f.values.get(k);await assert.rejects(reopened.prepare(await reopened.read(target),{op:'put',value:'new'}),/history storage is full/);assert.equal(f.values.get(k),before);
});
test('C2: full legacy conflict cannot rebase into another active intent but keeping latest still archives it',async()=>{
 const f=fixture(),k=slotKey(target),p=draft(target,202,'original'),h=historyOf(target,200);
 f.values.set(k,sharedCanonical(slot(target,h,p)));f.setValue('newer');const r=await f.api.run(p);assert.equal(r.status,'conflict');
 const before=f.values.get(k),n=writes(f);await assert.rejects(f.api.resolve(r,r.current,true),/history storage is full/);assert.equal(f.values.get(k),before);assert.equal(writes(f),n);
 await f.api.resolve(r,r.current,false);assert.deepEqual(f.make().history(),[...h,{intent:p,resolution:'kept-current'}]);assert.deepEqual(f.make().list(),[]);assert.equal(writes(f),n);
});
test('C2: nested drafts fit every protocol envelope; original input depth cap still rejects before sending',async()=>{
 const f=fixture();
 for(const depth of [14,15,16,17,18,19]){
  const p=await prepared(f,nested(depth));const r=await f.api.run(p);assert.equal(r.status,'saved');await f.api.acknowledge(r);
  assert.deepEqual(f.make().history().at(-1).intent,p);assert.equal(f.make().list().length,0);
 }
 const n=writes(f),before=f.values.get(slotKey(target));await assert.rejects(prepared(f,nested(20)),/deeply nested/);assert.equal(writes(f),n);assert.equal(f.values.get(slotKey(target)),before);
});
test('C2: slot byte reservation blocks a new intent before sending; legacy boundary still drains',async()=>{
 const f=fixture(),k=slotKey(target),p=draft(target,204,'a'),old=sizedSlot(target,512000,p);
 f.values.set(k,old);const original=JSON.parse(old).history;
 const r=await f.api.run(p);await f.api.acknowledge(r);
 assert.deepEqual(f.make().history(),[...original,archived(p)]);assert.ok(size(f.values.get(k))>512000&&size(f.values.get(k))<=512064);
 const before=f.values.get(k),n=writes(f);await assert.rejects(prepared(f,'next'),/full|too large/);assert.equal(f.values.get(k),before);assert.equal(writes(f),n);
 const g=fixture(),closed=sizedSlot(target,511650);g.values.set(k,closed);
 await assert.rejects(prepared(g,'x'.repeat(1000)),/full|too large/);assert.equal(writes(g),0);assert.equal(g.values.get(k),closed);
});
test('C2: owner-wide budget includes every other target reservation, and old pending work can still close',async()=>{
 const f=fixture(),k=slotKey(target),p=draft(target,205,'old'),otherTargets=[1,2,3].map(n=>({...target,key:'other-'+n}));
 for(const t of otherTargets)f.values.set(slotKey(t),sizedSlot(t,500000));
 const old=sizedSlot(target,500000,p);f.values.set(k,old);
 const originals=new Map(f.values),s=await f.api.read({...target}); // reviewed target remains original
 assert.equal(f.api.list().length,1);
 // Another new target would cross the reserved owner budget. The fixture read
 // returns its fixed target, so use an existing different slot with a matching
 // synthetic read, while keeping the same controller, lock and storage.
 const t=otherTargets[0],client={rpc:async(name,args)=>name==='ga_roadmap_shared_read'?{data:{protocol:'roadmap.shared.v1',owner:A,target:args.p_target,revision:null,record:null},error:null}:f.client.rpc(name,args)};
 const other=createSharedWriters({scope:f.accounts.scope(),client,storage:f.storage,locks:f.locks,newId:()=>intentId(900)});
 await assert.rejects(other.prepare(await other.read(t),{op:'put',value:'x'}),/full/);
 assert.deepEqual(f.values,originals);assert.equal(writes(f),0);
 const r=await f.api.run(p);await f.api.acknowledge(r);assert.deepEqual(f.make().list(),[]);assert.ok([...f.values.values()].reduce((n,v)=>n+size(v),0)>2000000);
 for(const t of otherTargets)assert.equal(f.values.get(slotKey(t)),originals.get(slotKey(t)));
 await assert.rejects(f.api.prepare(s,{op:'put',value:'new'}),/full|too large/);
});
test('C2: reserved bytes make terminal closure fit the same physical quota; a failed rebase retains exact work',async()=>{
 const f=fixture(),k=slotKey(target),p=await prepared(f,'日'.repeat(1000)),limit=size(f.values.get(k));
 const put=f.storage.setItem;f.storage.setItem=(key,value)=>{if(size(value)>limit)throw Error('quota');put(key,value)};
 f.setValue('newer');const r=await f.api.run(p),before=f.values.get(k);
 await assert.rejects(f.api.resolve(r,r.current,true),/quota/);assert.equal(f.values.get(k),before);
 await f.api.resolve(r,r.current,false);assert.equal(f.api.list().length,0);assert.deepEqual(f.make().history(),[{intent:p,resolution:'kept-current'}]);assert.ok(size(f.values.get(k))<=limit);
});

test('C2: aggregate admission rejects unreserved legacy completion overhead even when raw bytes would fit',async()=>{
 const control=fixture();await prepared(control,'fits raw only');const newBytes=size(control.values.get(slotKey(target)));
 const f=fixture(),others=[1,2,3,4].map(n=>({...target,key:'reserve-'+n}));
 const totals=[500000,500000,500000,500000-newBytes];
 for(let i=0;i<others.length;i++){
  const t=others[i],p=i===3?draft(t,501,'legacy pending'):null;
  f.values.set(slotKey(t),sizedSlot(t,totals[i],p));
 }
 assert.equal([...f.values.values()].reduce((n,v)=>n+size(v),0)+newBytes,2000000);
 const before=new Map(f.values);await assert.rejects(prepared(f,'fits raw only'),/history storage is full/);assert.deepEqual(f.values,before);assert.equal(writes(f),0);
 // A clean owner with exactly the same raw bytes but no pending legacy
 // terminal overhead can use the budget, including an exact boundary.
 const g=fixture();
 for(let i=0;i<others.length;i++)g.values.set(slotKey(others[i]),sizedSlot(others[i],totals[i]));
 const p=await prepared(g,'fits raw only');assert.equal([...g.values.values()].reduce((n,v)=>n+size(v),0),2000000);
 const r=await g.api.run(p);await g.api.acknowledge(r);assert.equal(g.api.list().length,0);
});
test('C2: a valid old depth-17 pending intent remains recoverable after reload',async()=>{
 const f=fixture(),p=draft(target,209,nested(17)),k=slotKey(target),h=historyOf(target,2);
 f.values.set(k,sharedCanonical(slot(target,h,p)));const reopened=f.make(),r=await reopened.run(reopened.list()[0]);await reopened.acknowledge(r);
 assert.deepEqual(f.make().history(),[...h,archived(p)]);assert.deepEqual(f.make().list(),[]);
});


test('C3: exact JSONB bytes and depth match the server boundary; oversized drafts never send',async()=>{
 const accepted=[{op:'put',value:'x'.repeat(32742)},{op:'put',value:'日'.repeat(10914)},{op:'put',value:{next:'x'.repeat(32732)}}];
 const rejected=[{op:'put',value:'x'.repeat(32743)},{op:'put',value:'日'.repeat(10914)+'x'},{op:'put',value:{next:'x'.repeat(32733)}}];
 for(let i=0;i<accepted.length;i++){
  assert.equal(sharedInputBytes(accepted[i]),32768);assert.equal(sharedInputBytes(rejected[i]),32769);
  const f=fixture(),s=await f.api.read(target);
  await assert.rejects(f.api.prepare(s,rejected[i]),/32,768-byte/);assert.equal(f.values.size,0);assert.equal(writes(f),0);
  const p=await f.api.prepare(s,accepted[i]);assert.deepEqual(p.change,accepted[i]);const r=await f.api.run(p);await f.api.acknowledge(r);
 }
 assert.equal(size(sharedCanonical(rejected[0])),32766);
 const numeric={op:'put',value:[1e21,1e-7,-2.5e-8,1e-6,0,false,null,'日','😀','\u0001','\n','"','\\']};
 const pgText='{"op": "put", "value": [1000000000000000000000, 0.0000001, -0.000000025, 0.000001, 0, false, null, "日", "😀", "\\u0001", "\\n", "\\\"", "\\\\"]}';
 assert.equal(sharedInputBytes(numeric),size(pgText));
 assert.equal(sharedInputBytes({op:'put',value:Array(3)}),size('{"op": "put", "value": [null, null, null]}'));
 assert.doesNotThrow(()=>sharedInputBytes({op:'put',value:nested(19)}));
 assert.throws(()=>sharedInputBytes({op:'put',value:nested(20)}),/deeply nested/);
 const f=fixture(),s=await f.api.read(target);
 for(const value of ['\u0000','\ud800','\udc00'])await assert.rejects(f.api.prepare(s,{op:'put',value}),/NUL|Unicode/);
 assert.equal(f.values.size,0);assert.equal(writes(f),0);
});
const legacyC3=f=>{const p=draft(target,700,'x'.repeat(32743));f.values.set(slotKey(target),sharedCanonical(slot(target,[],p)));return p};
async function rejectedC3(f,api,p){
 f.mode('bounds');let proof;
 await assert.rejects(api.run(p),e=>{proof=e;return e instanceof SharedInputRejection});return proof;
}
test('C3: only exact receipt-checked rejection authorizes correction; new UUID and latest review retain original history',async()=>{
 const f=fixture(),p=legacyC3(f),raw=f.values.get(slotKey(target));f.mode('generic22023');
 await assert.rejects(f.api.run(p),e=>!(e instanceof SharedInputRejection)&&/not confirmed/.test(e.message));
 assert.equal(f.values.get(slotKey(target)),raw);
 const api=f.make(),proof=await rejectedC3(f,api,p);assert.equal(f.values.get(slotKey(target)),raw);
 await assert.rejects(api.keepRejected(new SharedInputRejection()),/confirmation/);
 await assert.rejects(f.api.keepRejected(proof),/confirmation/);
 f.setValue('newer value');const latest=await api.read(target);
 await assert.rejects(api.correctRejected(proof,{...latest},{op:'put',value:'shorter'}),/review/);
 await assert.rejects(api.correctRejected(proof,latest,p.change),/32,768-byte/);
 assert.equal(f.values.get(slotKey(target)),raw);
 const n=writes(f),next=await api.correctRejected(proof,latest,{op:'put',value:'shorter'});
 assert.equal(writes(f),n);assert.notEqual(next.requestId,p.requestId);assert.equal(next.expectedRevision,latest.revision);assert.deepEqual(next.target,p.target);
 assert.deepEqual(f.make().history(),[{intent:p,resolution:'rejected'}]);assert.deepEqual(f.make().list(),[next]);
 await assert.rejects(api.keepRejected(proof),/draft changed/);
 f.mode('ok');const restored=f.make(),r=await restored.run(restored.list()[0]);await restored.acknowledge(r);
 assert.equal(f.snapshot().record.value,'shorter');assert.deepEqual(restored.history().map(h=>h.resolution),['rejected','saved']);
});
test('C3: rejected proof is account scoped, stale bytes cannot close, and reload requires another original retry',async()=>{
 const f=fixture(),p=legacyC3(f);const proof=await rejectedC3(f,f.api,p);const before=f.values.get(slotKey(target));
 // Revoked account scopes fail synchronously before scheduling a Web Lock.
 const writesBeforeSwitch=writes(f);
 f.accounts.bind(B);assert.throws(()=>f.api.keepRejected(proof),/stopped/);assert.equal(f.make().list().length,0);
 assert.equal(f.values.get(slotKey(target)),before);assert.equal(writes(f),writesBeforeSwitch);
 f.accounts.bind(A);assert.deepEqual(f.make().list(),[p]);
 const reopened=f.make();await assert.rejects(reopened.keepRejected(proof),/confirmation/);
 const fresh=await rejectedC3(f,reopened,p);f.values.set(slotKey(target),before+' ');
 await assert.rejects(reopened.keepRejected(fresh),/draft changed/);assert.equal(f.values.get(slotKey(target)),before+' ');
 const final=await rejectedC3(f,reopened,p);await reopened.keepRejected(final);assert.deepEqual(reopened.list(),[]);assert.deepEqual(reopened.history(),[{intent:p,resolution:'rejected'}]);
});
test('C3: even the exact error cannot unlock a valid draft; lost and delayed account replies preserve retry',async()=>{
 const f=fixture(),p=await prepared(f,'valid'),before=f.values.get(slotKey(target));f.mode('bounds');
 await assert.rejects(f.api.run(p),e=>!(e instanceof SharedInputRejection)&&/not confirmed/.test(e.message));assert.equal(f.values.get(slotKey(target)),before);
 const g=fixture(),old=legacyC3(g),raw=g.values.get(slotKey(target));g.mode('hold-reject');const flight=g.api.run(old);await new Promise(setImmediate);
 g.accounts.bind(B);g.accounts.bind(A);g.finish();await assert.rejects(flight,/stopped/);assert.equal(g.values.get(slotKey(target)),raw);
});

test('N1: exact receipt-checked name collision permits correction, not arbitrary uniqueness errors or forged proof',async()=>{
 const f=fixture(),place={kind:'place',id:'rm-example'},snap={protocol:'roadmap.shared.v1',owner:A,target:place,revision:null,record:null};
 let mode='generic',counter=0;
 const client={rpc:async(name,args)=>{
  if(name==='ga_roadmap_shared_read')return {error:null,data:structuredClone(snap)};
  assert.equal(name,'ga_roadmap_shared_write');assert.deepEqual(args.p_target,place);
  return {data:null,error:{code:'23505',message:mode==='generic'?'duplicate key value violates unique constraint':'place name matches another saved place; review places'}}
 }};
 const make=()=>createSharedWriters({scope:f.accounts.scope(),client,storage:f.storage,locks:f.locks,newId:()=>intentId(++counter)});
 const api=make(),p=await api.prepare(await api.read(place),{op:'create',label:'Cafe',class:'cafe',aliases:[],ord:10});
 const raw=f.values.get(slotKey(place));
 await assert.rejects(api.run(p),e=>!(e instanceof SharedPlaceNameCollision)&&/not confirmed/.test(e.message));
 assert.equal(f.values.get(slotKey(place)),raw);
 mode='exact';let proof;
 await assert.rejects(api.run(p),e=>{proof=e;return e instanceof SharedPlaceNameCollision});
 await assert.rejects(api.keepRejected(new SharedPlaceNameCollision()),/confirmation/);
 await assert.rejects(make().keepRejected(proof),/confirmation/);
 assert.equal(f.values.get(slotKey(place)),raw);
 const next=await api.correctRejected(proof,await api.read(place),{...p.change,label:'Other cafe'});
 assert.notEqual(next.requestId,p.requestId);assert.deepEqual(next.target,p.target);assert.equal(next.expectedRevision,null);
 assert.deepEqual(api.history(),[{intent:p,resolution:'rejected'}]);assert.deepEqual(api.list(),[next]);
});
