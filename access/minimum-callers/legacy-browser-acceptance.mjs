// Real unchanged legacy callback + public SDK, alongside the unchanged checked
// client, sharing one browser origin and actual saved work. HTTP is signed and
// terminates at disposable PostgREST/PostgreSQL; no success response is mocked.
import assert from 'node:assert/strict';
import {rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {preview,build} from 'vite';
import {chromium} from 'playwright';
import {prepareLegacyClient} from './prepare-legacy-client.mjs';

const repo=fileURLToPath(new URL('../../',import.meta.url));
const receive='ga_roadmap_receive_task_event',ack='ga_roadmap_ack_task_event';
const rpcNames=new Set([receive,ack,'ga_roadmap_stream_next','ga_roadmap_minimum_snapshot',
 'akatsuki_consume','akatsuki_defer','akatsuki_ack','akatsuki_replies','akatsuki_publish']);
const tables=new Set(['roadmap_tasks','akatsuki_vocab','akatsuki_links','akatsuki_task_tags',
 'akatsuki_places','akatsuki_where_now','akatsuki_visits_recent','akatsuki_docs']);
const saved=page=>page.evaluate(()=>window.legacyFixture.saved());
async function minimumReady(page){
 await page.waitForFunction(()=>window.minimumFixture?.ready&&window.minimumFixture.account().canWrite,{},{timeout:20000});
}
async function minimumRefresh(page){
 await page.getByRole('button',{name:'Refresh task view',exact:true}).click();await minimumReady(page);
 await page.getByRole('status').filter({hasText:'Current task view loaded.'}).waitFor();
}
async function minimumStep(page,message){
 await page.getByRole('button',{name:'Synchronize / confirm saved event',exact:true}).click();
 await page.getByRole('status').filter({hasText:message}).waitFor({timeout:20000});
}
const queue=page=>page.evaluate(()=>window.minimumFixture.queue());

export async function legacyBrowserAcceptance(context){
 const {t,origin,owner,signed,sql,id,address,send,permit,lit,json,publicState,protectedState}=context;
 assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
 assert.equal(typeof context.installLegacyDispatchHold,'function','The reviewed legacy dispatch hold is required for the after-case');
 const originalProtected=protectedState(),source=id(50),title='Legacy caller equal title';
 // The only admitted source here is a fresh synthetic identity. Equal titles
 // in an ordinary task and a newly received mirror remain distinct records.
 send(120,address(50),{title,done:false});
 sql('insert into ga_private.rm_min_sources(id,owner_id,address,root_id,first_seq,creation_review,enabled) values('+
  [lit(source),lit(owner),json(address(50)),lit(id(1)),120,"'Synthetic legacy caller creation review'",'true'].join(',')+');');
 permit(120,source);
 sql('insert into public.roadmap_tasks(id,user_id,parent_id,title,tags) values('+
  [lit(id(150)),lit(owner),lit(id(1)),lit(title),"'{}'"].join(',')+');');
 send(121,address(100),{title:'Old linked update must remain held',done:false});
 const existing=JSON.parse(sql('select to_jsonb(t)::text from public.roadmap_tasks t join ga_private.rm_min_pairs p on p.task_id=t.id where p.source_id='+lit(id(41))+';'));
 assert.equal(existing.done,true);assert.deepEqual(existing.tags,['wf','dx']);
 // A no-change done:true callback clears an old local pending entry before
 // its subsequent ACK fails. This fixture entry is newly invented for that
 // comparison; no existing user queue is rewritten or adopted.
 send(122,address(1),{title:existing.title,done:existing.done});
 const retainedEvents=()=>sql('select jsonb_agg(to_jsonb(e) order by seq)::text from public.akatsuki_requests e where seq in (103,119,121,122);');
 const originalEvents=retainedEvents();
 const event120=()=>sql('select to_jsonb(e)::text from public.akatsuki_requests e where seq=120;');
 const original120=event120();
 const originalCursor=sql('select to_jsonb(c)::text from public.akatsuki_cursors c where user_id='+lit(owner)+" and app='rm';");
 const beforeLegacy=publicState();
 const {workspace,root}=await prepareLegacyClient();
 let server,browser,browserContext,legacy,reviewed,holder;
 const errors=[],blocked=[],attempts=[],responses=[],responseJobs=new Set();
 let overlap=false,legacyWaiting=false,releaseLegacy,legacyStarted;
 const barrier=new Promise(resolve=>{releaseLegacy=resolve});
 const reachedLegacy=new Promise(resolve=>{legacyStarted=resolve});
 const checkedWrites=()=>attempts.filter(r=>r.name===receive||r.name===ack);
 const isDenied=r=>r.status===403&&r.body?.code==='42501'&&r.body?.message==='RM_MIN_CHECKED_WRITER_REQUIRED';
 async function until(predicate,label){
  for(let n=0;n<200;n++){if(predicate())return;await delay(100)}
  throw Error(label+'; completed requests: '+JSON.stringify(responses));
 }
 function observe(page){
  page.setDefaultTimeout(20000);
  page.on('pageerror',error=>errors.push(String(error.stack??error)));
  page.on('response',response=>{
   if(new URL(response.url()).origin!==origin)return;
   const request=response.request();if(request.method()==='OPTIONS')return;
   const job=(async()=>{
    const url=new URL(response.url());
    responses.push({name:url.pathname.split('/').at(-1),path:url.pathname,query:url.search,
     method:request.method(),args:request.postData()?request.postDataJSON():null,
     status:response.status(),body:await response.json()});
   })().catch(error=>errors.push(String(error.stack??error)));
   responseJobs.add(job);void job.finally(()=>responseJobs.delete(job));
  });
 }
 const diagnostic=async()=>({errors,blocked,attempts,responses,
  legacy:legacy?await legacy.evaluate(()=>({fixture:window.legacyFixture?.state(),text:document.body.innerText})).catch(()=>null):null,
  reviewed:reviewed?await reviewed.evaluate(()=>({account:window.minimumFixture?.account(),queue:window.minimumFixture?.queue(),text:document.body.innerText})).catch(()=>null):null});
 try{
  execFileSync(process.execPath,[resolve(repo,'node_modules/typescript/bin/tsc'),'--noEmit','--project',join(root,'tsconfig.json')],{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:60000});
  execFileSync(process.execPath,[resolve(repo,'node_modules/typescript/bin/tsc'),'--noEmit','--project',join(root,'reviewed/tsconfig.json')],{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:60000});
  await build({root,configFile:join(root,'vite.config.ts'),logLevel:'error'});
  // Exercise the built artifact. A development client can reload a document
  // independently after connection loss, racing deliberate account reloads.
  server=await preview({root,configFile:join(root,'vite.config.ts'),logLevel:'error',preview:{host:'127.0.0.1',port:0}});
  const uiOrigin='http://127.0.0.1:'+server.httpServer.address().port;
  for(const [path,title] of [['/','Legacy caller fixture'],['/reviewed.html','Reviewed delivery fixture'],['/lock.html','Fixture stream leader lock']]){
   const response=await fetch(uiOrigin+path,{redirect:'error',signal:AbortSignal.timeout(5000)});
   assert.equal(response.status,200,'Built browser entrypoint unavailable: '+path);
   const html=await response.text();assert.ok(html.includes('<title>'+title+'</title>'),'Wrong built browser entrypoint: '+path);
   assert.ok(!html.includes('/@vite/client'),'Development client was injected into built browser entrypoint: '+path);
  }
  browser=await chromium.launch({headless:true,...(process.env.ROADMAP_TEST_CHROMIUM?{executablePath:process.env.ROADMAP_TEST_CHROMIUM}:{})});
  browserContext=await browser.newContext({viewport:{width:1280,height:900},timezoneId:'UTC'});
  await browserContext.addInitScript(config=>{
   for(const key of ['rm-a5c-legacy-caller-session','rm-a5c-minimum-session'])
    if(!sessionStorage.getItem(key))sessionStorage.setItem(key,JSON.stringify(config));
  },{origin,owner,token:signed(owner)});
  await browserContext.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url()),method=request.method();
   if(url.origin===uiOrigin)return route.continue();
   if(url.origin!==origin){blocked.push({url:request.url(),method});return route.abort('blockedbyclient')}
   if(method==='OPTIONS')return route.continue();
   const name=url.pathname.split('/').at(-1),args=request.postData()?request.postDataJSON():null;
   const allowed=(url.pathname==='/rpc/'+name&&method==='POST'&&rpcNames.has(name))||
    (url.pathname==='/'+name&&tables.has(name)&&(method==='GET'||(name==='roadmap_tasks'&&['POST','PATCH'].includes(method))));
   if(!allowed){blocked.push({url:request.url(),method});return route.abort('blockedbyclient')}
   attempts.push({name,path:url.pathname,method,args});
   // Hold a genuine old INSERT at the browser boundary until the checked
   // receive has also started. Neither response nor SQL result is invented.
   if(overlap&&name==='roadmap_tasks'&&method==='POST'&&args?.title===title){
    legacyWaiting=true;legacyStarted();await barrier;
   }
   if(overlap&&name===receive&&args?.p_seq===120){assert.equal(legacyWaiting,true);releaseLegacy()}
   return route.continue();
  });
  holder=await browserContext.newPage();await holder.goto(uiOrigin+'/lock.html');
  const originalPending={[id(11)]:{key:'legacy-done-original',seq:119,sid:null,at:1796400000000}};
  const preservedPending=JSON.stringify(originalPending);
  const pending=JSON.stringify({...originalPending,[existing.id]:{key:'synthetic-no-change-comparison',seq:122,sid:null,at:1796400000001}});
  await holder.evaluate(async({pending})=>{
   localStorage.setItem('rm-ak-pending-done',pending);localStorage.setItem('rm-ak-reply-seq','118');
   await new Promise(resolve=>{void navigator.locks.request('rm-ak-leader',()=>{resolve();return new Promise(()=>{})})});
  },{pending});
  legacy=await browserContext.newPage();observe(legacy);await legacy.goto(uiOrigin);
  await legacy.waitForFunction(()=>window.legacyFixture?.ready===true);
  await until(()=>responses.some(r=>r.name==='roadmap_tasks'&&r.method==='PATCH'&&r.query.includes(id(11))&&r.args?.done===true&&isDenied(r)),
   'Actual saved done-reply callback did not reach the protected target');
  const initialSaved=await saved(legacy);
  assert.deepEqual(initialSaved,{'rm-ak-pending-done':pending,'rm-ak-reply-seq':'118',akatsuki_outbox_rm:null});
  assert.equal(checkedWrites().length,0);
  await legacy.evaluate(()=>window.legacyFixture.startStream());
  await until(()=>responses.some(r=>r.name==='akatsuki_ack'&&r.args?.p_seq===122&&isDenied(r)),
   'The actual no-change old handler did not reach the refused legacy ACK');
  await legacy.evaluate(()=>window.legacyFixture.stopStream());
  for(const seq of [120,121])assert.ok(responses.some(r=>r.name==='akatsuki_defer'&&r.args?.p_seq===seq&&isDenied(r)),
   'The actual thrown handler did not retain pending event '+seq);
  assert.ok(responses.some(r=>r.name==='roadmap_tasks'&&r.method==='POST'&&r.args?.title===title&&isDenied(r)),'Old mirror INSERT did not reach the fence');
  assert.ok(responses.some(r=>r.name==='roadmap_tasks'&&r.method==='PATCH'&&r.args?.title==='Old linked update must remain held'&&isDenied(r)),'Old linked UPDATE did not reach the fence');
  assert.equal(publicState(),beforeLegacy,'Old callbacks changed public rows before checked receive');
  assert.equal(event120(),original120);assert.equal(retainedEvents(),originalEvents);
  assert.equal(sql('select to_jsonb(c)::text from public.akatsuki_cursors c where user_id='+lit(owner)+" and app='rm';"),originalCursor);
  const baselineSaved={...initialSaved,'rm-ak-pending-done':preservedPending};
  assert.deepEqual(await saved(legacy),baselineSaved,'The no-change comparison did not reproduce the exact local pending-entry loss');

  reviewed=await browserContext.newPage();observe(reviewed);await reviewed.goto(uiOrigin+'/reviewed.html');await minimumReady(reviewed);
  assert.equal(checkedWrites().length,0,'Opening the checked client sent work');
  assert.deepEqual(await reviewed.evaluate(()=>Object.fromEntries(['rm-ak-pending-done','rm-ak-reply-seq','akatsuki_outbox_rm'].map(k=>[k,localStorage.getItem(k)]))),baselineSaved,
   'The two actual callers do not share saved browser work');
  const taskCount=Number(sql('select count(*) from public.roadmap_tasks where user_id='+lit(owner)+';'));
  overlap=true;const oldAckCount=responses.filter(r=>r.name==='akatsuki_ack'&&r.args?.p_seq===122).length;
  await legacy.evaluate(()=>window.legacyFixture.startStream());
  await Promise.race([reachedLegacy,delay(20000).then(()=>{throw Error('Old INSERT did not reach the concurrent-request boundary')})]);
  await minimumStep(reviewed,'Receive saved.');
  await until(()=>responses.filter(r=>r.name==='akatsuki_ack'&&r.args?.p_seq===122).length>oldAckCount,'Concurrent old consume did not finish');
  await legacy.evaluate(()=>window.legacyFixture.stopStream());overlap=false;
  const task=sql('select task_id from ga_private.rm_min_pairs where source_id='+lit(source)+';');
  assert.match(task,/^[0-9a-f-]{36}$/);assert.notEqual(task,id(150));
  assert.equal(Number(sql('select count(*) from public.roadmap_tasks where user_id='+lit(owner)+';')),taskCount+1);
  assert.equal(sql('select ack_result is null from ga_private.rm_min_receipts where seq=120;'),'t');
  assert.equal(checkedWrites().filter(r=>r.name===ack).length,0,'Checked receive acknowledged before visible readback');
  assert.equal(Object.keys(await queue(reviewed)).length,1);
  await minimumRefresh(reviewed);
  assert.equal(await reviewed.locator('[data-task="'+task+'"]').count(),1);
  assert.equal(await reviewed.locator('[data-task="'+id(150)+'"]').count(),1,'Equal-title ordinary task was replaced');
  await minimumStep(reviewed,'Delivery confirmed.');await minimumRefresh(reviewed);
  assert.deepEqual(await queue(reviewed),{});
  assert.equal(sql('select count(*) from ga_private.rm_min_receipts where seq=120 and ack_result is not null;'),'1');
  assert.equal(sql('select count(*) from public.akatsuki_links where user_id='+lit(owner)+' and a_app=\'wf\' and b_app=\'rm\' and a_addr='+json(address(50))+' and b_addr='+json({id:task})+';'),'1');
  assert.equal(retainedEvents(),originalEvents,'Checked delivery adopted or changed an unreviewed old event');
  assert.deepEqual(await saved(legacy),baselineSaved,'Checked delivery changed old pending/cursor work');

  // An invoker read-dispatch predicate closes the demonstrated local gap.
  // Quiesce the old document first: a changed server function cannot recall
  // rows already fetched by an old client or stop its in-flight callback.
  await legacy.waitForLoadState('networkidle');await Promise.all([...responseJobs]);
  await legacy.close();legacy=null;
  const beforeHold=publicState();
  const dispatchHold=await context.installLegacyDispatchHold();
  assert.equal(publicState(),beforeHold,'Installing legacy read-dispatch hold changed public rows');
  // Reset only the explicitly synthetic comparison slot to its original bytes
  // so the unchanged old code can be tested against the held server route.
  await holder.evaluate(value=>localStorage.setItem('rm-ak-pending-done',value),pending);
  const heldReadStart=responses.length;
  legacy=await browserContext.newPage();observe(legacy);await legacy.goto(uiOrigin);
  await legacy.waitForFunction(()=>window.legacyFixture?.ready===true);
  await until(()=>responses.slice(heldReadStart).filter(r=>r.name==='akatsuki_replies'&&r.status===200).length>=2,
   'Held old reply reader did not return its actual signed result');
  await legacy.evaluate(()=>window.legacyFixture.startStream());
  await until(()=>responses.slice(heldReadStart).some(r=>r.name==='akatsuki_consume'&&r.status===200),
   'Held old stream reader did not return its actual signed result');
  await legacy.waitForLoadState('networkidle');await legacy.evaluate(()=>window.legacyFixture.stopStream());
  const heldResponses=responses.slice(heldReadStart);
  for(const response of heldResponses.filter(r=>r.name==='akatsuki_consume')){
   assert.ok(Array.isArray(response.body));
   assert.ok(response.body.every(row=>!(row.from_app==='wf'&&row.to_app==='rm'&&row.kind==='task.upsert')));
  }
  for(const response of heldResponses.filter(r=>r.name==='akatsuki_replies')){
   assert.ok(Array.isArray(response.body));
   assert.ok(response.body.every(row=>!(row.from_app==='rm'&&row.to_app==='wf'&&['task.done','task.skipped'].includes(row.kind))));
  }
  assert.ok(!heldResponses.some(r=>r.name==='roadmap_tasks'&&r.method!=='GET'),'Held old dispatch still reached a task mutation');
  assert.ok(!heldResponses.some(r=>['akatsuki_ack','akatsuki_defer'].includes(r.name)),'Held old dispatch still attempted a protected ACK/defer');
  assert.deepEqual(await saved(legacy),initialSaved,'Dispatch hold failed to keep both original and synthetic comparison entries');
  assert.equal(publicState(),beforeHold);assert.equal(retainedEvents(),originalEvents);

  // A fresh reviewed identity still arrives through the checked client while
  // the old consumer is held. Its ordinary equal-title record is retained.
  send(123,address(51),{title,done:false});
  sql('insert into ga_private.rm_min_sources(id,owner_id,address,root_id,first_seq,creation_review,enabled) values('+
   [lit(id(51)),lit(owner),json(address(51)),lit(id(1)),123,"'Synthetic held-dispatch source review'",'true'].join(',')+');');
  permit(123,id(51));
  await minimumRefresh(reviewed);await minimumStep(reviewed,'Receive saved.');await minimumRefresh(reviewed);
  const heldTask=sql('select task_id from ga_private.rm_min_pairs where source_id='+lit(id(51))+';');
  assert.notEqual(heldTask,task);assert.notEqual(heldTask,id(150));
  for(const taskId of [heldTask,task,id(150)])assert.equal(await reviewed.locator('[data-task="'+taskId+'"]').count(),1);
  await minimumStep(reviewed,'Delivery confirmed.');await minimumRefresh(reviewed);
  assert.equal(sql('select count(*) from ga_private.rm_min_receipts where seq=123 and ack_result is not null;'),'1');
  assert.equal(Number(sql('select count(*) from public.roadmap_tasks where user_id='+lit(owner)+';')),taskCount+2);
  assert.deepEqual(await saved(legacy),initialSaved,'Checked delivery after hold changed old saved work');

  // Exercise the real old offline queue, then its actual automatic online
  // flush. A refusal must keep the original bytes; the checked client remains
  // explicit-action only even though the old caller attempts network work.
  const beforeOffline=publicState(),checkedBeforeOffline=checkedWrites().length;
  await browserContext.setOffline(true);
  await reviewed.waitForFunction(()=>window.minimumFixture.account().status==='offline');
  const queued=await legacy.evaluate(a=>window.legacyFixture.queueDone(a),address(100));
  assert.equal(queued.status,'queued');
  const offlineSaved=await saved(legacy);assert.equal(offlineSaved['rm-ak-pending-done'],pending);assert.equal(offlineSaved['rm-ak-reply-seq'],'118');
  const originalOutbox=JSON.parse(offlineSaved.akatsuki_outbox_rm);assert.equal(originalOutbox.length,1);
  assert.equal(originalOutbox[0].kind,'task.done');assert.deepEqual(originalOutbox[0].src_addr,address(100));
  const publishBefore=responses.filter(r=>r.name==='akatsuki_publish').length;
  await browserContext.setOffline(false);
  await reviewed.waitForFunction(()=>window.minimumFixture.account().status==='stale');
  await until(()=>responses.slice().filter(r=>r.name==='akatsuki_publish').length>publishBefore&&responses.some(r=>r.name==='akatsuki_publish'&&isDenied(r)),
   'Actual legacy online flush did not reach the minimum fence');
  await delay(100);await Promise.all([...responseJobs]);
  assert.deepEqual(await saved(legacy),offlineSaved,'Refused automatic flush changed original legacy outbox');
  assert.equal(publicState(),beforeOffline,'Old reconnect changed public data');
  assert.equal(checkedWrites().length,checkedBeforeOffline,'Checked reconnect sent work without an action');
  await reviewed.reload();await minimumReady(reviewed);
  assert.equal(checkedWrites().length,checkedBeforeOffline,'Checked reload automatically sent work');
  assert.deepEqual(await saved(legacy),offlineSaved);
  await legacy.evaluate(()=>window.legacyFixture.pollReplies());
  assert.deepEqual(await saved(legacy),offlineSaved,'A later refused completion reply cleared saved work');
  assert.equal(retainedEvents(),originalEvents);assert.equal(protectedState(),originalProtected);
  assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);
  for(const response of responses)assert.ok(response.status<400||isDenied(response),'Unexpected actual HTTP failure: '+JSON.stringify(response));
  const report={unchangedRmHub:true,unchangedPublicSdk:true,actualRootStore:true,
   signedPostgrest:true,builtBrowserAssets:true,sharedBrowserOrigin:true,oldInsertUpdateAckDeferRefused:true,oldReplyPendingAndCursorRetained:true,
   realOfflineOutboxRefusedAndRetained:true,simultaneousCheckedReceiveSameIdentity:true,visibleReadbackBeforeAck:true,
   noChangeCallbackPendingLossReproduced:true,syntheticComparisonOnly:true,dispatchHoldPreservedPendingAndCursor:true,
   oldDocumentQuiescedBeforeHold:true,checkedFreshSourceAfterHold:true,dispatchHold,
   freshAdmittedSources:2,duplicateTasks:0,fullApplicationQualified:false,productionQualified:false};
  t.diagnostic(JSON.stringify({legacyCaller:report}));return report;
 }catch(error){
  throw Error(String(error.stack??error)+'\nLegacy caller browser state: '+JSON.stringify(await diagnostic()),{cause:error});
 }finally{
  releaseLegacy();await browser?.close();await Promise.allSettled([...responseJobs]);await server?.close();await rm(workspace,{recursive:true,force:true});
 }
}
