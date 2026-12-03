import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createCompletions} from '../staging/recovery-inventory/completion-contract.ts'

const id=n=>'fc200000-0000-4000-8000-'+String(n).padStart(12,'0')
const refusal={code:'42501',message:'RM_HOLD_INDIRECT_TARGET_UNAVAILABLE'}
const slot=p=>'rm-completion-v1:'+p.owner+':'+p.taskId
function memory(){
 const values=new Map(),writes=[]
 return {writes,get length(){return values.size},key:i=>[...values.keys()][i]??null,
  getItem:k=>values.get(k)??null,setItem:(k,v)=>{writes.push(['set',k,v]);values.set(k,v)},removeItem:k=>{writes.push(['remove',k]);values.delete(k)}}
}
function fixture({storage=memory(),intercept=()=>undefined}={}){
 const calls=[];let error=refusal,state='unpublished',next=10
 const c=createCompletions({storage,uuid:()=>id(next++),client:{rpc:async(name,args)=>{
  calls.push({name,args:structuredClone(args)})
  const prepared={requested_id:args.p_request_id,request_id:args.p_request_id,task_id:id(3),closed:false,publishable:true,
   effect:{from_app:'rm',to_app:'wf',kind:'task.done',src_clock:null,idempotency_key:'rm:done:'+args.p_request_id,
    src_addr:{board_id:'board/a',item_key:'study:日本語',sub_id:'task'},
    payload:{board_id:'board/a',item_key:'study:日本語',sub_id:'task',at:'2026-11-27T00:00:00Z',suggestion_id:null}}}
  const response={request_id:args.p_request_id,task_id:id(3),state,reply_seq:['unpublished','pending'].includes(state)?0:30,tasks:[],suggestion:null}
  const custom=await intercept(name,args,{prepared,response})
  if(custom!==undefined)return custom
  if(name==='ga_roadmap_prepare_done')return {error:null,data:prepared}
  if(name==='ga_roadmap_reconcile_done')return error?{error,data:null}:{error:null,data:response}
  if(name==='akatsuki_publish')return {error:null,data:[{seq:20,status:'pending'}]}
  if(name==='ga_roadmap_done_recovery')return {error:null,data:[]}
  throw Error('Unexpected RPC '+name)
 }}})
 c.bind(id(1))
 return {c,storage,calls,prepare:()=>c.prepare(id(3)),reply:(nextError,nextState='unpublished')=>{error=nextError;state=nextState}}
}
function savedWithOriginalBytes(s){
 const p=s.prepare(),raw=JSON.stringify(p,null,2)+'\n'
 s.storage.setItem(slot(p),raw);s.storage.writes.length=0
 return {p,raw}
}

test('the exact deleted-target refusal is review evidence, never a terminal result or a persisted contract code',async()=>{
 const s=fixture(),{p,raw}=savedWithOriginalBytes(s)
 await assert.rejects(s.c.run(p),/Completion blocked: review required/)
 assert.equal(s.c.reviewReason(p),refusal.message)
 assert.equal(s.storage.getItem(slot(p)),raw)
 assert.deepEqual(s.storage.writes,[])
 assert.deepEqual(s.c.list(),[p])
 assert.equal(s.c.list()[0].blocked,undefined)
 assert.deepEqual(s.calls.map(c=>c.name),['ga_roadmap_prepare_done','ga_roadmap_reconcile_done'])
 assert.throws(()=>s.c.acknowledge({context:s.c.context(),requestId:p.requestId,receiptId:p.requestId,taskId:p.taskId,
  state:'removed',replySeq:30,tasks:[],suggestion:null}),/not confirmed/)
 assert.equal(s.storage.getItem(slot(p)),raw)
})

test('both the exact SQLSTATE and exact refusal message are required',async()=>{
 for(const error of [
  {code:'42501',message:'Other permission refusal'},
  {code:'42501'},
  {message:refusal.message},
  {code:'AK103',message:refusal.message},
  {code:'403',message:refusal.message},
  {code:'42501',message:refusal.message+' suffix'},
 ]){
  const s=fixture(),{p,raw}=savedWithOriginalBytes(s);s.reply(error)
  await assert.rejects(s.c.run(p),/Completion reply requires review or retry/)
  assert.equal(s.c.reviewReason(p),null)
  assert.equal(s.storage.getItem(slot(p)),raw)
  assert.deepEqual(s.storage.writes,[])
  assert.equal(s.calls.some(c=>c.name==='akatsuki_publish'),false)
 }
})

test('a prepare refusal is not evidence of first-reconciliation target loss',async()=>{
 const s=fixture({intercept:name=>name==='ga_roadmap_prepare_done'?{error:refusal,data:null}:undefined}),{p,raw}=savedWithOriginalBytes(s)
 await assert.rejects(s.c.run(p),/Completion access is paused or requires review/)
 assert.equal(s.c.reviewReason(p),null)
 assert.equal(s.storage.getItem(slot(p)),raw)
 assert.equal(s.calls.length,1)
})

test('review permits explicit reply checks, fences publication, and retains the request until a valid terminal receipt',async()=>{
 const s=fixture(),{p,raw}=savedWithOriginalBytes(s)
 await assert.rejects(s.c.run(p),/review required/)
 s.reply(null)
 const pending=await s.c.run(p,false)
 assert.equal(pending.state,'unpublished')
 assert.throws(()=>s.c.acknowledge(pending),/not confirmed/)
 await assert.rejects(s.c.run(p),/Check the saved reply without resending/)
 assert.equal(s.c.reviewReason(p),refusal.message)
 assert.equal(s.storage.getItem(slot(p)),raw)
 assert.deepEqual(s.storage.writes,[])
 s.reply(null,'removed')
 const confirmed=await s.c.run(p,false)
 assert.equal(confirmed.state,'removed')
 assert.equal(confirmed.requestId,p.requestId)
 assert.equal(confirmed.receiptId,p.requestId)
 assert.equal(s.storage.getItem(slot(p)),raw)
 s.c.acknowledge(confirmed)
 assert.equal(s.c.reviewReason(p),null)
 assert.equal(s.storage.getItem(slot(p)),null)
 assert.deepEqual(s.storage.writes,[['remove',slot(p)]])
 assert.equal(s.calls.some(c=>c.name==='akatsuki_publish'),false)
})

test('reload preserves the exact original request; review evidence is re-established only by a checked server refusal',async()=>{
 const first=fixture(),{p,raw}=savedWithOriginalBytes(first)
 await assert.rejects(first.c.run(p),/review required/)
 const reloaded=fixture({storage:first.storage})
 assert.deepEqual(reloaded.c.list(),[p])
 assert.equal(reloaded.c.reviewReason(p),null)
 assert.equal(reloaded.storage.getItem(slot(p)),raw)
 assert.deepEqual(reloaded.storage.writes,[])
 await assert.rejects(reloaded.c.run(reloaded.c.list()[0],false),/review required/)
 assert.equal(reloaded.c.reviewReason(p),refusal.message)
 assert.deepEqual(reloaded.calls.map(c=>c.args.p_request_id),[p.requestId,p.requestId])
 assert.equal(reloaded.storage.getItem(slot(p)),raw)
 assert.deepEqual(reloaded.storage.writes,[])
})

test('late refusals cannot cross sign-out, another owner, or an A→B→A account epoch',async()=>{
 for(const owners of [[null],[id(2)],[id(2),id(1)],[null,id(1)]]){
  let entered,finish
  const started=new Promise(resolve=>entered=resolve)
  const s=fixture({intercept:async name=>{
   if(name==='ga_roadmap_reconcile_done'){entered();await new Promise(resolve=>finish=resolve);return {error:refusal,data:null}}
  }}),{p,raw}=savedWithOriginalBytes(s),work=s.c.run(p)
  await started
  for(const owner of owners)s.c.bind(owner)
  finish()
  await assert.rejects(work,/Account changed/)
  assert.equal(s.c.reviewReason(p),null)
  assert.equal(s.storage.getItem(slot(p)),raw)
  assert.deepEqual(s.storage.writes,[])
  assert.equal(s.calls.some(c=>c.name==='akatsuki_publish'),false)
 }
})

test('an account change removes previous review evidence without editing either owner’s saved request',async()=>{
 const s=fixture(),{p,raw}=savedWithOriginalBytes(s)
 await assert.rejects(s.c.run(p),/review required/)
 s.c.bind(id(2))
 const other=s.prepare(),otherRaw=s.storage.getItem(slot(other));s.storage.writes.length=0
 assert.equal(s.c.reviewReason(other),null)
 assert.equal(s.c.reviewReason(p),null)
 s.c.bind(id(1))
 assert.equal(s.c.reviewReason(p),null)
 assert.equal(s.storage.getItem(slot(p)),raw)
 assert.equal(s.storage.getItem(slot(other)),otherRaw)
 assert.deepEqual(s.storage.writes,[])
})

test('a late refusal cannot mark changed saved bytes, even when the JSON value is unchanged',async()=>{
 let entered,finish
 const started=new Promise(resolve=>entered=resolve)
 const s=fixture({intercept:async name=>{
  if(name==='ga_roadmap_reconcile_done'){entered();await new Promise(resolve=>finish=resolve);return {error:refusal,data:null}}
 }}),{p,raw}=savedWithOriginalBytes(s),work=s.c.run(p)
 await started
 const newer=raw+' ';s.storage.setItem(slot(p),newer);s.storage.writes.length=0;finish()
 await assert.rejects(work,/Newer saved completion exists/)
 assert.equal(s.c.reviewReason(p),null)
 assert.equal(s.storage.getItem(slot(p)),newer)
 assert.deepEqual(s.storage.writes,[])
})

test('review evidence applies only to the unchanged slot and exact request identity',async()=>{
 const s=fixture(),{p,raw}=savedWithOriginalBytes(s)
 await assert.rejects(s.c.run(p),/review required/)
 assert.equal(s.c.reviewReason({...p,requestId:id(99)}),null)
 assert.equal(s.c.reviewReason({...p,owner:id(2)}),null)
 assert.equal(s.c.reviewReason(p),refusal.message)
 s.storage.setItem(slot(p),raw+' ')
 assert.equal(s.c.reviewReason(p),null)
 s.storage.setItem(slot(p),raw)
 assert.equal(s.c.reviewReason(p),null)
})

test('already-recorded deletion history remains a valid terminal receipt with explicit acknowledgement',async()=>{
 const s=fixture(),{p,raw}=savedWithOriginalBytes(s);s.reply(null,'removed')
 const result=await s.c.run(p,false)
 assert.equal(result.state,'removed')
 assert.equal(result.replySeq,30)
 assert.deepEqual(result.tasks,[])
 assert.equal(s.c.reviewReason(p),null)
 assert.equal(s.storage.getItem(slot(p)),raw)
 assert.deepEqual(s.storage.writes,[])
 s.c.acknowledge(result)
 assert.equal(s.c.list().length,0)
 assert.equal(s.calls.some(c=>c.name==='akatsuki_publish'),false)
})

test('foreign terminal receipt identities cannot clear an open refused completion',async()=>{
 for(const mutate of [r=>r.request_id=id(99),r=>r.task_id=id(99)]){
  let foreign=false
  const s=fixture({intercept:(name,_args,{response})=>{
   if(foreign&&name==='ga_roadmap_reconcile_done'){const reply={...response,state:'removed',reply_seq:30};mutate(reply);return {error:null,data:reply}}
  }}),{p,raw}=savedWithOriginalBytes(s)
  await assert.rejects(s.c.run(p),/review required/);foreign=true
  await assert.rejects(s.c.run(p,false),/Completion reply was not confirmed/)
  assert.equal(s.c.reviewReason(p),refusal.message)
  assert.equal(s.storage.getItem(slot(p)),raw)
  assert.deepEqual(s.storage.writes,[])
 }
})
