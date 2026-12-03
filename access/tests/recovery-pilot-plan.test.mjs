import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {assessPilotPlan,PILOT_SOURCE_PINS,PILOT_PLAN_PROTOCOL,PILOT_EVIDENCE_PROTOCOL,PILOT_MAX_AGE_MS} from '../acceptance/rm-a4d2e-pilot-plan.mjs';

// Synthetic lexical fixtures, NOT exported database evidence. These fixed
// opaque digest tokens test comparisons only; they are not JS row hashes.
// The disposable signed continuation obtains every digest from PostgreSQL.
const id=n=>'ad2e0000-0000-4000-8000-'+String(n).padStart(12,'0');
const stamp='2026-12-03T00:00:00.000Z',now=Date.parse(stamp)+1000;
const literal=raw=>({literal:raw});
const encode=x=>x&&typeof x==='object'&&Object.keys(x).length===1&&Object.hasOwn(x,'literal')?x.literal:
 Array.isArray(x)?'['+x.map(encode).join(',')+']':x&&typeof x==='object'?'{'+Object.entries(x).map(([k,v])=>JSON.stringify(k)+':'+encode(v)).join(',')+'}':JSON.stringify(x);
const row=(table,data,token='1')=>({table,columns:Object.keys(data),before_image:encode(data),row_digest:token.repeat(64)});
const task=(n,parent,kind='task',tags=['wf'])=>({id:id(n),user_id:id(1),parent_id:parent===null?null:id(parent),title:'Synthetic preservation row '+n,
 kind,position:n,expanded:true,tags,done:false,streak:0,streak_day:null,created_at:stamp,updated_at:stamp});
function fixture({release=false}={}){
 const address='{"board_id":"synthetic-board","item_key":"app:pilot","sub_id":"original","opaque":{"number":9100000000000003,"text":"keep / exact","array":[null,true,1.2300]}}';
 const scope={owner_id:id(1),candidate_id:id(10),anchor_id:id(11),link_id:id(12),source_seq:'9100000000000001',source_address:address};
 const pins={...PILOT_SOURCE_PINS,catalog_digest:'c'.repeat(64),dependency_digest:'d'.repeat(64)};
 const candidate=row('public.roadmap_tasks',task(10,30),'1'),anchor=row('public.roadmap_tasks',task(11,30),'2');
 const roots=[20,21,22,23].map(n=>row('public.roadmap_tasks',task(n,null,'group',[]),'3'));
 const ancestors=[row('public.roadmap_tasks',task(30,20,'group',[]),'4')];
 const link=row('public.akatsuki_links',{id:id(12),user_id:id(1),a_app:'wf',a_addr:literal(address),a_clock:'clock-exact',b_app:'rm',b_addr:{id:id(11)},kind:'task.upsert',seq:literal(scope.source_seq),orphaned_at:null},'5');
 const source_event=row('public.akatsuki_requests',{seq:literal(scope.source_seq),user_id:id(1),from_app:'wf',to_app:'rm',kind:'task.upsert',src_addr:literal(address),src_clock:'clock-exact',payload:{title:'Synthetic original',done:false},status:'delivered',reply:null,reply_seq:null,created_at:stamp,delivered_at:stamp},'6');
 const retained_rows=[row('public.akatsuki_state',{user_id:id(1),doc:'task_tags',path:'wf',item_key:'synthetic-board/app:pilot/original',owner_app:'wf',value:{type:'study',opaque:literal('9100000000000005')},updated_by:'wf',updated_at:stamp,deleted_at:null},'7')];
 const inventory={task_count:612,authoritative_link_count:241,unlinked_candidate_count:69,root_ids:[20,21,22,23].map(id),other_candidate_ids:Array.from({length:68},(_,i)=>id(100+i)),task_set_digest:'8'.repeat(64)};
 const hold=release?row('ga_private.rm_recovery_hold_decisions',{decision_id:id(80),owner_id:id(1),task_id:id(10),row_digest:candidate.row_digest,before_image:literal(candidate.before_image),review_ref:'Synthetic original preservation review',held_at:stamp,release_id:null,release_ref:null,released_at:null},'9'):null;
 const projection={owner_id:id(1),qualified:false,revision:(release?'b':'a').repeat(64),records:[
  {task_id:id(10),state:release?'held':'unresolved',row_digest:candidate.row_digest},
  {task_id:id(11),state:'unresolved',row_digest:anchor.row_digest},
  ...inventory.other_candidate_ids.map(task_id=>({task_id,state:'unresolved',row_digest:'f'.repeat(64)})),
 ]};
 const evidence={protocol:PILOT_EVIDENCE_PROTOCOL,captured_at:stamp,complete:true,scope,pins,witness_digest:'e'.repeat(64),candidate,anchor,roots,ancestors,retained_rows,link,source_event,hold,projection,inventory,
  coverage:{owner_verified:true,catalog_qualified:true,dependency_scope_complete:true,candidate_references:[],foreign_references:[],unknown_dependencies:[],source_conflicts:[]}};
 const manifest={protocol:PILOT_PLAN_PROTOCOL,environment:'synthetic-disposable',scope:structuredClone(scope),pins:structuredClone(pins),origin:{status:'unresolved',independent_creation_receipt:null},
  reviewed_revision:projection.revision,reviewed_witness_digest:evidence.witness_digest,reviewed_evidence:structuredClone(evidence),
  decision:{kind:release?'release-only':'preserve-only',decision_id:id(release?81:80),hold_decision_id:release?id(80):null,review_ref:release?'Synthetic independent release planning':'Synthetic preservation planning',reviewed_at:'2026-12-03T00:00:00.500Z',review_state:'reviewed-for-planning'}};
 const current=structuredClone(evidence);current.captured_at='2026-12-03T00:00:00.750Z';return {manifest,current};
}
const assess=f=>assessPilotPlan(f.manifest,f.current,{now});
const codes=result=>result.blockers.map(b=>b.code);
const blocked=(f,code)=>{const result=assess(f);assert.equal(result.ready,false);assert.equal(result.operation,null);if(code)assert.ok(codes(result).includes(code),JSON.stringify(result.blockers));return result};
const both=(f,mutate)=>{mutate(f.manifest.reviewed_evidence);mutate(f.current)};
const patchImage=(envelope,change)=>{envelope.before_image=change(envelope.before_image)};

test('exact preservation plan is immutable, keeps raw bigint/source bytes, and never grants authority',()=>{
 const f=fixture(),before=structuredClone(f),result=assess(f);
 assert.equal(result.ready,true);assert.deepEqual(result.blockers,[]);
 assert.deepEqual(result.operation,{kind:'preserve-only',routine:'ga_private.rm_hold_preserve',args:[id(1),id(10),id(80),'1'.repeat(64),'Synthetic preservation planning']});
 for(const key of ['authorized','executionAllowed','hostedExecutionAllowed','productionQualified','activationAllowed','sourceIdentityEstablished','independentCreationProof'])assert.equal(result[key],false,key);
 assert.deepEqual(f,before);assert.ok(Object.isFrozen(result)&&Object.isFrozen(result.operation.args));
 assert.throws(()=>result.operation.args.push('changed'),TypeError);
 assert.equal(f.current.scope.source_seq,'9100000000000001');assert.match(f.current.scope.source_address,/9100000000000003/);
});

test('independent release binds original active hold and exact full beforeimage without recreating or modifying it',()=>{
 const f=fixture({release:true}),before=structuredClone(f),result=assess(f);
 assert.equal(result.ready,true);assert.deepEqual(result.operation,{kind:'release-only',routine:'ga_private.rm_hold_release',args:[id(1),id(10),id(80),id(81),'1'.repeat(64),'Synthetic independent release planning']});
 assert.deepEqual(f,before);assert.equal(result.authorized,false);assert.equal(result.executionAllowed,false);
});

test('private incomplete draft reports explicit blockers without echoing any private identity or input',()=>{
 const f=fixture();f.manifest.environment='private-draft';f.manifest.reviewed_evidence=null;f.current=null;
 f.manifest.reviewed_revision=null;f.manifest.reviewed_witness_digest=null;f.manifest.pins.catalog_digest=null;f.manifest.pins.dependency_digest=null;
 f.manifest.decision={kind:'preserve-only',decision_id:null,hold_decision_id:null,review_ref:null,reviewed_at:null,review_state:'pending'};
 const result=blocked(f),text=JSON.stringify(result);
 for(const code of ['FINGERPRINTS_MISSING','REVIEW_EVIDENCE_MISSING','CURRENT_EVIDENCE_MISSING','REVIEW_PENDING'])assert.ok(codes(result).includes(code));
 for(const privateValue of [id(1),id(10),id(11),id(12),'synthetic-board','Synthetic original'])assert.equal(text.includes(privateValue),false);
});

test('all malformed JSON value kinds including falsy evidence fail closed without throwing',()=>{
 for(const invalid of [null,undefined,false,0,'',true,1,'text',[],{}]){
  const f=fixture();f.manifest.reviewed_evidence=invalid;assert.doesNotThrow(()=>blocked(f));
  const g=fixture();g.current=invalid;assert.doesNotThrow(()=>blocked(g));
  assert.doesNotThrow(()=>{const r=assessPilotPlan(invalid,fixture().current,{now});assert.equal(r.ready,false);assert.equal(r.operation,null)});
 }
});

test('strict schemas refuse extra authority fields and incomplete row catalog images',()=>{
 for(const mutate of [f=>f.manifest.apply=true,f=>f.manifest.decision.authorized=true,f=>f.current.activationAllowed=true,
  f=>f.current.candidate.extra='private',f=>delete f.current.ancestors,f=>delete f.current.retained_rows,
  f=>f.current.candidate.columns.push('not_captured'),f=>{f.current.candidate.columns=f.current.candidate.columns.filter(k=>k!=='title');patchImage(f.current.candidate,s=>s.replace(/,"title":"[^"]*"/,''))},
  f=>f.current.candidate.columns.push(f.current.candidate.columns[0])]){const f=fixture();mutate(f);blocked(f)}
});

test('full task images reject scalar/type contradictions while retaining nullable legacy fields',()=>{
 for(const mutate of [
  e=>patchImage(e.candidate,s=>s.replace('"title":"Synthetic preservation row 10"','"title":null')),
  e=>patchImage(e.candidate,s=>s.replace('"position":10','"position":"not-a-number"')),
  e=>patchImage(e.candidate,s=>s.replace('"position":10','"position":1e400')),
  e=>patchImage(e.anchor,s=>s.replace('"expanded":true','"expanded":{}')),
  e=>patchImage(e.anchor,s=>s.replace('"tags":["wf"]','"tags":[]')),
 ]){const f=fixture();both(f,mutate);blocked(f)}
 const f=fixture();both(f,e=>patchImage(e.roots[0],s=>s.replace('"position":20','"position":null').replace('"expanded":true','"expanded":null').replace('"tags":[]','"tags":null')));
 assert.equal(assess(f).ready,true,'The schema permits these legacy nulls; the full original bytes remain retained');
});

test('full source addresses retain the reviewed 4096 UTF-8 byte bound without dropping opaque fields',()=>{
 const replaceAddress=(f,address)=>{
  const old=f.manifest.scope.source_address;f.manifest.scope.source_address=address;
  both(f,e=>{e.scope.source_address=address;patchImage(e.link,s=>s.replace(old,address));patchImage(e.source_event,s=>s.replace(old,address))});
 };
 const f=fixture(),base=f.manifest.scope.source_address.slice(0,-1)+',"padding":""}',room=4096-new TextEncoder().encode(base).byteLength;
 replaceAddress(f,base.replace('"padding":""','"padding":"'+'x'.repeat(room)+'"'));
 assert.equal(new TextEncoder().encode(f.manifest.scope.source_address).byteLength,4096);assert.equal(assess(f).ready,true);
 const oversized=fixture();replaceAddress(oversized,base.replace('"padding":""','"padding":"'+'界'.repeat(1400)+'"'));
 assert.ok(oversized.manifest.scope.source_address.length<4096);blocked(oversized,'SCOPE_INVALID');
});

test('exact scope pins owner/candidate/anchor/link, decimal sequence and every opaque address field',()=>{
 for(const [key,value] of [['owner_id',id(2)],['candidate_id',id(13)],['anchor_id',id(14)],['link_id',id(15)],['source_seq','9100000000000002'],['source_address','{"board_id":"synthetic-board","item_key":"app:pilot","sub_id":"original"}']]){
  const f=fixture();f.manifest.scope[key]=value;blocked(f,'SCOPE_MISMATCH');
 }
 for(const seq of [9100000000000001,'0','01','-1','1e5','9223372036854775808']){const f=fixture();f.manifest.scope.source_seq=seq;blocked(f,'SCOPE_INVALID')}
});

test('unsafe bigint and opaque nested numbers never round into false sequence/address matches',()=>{
 assert.equal(String(Number('9100000000000001')),'9100000000000000');
 for(const mutate of [
  e=>patchImage(e.source_event,s=>s.replace('"seq":9100000000000001','"seq":9100000000000000')),
  e=>patchImage(e.link,s=>s.replace('"seq":9100000000000001','"seq":9100000000000000')),
  e=>patchImage(e.source_event,s=>s.replace('9100000000000003','9100000000000004')),
  e=>patchImage(e.link,s=>s.replace('9100000000000003','9100000000000004')),
 ]){const f=fixture();both(f,mutate);blocked(f,'SOURCE_BINDING_MISMATCH')}
});

test('duplicate JSON keys, truncated raw images and invalid escapes are refused at any depth',()=>{
 for(const mutate of [
  e=>patchImage(e.candidate,s=>s.replace('{','{"id":"'+id(10)+'",')),
  e=>patchImage(e.link,s=>s.replace('"opaque":{','"opaque":{"number":1,')),
  e=>patchImage(e.candidate,s=>s.slice(0,-1)),
  e=>patchImage(e.candidate,s=>s.replace('Synthetic preservation','bad\\q preservation')),
 ]){const f=fixture();both(f,mutate);blocked(f,'ROW_IMAGE_INVALID')}
});

test('source rows bind exact owner, anchor destination, event direction, source clock and live delivery',()=>{
 for(const [name,mutate] of [
  ['foreign owner',e=>patchImage(e.link,s=>s.replace(id(1),id(2)))],
  ['wrong anchor',e=>patchImage(e.link,s=>s.replace('"b_addr":{"id":"'+id(11)+'"}','"b_addr":{"id":"'+id(10)+'"}'))],
  ['orphaned link',e=>patchImage(e.link,s=>s.replace('"orphaned_at":null','"orphaned_at":"'+stamp+'"'))],
  ['wrong route',e=>patchImage(e.source_event,s=>s.replace('"from_app":"wf"','"from_app":"rm"'))],
  ['wrong clock',e=>patchImage(e.source_event,s=>s.replace('clock-exact','changed-clock'))],
  ['pending',e=>patchImage(e.source_event,s=>s.replace('"status":"delivered"','"status":"pending"'))],
  ['deleted',e=>patchImage(e.source_event,s=>s.replace('"payload":{','"payload":{"del":true,'))],
 ]){const f=fixture();both(f,mutate);assert.equal(blocked(f).ready,false,name)}
});

test('foreign, missing, duplicate and cyclic parents cannot bypass the four original roots',()=>{
 for(const mutate of [
  e=>e.ancestors=[],
  e=>patchImage(e.ancestors[0],s=>s.replace(id(1),id(2))),
  e=>patchImage(e.ancestors[0],s=>s.replace('"parent_id":"'+id(20)+'"','"parent_id":"'+id(30)+'"')),
  e=>e.roots[0]=structuredClone(e.roots[1]),
  e=>e.ancestors.push(structuredClone(e.ancestors[0])),
  e=>e.ancestors.push(row('public.roadmap_tasks',task(31,21,'group',[]),'4')),
 ]){const f=fixture();both(f,mutate);blocked(f)}
});

test('retained relevant history is complete, owned, unique and cannot contain raw auth rows or candidate dependencies',()=>{
 for(const mutate of [
  e=>e.retained_rows.push(structuredClone(e.retained_rows[0])),
  e=>patchImage(e.retained_rows[0],s=>s.replace(id(1),id(2))),
  e=>e.retained_rows.push(row('auth.users',{id:id(1),user_id:id(1),secret:'never retained'},'7')),
  e=>e.retained_rows.push(row('public.roadmap_daily_logs',{id:id(50),user_id:id(1),task_id:id(10)},'7')),
  e=>e.retained_rows.push(structuredClone(e.candidate)),
 ]){const f=fixture();both(f,mutate);blocked(f)}
 const missing=fixture();both(missing,e=>{const image=JSON.parse(e.retained_rows[0].before_image);delete image.value;e.retained_rows[0]=row('public.akatsuki_state',image,'7')});blocked(missing,'ROW_IMAGE_INCOMPLETE');
 const f=fixture();f.current.retained_rows=[];blocked(f,'EVIDENCE_DRIFT');
});

test('every declared dependency/conflict and incomplete scope blocks a plan without exposing details',()=>{
 for(const field of ['candidate_references','foreign_references','unknown_dependencies','source_conflicts']){
  const f=fixture();f.current.coverage[field]=[{private_id:id(999),secret:'do not print'}];
  const r=blocked(f,'DEPENDENCIES_UNRESOLVED');assert.equal(JSON.stringify(r).includes('do not print'),false);assert.equal(JSON.stringify(r).includes(id(999)),false);
 }
 for(const field of ['owner_verified','catalog_qualified','dependency_scope_complete']){const f=fixture();f.current.coverage[field]=false;blocked(f,'EVIDENCE_INCOMPLETE')}
});

test('freshness rejects expired captures, future clocks, backward capture ordering and unreasonable policy',()=>{
 for(const [time,code] of [[now+PILOT_MAX_AGE_MS,'EVIDENCE_STALE'],[Date.parse(stamp)-1,'EVIDENCE_CLOCK_INVALID'],[NaN,'EVIDENCE_CLOCK_INVALID']]){
  const f=fixture(),r=assessPilotPlan(f.manifest,f.current,{now:time});assert.equal(r.ready,false);assert.ok(codes(r).includes(code));
 }
 const f=fixture();f.current.captured_at='2026-12-02T23:59:59.999Z';blocked(f,'EVIDENCE_CLOCK_INVALID');
 for(const maxAgeMs of [0,-1,Infinity,PILOT_MAX_AGE_MS+1]){const r=assessPilotPlan(fixture().manifest,fixture().current,{now,maxAgeMs});assert.equal(r.ready,false)}
});

test('current and reviewed complete fingerprints and beforeimages must all match; opaque row digests are never recomputed',()=>{
 for(const mutate of [
  f=>f.current.witness_digest='0'.repeat(64),f=>f.current.pins.catalog_digest='0'.repeat(64),f=>f.current.pins.dependency_digest='0'.repeat(64),
  f=>f.current.inventory.task_set_digest='0'.repeat(64),f=>patchImage(f.current.anchor,s=>s.replace('Synthetic preservation','Changed but digest untouched')),
  f=>f.current.candidate.row_digest='0'.repeat(64),f=>f.current.projection.records[1].row_digest='0'.repeat(64),
 ]){const f=fixture();mutate(f);blocked(f)}
 const f=fixture();both(f,e=>{e.candidate.row_digest='0'.repeat(64);e.projection.records[0].row_digest='0'.repeat(64)});
 assert.equal(assess(f).ready,true,'An opaque supplied PostgreSQL digest is compared, not reconstructed from a JS subset');
});

test('source pins, all68 untouched candidates, four roots and the exact task-set witness remain mandatory',()=>{
 for(const mutate of [
  f=>f.manifest.pins.commonplace_commit='0'.repeat(40),f=>f.current.inventory.task_count=611,f=>f.current.inventory.authoritative_link_count=240,
  f=>f.current.inventory.unlinked_candidate_count=68,f=>f.current.inventory.root_ids.pop(),f=>f.current.inventory.other_candidate_ids.pop(),
  f=>f.current.inventory.other_candidate_ids[0]=id(10),f=>f.current.inventory.other_candidate_ids[0]=f.current.inventory.other_candidate_ids[1],
  f=>f.current.inventory.other_candidate_ids[0]=id(30),
  f=>f.current.projection.records[2].state='held',
 ]){const f=fixture();mutate(f);blocked(f)}
});

test('reviewed revision is exact and opaque, can repeat, and cannot substitute for other current evidence',()=>{
 const f=fixture();f.current.projection.revision='0'.repeat(64);blocked(f,'PROJECTION_DRIFT');
 f.current.projection.revision=f.manifest.reviewed_revision;assert.equal(assess(f).ready,true);
 f.current.retained_rows[0].row_digest='0'.repeat(64);blocked(f,'EVIDENCE_DRIFT');
});

test('preservation cannot reuse a release, admit a held/conflicting candidate, or invent origin proof',()=>{
 for(const mutate of [
  f=>f.manifest.decision.hold_decision_id=id(81),f=>f.current.projection.records[0].state='held',
  f=>f.current.projection.records[0].state='conflict',f=>f.manifest.origin.independent_creation_receipt='invented',
  f=>f.manifest.origin.status='paired',f=>f.manifest.decision.review_state='approved-for-production',
 ]){const f=fixture();mutate(f);blocked(f)}
 for(const field of ['done','streak']){const f=fixture();both(f,e=>patchImage(e.candidate,s=>s.replace('"'+field+'":'+(field==='done'?'false':'0'),'"'+field+'":'+(field==='done'?'true':'1'))));blocked(f,'CANDIDATE_NOT_PRESERVABLE')}
});

test('release requires an independent decision and current exact active ledger without overwriting later activity',()=>{
 for(const mutate of [
  f=>f.manifest.decision.decision_id=f.manifest.decision.hold_decision_id,
  f=>f.manifest.decision.hold_decision_id=id(82),f=>f.current.hold=null,
  f=>both(f,e=>patchImage(e.hold,s=>s.replace('"release_id":null','"release_id":"'+id(83)+'"'))),
  f=>both(f,e=>patchImage(e.hold,s=>s.replace('"before_image":{','"before_image":{"unexpected":true,'))),
  f=>both(f,e=>patchImage(e.hold,s=>s.replace('"row_digest":"'+'1'.repeat(64)+'"','"row_digest":"'+'0'.repeat(64)+'"'))),
  f=>f.manifest.decision.reviewed_at='2026-12-02T23:59:59.999Z',
 ]){const f=fixture({release:true});mutate(f);blocked(f)}
});

test('planner has no network, filesystem, process, SQL execution or JavaScript digest dependencies',async()=>{
 const source=await readFile(new URL('../acceptance/rm-a4d2e-pilot-plan.mjs',import.meta.url),'utf8');
 assert.doesNotMatch(source,/\bimport\s|\bfetch\s*\(|\b(?:localStorage|sessionStorage|process|crypto)\s*[.(]|\b(?:exec|spawn|createHash|readFile|writeFile)\s*\(/);
});
