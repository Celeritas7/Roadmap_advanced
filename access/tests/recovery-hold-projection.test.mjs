import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRecoveryHolds,parseRecoveryHoldProjection,recoveryHoldFailure} from '../staging/recovery-hold-contract.ts';

const id=n=>'d0000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(1),other=id(2),revision='a'.repeat(64),rowDigest='b'.repeat(64);
const task=(n,tags=[],parent=null,extra={})=>({id:id(n),parent_id:parent===null?null:id(parent),tags,...extra});
const record=(n,state='held')=>({task_id:id(n),state,row_digest:rowDigest});
const projection=(records=[],actor=owner,rev=revision)=>({owner_id:actor,qualified:false,revision:rev,records});
const reply=data=>({data,error:null});
function setup(data=projection(),options={}){
 let current=data,tick=1000,connected=true,calls=0;
 const controller=createRecoveryHolds({client:{rpc:async(name,args)=>{
  calls++;assert.equal(name,'ga_roadmap_recovery_hold_projection');assert.deepEqual(args,{});return reply(current);
 }},now:()=>tick,isOnline:()=>connected,...options});
 controller.bind(owner);
 return {controller,set:value=>current=value,time:value=>tick=value,online:value=>connected=value,calls:()=>calls};
}
const intent=(n,extra={})=>({targetIds:n.map(id),...extra});

test('minimal owner projection protects every server state while ordinary tasks still require checked writes',async()=>{
 const states=['held','unresolved','conflict','paired-review-required'];
 const input=projection(states.map((state,index)=>record(index+3,state))),before=structuredClone(input);
 const {controller}=setup(input),tasks=[...states.map((_,index)=>task(index+3,['wf'])),task(10)];
 await controller.refresh();
 const view=controller.snapshot();assert.equal(view.status,'ready');assert.equal(view.productionQualified,false);assert.equal(view.projection.qualified,false);
 for(const [index,state] of states.entries()){
  const presentation=controller.stateFor(id(index+3),tasks);assert.equal(presentation.state,state);assert.equal(presentation.readOnly,true);
  assert.throws(()=>controller.assertIntent(intent([index+3]),tasks),/read-only/);
 }
 assert.equal(controller.stateFor(id(10),tasks).state,'ordinary');assert.equal(controller.stateFor(id(10),tasks).readOnly,false);
 assert.deepEqual(controller.assertIntent(intent([10]),tasks).targetIds,[id(10)]);
 assert.deepEqual(input,before);assert.ok(Object.isFrozen(view.projection));assert.ok(Object.isFrozen(view.projection.records));assert.ok(Object.isFrozen(view.projection.records[0]));
});

test('batch presentation matches individual results and keeps every row read-only on incomplete or stale evidence',async()=>{
 const states=['held','unresolved','conflict','paired-review-required'];
 const input=projection(states.map((state,index)=>record(index+3,state))),{controller}=setup(input);
 const tasks=[...states.map((_,index)=>task(index+3,['wf'])),task(10)];
 await controller.refresh();
 const presentations=controller.statesFor(tasks);assert.equal(presentations.size,tasks.length);
 for(const row of tasks)assert.deepEqual(presentations.get(row.id),controller.stateFor(row.id,tasks));
 // Caller mutation of a presentation cannot alter the controller's next view.
 presentations.get(id(3)).readOnly=false;assert.equal(controller.statesFor(tasks).get(id(3)).readOnly,true);
 const incomplete=tasks.slice(1),invalid=controller.statesFor(incomplete);
 assert.equal(invalid.size,incomplete.length);assert.ok([...invalid.values()].every(p=>p.state==='evidence-unavailable'&&p.readOnly));
 controller.invalidate();assert.ok([...controller.statesFor(tasks).values()].every(p=>p.readOnly));
 assert.deepEqual(controller.statesFor(null),new Map());
});

test('parser rejects wrong owner, extra fields, missing qualification, malformed digests, duplicates and invented paired authority',()=>{
 const changes=[
  value=>value.owner_id=other,value=>delete value.qualified,value=>value.qualified=true,
  value=>value.revision='old',value=>value.revision='A'.repeat(64),value=>value.records=null,
  value=>value.before_images=[],value=>value.records[0].state='ordinary',value=>value.records[0].state='paired',
  value=>value.records[0].row_digest='not-a-digest',value=>value.records[0].owner_id=owner,
  value=>value.records[0].task_id='guess',value=>value.records.push({...value.records[0]}),
  value=>delete value.records[0].row_digest,
 ];
 for(const change of changes){const value=projection([record(3)]);change(value);assert.throws(()=>parseRecoveryHoldProjection(value,owner));}
 for(const value of [null,[],{},'projection'])assert.throws(()=>parseRecoveryHoldProjection(value,owner));
 const native=projection();assert.deepEqual(parseRecoveryHoldProjection(native,owner),native);
});

test('an active hold on an untagged row remains protected and no browser row hashing is fabricated',async()=>{
 const data=projection([record(3)]),{controller}=setup(data);
 await controller.refresh();
 const tasks=[task(3,[],null,{title:'A local display title',updated_at:'not used as a server digest'})];
 assert.equal(controller.stateFor(id(3),tasks).state,'held');assert.throws(()=>controller.assertIntent(intent([3]),tasks),/read-only/);
 assert.equal(controller.snapshot().projection.records[0].row_digest,rowDigest);
 assert.notEqual(rowDigest,revision);
});

test('241 legacy links, 69 candidates and all four roots remain intact and separate from actionable inventory',async()=>{
 const tasks=[task(3),task(4),task(5),task(6)],records=[];
 for(let n=0;n<241;n++){tasks.push(task(100+n,['wf'],3));records.push(record(100+n,'paired-review-required'));}
 for(let n=0;n<69;n++){tasks.push(task(400+n,['wf'],4));records.push(record(400+n,n===0?'held':'unresolved'));}
 for(let n=0;n<298;n++)tasks.push(task(500+n,[],5));
 const before=structuredClone(tasks),{controller}=setup(projection(records));await controller.refresh();
 const presentations=tasks.map(row=>controller.stateFor(row.id,tasks));
 assert.equal(tasks.length,612);assert.equal(presentations.filter(row=>row.readOnly).length,310);
 assert.equal(presentations.filter(row=>row.state==='held').length,1);
 assert.equal(presentations.filter(row=>row.state==='unresolved').length,68);
 assert.equal(presentations.filter(row=>row.state==='paired-review-required').length,241);
 assert.equal(presentations.filter(row=>row.state==='ordinary').length,302);
 assert.throws(()=>controller.assertIntent(intent([3],{includeDescendants:true}),tasks),/read-only/);
 assert.throws(()=>controller.assertIntent(intent([4],{includeDescendants:true}),tasks),/read-only/);
 assert.deepEqual(tasks,before);assert.equal(tasks.filter(row=>row.parent_id===null).length,4);
});

test('missing, malformed or failed projection cannot preserve a previous ordinary allowance',async()=>{
 let response=reply(projection()),calls=0;
 const {controller}=setup(undefined,{client:{rpc:async()=>{calls++;return response}}});
 const tasks=[task(3)];
 assert.throws(()=>controller.assertIntent(intent([3]),tasks),/unavailable/);assert.equal(calls,0);
 await controller.refresh();assert.equal(controller.stateFor(id(3),tasks).readOnly,false);
 response=reply(projection([record(3,'ordinary')]));await assert.rejects(()=>controller.refresh(),/records need review/);
 assert.equal(controller.snapshot().projection,null);assert.equal(controller.stateFor(id(3),tasks).readOnly,true);
 response={data:projection(),error:{code:'42501',message:'RM_HOLD_READ_DENIED'}};
 await assert.rejects(()=>controller.refresh(),/review required/);assert.equal(controller.stateFor(id(3),tasks).readOnly,true);
 response={data:projection(),error:{code:'XX000',message:'transport or database failure'}};
 await assert.rejects(()=>controller.refresh(),/transport or database failure/);assert.equal(controller.snapshot().projection,null);
});

test('same-account duplicate reads share a request and pending reads close the old action view',async()=>{
 let finish,calls=0;
 const {controller}=setup(undefined,{client:{rpc:()=>{calls++;return new Promise(resolve=>finish=resolve)}}});
 const first=controller.refresh(),again=controller.refresh();assert.equal(first,again);assert.equal(calls,1);
 assert.equal(controller.snapshot().status,'loading');assert.equal(controller.stateFor(id(3),[task(3)]).readOnly,true);
 finish(reply(projection()));await first;assert.equal(controller.snapshot().status,'ready');
 const next=controller.refresh();assert.equal(controller.snapshot().projection,null);
 assert.throws(()=>controller.assertIntent(intent([3]),[task(3)]),/Checking recovery/);
 finish(reply(projection()));await next;assert.equal(calls,2);
});

test('delayed A to B to A replies cannot expose IDs, restore authority or erase a newer account read',async()=>{
 const pending=[];
 const {controller}=setup(undefined,{client:{rpc:()=>new Promise(resolve=>pending.push(resolve))}});
 const aContext=controller.context(),a=controller.refresh();
 controller.bind(other);assert.equal(controller.snapshot().projection,null);
 const b=controller.refresh();pending[1](reply(projection([record(4)],other)));await b;
 pending[0](reply(projection([record(3)])));await assert.rejects(a,/Account changed/);
 assert.deepEqual(controller.snapshot().projection.records.map(row=>row.task_id),[id(4)]);
 controller.bind(owner);assert.equal(controller.snapshot().projection,null);assert.throws(()=>controller.assertContext(aContext),/Account changed/);
 const returned=controller.refresh();pending[2](reply(projection()));await returned;
 assert.equal(controller.stateFor(id(3),[task(3)]).state,'ordinary');
 assert.throws(()=>controller.assertIntent(intent([3]),[task(3)],aContext),/Account changed/);
});

test('explicit invalidation rejects in-flight evidence and is quiet when the same invalid state is repeated',async()=>{
 let finish;const {controller}=setup(undefined,{client:{rpc:()=>new Promise(resolve=>finish=resolve)}});
 const pending=controller.refresh();let notifications=0;controller.subscribe(()=>notifications++);
 controller.invalidate('Tasks changed');const count=notifications;controller.invalidate('Tasks changed');assert.equal(notifications,count);
 finish(reply(projection()));await assert.rejects(pending,/changed while loading/);
 assert.equal(controller.snapshot().projection,null);assert.equal(controller.snapshot().reason,'Tasks changed');
});

test('offline observation, expired evidence and clock rollback require a new successful read',async()=>{
 const state=setup(),{controller}=state,tasks=[task(3)];await controller.refresh();
 state.online(false);assert.equal(controller.snapshot().status,'offline');assert.equal(controller.snapshot().projection,null);
 state.online(true);assert.throws(()=>controller.assertIntent(intent([3]),tasks),/Offline/);
 await controller.refresh();state.time(31000);assert.equal(controller.snapshot().status,'stale');assert.equal(controller.snapshot().projection,null);
 state.time(1000);assert.throws(()=>controller.assertIntent(intent([3]),tasks),/expired/);
 await controller.refresh();state.time(999);assert.equal(controller.snapshot().status,'stale');
 state.online(false);const before=state.calls();await assert.rejects(()=>controller.refresh(),/Offline/);assert.equal(state.calls(),before);
});

test('a response that expires while waiting or returns after an observed offline interval cannot become fresh',async()=>{
 let finish,now=1000,online=true;
 const controller=createRecoveryHolds({client:{rpc:()=>new Promise(resolve=>finish=resolve)},now:()=>now,isOnline:()=>online});controller.bind(owner);
 const old=controller.refresh();now=31000;finish(reply(projection()));await assert.rejects(old,/stale/);assert.equal(controller.snapshot().projection,null);
 now=32000;const interrupted=controller.refresh();online=false;controller.snapshot();online=true;
 finish(reply(projection()));await assert.rejects(interrupted,/changed while loading/);assert.equal(controller.snapshot().projection,null);
});

test('whole mixed mutations, descendants, parent destinations and indirect old/new task targets are checked atomically',async()=>{
 const tasks=[task(3),task(4,['wf'],3),task(5),task(6),task(7,[],5)],before=structuredClone(tasks);
 const {controller}=setup(projection([record(4)]));await controller.refresh();
 for(const request of [intent([5,4]),intent([3],{includeDescendants:true}),intent([5],{destinationIds:[id(4)]}),intent([6,4]),intent([900])])
  assert.throws(()=>controller.assertIntent(request,tasks));
 assert.deepEqual(controller.assertIntent(intent([5],{includeDescendants:true,destinationIds:[id(6)]}),tasks).targetIds,[id(5),id(6),id(7)]);
 assert.throws(()=>controller.assertIntent({targetIds:[],destinationIds:[id(4)]},tasks),/read-only/);
 assert.deepEqual(tasks,before);
});

test('incomplete graph, foreign owner, duplicate IDs, cycles and projection coverage mismatch fail closed',async()=>{
 const {controller}=setup(projection([record(4)]));await controller.refresh();
 const variants=[
  [task(3),task(4,['wf'],3,{user_id:other})],
  [task(3),task(4,['wf']),task(3)],
  [task(3,[],4),task(4,['wf'],3)],
  [task(3,[],999),task(4,['wf'])],
  [task(3)],
  [task(3),task(4,['wf']),task(5,['wf'])],
  [task(3),task(4,['wf']),task(5,['wf-orphan'])],
  [task(3),task(4,['wf']),task(5,['orphaned'])],
 ];
 for(const tasks of variants){assert.throws(()=>controller.assertIntent(intent([3]),tasks));assert.equal(controller.stateFor(id(3),tasks).readOnly,true);}
 assert.equal(controller.stateFor(id(3),[task(3,[],null,{user_id:owner}),task(4,['wf'])]).readOnly,false);
 assert.equal(controller.stateFor(id(999),[task(3),task(4,['wf'])]).readOnly,true);
});

test('snapshot revisions are opaque digests, enforce an explicit read match, and may return to an earlier value',async()=>{
 const state=setup(),{controller}=state,tasks=[task(3)];await controller.refresh();
 const first=controller.capture();assert.equal(first.revision,revision);
 state.set(projection([],owner,'c'.repeat(64)));await controller.refresh();
 assert.throws(()=>controller.assertIntent(intent([3],{expectedRevision:first.revision}),tasks),/snapshot revision/);
 state.set(projection());await controller.refresh();
 assert.equal(controller.assertIntent(intent([3],{expectedRevision:first.revision}),tasks).revision,first.revision);
 assert.equal(controller.snapshot().productionQualified,false);
});

test('mirror admission never opens and target-free creation requires an explicit intent and current evidence',async()=>{
 const {controller}=setup(),tasks=[task(3)];await controller.refresh();
 assert.throws(()=>controller.assertIntent(intent([3],{kind:'mirror'}),tasks),/Mirror admission remains closed/);
 assert.throws(()=>controller.assertIntent({targetIds:[]},tasks),/exact owned task/);
 assert.deepEqual(controller.assertIntent({targetIds:[],allowEmpty:true},tasks).targetIds,[]);
 controller.invalidate();assert.throws(()=>controller.assertIntent({targetIds:[],allowEmpty:true},tasks),/unavailable/);
});

test('malformed intentions and account IDs fail before any mutation or alternate route',async()=>{
 const {controller}=setup(),tasks=[task(3)];await controller.refresh();
 for(const request of [null,{},intent([3,3]),{targetIds:['not-an-id']},intent([3],{kind:'fallback'}),intent([3],{allowEmpty:1}),
  intent([3],{includeDescendants:'yes'}),intent([3],{destinationIds:[id(4),id(4)]}),intent([3],{expectedRevision:'bad'}),intent([3],{grant:true})])
  assert.throws(()=>controller.assertIntent(request,tasks));
 assert.throws(()=>controller.bind('user label'),/Invalid recovery account/);assert.equal(controller.snapshot().owner,null);assert.equal(controller.snapshot().projection,null);
 for(const maxAgeMs of [0,-1,30001,Infinity,NaN])assert.throws(()=>createRecoveryHolds({client:{rpc:async()=>reply(projection())},maxAgeMs}),/freshness/);
});

test('only exact code and known message identify blocked recovery; unrelated errors keep their original meaning',()=>{
 const blocked=recoveryHoldFailure({code:'42501',message:'RM_HOLD_INDIRECT_TARGET_UNAVAILABLE'});
 assert.equal(blocked.blocked,true);assert.equal(blocked.code,'42501');assert.match(blocked.message,/Blocked — review required/);assert.match(blocked.message,/no receipt was recorded/);
 for(const message of ['RM_HOLD_TARGET_PROTECTED','RM_HOLD_REPLAY_READ_DENIED','RM_HOLD_COMPLETION_REQUEST_UNAVAILABLE']){
  const result=recoveryHoldFailure({code:'42501',message});assert.equal(result.blocked,true);assert.ok(result.message.includes(message));assert.match(result.message,/remain saved/);
 }
 const retry=recoveryHoldFailure({code:'40001',message:'RM_HOLD_RETRY_CURRENT_OWNER'});assert.equal(retry.blocked,true);assert.match(retry.message,/exact saved request/);
 for(const error of [
  {code:'40P01',message:'deadlock detected'}, {code:'40001',message:'could not serialize access'},
  {code:'PGRST202',message:'RM_HOLD_INDIRECT_TARGET_UNAVAILABLE'}, {code:'42501',message:'prefix RM_HOLD_INDIRECT_TARGET_UNAVAILABLE'},
  {code:'42501',message:'RM_HOLD_INDIRECT_TARGET_UNAVAILABLE\n'}, {code:'42501',message:'RM_HOLD_UNREVIEWED_NEW_CASE'},
  {code:'42501',message:'permission denied'}, {message:'RM_HOLD_INDIRECT_TARGET_UNAVAILABLE'},
 ]){const result=recoveryHoldFailure(error);assert.equal(result.blocked,false);assert.equal(result.message,error.message);}
});
