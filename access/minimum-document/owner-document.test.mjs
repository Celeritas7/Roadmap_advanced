import assert from 'node:assert/strict';
import test from 'node:test';
import {createOwnerDocument} from './owner-document.ts';
const a={owner:'a5c00000-0000-4000-8000-000000000001',token:'synthetic-A'};
const b={owner:'a5c00000-0000-4000-8000-000000000002',token:'synthetic-B'};
test('native document does not write before all initial reads are confirmed',()=>{
 const d=createOwnerDocument(a);assert.equal(d.snapshot().status,'loading');
 assert.throws(()=>d.capture(true));assert.equal(d.capture().header,'Bearer synthetic-A');
 d.ready();assert.equal(d.capture(true).header,'Bearer synthetic-A');
});
test('owner change retires outstanding work; stale bootstrap cannot revive it',()=>{
 const d=createOwnerDocument(a);d.ready();const lease=d.capture(true),ticket=d.beginAuthRead();
 let noticed=0;d.subscribe(()=>{noticed++;assert.equal(d.active(),false);assert.equal(d.snapshot().owner,null)});
 d.observe(b);assert.equal(noticed,1);assert.equal(lease.signal.aborted,true);assert.throws(lease.assert);
 assert.equal(d.acceptAuthRead(ticket,a),false);d.observe(a);assert.throws(d.ready);
 assert.throws(()=>d.token());assert.equal(noticed,1);
});
test('same exact auth event is stable but old bootstrap tickets expire',()=>{
 const d=createOwnerDocument(a);d.ready();const lease=d.capture(),ticket=d.beginAuthRead();
 d.observe({...a});lease.assert();assert.equal(d.acceptAuthRead(ticket,null),false);
 assert.equal(d.snapshot().status,'ready');const fresh=d.beginAuthRead();assert.equal(d.acceptAuthRead(fresh,a),true);
 assert.equal(d.acceptAuthRead(fresh,a),false);
});
test('sign-out, anonymous event, token rotation and offline hold do not adopt replacement credentials',()=>{
 for(const replacement of [null,{...a,anonymous:true},{...a,token:'fresh'},b]){
  const d=createOwnerDocument(a);const lease=d.capture();d.observe(replacement);assert.throws(lease.assert);
  assert.equal(d.snapshot().status,'reload-required');assert.throws(()=>d.capture());
 }
 let online=true;const d=createOwnerDocument(a,{online:()=>online});d.ready();const lease=d.capture(true);
 online=false;assert.throws(lease.assert);d.retire('offline');online=true;assert.throws(()=>d.capture());
});
test('fresh document accepts only its own identity and no old lease',()=>{
 const first=createOwnerDocument(a);first.ready();const old=first.capture(true);first.retire('page-hidden');
 const second=createOwnerDocument(b);second.ready();assert.equal(second.capture(true).header,'Bearer synthetic-B');assert.throws(old.assert);
 assert.throws(()=>createOwnerDocument({...a,anonymous:true}));
 assert.throws(()=>createOwnerDocument({...a,token:''}));
});
