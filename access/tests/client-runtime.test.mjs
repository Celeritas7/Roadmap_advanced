import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createCandidateAccountLifecycle,bindCandidateRpc,candidateRpcPending} from '../client/account-lifecycle.ts'
import {OWNER_COLLECTIONS,fetchOwnerSnapshot,validateOwnerSnapshot} from '../client/owner-snapshot.ts'
import {createTaskCreations} from '../staging/task-creation-contract.ts'
import {createDailyLogs} from '../staging/daily-log-contract.ts'

const id=n=>'a5a00000-0000-4000-8000-'+String(n).padStart(12,'0')
const A=id(1),B=id(2),stamp='2026-12-03T00:00:00Z'
const session=(owner=A,token='token-'+owner)=>({user:{id:owner,is_anonymous:false},access_token:token})
function account(){
  let time=1000,online=true
  const value=createCandidateAccountLifecycle({now:()=>time,online:()=>online})
  return {value,time:n=>{time=n},online:v=>{online=v}}
}
function ready(value,owner=A){value.observeSession(session(owner),'INITIAL_SESSION');value.markReady(value.beginRead());return value}
const task=(n,parent_id=null,kind='task')=>({id:id(n),user_id:A,parent_id,title:'Synthetic task '+n,kind,done:false,position:n,expanded:true,
  tags:[],streak:0,streak_day:null,created_at:stamp,updated_at:stamp})
function rows(){return {
  tasks:[task(10,null,'group'),task(11,id(10))],
  log:[{id:id(20),user_id:A,task_id:id(11),log_date:'2026-12-03',context:null,duration_minutes:12,notes:'Original note',created_at:stamp}],
  settings:[{user_id:A,role_overrides:{dx:'auto'},custom_rules:{},preferences:{density:'compact'},updated_at:stamp}],
  resources:[{id:id(30),user_id:A,task_id:id(11),label:'Synthetic reference',url:'https://example.invalid',kind:'web',position:0,created_at:stamp}],
  sessions:[{id:id(40),user_id:A,task_id:id(11),day_key:'2026-12-03',source:'roadmap',started_at:stamp,completed_at:null,duration_min:null,feedback:{},verification:'manual',created_at:stamp}],
  comparisons:[{id:id(50),user_id:A,task_id:id(11),title:'Synthetic comparison',need:null,weights:{price:2},source:null,notes:null,chosen_item:id(60),created_at:stamp,updated_at:stamp}],
  comparisonItems:[{id:id(60),user_id:A,comparison_id:id(50),name:'Synthetic item',brand:null,model:null,image_url:null,url:null,shop:null,
    price:'12.50',currency:'JPY',quality:'3',life_years:null,warranty_months:null,size:null,rating:null,review_count:null,
    pros:[],cons:[],extra:{},notes:null,position:0,created_at:stamp}],
  roleLocations:[{user_id:A,role_id:'dx',location_id:'synthetic-place'}],
}}
const responses=(data=rows())=>Object.fromEntries(Object.entries(data).map(([key,data])=>[key,{data,count:data.length,error:null}]))
function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no});return {promise,resolve,reject}}
function readClient(replies=responses(),delay=null){
  const reads=[],byTable=new Map(Object.entries(OWNER_COLLECTIONS).map(([key,spec])=>[spec.table,key]))
  return {reads,from(table){
    const request={table,orders:[]};reads.push(request)
    const query={select(columns,options){Object.assign(request,{columns,options});return query},eq(column,value){Object.assign(request,{column,owner:value});return query},
      order(column){request.orders.push(column);return query},range(from,to){Object.assign(request,{from,to});return query},
      setHeader(name,value){Object.assign(request,{header:name,authorization:value});return query},abortSignal(signal){request.signal=signal;return query},
      then(yes,no){return (delay?delay.promise:Promise.resolve()).then(()=>replies[byTable.get(table)]).then(yes,no)}}
    return query
  }}
}
function rpcClient(reply,delay=null){
  const built=[],sent=[]
  return {built,sent,rpc(name,args){
    const request={name,args};built.push(request)
    const query={setHeader(key,value){request[key]=value;return query},abortSignal(signal){request.signal=signal;return query},
      then(yes,no){return Promise.resolve().then(()=>{
        if(request.signal.aborted)throw Error('aborted before dispatch')
        sent.push(request);return delay?delay.promise:null
      }).then(()=>typeof reply==='function'?reply(request):reply).then(yes,no)}}
    return query
  }}
}
function storage(){const map=new Map([['akatsuki_outbox_rm','[ { "original": "legacy bytes" } ]'],['rm-ak-pending-done','original legacy completion']]);return {
  get length(){return map.size},key:i=>[...map.keys()][i]??null,getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,value),removeItem:key=>map.delete(key),
  bytes:()=>Object.fromEntries(map),
}}

test('initial session bootstrap cannot overwrite an auth event, including A to B to A',()=>{
  const {value}=account(),ticket=value.beginAuthRead();value.observeSession(session(A));
  assert.equal(value.acceptAuthRead(ticket,session(B)),false);assert.equal(value.owner(),A)
  const original=value.beginRead();value.markReady(original)
  value.observeSession(session(B));value.observeSession(session(A))
  assert.equal(value.snapshot().status,'reload-required');assert.equal(value.snapshot().canWrite,false)
  assert.equal(original.signal.aborted,true);assert.throws(()=>value.assert(original));assert.throws(()=>value.beginRead())
})

test('same-owner token refresh and repeated TOKEN_REFRESHED events retire old leases',()=>{
  const {value}=account();ready(value);const lease=value.capture(true)
  value.observeSession(session(A,'refreshed'),'TOKEN_REFRESHED')
  assert.equal(value.snapshot().status,'stale');assert.throws(()=>value.assert(lease));assert.throws(()=>value.capture(true))
  value.markReady(value.beginRead());const next=value.capture(true)
  value.observeSession(session(A,'refreshed'),'TOKEN_REFRESHED');assert.throws(()=>value.assert(next))
})

test('offline/reconnect and page invalidation never become writable without a new complete read',()=>{
  const {value,online}=account();ready(value);const original=value.capture(true)
  online(false);value.invalidate('offline');assert.equal(value.snapshot().status,'offline')
  assert.throws(()=>value.capture());assert.equal(original.signal.aborted,true)
  online(true);value.invalidate('reconnected');assert.equal(value.snapshot().canRead,true);assert.equal(value.snapshot().canWrite,false)
  value.markReady(value.beginRead());value.invalidate('page-hidden');assert.equal(value.snapshot().canWrite,false)
})

test('freshness uses read start, rejects backward time and limits slow replies',()=>{
  const {value,time}=account();value.observeSession(session());const started=value.beginRead()
  time(30_999);value.markReady(started);assert.equal(value.remainingMs(),1)
  time(31_000);assert.throws(()=>value.capture(true));assert.equal(value.snapshot().reason,'expired')
  const next=value.beginRead();time(30_000);assert.throws(()=>value.markReady(next))
  time(50_000);const slow=value.beginRead();time(80_001);assert.throws(()=>value.markReady(slow))
})

test('repeated invalid state is stable and throwing observers cannot prevent retirement',()=>{
  const {value}=account();ready(value);let notices=0
  value.subscribe(()=>{throw Error('observer failure')});value.subscribe(()=>notices++)
  const lease=value.capture();value.invalidate('view-changed');const snapshot=value.snapshot()
  value.invalidate('view-changed');assert.equal(value.snapshot(),snapshot);assert.equal(notices,1);assert.equal(lease.signal.aborted,true)
  assert.equal(JSON.stringify(snapshot).includes('token-'),false);assert.equal(JSON.stringify(lease).includes('token-'),false)
})

test('a complete bundle binds every table to exact owner, count, range, token and signal',async()=>{
  const {value}=account();value.observeSession(session());const lease=value.beginRead(),client=readClient()
  const snapshot=await fetchOwnerSnapshot(client,value,lease)
  assert.equal(client.reads.length,8);assert.equal(snapshot.comparisonItems[0].price,12.5)
  assert.equal(snapshot.settings.user_id,A);assert.equal(snapshot.roleLocations[0].user_id,A)
  for(const read of client.reads){
    const spec=Object.values(OWNER_COLLECTIONS).find(spec=>spec.table===read.table)
    assert.equal(read.column,'user_id');assert.equal(read.owner,A);assert.deepEqual(read.options,{count:'exact'})
    assert.equal(read.authorization,'Bearer token-'+A);assert.equal(read.signal,lease.signal)
    assert.equal(read.columns,spec.columns);assert.equal(read.to,spec.limit-1);assert.deepEqual(read.orders,spec.order)
  }
  snapshot.tasks[0].title='Changed local clone';assert.equal(client.reads[0].table,'roadmap_tasks')
  assert.equal(rows().tasks[0].title,'Synthetic task 10')
})

test('all eight collections reject foreign ownership before any bundle can be returned',()=>{
  for(const key of Object.keys(OWNER_COLLECTIONS)){
    const reply=responses();reply[key].data[0].user_id=B
    assert.throws(()=>validateOwnerSnapshot(reply,A),/complete owned account view/)
  }
})

test('missing count, partial count, absent owner, duplicated IDs and bounded overflows fail closed',()=>{
  for(const change of [
    r=>{r.log.count=null},r=>{r.sessions.count=4000},r=>{delete r.resources.data[0].user_id},
    r=>{r.tasks.data.push({...r.tasks.data[0]});r.tasks.count++},
    r=>{r.settings.data.push({...r.settings.data[0]});r.settings.count++},
    r=>{r.roleLocations.data=[];r.roleLocations.count=1},
    r=>{r.comparisonItems.data[0].created_at=undefined},
  ]){const reply=responses();change(reply);assert.throws(()=>validateOwnerSnapshot(reply,A))}
})

test('full tree, indirect references and comparison choice must agree across the bundle',()=>{
  for(const change of [
    r=>{r.tasks.data[0].parent_id=id(11)},r=>{r.tasks.data[1].parent_id=id(999)},
    r=>{r.log.data[0].task_id=id(999)},r=>{r.sessions.data[0].task_id=id(999)},
    r=>{r.resources.data[0].task_id=id(999)},r=>{r.comparisons.data[0].task_id=id(999)},
    r=>{r.comparisonItems.data[0].comparison_id=id(999)},r=>{r.comparisons.data[0].chosen_item=id(999)},
  ]){const reply=responses();change(reply);assert.throws(()=>validateOwnerSnapshot(reply,A))}
})

test('unknown and malformed shapes do not turn into convincing empty account collections',()=>{
  for(const change of [
    r=>{r.tasks.data=null;r.tasks.count=0},r=>{r.log.error={code:'42501'}},r=>{r.tasks.data[1].tags=null},
    r=>{r.resources.data[0].kind='link'},r=>{r.settings.data[0].custom_rules=[]},
    r=>{r.comparisonItems.data[0].price='not-a-number'},r=>{r.sessions.data[0].feedback=null},
    r=>{r.log.data[0].log_date='2026-02-31'},
  ]){const reply=responses();change(reply);assert.throws(()=>validateOwnerSnapshot(reply,A))}
  const empty=responses(Object.fromEntries(Object.keys(OWNER_COLLECTIONS).map(key=>[key,[]])))
  assert.equal(validateOwnerSnapshot(empty,A).tasks.length,0);assert.equal(validateOwnerSnapshot(empty,A).settings,null)
})

test('catalog-nullable settings and log history are retained without invented defaults or dates',()=>{
  const reply=responses()
  reply.settings.data[0]={user_id:A,role_overrides:null,custom_rules:null,preferences:null,updated_at:null}
  reply.log.data[0].log_date=null;reply.log.data[0].created_at=null
  const snapshot=validateOwnerSnapshot(reply,A)
  assert.deepEqual(snapshot.settings,reply.settings.data[0]);assert.equal(snapshot.log[0].log_date,null)
  assert.equal(snapshot.log[0].created_at,null);assert.equal(snapshot.log[0].notes,'Original note')
  reply.comparisonItems.data[0].pros=null;assert.throws(()=>validateOwnerSnapshot(reply,A))
})

test('a delayed complete read rejects token refresh and owner A to B to A',async()=>{
  for(const change of [value=>value.observeSession(session(A,'new-token'),'TOKEN_REFRESHED'),value=>{value.observeSession(session(B));value.observeSession(session(A))}]){
    const {value}=account();ready(value);const lease=value.beginRead(),wait=deferred(),client=readClient(responses(),wait)
    const result=fetchOwnerSnapshot(client,value,lease);change(value);wait.resolve()
    await assert.rejects(result);assert.ok(client.reads.every(read=>read.authorization==='Bearer token-'+A));assert.equal(lease.signal.aborted,true)
  }
})

test('native RPC takes an immutable original-token payload before its lazy SDK dispatch',async()=>{
  const {value}=account();ready(value);const client=rpcClient({data:{ok:true},error:null}),bound=bindCandidateRpc(client,value)
  const args={p_payload:{kind:'task',parent_id:null,items:[{title:'Original'}]}},result=bound.rpc('ga_roadmap_create_tasks',args)
  args.p_payload.items[0].title='Retargeted';await result
  assert.equal(client.sent[0].Authorization,'Bearer token-'+A);assert.equal(client.sent[0].args.p_payload.items[0].title,'Original')
})

test('detached log and comparison RPCs share a read barrier even without an active task ID',async()=>{
  const {value}=account();ready(value);const wait=deferred(),client=rpcClient({data:{ok:true},error:null},wait)
  const log=bindCandidateRpc(client,value).rpc('ga_roadmap_add_log',{p_entry:{task_id:null}})
  const comparison=bindCandidateRpc(client,value).rpc('ga_roadmap_edit_comparison',{p_comparison_id:id(50)})
  assert.equal(candidateRpcPending(value),2);wait.resolve();await Promise.all([log,comparison]);assert.equal(candidateRpcPending(value),0)
})

test('account change before lazy dispatch aborts root task creation and detached log rather than borrowing a token',async()=>{
  for(const [name,args] of [['ga_roadmap_create_tasks',{p_payload:{kind:'task',parent_id:null}}],['ga_roadmap_add_log',{p_entry:{task_id:null}}]]){
    const {value}=account();ready(value);const client=rpcClient({data:null,error:null}),pending=bindCandidateRpc(client,value).rpc(name,args)
    value.observeSession(session(B));await assert.rejects(pending);assert.equal(client.sent.length,0)
    assert.equal(client.built[0].Authorization,'Bearer token-'+A)
  }
})

test('late root-creation receipt cannot clear original saved intent or legacy bytes after account change',async()=>{
  const {value}=account();ready(value);const saved=storage(),wait=deferred();let next=100
  const client=rpcClient(({args})=>({error:null,data:{request_id:args.p_request_id,replayed:false,
    tasks:[{...task(99),id:args.p_payload.items[0].id,parent_id:null,title:args.p_payload.items[0].title,tags:[]}]} }),wait)
  const creation=createTaskCreations({client:bindCandidateRpc(client,value),storage:saved,uuid:()=>id(next++)});creation.bind(A)
  const intent=creation.prepare({kind:'task',parent_id:null,items:[{title:'Original root task',tags:[]}]})
  const before=saved.bytes(),pending=creation.run(intent);await Promise.resolve();await Promise.resolve()
  value.observeSession(session(B));creation.bind(B);wait.resolve();await assert.rejects(pending)
  assert.deepEqual(saved.bytes(),before);assert.deepEqual(creation.list(),[]);assert.equal(client.sent[0].Authorization,'Bearer token-'+A)
})

test('late detached-log receipt after token refresh keeps the exact attempt and original legacy bytes',async()=>{
  const {value}=account();ready(value);const saved=storage(),wait=deferred();let next=200
  const client=rpcClient(({args})=>({error:null,data:{request_id:args.p_request_id,replayed:false,
    entry:{...args.p_entry,id:args.p_entry_id,user_id:A,created_at:stamp}}}),wait)
  const logs=createDailyLogs({client:bindCandidateRpc(client,value),storage:saved,uuid:()=>id(next++)});logs.bind(A)
  const intent=logs.prepare({task_id:null,log_date:'2026-12-03',duration_minutes:10,context:null,notes:'Keep this exact entry'})
  const before=saved.bytes(),pending=logs.run(intent);await Promise.resolve();await Promise.resolve()
  value.observeSession(session(A,'new-token'),'TOKEN_REFRESHED');wait.resolve();await assert.rejects(pending)
  assert.deepEqual(saved.bytes(),before);assert.deepEqual(logs.list(),[intent]);assert.equal(client.sent[0].Authorization,'Bearer token-'+A)
})

test('an uncertain or denied native response retires evidence without retrying or erasing any storage',async()=>{
  for(const error of [{code:'40001',message:'changed elsewhere'},{code:'42501',message:'denied'}]){
    const {value}=account();ready(value);const client=rpcClient({data:null,error}),result=await bindCandidateRpc(client,value).rpc('ga_roadmap_add_log',{p_entry:{task_id:null}})
    assert.equal(result.error,error);assert.equal(value.snapshot().canWrite,false);assert.equal(client.sent.length,1)
    await assert.rejects(bindCandidateRpc(client,value).rpc('ga_roadmap_add_log',{}));assert.equal(client.sent.length,1)
  }
})
