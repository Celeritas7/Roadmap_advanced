import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createPlanFilter,projectCurrentPlan} from './plan-filter.ts';
const owner='a5c40000-0000-4000-8000-000000000001',other='a5c40000-0000-4000-8000-000000000002';
const id=n=>'a5c50000-0000-4000-8000-'+String(n).padStart(12,'0');
const stamp='2026-12-04T18:30:00.123456+00:00';
const task=(n,patch={})=>({id:id(n),user_id:owner,parent_id:n===1?null:id(1),title:'Same title',done:false,
 kind:'task',position:n,expanded:true,tags:[],streak:0,streak_day:null,created_at:stamp,updated_at:stamp,...patch});
function fixture(){
 const tasks=[task(1,{kind:'group',title:'Root',tags:['dx']}),task(2,{tags:['wf','dx']}),
  task(3,{tags:['wf','dx']}),task(4,{tags:['dx']}),task(5,{tags:['wf']}),task(6,{parent_id:id(5),title:'Retained child'})];
 const records=[[2,'linked'],[3,'unlinked-review'],[5,'unlinked-review']].map(([n,state])=>{
  const row=tasks.find(t=>t.id===id(n)),linked=state==='linked';
  return {task_id:row.id,title:row.title,done:row.done,updated_at:row.updated_at,state,link_count:linked?1:0,
   link_id:linked?id(n+100):null,source_seq:linked?String(n+100):null};
 });
 return {protocol:'rm-a5c-minimum-snapshot-v1',owner_id:owner,complete:true,tasks,
  visibility:{protocol:'rm-a5b-mirror-visibility-v1',owner_id:owner,complete:true,scope:'legacy-link-display-only',
   task_count:tasks.length,link_count:1,unmatched_link_count:0,records,productionQualified:false,admissionEnabled:false,mutationAllowed:false},
  productionQualified:false};
}
const strip=tasks=>tasks.map(({user_id,...row})=>row);
const ids=rows=>rows.map(row=>row.id);
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
function harness(read){
 const response=fixture(),original=strip(response.tasks);let rows=original,valid=true,online=true,time=100;
 const filter=createPlanFilter({getRows:()=>rows,available:()=>online,
  capture:()=>({owner,assert(){if(!valid)throw Error('Account retired')}}),read:read??(async()=>response),now:()=>time});
 return {response,original,filter,change(next){rows=next},retire(){valid=false},offline(){online=false},advance(n){time+=n},rows:()=>rows};
}
test('actual canonical identities, order, ordinary same-title tasks and needed ancestors are preserved',()=>{
 const response=fixture(),rows=strip(response.tasks).reverse(),before=JSON.stringify(rows);
 const selected=projectCurrentPlan(response,owner,rows);
 assert.deepEqual(ids(selected),[6,5,4,2,1].map(id));
 for(const row of selected)assert.strictEqual(row,rows.find(r=>r.id===row.id));
 assert.equal(JSON.stringify(rows),before);
 assert.equal(Object.isFrozen(rows[0]),false);
});
test('complete row correspondence refuses stale fields, missing/extra rows, duplicate IDs and foreign accounts',()=>{
 const response=fixture(),original=strip(response.tasks);
 for(const rows of [original.slice(1),[...original,original[0]],
  original.map((r,i)=>i===2?{...r,title:'Changed'}:r),
  original.map((r,i)=>i===2?{...r,done:true}:r),
  original.map((r,i)=>i===2?{...r,user_id:other}:r),
  original.map((r,i)=>i===2?{...r,id:id(99)}:r),
  original.map((r,i)=>i===2?{...r,tags:['wf','changed']}:r),
  original.map((r,i)=>i===2?{...r,updated_at:stamp.replace('123456','123457')}:r)]){
  const before=JSON.stringify(rows);
  assert.throws(()=>projectCurrentPlan(response,owner,rows));
  assert.equal(JSON.stringify(rows),before);
 }
 assert.throws(()=>projectCurrentPlan(response,other,original));
});
test('normal filter is reversible, does not replace store or write queue, and expires',async()=>{
 const h=harness(),before=JSON.stringify(h.original);
 await h.filter.linked();
 assert.equal(h.filter.snapshot().mode,'linked');
 assert.deepEqual(ids(h.filter.rows(h.rows())),[1,2,4,5,6].map(id));
 assert.strictEqual(h.rows(),h.original);
 h.filter.all();
 assert.strictEqual(h.filter.rows(h.rows()),h.original);
 await h.filter.linked();h.advance(30000);h.filter.expire();
 assert.equal(h.filter.snapshot().mode,'all');
 assert.strictEqual(h.filter.rows(h.rows()),h.original);
 assert.equal(JSON.stringify(h.original),before);
});
test('missing or denied snapshot never hides anything',async()=>{
 const h=harness(async()=>{throw Error('Route missing')});
 await h.filter.linked();
 assert.equal(h.filter.snapshot().mode,'all');
 assert.strictEqual(h.filter.rows(h.rows()),h.original);
 assert.match(h.filter.snapshot().message,/Route missing/);
});
test('native edit during assessment refuses older readback',async()=>{
 const d=deferred(),h=harness(()=>d.promise),pending=h.filter.linked();
 const edited=h.original.map(r=>r.id===id(4)?{...r,done:true}:r);
 h.change(edited);d.resolve(h.response);await pending;
 assert.equal(h.filter.snapshot().mode,'all');
 assert.strictEqual(h.filter.rows(h.rows()),edited);
});
test('native edit after assessment immediately uses complete new tree',async()=>{
 const h=harness();await h.filter.linked();
 const edited=h.original.map(r=>r.id===id(4)?{...r,done:true}:r);
 h.change(edited);
 assert.strictEqual(h.filter.rows(h.rows()),edited);
});
test('retired account, offline and expired in-flight responses cannot hide rows',async t=>{
 for(const change of [h=>h.retire(),h=>h.offline(),h=>h.advance(30000)])await t.test('retired or stale',async()=>{
  const d=deferred(),h=harness(()=>d.promise),pending=h.filter.linked();change(h);d.resolve(h.response);await pending;
  assert.equal(h.filter.snapshot().mode,'all');assert.strictEqual(h.filter.rows(h.rows()),h.original);
 });
});
test('old in-flight assessment cannot overwrite a newer explicit All or linked choice',async()=>{
 const old=deferred(),fresh=deferred();let calls=0;
 const h=harness(()=>++calls===1?old.promise:fresh.promise),first=h.filter.linked();
 h.filter.all();const second=h.filter.linked();fresh.resolve(h.response);await second;
 const chosen=h.filter.snapshot();assert.equal(chosen.mode,'linked');
 old.reject(Error('old failure'));await first;
 assert.strictEqual(h.filter.snapshot(),chosen);
 h.filter.all();assert.strictEqual(h.filter.rows(h.rows()),h.original);
});
export {fixture,strip,id,owner};
