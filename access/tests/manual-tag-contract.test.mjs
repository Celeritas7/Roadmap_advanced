import {test} from 'node:test';import assert from 'node:assert/strict';
import {manualTagTarget,manualTagValue,manualTagChange} from '../staging/manual-tag-contract.ts';
const address={board_id:'study',item_key:'MEDICINE/神経/Elite',sub_id:'task-1',opaque:{preserve:true}};
const target=manualTagTarget(address),vocab={type:['study','admin'],effort:['low','high']};
const snapshot=(value,deleted_at=null)=>({protocol:'roadmap.shared.v1',owner:'fixture',target,revision:'00000000000000000000000000000001',record:{doc:'task_tags',path:'rm',item_key:target.key,owner_app:'rm',value,deleted_at}});
test('N2: opaque address key is exact and ambiguous components cannot redirect a correction',()=>{
 assert.equal(target.key,'study/MEDICINE/神経/Elite/task-1');assert.deepEqual(address.opaque,{preserve:true});
 for(const bad of [{...address,board_id:'other/board'},{...address,sub_id:'a/b'},{...address,item_key:'日'.repeat(400)},{...address,item_key:null},{...address,item_key:'x\u0000y'}])assert.throws(()=>manualTagTarget(bad));
});
test('N2: only chosen fields and guessed marker change, without cached values or default level',()=>{
 const original={type:'study',effort:'low',level:'attacker',guessed:true,extra:{nested:['keep',7]}};
 const reviewed=snapshot(original),result=manualTagChange(reviewed,{effort:'high'},vocab);
 assert.deepEqual(result,{op:'put',value:{...original,effort:'high',guessed:false}});
 assert.deepEqual(reviewed.record.value,original);
 assert.deepEqual(manualTagChange({...reviewed,record:null,revision:null},{type:'admin'},vocab),{op:'put',value:{type:'admin',guessed:false}});
 assert.throws(()=>manualTagChange(reviewed,{type:'invented'},vocab),/vocabulary/);
 assert.throws(()=>manualTagChange(reviewed,{level:'defender'},vocab),/correction/);
 assert.throws(()=>manualTagChange(reviewed,{},vocab),/correction/);
 assert.throws(()=>manualTagValue(snapshot(original,'2026-11-29T00:00:00Z')),/removed/);
 assert.throws(()=>manualTagValue(snapshot(['legacy'])),/unsupported/);
});
