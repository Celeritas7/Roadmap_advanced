import {test} from 'node:test';import assert from 'node:assert/strict';
import {createPublications,publicationTarget,PublicationRejected,validatePublicationChange} from '../staging/publication-contract.ts';
import {createHubAccounts} from '../staging/hub-account.ts';
const A='23000000-0000-4000-8000-000000000001',B='23000000-0000-4000-8000-000000000002',task='23000000-0000-4000-8000-000000000003';
const stamp='2026-11-29T00:00:00Z',until='2026-11-29T01:00:00Z',rev=n=>String(n).padStart(32,'0');
const proposal={id:'sg-first',task:{board_id:'wf',item_key:'study/日本語',sub_id:'one',opaque:{keep:'exact'}},rm_task_id:task,task_updated_at:stamp,title:'Study 日本語',level:'attacker',ctx:{nested:{keep:'exact'}},tone_step:1,say:'Study',until};
const change={op:'publish',replace_reason:null,suggestion:proposal};
const empty=(owner=A)=>({protocol:'roadmap.publication.v1',owner,revision:rev(1),suggestion:null,banner:{protocol:'roadmap.shared.v1',owner,target:publicationTarget,revision:null,record:null}});
function published(c,owner=A,n=2,oldBanner=null){
 const {task_updated_at:_,...p}=c.suggestion;
 const suggestion={...p,user_id:owner,made_at:stamp,answer:null,reason:null,answer_app:null,answered_at:null,missed:null,done_at:null};
 const value=Object.fromEntries(['id','task','title','level','say','tone_step','made_at','until'].map(k=>[k,suggestion[k]])),native=p.task.board_id==='rm';
 return {protocol:'roadmap.publication.v1',owner,revision:rev(n),suggestion,banner:{protocol:'roadmap.shared.v1',owner,target:publicationTarget,revision:rev(n),record:{user_id:owner,doc:'roadmap_now',path:'suggestion',item_key:'',owner_app:'rm',updated_by:'rm',seq:n,deleted_at:native?stamp:null,value:native?oldBanner?.value??null:value}}};
}
function fixture(){
 const values=new Map(),storage={get length(){return values.size},key:i=>[...values.keys()][i],getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
 const accounts=createHubAccounts();accounts.bind(A);
 let tail=Promise.resolve(),counter=10,sequence=1,current=empty(),mode='ok',legacy=false,mutate=x=>x,finish;
 const locks={request:(_name,_options,work)=>{const p=tail.then(work);tail=p.catch(()=>{});return p}};
 const receipts=new Map(),calls=[],storedKey='rm-publication-v1:'+A;
 const client={rpc:async(name,args)=>{
  calls.push({name,args:structuredClone(args)});
  if(name==='ga_roadmap_publication_read')return {data:structuredClone(current),error:null};
  assert.equal(name,'ga_roadmap_publication_write');
  if(mode==='rejected')return {data:null,error:{code:'22023',message:'suggestion time requires review'}};
  if(mode==='unknown')return {data:null,error:{code:'40001',message:'publication receipt was not saved'}};
  const prior=receipts.get(args.p_request_id),status=prior||args.p_expected_revision===current.revision?'saved':'conflict';
  if(status==='saved'&&!prior){
   const c=args.p_change;
   if(c.op==='publish')current=published(c,A,++sequence,current.banner.record);
   if(c.op==='clear')current={...current,revision:rev(++sequence),banner:{...current.banner,revision:rev(sequence),record:{...current.banner.record,user_id:A,doc:'roadmap_now',path:'suggestion',item_key:'',owner_app:'rm',updated_by:'rm',seq:sequence,deleted_at:stamp,value:current.banner.record?.value??null}}};
   receipts.set(args.p_request_id,current.revision);
  }
  const r={protocol:'roadmap.publication.v1',owner:A,request_id:args.p_request_id,expected_revision:args.p_expected_revision,change:args.p_change,status,replayed:!!prior,current:structuredClone(current),...(status==='saved'?{applied_revision:receipts.get(args.p_request_id)}:{})};
  if(mode==='hold')await new Promise(resolve=>finish=resolve);
  return mode==='lost'?{data:null,error:{code:'504'}}:{data:mutate(r),error:null};
 }};
 const make=(options={})=>createPublications({scope:accounts.scope(),client,storage,locks,legacyPending:()=>legacy,newId:()=> '23000000-0000-4000-8000-'+String(++counter).padStart(12,'0'),...options});
 const api=make();
 return {accounts,api,make,calls,storage,values,storedKey,mode:v=>mode=v,legacy:v=>legacy=v,mutate:v=>mutate=v,
  newer:c=>{current=published(c,A,++sequence,current.banner.record)},finish:()=>finish(),writes:()=>calls.filter(x=>x.name==='ga_roadmap_publication_write')};
}
test('N4B exact combined read, durable prepare and fresh coupled after-image confirmation',async()=>{
 const f=fixture(),s=await f.api.read(),p=await f.api.prepare(s,change);
 assert.equal(f.writes().length,0);assert.deepEqual(f.api.pending(),p);
 const result=await f.api.run(p);assert.equal(result.current.suggestion.id,proposal.id);
 assert.deepEqual(result.current.banner.record.value.task,proposal.task);
 await assert.rejects(f.api.confirm({...result},'saved'),/Exact/);
 assert.deepEqual(f.api.pending(),p);
 await f.api.confirm(result,'saved');assert.equal(f.api.pending(),null);
 assert.deepEqual(f.api.history(),[{intent:p,resolution:'saved'}]);
});
test('N4B lost reply survives reload; exact replay shows newer private row and tombstone',async()=>{
 const f=fixture(),p=await f.api.prepare(await f.api.read(),change);
 f.mode('lost');await assert.rejects(f.api.run(p),/not confirmed/);
 const next={...change,suggestion:{...proposal,id:'native',task:{board_id:'rm',item_key:'lang:root',sub_id:task}}};
 f.newer(next);f.mode('ok');const restarted=f.make();
 assert.deepEqual(restarted.pending(),p);const r=await restarted.run(restarted.pending());
 assert.equal(r.replayed,true);assert.equal(r.current.suggestion.id,'native');assert.ok(r.current.banner.record.deleted_at);
 assert.deepEqual(f.writes()[0].args,f.writes()[1].args);await restarted.confirm(r,'saved');assert.equal(restarted.pending(),null);
});
test('N4B competing drafts cannot overwrite pending slot or rebase conflict',async()=>{
 const f=fixture(),b=f.make(),sa=await f.api.read(),sb=await b.read();
 const all=await Promise.allSettled([f.api.prepare(sa,change),b.prepare(sb,change)]);
 assert.equal(all.filter(r=>r.status==='fulfilled').length,1);
 const p=f.api.pending();f.newer({...change,suggestion:{...proposal,id:'newer'}});
 const r=await f.api.run(p);assert.equal(r.status,'conflict');await assert.rejects(f.api.confirm(r,'saved'),/Exact/);
 await f.api.confirm(r,'kept-current');assert.deepEqual(f.api.history(),[{intent:p,resolution:'kept-current'}]);assert.equal(f.writes().length,1);
});
test('N4B exact pre-mutation refusal can be archived; generic errors and forged proofs cannot',async()=>{
 const f=fixture(),p=await f.api.prepare(await f.api.read(),change);
 f.mode('unknown');await assert.rejects(f.api.run(p),e=>!(e instanceof PublicationRejected));
 await assert.rejects(f.api.keepRejected(new PublicationRejected('suggestion time requires review')),/Exact/);
 f.mode('rejected');let refusal;await assert.rejects(f.api.run(p),e=>{refusal=e;return e instanceof PublicationRejected});
 await assert.rejects(f.make().keepRejected(refusal),/Exact/);
 assert.deepEqual(f.api.pending(),p);await f.api.keepRejected(refusal);
 assert.deepEqual(f.api.history(),[{intent:p,resolution:'rejected'}]);
});
test('N4B changed review, legacy draft, missing locks and quota refusal send nothing',async()=>{
 const f=fixture(),s=await f.api.read();
 await assert.rejects(f.api.prepare({...s},change),/Review the original/);
 f.legacy(true);await assert.rejects(f.api.prepare(s,change),/Legacy banner/);f.legacy(false);
 const paused=f.make({locks:undefined}),read=await paused.read();assert.throws(()=>paused.prepare(read,change),/Web Locks/);
 f.storage.setItem=()=>{throw Error('quota')};await assert.rejects(f.api.prepare(s,change),/quota/);
 assert.equal(f.writes().length,0);assert.equal(f.api.pending(),null);
});
test('N4B source guard rechecks under lock before prepare and send; persisted request remains if second guard fails',async()=>{
 const f=fixture(),s=await f.api.read();
 await assert.rejects(f.api.prepare(s,change,()=>{throw Error('task changed')}),/task changed/);
 assert.equal(f.api.pending(),null);
 const p=await f.api.prepare(s,change);
 await assert.rejects(f.api.run(p,()=>{throw Error('task changed again')}),/task changed again/);
 assert.deepEqual(f.api.pending(),p);assert.equal(f.writes().length,0);
});
test('N4B foreign or malformed receipt, nested change and banner mismatch never close saved request',async()=>{
 for(const mutate of [r=>({...r,owner:B}),r=>({...r,expected_revision:rev(9)}),r=>({...r,change:{...r.change,suggestion:{...proposal,ctx:{wrong:true}}}}),r=>({...r,applied_revision:null}),r=>({...r,current:{...r.current,banner:{...r.current.banner,record:{...r.current.banner.record,value:{wrong:true}}}}})]){
  const f=fixture(),p=await f.api.prepare(await f.api.read(),change);f.mutate(mutate);
  await assert.rejects(f.api.run(p));assert.deepEqual(f.api.pending(),p);
 }
});
test('N4B delayed A–B–A reply leaves original request isolated and retained',async()=>{
 const f=fixture(),p=await f.api.prepare(await f.api.read(),change);f.mode('hold');
 const flight=f.api.run(p);await new Promise(setImmediate);
 f.accounts.bind(B);assert.equal(f.make().pending(),null);f.accounts.bind(A);f.finish();
 await assert.rejects(flight,/stopped/);assert.deepEqual(f.make().pending(),p);
});
test('N4B native first publication and clear preserve tombstone and exact previous row',async()=>{
 const f=fixture(),native={...change,suggestion:{...proposal,task:{board_id:'rm',item_key:'lang:root',sub_id:task}}};
 const p=await f.api.prepare(await f.api.read(),native),r=await f.api.run(p);assert.ok(r.current.banner.record.deleted_at);
 await f.api.confirm(r,'saved');const s=await f.api.read(),c=await f.api.prepare(s,{op:'clear',replace_reason:null}),cleared=await f.api.run(c);
 assert.deepEqual(cleared.current.suggestion,r.current.suggestion);assert.ok(cleared.current.banner.record.deleted_at);await f.api.confirm(cleared,'saved');
 for(const bad of [{...change,suggestion:{...proposal,id:'日'.repeat(67)}},{...change,suggestion:{...proposal,ctx:{large:'日'.repeat(6000)}}},{op:'clear',replace_reason:'invented'}])assert.throws(()=>validatePublicationChange(bad));
});
