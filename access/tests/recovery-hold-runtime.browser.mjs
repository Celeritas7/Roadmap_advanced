import {test} from 'node:test'
import assert from 'node:assert/strict'
import {writeFile,rm} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {createServer} from 'vite'
import {chromium} from 'playwright'

const root=fileURLToPath(new URL('../../.staging/recovery-inventory-fixture/',import.meta.url))
const id=n=>'fd400000-0000-4000-8000-'+String(n).padStart(12,'0')
const A=id(1),B=id(2),stamp='2026-12-03T00:00:00Z'
const task=(owner,n)=>({id:id(n),user_id:owner,parent_id:null,title:owner===A?'A current task':'B current task',kind:'task',tags:[],
 done:false,position:0,expanded:true,streak:0,streak_day:null,created_at:stamp,updated_at:stamp})
const tasks={[A]:[task(A,10)],[B]:[task(B,20)]}
const projection=owner=>({owner_id:owner,qualified:false,revision:(owner===A?'a':'b').repeat(64),records:[]})
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS',
 'access-control-expose-headers':'Content-Range,Content-Type','content-type':'application/json'}

// Only auth callbacks/getSession are controlled in-page. Actual SDK table/RPC
// requests pass through the installed runtime's real fetch gateway to loopback
// routes, including its checks after late network replies.
async function fixture(work){
 const file='recovery-hold-runtime-'+randomUUID()+'.html',path=join(root,file)
 await writeFile(path,`<div id="runtime-status"></div><script type="module">
 import {supabase} from '/src/lib/supabase.ts';
 await supabase.auth.getSession();
 const A=${JSON.stringify(A)},B=${JSON.stringify(B)};window.A=A;window.B=B;
 const session=(owner,version=1)=>({user:{id:owner,is_anonymous:false},access_token:'synthetic:'+owner+':'+version});
 window.session=session(A);window.sessionCalls=0;window.deferredSession=null;window.rejectNextSession=false;
 const callbacks=new Set();
 supabase.auth.onAuthStateChange=fn=>{callbacks.add(fn);return {data:{subscription:{unsubscribe(){callbacks.delete(fn)}}}}};
 supabase.auth.getSession=()=>{
  window.sessionCalls++;
  if(window.rejectNextSession){window.rejectNextSession=false;return Promise.reject(Error('Synthetic session read rejected'))}
  if(window.deferNextSession){
   window.deferNextSession=false;const captured=structuredClone(window.session);
   return new Promise((resolve,reject)=>window.deferredSession={resolve:value=>resolve({data:{session:value===undefined?captured:value},error:null}),reject});
  }
  return Promise.resolve({data:{session:structuredClone(window.session)},error:null});
 };
 window.auth=(owner,version=1)=>{
  window.session=owner?session(owner,version):null;
  for(const callback of callbacks)callback(owner?'TOKEN_REFRESHED':'SIGNED_OUT',window.session);
 };
 const runtime=await import('/src/store/recovery-hold-sync.ts');
 const gateway=await import('/src/store/recovery-hold-gateway.ts');
 window.runtime=runtime;window.gateway=gateway;window.visible=[];window.applied=[];window.clearCalls=0;
 const queueKey='rm-completion-v1:'+A+':'+${JSON.stringify(id(10))};
 localStorage.setItem(queueKey,JSON.stringify({version:1,owner:A,requestId:${JSON.stringify(id(90))},taskId:${JSON.stringify(id(10))},suggestionId:null},null,2)+'\\n');
 localStorage.setItem('offline-pack','retained original 日本語 notes');
 window.storageProof=()=>JSON.stringify(Object.fromEntries(Object.keys(localStorage).sort().map(key=>[key,localStorage.getItem(key)])));
 window.originalStorage=window.storageProof();
 window.load=async()=>{
  let actor=null;
  try{
   actor=await runtime.beginRecoveryHoldRead();
   const rows=await runtime.fetchRecoveryHoldTasks(actor);
   const result=await runtime.finishRecoveryHoldRead(actor,{tasks:rows,resources:[],log:[],sessions:[],comparisons:[],comparisonItems:[]},()=>{
    window.visible=structuredClone(rows);window.applied.push({kind:'load',owner:actor.owner,epoch:actor.epoch,rows:structuredClone(rows)});
   });
   return {status:result.status,owner:result.owner};
  }catch(error){runtime.failRecoveryHoldRead(actor);return {error:error.message,code:error.code??null}}
 };
 runtime.activateRecoveryHolds({
  clear:()=>{window.clearCalls++;window.visible=[]},canRead:()=>true,savedCompletion:()=>undefined,
  reload:async()=>{const result=await window.load();if(result.error)throw Error(result.error)},
 });
 window.refresh=()=>runtime.refreshRecoveryHolds().then(result=>({status:result.status,owner:result.owner}),error=>({error:error.message}));
 window.native=async()=>{
  const original=window.visible[0],args={p_tasks:[{id:original.id,expected_updated_at:original.updated_at,patch:{title:'Late A update'}}],p_request_id:${JSON.stringify(id(91))}};
  const result=await supabase.rpc('ga_roadmap_edit_tasks',args).setHeader('Authorization','Bearer '+window.session.access_token);
  if(result.error)return {error:result.error.message};
  // Intentionally no duplicate account assertion here: the actual transport
  // gate must reject the stale reply before this caller can apply its data.
  window.visible=structuredClone(result.data.tasks);window.applied.push({kind:'native',rows:structuredClone(result.data.tasks)});
  return {status:'applied'};
 };
 window.ready=true;
 </script>`)
 let server,browser
 const errors=[],backend={requests:[],count:null},deferred=new Map()
 backend.hold=kind=>new Promise(resolve=>{assert.ok(!deferred.has(kind));deferred.set(kind,resolve)})
 try{
  server=await createServer({root,configFile:root+'vite.config.ts',optimizeDeps:{entries:[path]},server:{host:'127.0.0.1',port:0}})
  await server.listen();browser=await chromium.launch({headless:true,...(process.env.ROADMAP_TEST_CHROMIUM?{executablePath:process.env.ROADMAP_TEST_CHROMIUM}:{})})
  const page=await browser.newPage();page.on('pageerror',error=>errors.push(error.message))
  await page.route('http://127.0.0.1:54321/**',async route=>{
   const request=route.request(),url=new URL(request.url())
   if(request.method()==='OPTIONS'){await route.fulfill({status:204,headers:cors,body:''});return}
   if(!url.pathname.startsWith('/rest/v1/')){await route.fulfill({status:200,headers:cors,body:'{}'});return}
   const authorization=request.headers().authorization??'',owner=[A,B].find(value=>authorization.startsWith('Bearer synthetic:'+value+':'))
   assert.ok(owner,'A loopback request must retain a synthetic owner token')
   const kind=url.pathname.endsWith('/roadmap_tasks')?'tasks':url.pathname.split('/').at(-1)
   const args=request.method()==='POST'?request.postDataJSON():null
   backend.requests.push({kind,owner,authorization,args,query:url.search})
   let data,headers=cors
   if(kind==='tasks'){
    assert.equal(url.searchParams.get('user_id'),'eq.'+owner)
    data=structuredClone(tasks[owner]);headers={...cors,'content-range':'0-'+(data.length-1)+'/'+(backend.count??data.length)}
   }else if(kind==='ga_roadmap_recovery_hold_projection')data=projection(owner)
   else if(kind==='ga_roadmap_edit_tasks')data={request_id:args.p_request_id,replayed:false,tasks:[{...tasks[owner][0],...args.p_tasks[0].patch}]}
   else throw Error('Unexpected runtime transport '+kind)
   const finish=()=>route.fulfill({status:200,headers,body:JSON.stringify(data)})
   const hold=deferred.get(kind)
   if(hold){deferred.delete(kind);hold({finish,owner,authorization});return}
   await finish()
  })
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/'+file)
  await page.waitForFunction(()=>window.ready===true);await work(page,backend);assert.deepEqual(errors,[])
 }finally{await browser?.close();await server?.close();await rm(path,{force:true})}
}

const loadReady=async page=>{
 const result=await page.evaluate(()=>window.load());assert.deepEqual(result,{status:'ready',owner:A})
}
const unchangedStorage=async page=>assert.equal(await page.evaluate(()=>window.storageProof()),await page.evaluate(()=>window.originalStorage))

test('a stale bootstrap session cannot bind A after an auth event already selected B',async()=>fixture(async(page,backend)=>{
 assert.equal(await page.evaluate(()=>window.runtime.recoveryHolds.context().owner),null)
 await page.evaluate(()=>{window.deferNextSession=true;window.flight=window.load()})
 await page.waitForFunction(()=>!!window.deferredSession)
 await page.evaluate(()=>{window.auth(window.B);window.deferredSession.resolve()})
 assert.match((await page.evaluate(()=>window.flight)).error,/Account or task view changed/)
 assert.equal(await page.evaluate(()=>window.runtime.recoveryHolds.context().owner),B)
 assert.equal(await page.evaluate(()=>window.runtime.recoveryHolds.snapshot().projection),null)
 assert.deepEqual(await page.evaluate(()=>window.visible),[]);assert.equal(await page.evaluate(()=>window.applied.length),0)
 assert.equal(backend.requests.length,0);await unchangedStorage(page)
}))

test('a late task load cannot apply across an A→B→A owner epoch',async()=>fixture(async(page,backend)=>{
 await loadReady(page);const started=backend.hold('tasks')
 await page.evaluate(()=>{window.flight=window.load()});const late=await started
 await page.evaluate(()=>{window.auth(window.B);window.auth(window.A)})
 await late.finish();assert.equal((await page.evaluate(()=>window.flight)).code,'RM_HOLD_ACCOUNT_CHANGED')
 assert.deepEqual(await page.evaluate(()=>window.visible),[])
 assert.equal(await page.evaluate(()=>window.applied.length),1)
 assert.equal(await page.evaluate(()=>window.runtime.recoveryHolds.snapshot().projection),null)
 await loadReady(page);await unchangedStorage(page)
}))

test('same-owner token refresh rejects deferred old-session reads and never transports an old explicit token',async()=>fixture(async(page,backend)=>{
 await loadReady(page);const before=backend.requests.length
 await page.evaluate(()=>{window.deferNextSession=true;window.deferredSession=null;window.flight=window.load()})
 await page.waitForFunction(()=>!!window.deferredSession)
 await page.evaluate(()=>{window.auth(window.A,2);window.deferredSession.resolve()})
 assert.match((await page.evaluate(()=>window.flight)).error,/Account or task view changed/)
 assert.equal(backend.requests.length,before)
 assert.equal(await page.evaluate(()=>window.runtime.recoveryHolds.snapshot().projection),null)
 await loadReady(page)
 const projected=backend.requests.length
 await page.evaluate(()=>{window.deferNextSession=true;window.deferredSession=null;window.flight=window.runtime.recoveryHolds.refresh()})
 await page.waitForFunction(()=>!!window.deferredSession)
 await page.evaluate(()=>{window.auth(window.A,3);window.deferredSession.resolve()})
 assert.equal((await page.evaluate(()=>window.flight)).status,'unavailable')
 assert.equal(backend.requests.length,projected,'Old explicit projection token crossed the gateway')
 await loadReady(page)
 assert.ok(backend.requests.at(-1).authorization.endsWith(':3'));await unchangedStorage(page)
}))

test('explicit refresh invalidates old readiness when getSession rejects and retains saved queues',async()=>fixture(async(page,backend)=>{
 await loadReady(page);const before=backend.requests.length
 await page.evaluate(()=>window.rejectNextSession=true)
 assert.match((await page.evaluate(()=>window.refresh())).error,/Synthetic session read rejected/)
 assert.equal(await page.evaluate(()=>window.runtime.recoveryHolds.snapshot().status),'unavailable')
 assert.equal(await page.evaluate(()=>window.runtime.recoveryHolds.snapshot().projection),null)
 assert.match(await page.evaluate(()=>{try{window.gateway.guardHoldIntent({taskIds:[window.visible[0].id]});return 'accepted'}catch(error){return error.code}}),/RM_HOLD_REFRESH_REQUIRED/)
 assert.equal(backend.requests.length,before);await unchangedStorage(page)
}))

test('a truncated current task inventory cannot replace the visible view or renew readiness',async()=>fixture(async(page,backend)=>{
 await loadReady(page);const before=await page.evaluate(()=>window.visible),applied=await page.evaluate(()=>window.applied.length)
 backend.count=2
 assert.match((await page.evaluate(()=>window.refresh())).error,/complete current task inventory is unavailable/)
 assert.deepEqual(await page.evaluate(()=>window.visible),before)
 assert.equal(await page.evaluate(()=>window.applied.length),applied)
 assert.equal(await page.evaluate(()=>window.runtime.recoveryHolds.snapshot().projection),null)
 assert.equal(await page.evaluate(()=>window.runtime.recoveryHolds.snapshot().status),'unavailable')
 assert.equal(backend.requests.at(-1).kind,'tasks');await unchangedStorage(page)
}))

test('an old owner native response is rejected by the real transport gate before the caller can apply it',async()=>fixture(async(page,backend)=>{
 await loadReady(page);const started=backend.hold('ga_roadmap_edit_tasks')
 await page.evaluate(()=>{window.flight=window.native()});const late=await started
 assert.equal(late.owner,A)
 await page.evaluate(()=>window.auth(window.B))
 assert.deepEqual(await page.evaluate(()=>window.load()),{status:'ready',owner:B})
 const before=await page.evaluate(()=>window.visible),applied=await page.evaluate(()=>window.applied.length)
 await late.finish()
 // PostgREST's SDK translates a thrown client fetch error into its error result
 // and intentionally leaves SQLSTATE blank; the late payload must be absent.
 assert.equal((await page.evaluate(()=>window.flight)).error,'Error: Recovery review is required. The original request stays saved.')
 assert.deepEqual(await page.evaluate(()=>window.visible),before)
 assert.equal(await page.evaluate(()=>window.applied.length),applied)
 assert.equal(await page.evaluate(()=>window.runtime.recoveryHolds.snapshot().projection.owner_id),B)
 assert.equal(backend.requests.filter(request=>request.kind==='ga_roadmap_edit_tasks').length,1)
 await unchangedStorage(page)
}))
