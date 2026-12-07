import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createSdkAccountGate} from './gate.ts';
const id=n=>'a5c60000-0000-4000-8000-'+String(n).padStart(12,'0');
const a={access_token:'test-A',expires_at:2000,user:{id:id(1),is_anonymous:false}};
const b={access_token:'test-B',expires_at:2000,user:{id:id(2),is_anonymous:false}};
const user=s=>({id:s.user.id,is_anonymous:false,email:s.user.id+'@example.invalid'});
const deferred=()=>{let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j});return {promise,resolve,reject}};
const tick=()=>new Promise(r=>setImmediate(r));
function setup({read=async()=>null,verify=async token=>user(token===a.access_token?a:b)}={}){
 let cb,clock=1000000,online=true,reads=0;
 const tokens=[];
 const gate=createSdkAccountGate({read:()=>{reads++;return read()},verify:token=>{tokens.push(token);return verify(token)},subscribe:f=>{cb=f;return()=>{cb=null}}},{now:()=>clock,online:()=>online});
 gate.start();
 return {gate,emit:(event,s)=>cb(event,s),tokens,reads:()=>reads,advance:n=>{clock+=n},offline:()=>{online=false}};
}
test('no data document before exact verified owner; bootstrap never overrides a later event',async()=>{
 const old=deferred(),confirmed=deferred();
 const h=setup({read:()=>old.promise,verify:()=>confirmed.promise});
 assert.throws(()=>h.gate.boundDocument());
 h.emit('SIGNED_IN',b);await tick();
 assert.deepEqual(h.tokens,[b.access_token]);assert.throws(()=>h.gate.boundDocument());
 old.resolve(a);await tick();assert.equal(h.gate.snapshot().status,'checking');
 confirmed.resolve(user(b));await tick();
 assert.equal(h.gate.snapshot().owner,b.user.id);
 const doc=h.gate.boundDocument();
 assert.throws(()=>doc.capture(true));doc.ready();assert.equal(doc.capture(true).header,'Bearer '+b.access_token);
 h.gate.start();assert.equal(h.reads(),1);
});
test('delayed verification cannot revive signed-out or newer account state',async()=>{
 const hold=deferred();
 const h=setup({verify:token=>token===a.access_token?hold.promise:Promise.resolve(user(b))});
 await tick();h.emit('SIGNED_IN',a);await tick();
 h.emit('SIGNED_OUT',null);
 h.emit('INITIAL_SESSION',a);
 hold.resolve(user(a));await tick();
 assert.equal(h.gate.snapshot().status,'signed-out');assert.throws(()=>h.gate.boundDocument());
 h.emit('SIGNED_IN',b);await tick();
 assert.equal(h.gate.snapshot().owner,b.user.id);assert.equal(h.gate.boundDocument().token(),b.access_token);
});
test('token rotation, foreign owner, sign-out and malformed or anonymous sessions retire the exact original document',async t=>{
 for(const [event,session] of [
  ['TOKEN_REFRESHED',{...a,access_token:'rotated'}],['TOKEN_REFRESHED',a],
  ['SIGNED_IN',b],['SIGNED_OUT',null],['SIGNED_IN',{...a,user:{...a.user,is_anonymous:true}}],
 ])await t.test(event,async()=>{
  const h=setup({read:async()=>a});await tick();
  const doc=h.gate.boundDocument();doc.ready();const lease=doc.capture(true);
  h.emit('SIGNED_IN',{...a});lease.assert();
  h.emit(event,session);
  assert.equal(h.gate.snapshot().status,'reload-required');assert.equal(h.gate.snapshot().owner,null);
  assert.equal(lease.signal.aborted,true);assert.throws(lease.assert);
  h.emit('SIGNED_IN',a);assert.throws(()=>h.gate.boundDocument());assert.throws(()=>doc.token());
 });
});
test('anonymous, expired, malformed and mismatched verification never bind a data client',async()=>{
 for(const candidate of [{...a,user:{...a.user,is_anonymous:true}},{...a,expires_at:999},{...a,access_token:''},{...a,user:{id:'invalid'}}]){
  const h=setup({read:async()=>candidate});await tick();assert.equal(h.gate.snapshot().status,'unavailable');assert.deepEqual(h.tokens,[]);assert.throws(()=>h.gate.boundDocument());
 }
 for(const reply of [null,user(b),{...user(a),is_anonymous:true}]){
  const h=setup({read:async()=>a,verify:async()=>reply});await tick();
  assert.equal(h.gate.snapshot().status,'unavailable');assert.throws(()=>h.gate.boundDocument());
 }
 const h=setup({read:async()=>a,verify:async()=>{throw Error('denied')}});await tick();assert.equal(h.gate.snapshot().status,'unavailable');
});
test('expiry and connectivity prevent new requests; retirement and failed logout are irreversible',async()=>{
 const h=setup({read:async()=>a});await tick();
 const doc=h.gate.boundDocument();doc.ready();const lease=doc.capture(true);
 h.advance(1000000);assert.throws(()=>doc.capture());assert.throws(lease.assert);
 h.gate.retire('sign-out-requested');h.gate.finishSignOut(false);assert.equal(h.gate.snapshot().reason,'sign-out-unconfirmed');
 assert.throws(()=>h.gate.boundDocument());h.emit('SIGNED_IN',a);assert.throws(()=>h.gate.boundDocument());
 const h2=setup({read:async()=>a});await tick();h2.offline();assert.throws(()=>h2.gate.boundDocument().capture());h2.gate.retire('offline');
 assert.equal(h2.gate.snapshot().status,'reload-required');
});
