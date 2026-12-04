import test from 'node:test';
import assert from 'node:assert/strict';
import {parseVisibility,selectVisibility,protocol} from '../mirror-visibility/contract.mjs';
const id=n=>'a5b00000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(1),stamp='2026-12-04T10:00:00.123456+00:00';
const row=(n,state,link_count,link_id=null,source_seq=null)=>({task_id:id(n),title:'Same title',done:false,updated_at:stamp,state,link_count,link_id,source_seq});
const report=()=>({protocol,owner_id:owner,complete:true,scope:'legacy-link-display-only',task_count:6,link_count:5,unmatched_link_count:1,
 records:[row(2,'linked',1,id(20),'9007199254740993'),row(3,'linked',1,id(21),'2'),row(4,'link-review',2),row(5,'unlinked-review',0)],
 productionQualified:false,admissionEnabled:false,mutationAllowed:false});
test('linked-only is reversible display filtering; distinct linked same-title tasks and unresolved originals remain',()=>{
 const raw=report(),original=JSON.stringify(raw),p=parseVisibility(raw,owner);
 assert.equal(selectVisibility(p).length,4);
 assert.deepEqual(selectVisibility(p,'linked').map(r=>r.task_id),[id(2),id(3)]);
 assert.deepEqual(selectVisibility(p,'review').map(r=>r.task_id),[id(4),id(5)]);
 assert.equal(selectVisibility(p).length,4);assert.equal(JSON.stringify(raw),original);
 assert.equal(p.records[0].source_seq,'9007199254740993');
});
test('malformed, incomplete, foreign, duplicate and authority-bearing projections are refused',()=>{
 for(const change of [
  r=>r.owner_id=id(99),r=>r.complete=false,r=>r.admissionEnabled=true,r=>r.mutationAllowed=true,
  r=>r.records.pop()&&r.records.shift(),r=>r.link_count++,r=>r.unmatched_link_count=0,
  r=>r.records[1].link_id=r.records[0].link_id,r=>r.records[1].task_id=r.records[0].task_id,
  r=>r.records[0].source_seq=9007199254740992,r=>r.records[0].source_seq='9223372036854775808',
  r=>r.records[0].state='unlinked-review',r=>r.records[3].state='linked',r=>r.records[0].extra=true
 ]){const r=report();change(r);assert.throws(()=>parseVisibility(r,owner))}
});
