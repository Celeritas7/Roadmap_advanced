import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fixture,strip,id,owner} from '../application-integration/plan-filter.test.mjs';
import {buildEvidence,currentEvidence,canStart,assertNoOlderWork} from './evidence.ts';
import {actionSelection} from './selection.ts';
test('exact owner and complete row match determine reviewed source revision',()=>{
 const raw=fixture(),rows=strip(raw.tasks),e=buildEvidence(raw,owner,rows,id(2),100);
 assert.equal(e.baseSeq,102);assert.equal(e.assessment,'linked');assert.equal(canStart(e),true);
 assert.equal(currentEvidence(e,owner,rows,id(2),29999),true);
 for(const v of [[owner,rows,id(2),30100],[owner,[...rows],id(2),101],[owner,rows,id(4),101],['foreign',rows,id(2),101]]){
  assert.equal(currentEvidence(e,...v),false);
 }
 assert.throws(()=>buildEvidence(raw,owner,rows.filter(t=>t.id!==id(4)),id(2),100));
 assert.throws(()=>buildEvidence(raw,owner,rows,id(4),100));
 const changed=structuredClone(rows);changed.find(r=>r.id===id(2)).done=true;
 assert.throws(()=>buildEvidence(raw,owner,changed,id(2),100));
 rows.find(t=>t.id===id(2)).title='changed in place';
 assert.equal(currentEvidence(e,owner,rows,id(2),101),false);
});
test('unlinked, unsafe revision, parked and completed mirrors cannot start new actions',()=>{
 const raw=fixture(),rows=strip(raw.tasks);
 assert.equal(canStart(buildEvidence(raw,owner,rows,id(3),100)),false);
 for(const mode of ['unsafe','parked','done']){
  const x=fixture(),task=x.tasks.find(t=>t.id===id(2)),record=x.visibility.records.find(r=>r.task_id===id(2));
  if(mode==='unsafe')record.source_seq='9007199254740992';
  if(mode==='parked')task.tags.push('parked');
  if(mode==='done'){task.done=true;record.done=true}
  assert.equal(canStart(buildEvidence(x,owner,strip(x.tasks),id(2),100)),false);
 }
});
const storage=values=>({length:Object.keys(values).length,key:i=>Object.keys(values)[i]??null,getItem:k=>values[k]??null});
test('legacy queues are never removed, repaired or attributed to current account',()=>{
 const harmless={'rm-ak-pending-done':'{}','akatsuki_outbox_rm':'[]','rm-ak-reply-seq':'12','rm-completion-v1:other:x':'bad'};
 assert.doesNotThrow(()=>assertNoOlderWork(storage(harmless),owner));
 for(const [key,value] of [['rm-ak-pending-done','{bad'],['akatsuki_outbox_rm','[{}]'],
 ['rm-completion-v1:'+owner+':x','{}'],['rm-a5b-reviewed-stream:rm-mirror-v1:'+owner+':x','{}']]){
  const data={...harmless,[key]:value},before=JSON.stringify(data);
  assert.throws(()=>assertNoOlderWork(storage(data),owner),/Older synchronization/);
  assert.equal(JSON.stringify(data),before);
 }
});
test('selection bridge cannot switch task or close during an active action',()=>{
 actionSelection.retire();actionSelection.open(id(2));actionSelection.begin();
 actionSelection.open(id(3));actionSelection.close();
 assert.equal(actionSelection.snapshot().taskId,id(2));
 assert.throws(()=>actionSelection.begin());actionSelection.end();actionSelection.close();
 assert.equal(actionSelection.snapshot().taskId,null);
});
