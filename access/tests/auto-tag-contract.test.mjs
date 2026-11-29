import {test} from 'node:test';import assert from 'node:assert/strict';
import {captureAutoTagInput,autoTagChange,parseAutoTagVocab} from '../staging/auto-tag-contract.ts';
import {runAutoTagPass} from '../staging/auto-tag-sync.ts';
import {createHubAccounts} from '../staging/hub-account.ts';
import {createSharedWriters} from '../staging/shared-writer-contract.ts';
const A='23000000-0000-4000-8000-000000000001',B='23000000-0000-4000-8000-000000000002';
const address={board_id:'study',item_key:'MEDICINE/神経',sub_id:'one',opaque:{keep:'exact'}};
const key='study/MEDICINE/神経/one',stamp='2026-11-29T00:00:00Z',rev=n=>String(n).padStart(32,'0');
const task={id:'mirror-one',kind:'task',title:'Study Japanese',tags:['wf','lang'],done:false,updated_at:stamp};
const projection={user_id:A,...address,addr_key:key,title:task.title,ctx:['@short-burst'],done:false,parked:false,deleted:false,guessed:true,type:'reading',effort:null,level:null,rm_seq:1,wf_updated_at:stamp};
const input=(over={},t=task,a=address)=>captureAutoTagInput(A,{...projection,...over},a,t,'attacker','0:0');
const vocab=parseAutoTagVocab([{id:'task_type',schema:{values:['practice','reading']}},{id:'effort',schema:{values:['quick','deep']}},{id:'level',schema:{values:['attacker']}}]);
const guess=()=>({type:'practice',effort:'quick'});
const base={type:'reading',effort:null,guessed:true,nested:{keep:['日本語',7]}};
const row=(value=base,seq=1,deleted_at=null)=>({user_id:A,doc:'task_tags',path:'rm',item_key:key,owner_app:'rm',updated_by:'rm',value:structuredClone(value),seq,deleted_at,updated_at:stamp});
const target=input().target;
const snapshot=(record=row())=>({protocol:'roadmap.shared.v1',owner:A,target,record,revision:record?rev(record.seq):null});
test('N3: source projection must identify an exact, current live paired mirror; source versions are captured',()=>{
 const source=input();assert.equal(source.target.key,key);assert.deepEqual(source.address,address);assert.equal(source.wfUpdatedAt,stamp);assert.equal(source.rmSeq,1);
 for(const change of [{user_id:B},{addr_key:'different'},{item_key:'different'},{title:'stale'},{wf_updated_at:null},{rm_seq:undefined},{rm_seq:1.1},{done:true},{parked:true},{deleted:true},{guessed:false},{ctx:['valid',7]},{addr:{...address,opaque:{keep:'different'}}},{type:'reading',effort:'quick',level:'attacker'}])assert.equal(input(change),null);
 assert.equal(input({}, {...task,tags:['wf','orphaned']}),null);assert.equal(input({}, {...task,done:true}),null);
 assert.equal(input({},task,{...address,board_id:'unsafe/board'}),null);
 assert.notDeepEqual(input({wf_updated_at:'2026-11-29T00:00:01Z'}),source);
 assert.notDeepEqual(input({}, {...task,updated_at:'2026-11-29T00:00:01Z'}),source);
});
test('N3: only missing fields of reviewed generated or absent rows are filled; manual, unmarked, tombstone and mismatched sequence stay intact',()=>{
 const s=snapshot(),change=autoTagChange(s,input(),guess(),vocab);
 assert.deepEqual(change,{op:'put',value:{...base,effort:'quick',level:'attacker'}});
 assert.deepEqual(s.record.value,base);
 for(const record of [row({...base,guessed:false}),row({type:'reading'}),row(['unsupported']),row(base,1,stamp),row(base,2)])assert.equal(autoTagChange(snapshot(record),input(),guess(),vocab),null);
 assert.equal(autoTagChange(s,input(),()=>{},vocab),null);
 const absent=input({rm_seq:null,type:null});
 assert.deepEqual(autoTagChange(snapshot(null),absent,guess(),vocab),{op:'put',value:{type:'practice',effort:'quick',level:'attacker',guessed:true}});
 assert.equal(autoTagChange(snapshot(null),absent,guess(),{...vocab,type:[]}),null);
 assert.throws(()=>parseAutoTagVocab([{id:'type',schema:{values:['practice']}}]),/review/);
});
function fixture(){
 const accounts=createHubAccounts();accounts.bind(A);const scope=accounts.scope();
 const bytes=new Map(),storage={get length(){return bytes.size},key:i=>[...bytes.keys()][i],getItem:k=>bytes.get(k)??null,setItem:(k,v)=>bytes.set(k,v),removeItem:k=>bytes.delete(k)};
 let tail=Promise.resolve(),record=row(),sequence=1,counter=0,sourceReads=0,mode='ok',changeSourceAt=0,finish;
 const locks={request:(_name,_opts,work)=>{const f=tail.then(work);tail=f.catch(()=>{});return f}};
 const receipts=new Map(),calls=[],reports=[],rendered=[];
 const external=value=>{record=row(value,++sequence)};
 const client={rpc:async(name,args)=>{
  calls.push({name,args:structuredClone(args)});
  if(name==='ga_roadmap_shared_read')return {data:snapshot(record),error:null};
  if(mode==='race'){external({...base,type:'practice',effort:'deep',guessed:false});mode='ok'}
  const prior=receipts.get(args.p_request_id),status=prior||args.p_expected_revision===snapshot(record).revision?'saved':'conflict';
  if(status==='saved'&&!prior){external(args.p_change.value);receipts.set(args.p_request_id,rev(record.seq))}
  const result={protocol:'roadmap.shared.v1',owner:A,target,request_id:args.p_request_id,expected_revision:args.p_expected_revision,change:args.p_change,status,replayed:!!prior,current:snapshot(record),...(status==='saved'?{applied_revision:receipts.get(args.p_request_id)}:{})};
  if(mode==='hold')await new Promise(r=>finish=r);
  return mode==='lost'?{data:null,error:{code:'504'}}:{data:result,error:null};
 }};
 const make=()=>createSharedWriters({scope:accounts.scope(),client,storage,locks,newId:()=> '23000000-0000-4000-8000-'+String(++counter).padStart(12,'0')});
 const shared=make();
 const readInputs=async()=>{sourceReads++;return [input({rm_seq:record.seq,guessed:record.value.guessed,...(changeSourceAt&&sourceReads>=changeSourceAt?{wf_updated_at:'2026-11-29T00:00:02Z'}:{})})].filter(Boolean)};
 const pass=over=>runAutoTagPass({shared,initial:[input()],readInputs,readVocab:async()=>vocab,guess,assertCurrent:()=>scope.assert(),render:r=>{assert.equal(shared.list().length,1);rendered.push(r)},report:m=>reports.push(m),...over});
 return {accounts,shared,make,external,pass,calls,reports,rendered,record:()=>record,mode:v=>mode=v,changeSourceAt:v=>changeSourceAt=v,finish:()=>finish(),writes:()=>calls.filter(c=>c.name==='ga_roadmap_shared_write')};
}
test('N3: automatic pass persists exactly one original intent and shows current result before acknowledging',async()=>{
 const f=fixture();assert.deepEqual(await f.pass(),{attempted:1,saved:1,conflicts:0});
 assert.equal(f.writes().length,1);assert.equal(f.writes()[0].args.p_expected_revision,rev(1));
 assert.deepEqual(f.record().value,{...base,effort:'quick',level:'attacker'});assert.equal(f.rendered.length,1);
 assert.equal(f.shared.list().length,0);assert.equal(f.shared.history()[0].resolution,'saved');
});
test('N3: source changes before preparation or inside write lock send no stale guess and never automatically resume retained work',async()=>{
 for(const at of [1,2]){
  const f=fixture();f.changeSourceAt(at);await f.pass();assert.equal(f.writes().length,0);
  assert.equal(f.shared.list().length,at===2?1:0);assert.match(f.reports[0],/inputs changed/);
  if(at===2){const retained=f.shared.list()[0];await f.pass();assert.equal(f.writes().length,0);assert.deepEqual(f.shared.list(),[retained])}
 }
});
test('N3: manual correction arriving after the final source read wins server CAS; conflict is rendered and archived without rebasing',async()=>{
 const f=fixture();f.mode('race');assert.deepEqual(await f.pass(),{attempted:1,saved:0,conflicts:1});
 assert.equal(f.record().value.guessed,false);assert.equal(f.record().value.effort,'deep');
 assert.equal(f.rendered[0].status,'conflict');assert.equal(f.shared.list().length,0);assert.equal(f.shared.history()[0].resolution,'kept-current');assert.equal(f.writes().length,1);
});
test('N3: generated intent cannot replace manual fields, adopt another pending slot or be generically rebased',async()=>{
 const f=fixture(),s=await f.shared.read(target),change=autoTagChange(s,input(),guess(),vocab);
 await assert.rejects(f.shared.prepare(s,{...change,value:{...change.value,type:'practice'}}),/only fill missing/);
 const original=await f.shared.prepare(s,change);await assert.rejects(f.make().prepare(await f.make().read(target),change),/review|shared draft/);
 const other=f.make();await assert.rejects(other.prepare(await other.read(target),change),/Resolve the saved shared draft/);
 f.external({...base,guessed:false});const r=await f.shared.run(original);assert.equal(r.status,'conflict');
 await assert.rejects(f.shared.resolve(r,r.current,true),/Do not rebase/);
 assert.deepEqual(f.shared.list(),[original]);await f.shared.resolve(r,r.current,false);
 await assert.rejects(f.shared.prepare(await f.shared.read(target),change),/manual, removed or unreviewed/);
});
test('N3: lost response remains pending across controller reload; exact replay never reapplies old guess over manual value',async()=>{
 const f=fixture();f.mode('lost');await f.pass();const p=f.shared.list()[0];assert.ok(p);assert.equal(f.writes().length,1);
 await f.pass();assert.equal(f.writes().length,1);
 f.external({...base,effort:'deep',guessed:false});f.mode('ok');
 const retry=f.make(),r=await retry.run(retry.list()[0]);assert.equal(r.replayed,true);assert.equal(r.current.record.value.guessed,false);
 assert.equal(r.current.record.value.effort,'deep');assert.deepEqual(f.writes()[1].args,f.writes()[0].args);
 await retry.acknowledge(r);assert.equal(retry.list().length,0);assert.equal(f.record().value.guessed,false);
});
