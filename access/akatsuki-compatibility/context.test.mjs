import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseContext,chooseSuggestion,contextCurrent,reminderOrigin,parseReminderStatus,confirmReceipt} from './context.ts';
const id=n=>'a5c70000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(1),other=id(2),task={id:id(3),parent_id:id(4),title:'Same title',kind:'task',done:false,tags:['wf','dx'],position:2,expanded:true,streak:0,streak_day:null,created_at:'2026-12-06T10:00:00Z',updated_at:'2026-12-06T10:00:00Z'};
const address={board_id:'board/a',item_key:'study:MEDICINE/Neurology',sub_id:'same-leaf'};
const suggestion={id:'sg-exact',title:task.title,say:'Continue',until:'2027-01-01T00:00:00Z',answer:null};
const start=Date.parse('2026-12-07T00:00:00Z'),now=start+1000;
const raw=()=>({protocol:'rm-a5c-action-context-v1',owner_id:owner,task:structuredClone(task),base_seq:202,address:{...address},suggestions:[{...suggestion}]});
test('exact reviewed tuple, not title, determines the shared WF reminder and suggestion',()=>{
 const c=parseContext(raw(),owner,task,start,now);
 assert.equal(chooseSuggestion(c,suggestion.id,now),suggestion.id);assert.equal(chooseSuggestion(c,null,now),null);
 assert.deepEqual(reminderOrigin(c),{app:'wf',id:JSON.stringify([address.board_id,address.item_key,address.sub_id])});
 assert.throws(()=>chooseSuggestion(c,'same title',now));assert.throws(()=>chooseSuggestion(c,suggestion.id,Date.parse(suggestion.until)));
 assert.equal(contextCurrent(c,owner,task,now),true);assert.equal(contextCurrent(c,other,task,now),false);
 assert.equal(contextCurrent(c,owner,{...task,title:'Changed'},now),false);assert.equal(contextCurrent(c,owner,task,start+30000),false);
});
test('foreign rows, stale snapshots, invalid or ambiguous suggestion and link data fail closed',()=>{
 for(const edit of [
  r=>r.owner_id=other,r=>r.task.id=id(99),r=>r.task.done=true,r=>r.base_seq=9007199254740992,r=>r.address.sub_id='',
  r=>r.address.board_id='rm',r=>r.address=null,r=>r.suggestions.push({...suggestion}),r=>r.suggestions[0].until='2000-01-01',
  r=>r.suggestions[0].answer='skip',r=>r.suggestions[0].extra=true
 ]){const r=raw();edit(r);assert.throws(()=>parseContext(r,owner,task,start,now))}
 for(const tags of [['wf','orphaned'],['wf-orphan']]){const t={...task,tags};assert.throws(()=>parseContext({...raw(),task:t},owner,t,start,now))}
 assert.throws(()=>parseContext(raw(),owner,task,start,start+30000));
});
test('native task identity cannot absorb an unreviewed mirror; status is not a task action',()=>{
 const native={...task,tags:['dx']},r={...raw(),task:native,base_seq:null,address:null,suggestions:[]};
 const c=parseContext(r,owner,native,start,now),origin=reminderOrigin(c);
 assert.deepEqual(origin,{app:'rm',id:'task:'+task.id});
 assert.throws(()=>parseContext({...r,address},owner,native,start,now));
 const wf=reminderOrigin(parseContext(raw(),owner,task,start,now));
 const row={id:id(10),user_id:owner,source_app:wf.app,source_task_id:wf.id,status:'done',last_result:'done',next_show_at:null};
 const before=JSON.stringify(task);
 assert.deepEqual(parseReminderStatus([row],owner,wf),{status:'done',lastResult:'done',nextShow:null});
 assert.equal(JSON.stringify(task),before);assert.equal(task.done,false);
 assert.equal(parseReminderStatus([],owner,wf).status,'not scheduled');
 for(const value of [[row,row],[{...row,user_id:other}],[{...row,source_task_id:origin.id}],[{...row,status:'anything'}]])assert.throws(()=>parseReminderStatus(value,owner,wf));
});
test('history receipt is bound to canonical command, exact owner, source task, sequence and suggestion',()=>{
 const expected={owner,canonicalId:id(20),taskId:task.id,kind:'task.skipped',seq:302};
 const receipt={protocol:'rm-a5c-suggestion-receipt-v1',owner_id:owner,request_id:expected.canonicalId,task_id:task.id,suggestion_id:suggestion.id,kind:expected.kind,seq:302,outcome:'previous-history-retained'};
 assert.equal(confirmReceipt(receipt,expected,suggestion.id),'previous-history-retained');
 for(const [key,value] of [['owner_id',other],['request_id',id(21)],['task_id',id(22)],['suggestion_id','other'],['kind','task.done'],['seq',303],['outcome','unknown']])assert.throws(()=>confirmReceipt({...receipt,[key]:value},expected,suggestion.id));
});
