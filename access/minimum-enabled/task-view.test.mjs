import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseMinimumSnapshot,selectMinimumTasks,minimumSnapshotProtocol} from './task-view.mjs';

const owner='a5c40000-0000-4000-8000-000000000001';
const other='a5c40000-0000-4000-8000-000000000002';
const id=n=>'a5c50000-0000-4000-8000-'+String(n).padStart(12,'0');
const stamp='2026-12-04T18:30:00.123456+00:00';
const task=(n,patch={})=>({id:id(n),user_id:owner,parent_id:n===1?null:id(1),title:'Same title',
 done:false,kind:'task',position:n,expanded:true,tags:[],streak:0,streak_day:null,
 created_at:stamp,updated_at:stamp,...patch});
function fixture(){
 const tasks=[task(1,{kind:'group',title:'Root',tags:['dx']}),task(2,{tags:['wf','dx']}),
  task(3,{tags:['wf','dx']}),task(4,{tags:['dx']}),task(5,{tags:['wf','orphaned']}),
  task(6),task(7,{kind:'group',title:'Linked historical folder'}),task(8,{tags:['wf']}),
  task(9,{parent_id:id(8),title:'Ordinary child of retained candidate'}),
  task(10,{parent_id:id(7),title:'Ordinary child of linked folder'})];
 const records=[[2,'linked'],[3,'unlinked-review'],[5,'link-review'],[6,'link-review'],
  [7,'link-review'],[8,'unlinked-review']].map(([n,state])=>{
  const row=tasks.find(t=>t.id===id(n)),linked=state!=='unlinked-review';
  return {task_id:row.id,title:row.title,done:row.done,updated_at:row.updated_at,state,
   link_count:linked?1:0,link_id:linked?id(n+100):null,source_seq:linked?String(n+100):null};
 });
 return {protocol:minimumSnapshotProtocol,owner_id:owner,complete:true,tasks,
  visibility:{protocol:'rm-a5b-mirror-visibility-v1',owner_id:owner,complete:true,
   scope:'legacy-link-display-only',task_count:tasks.length,link_count:5,unmatched_link_count:1,
   records,productionQualified:false,admissionEnabled:false,mutationAllowed:false},productionQualified:false};
}
const ids=rows=>rows.map(row=>row.id);
const invalid=work=>assert.throws(work,error=>error.code==='RM_MIN_SNAPSHOT_INVALID');

test('normal linked view preserves ordinary tasks, exact identities and necessary ancestors',()=>{
 const raw=fixture(),before=JSON.stringify(raw),snapshot=parseMinimumSnapshot(raw,owner);
 const linked=selectMinimumTasks(snapshot);
 assert.deepEqual(ids(linked),[1,2,4,7,8,9,10].map(id));
 assert.ok(linked.some(row=>row.id===id(2))&&linked.some(row=>row.id===id(4)),
  'equal titles must not merge ordinary and authoritative tasks');
 assert.equal(linked.find(row=>row.id===id(8)).title,'Same title');
 assert.deepEqual(selectMinimumTasks(snapshot,'all'),raw.tasks);
 assert.strictEqual(selectMinimumTasks(snapshot,'all'),snapshot.tasks);
 assert.equal(JSON.stringify(raw),before);
 assert.equal(Object.isFrozen(raw),false);assert.equal(Object.isFrozen(raw.tasks[0]),false);
 assert.equal(Object.isFrozen(linked),true);assert.equal(Object.isFrozen(snapshot.visibility.records),true);
 assert.throws(()=>snapshot.tasks[1].tags.push('changed'),TypeError);
 assert.throws(()=>snapshot.visibility.records[0].title='changed',TypeError);
 raw.tasks[1].tags.push('input-only');raw.tasks[1].title='Input changed';
 raw.visibility.records[0].title='Input report changed';
 assert.deepEqual(snapshot.tasks[1].tags,['wf','dx']);assert.equal(snapshot.tasks[1].title,'Same title');
 assert.equal(snapshot.visibility.records[0].title,'Same title');
});

test('only a validated branded snapshot can select a view; mode changes restore exact rows',()=>{
 const snapshot=parseMinimumSnapshot(fixture(),owner),original=JSON.stringify(snapshot);
 for(const forged of [fixture(),{...snapshot},structuredClone(snapshot),null,{},[]])invalid(()=>selectMinimumTasks(forged));
 for(const mode of ['review','',null,false,{}])invalid(()=>selectMinimumTasks(snapshot,mode));
 for(let n=0;n<3;n++){
  assert.equal(selectMinimumTasks(snapshot,'linked').length,7);
  assert.equal(selectMinimumTasks(snapshot,'all').length,10);
 }
 assert.equal(JSON.stringify(snapshot),original);
});

test('incomplete, foreign and forged envelopes fail closed',async t=>{
 const cases={
  'wrong protocol':x=>x.protocol='other',
  'extra envelope field':x=>x.allow=true,
  'missing envelope field':x=>delete x.complete,
  'incomplete envelope':x=>x.complete=false,
  'production authority':x=>x.productionQualified=true,
  'other envelope owner':x=>x.owner_id=other,
  'other row owner':x=>x.tasks[2].user_id=other,
  'other review owner':x=>x.visibility.owner_id=other,
  'incomplete review':x=>x.visibility.complete=false,
  'review admission authority':x=>x.visibility.admissionEnabled=true,
  'task count mismatch':x=>x.visibility.task_count++,
  'duplicate task id':x=>x.tasks[3].id=x.tasks[2].id,
  'duplicate review id':x=>x.visibility.records[1].task_id=x.visibility.records[0].task_id,
  'absent reviewed row':x=>x.visibility.records[0].task_id=id(999),
  'missing tagged mirror assessment':x=>x.visibility.records.splice(1,1),
  'link count mismatch':x=>x.visibility.link_count++,
  'unknown task column':x=>x.tasks[0].unknown='unreviewed',
 };
 for(const [name,mutate] of Object.entries(cases))await t.test(name,()=>{
  const raw=fixture();mutate(raw);const before=JSON.stringify(raw);
  invalid(()=>parseMinimumSnapshot(raw,owner));assert.equal(JSON.stringify(raw),before);
 });
 invalid(()=>parseMinimumSnapshot(fixture(),'invalid-owner'));
});

test('stale row correspondence and inconsistent linked states cannot hide records',async t=>{
 const cases={
  'changed raw title':x=>x.tasks[1].title='Changed after review',
  'changed raw completion':x=>x.tasks[1].done=true,
  'changed raw timestamp':x=>x.tasks[1].updated_at='2026-12-04T18:30:00.123457+00:00',
  'changed report title':x=>x.visibility.records[0].title='Changed review',
  'changed report completion':x=>x.visibility.records[0].done=true,
  'changed report timestamp':x=>x.visibility.records[0].updated_at='2026-12-04T18:30:00.123457+00:00',
  'linked task missing mirror tag':x=>x.tasks[1].tags=['dx'],
  'linked task now orphaned':x=>x.tasks[1].tags.push('wf-orphan'),
  'linked record is a group':x=>x.tasks[1].kind='group',
  'unlinked ordinary task':x=>x.tasks[2].tags=[],
  'unlinked group':x=>x.tasks[2].kind='group',
 };
 for(const [name,mutate] of Object.entries(cases))await t.test(name,()=>{
  const raw=fixture();mutate(raw);invalid(()=>parseMinimumSnapshot(raw,owner));
 });
});

test('complete ancestry and full task shape are checked before projecting',async t=>{
 const cases={
  'missing ancestor':x=>x.tasks[3].parent_id=id(999),
  'self cycle':x=>x.tasks[3].parent_id=x.tasks[3].id,
  'ancestor cycle':x=>x.tasks[0].parent_id=x.tasks[8].id,
  'missing task column':x=>delete x.tasks[3].expanded,
  'invalid task id':x=>x.tasks[3].id='not-a-uuid',
  'invalid kind':x=>x.tasks[3].kind='folder',
  'invalid completion':x=>x.tasks[3].done='false',
  'invalid expansion':x=>x.tasks[3].expanded=1,
  'unsafe position':x=>x.tasks[3].position=Number.MAX_SAFE_INTEGER+1,
  'noninteger position':x=>x.tasks[3].position=0.5,
  'invalid streak':x=>x.tasks[3].streak=-1,
  'invalid streak day':x=>x.tasks[3].streak_day='2026-02-30',
  'invalid timestamp':x=>x.tasks[3].created_at='not-a-date',
  'invalid tags':x=>x.tasks[3].tags=[{tag:'wf'}],
  'sparse tags':x=>x.tasks[3].tags=Array(1),
  'invalid title':x=>x.tasks[3].title={text:'title'},
  'oversized title':x=>x.tasks[3].title='x'.repeat(262145),
 };
 for(const [name,mutate] of Object.entries(cases))await t.test(name,()=>{
  const raw=fixture();mutate(raw);invalid(()=>parseMinimumSnapshot(raw,owner));
 });
});

test('empty and maximum complete views are supported without recursive ancestor traversal',()=>{
 const empty=fixture();empty.tasks=[];Object.assign(empty.visibility,{task_count:0,link_count:0,unmatched_link_count:0,records:[]});
 assert.deepEqual(selectMinimumTasks(parseMinimumSnapshot(empty,owner)),[]);
 const raw=fixture();raw.tasks=Array.from({length:5000},(_,n)=>task(n+1,{kind:'group',parent_id:n===0?null:id(n)}));
 Object.assign(raw.visibility,{task_count:5000,link_count:0,unmatched_link_count:0,records:[]});
 assert.equal(selectMinimumTasks(parseMinimumSnapshot(raw,owner)).length,5000);
 raw.tasks.push(task(5001));raw.visibility.task_count=5001;
 invalid(()=>parseMinimumSnapshot(raw,owner));
});
