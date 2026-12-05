// Actual copied App/main/store with signed synthetic owners and deliberately
// delayed PostgREST responses. The old and new account never share a client.
import assert from 'node:assert/strict';
import {rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {build,preview} from 'vite';
import {chromium} from 'playwright';
import {prepareNativeDocument} from './prepare-client.mjs';
const repo=fileURLToPath(new URL('../../',import.meta.url));
const defer=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}};
const within=(promise,label)=>Promise.race([promise,delay(20000).then(()=>{throw Error(label)})]);
const key='rm-a5c-native-document-session';
export async function nativeDocumentAcceptance(context){
 const {sql,t,owner,other,id,lit,origin,signed,publicState,protectedState}=context;
 assert.match(context.names,/^rm-min-[0-9a-f]{12}$/);assert.equal(context.db,context.names+'-db');
 assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
 const baseline=publicState(),protectedBefore=protectedState();
 const a={owner,token:signed(owner)},b={owner:other,token:signed(other)};
 const titleA='Synthetic document A only',titleB='Synthetic document B only';
 const titleCommitted='Synthetic document A committed';
 const preservedStorage={
  'rm-ak-pending-done':'{"synthetic":"old pending completion; exact bytes"}',
  'rm-ak-reply-seq':'119',
  'akatsuki_outbox_rm':'[{"synthetic":"old offline outbox; exact bytes"}]',
  ['rm-a5b-reviewed-stream:rm-mirror-v1:'+owner+':synthetic']:'{"synthetic":"reviewed queue; retain"}',
 };
 // These are ordinary synthetic native rows, not legacy source admissions.
 assert.equal(sql('select count(*) from public.roadmap_tasks where id in ('+[470,471,472,473].map(n=>lit(id(n))).join(',')+');'),'0');
 sql("insert into public.roadmap_tasks(id,user_id,title,kind,tags) values"+
  [[470,owner,'Synthetic document A folder'],[472,other,'Synthetic document B folder']].map(([n,who,title])=>'('+[lit(id(n)),lit(who),lit(title),"'group'","array['dx']"].join(',')+')').join(',')+";"+
  "insert into public.roadmap_tasks(id,user_id,parent_id,title,kind,tags,done) values"+
  [[471,owner,470,titleA],[473,other,472,titleB]].map(([n,who,parent,title])=>'('+[lit(id(n)),lit(who),lit(id(parent)),lit(title),"'task'","array['dx']",'false'].join(',')+')').join(',')+";");
 const row=n=>JSON.parse(sql('select to_jsonb(t) from public.roadmap_tasks t where id='+lit(id(n))+';'));
 const bBefore=row(473);
 const {workspace,root}=await prepareNativeDocument();
 let server,browser;
 const failures=[],observations=[];
 const cases={};
 try{
  execFileSync(process.execPath,[resolve(repo,'node_modules/typescript/bin/tsc'),'--noEmit','--project',join(root,'tsconfig.json')],{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:60000});
  await build({root,configFile:join(root,'vite.config.ts'),logLevel:'error'});
  server=await preview({root,configFile:join(root,'vite.config.ts'),logLevel:'error',preview:{host:'127.0.0.1',port:0}});
  const ui='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({headless:true,...(process.env.ROADMAP_TEST_CHROMIUM?{executablePath:process.env.ROADMAP_TEST_CHROMIUM}:{})});
  const contexts=[];
  async function fixture(label,session){
   const bc=await browser.newContext({timezoneId:'UTC'});contexts.push(bc);
   await bc.addInitScript(({key,config,storage})=>{
    if(!sessionStorage.getItem(key))sessionStorage.setItem(key,JSON.stringify(config));
    for(const [k,v] of Object.entries(storage))if(localStorage.getItem(k)===null)localStorage.setItem(k,v);
   },{key,config:{origin,...session},storage:preservedStorage});
   let armed=null;
   const requests=[];
   await bc.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url()),method=request.method();
    if(url.origin===ui)return route.continue();
    if(url.origin!==origin){failures.push(label+': external request '+url.origin);return route.abort();}
    if(method==='OPTIONS')return route.continue();
    const bearer=request.headers().authorization;
    const actor=bearer==='Bearer '+a.token?'A':bearer==='Bearer '+b.token?'B':'unknown';
    requests.push({actor,method,path:url.pathname});observations.push({label,actor,method,path:url.pathname});
    if(actor==='unknown'){failures.push(label+': unknown credential');return route.abort();}
    if(armed&&armed.method===method&&armed.path===url.pathname){
     const held=armed;armed=null;
     try{
      const response=await route.fetch();
      held.reached.resolve({status:response.status(),actor});
      await held.release.promise;
      // Retiring the document aborts the browser's request. Its server
      // transaction may already have committed. Dropping the response is
      // expected and must never transfer state or credentials.
      try{await route.fulfill({response})}catch{/* retired response */}
     }catch(error){failures.push(label+': held request: '+String(error));held.reached.resolve({status:0,actor})}
     finally{held.finished.resolve()}
     return;
    }
    return route.continue();
   });
   const page=await bc.newPage();
   page.on('pageerror',e=>failures.push(label+': '+String(e.message)));
   return {bc,page,requests,
    arm(method,path){assert.equal(armed,null);const hold={method,path,reached:defer(),release:defer(),finished:defer()};armed=hold;return hold;},
    state:()=>page.evaluate(()=>window.documentFixture.state()),
    navigate:()=>page.goto(ui+'/?plan=dx'),
    ready:()=>page.waitForFunction(()=>window.documentFixture?.state().account.status==='ready',{},{timeout:20000}),
    storage:()=>page.evaluate(keys=>Object.fromEntries(keys.map(k=>[k,localStorage.getItem(k)])),Object.keys(preservedStorage)),
    async newDocument(session){
     await page.evaluate(({key,config})=>sessionStorage.setItem(key,JSON.stringify(config)),{key,config:{origin,...session}});
     await page.reload();await this.ready();
    },
    async hold(){
     await page.getByRole('heading',{name:'Reload required'}).waitFor({timeout:15000});
     const s=await this.state();assert.equal(s.account.owner,null);
     for(const k of ['tree','log','resources','sessions','comparisons','items'])assert.deepEqual(s[k],[],k+' repopulated after retirement');
     assert.equal(s.settings,null);assert.equal(s.initialized,false);assert.equal(s.error,null);assert.equal(s.loops.active,false);
     assert.deepEqual(await this.storage(),preservedStorage);
    },
   };
  }
  // The actual App's initial seven collections must commit together. Hold
  // the task response after the server has read A, then switch the document
  // identity. A late read and an old auth bootstrap ticket must both lose.
  const first=await fixture('initial-read',a);
  const reading=first.arm('GET','/roadmap_tasks');
  try{
   await first.navigate();
   assert.deepEqual(await within(reading.reached.promise,'Initial read never reached server'),{status:200,actor:'A'});
   await first.page.waitForFunction(()=>!!window.documentFixture);
   assert.equal((await first.state()).account.status,'loading');
   assert.deepEqual((await first.state()).tree,[]);
   assert.equal(await first.page.evaluate(({a,b})=>{
    const f=window.documentFixture;f.beginAuthRead();f.observe(b);return f.finishAuthRead(a)
   },{a,b}),false);
   await first.hold();
  }finally{reading.release.resolve()}
  await within(reading.finished.promise,'Initial response was not released');
  await first.hold();
  assert.equal((await first.state()).loops.starts,0);
  assert.ok(first.requests.every(r=>r.actor==='A'));
  await first.newDocument(b);
  await first.page.getByText(titleB,{exact:true}).waitFor({timeout:15000});
  assert.equal(await first.page.getByText(titleA,{exact:true}).count(),0);
  assert.equal((await first.state()).loops.starts,1);
  assert.deepEqual(await first.storage(),preservedStorage);
  cases.delayedInitialReadRetired=true;cases.freshDocumentOwnerIsolation=true;
  await first.bc.close();

  const second=await fixture('committed-edit',a);
  await second.navigate();await second.ready();
  await second.page.getByText(titleA,{exact:true}).waitFor({timeout:15000});
  assert.equal(await second.page.getByText(titleB,{exact:true}).count(),0);
  assert.ok((await second.state()).tree.some(r=>r.id===id(471)));
  assert.ok(!(await second.state()).tree.some(r=>r.id===id(473)));
  // Same exact token notification is not a logout. It must invalidate an
  // earlier asynchronous auth read without reinitializing the store.
  assert.equal(await second.page.evaluate(a=>{
   const f=window.documentFixture;f.beginAuthRead();f.observe(a);return f.finishAuthRead(null)
  },a),false);
  assert.equal((await second.state()).account.status,'ready');
  await second.page.evaluate(()=>window.documentFixture.init());
  assert.equal((await second.state()).loops.starts,1);
  const previousFocus=(await second.state()).loops.focuses;
  await second.page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await second.page.waitForFunction(previous=>window.documentFixture.state().loops.focuses>previous,previousFocus);
  // A real Plan action uses the #70 checked transaction and displays the
  // actual saved state (not an optimistic checkbox).
  const button=second.page.locator('[data-task="'+id(471)+'"] button.jck');
  await button.click();
  await second.page.waitForFunction(taskId=>window.documentFixture.state().tree.find(r=>r.id===taskId)?.done===true,id(471));
  assert.equal(await button.getAttribute('aria-pressed'),'true');assert.equal(row(471).done,true);
  cases.actualPlanMutation=true;
  const editing=second.arm('POST','/rpc/ga_roadmap_native_patch');
  try{
   await second.page.evaluate(({id,title})=>{void window.documentFixture.edit(id,{title})},{id:id(471),title:titleCommitted});
   assert.deepEqual(await within(editing.reached.promise,'Edit never reached server'),{status:200,actor:'A'});
   assert.equal(row(471).title,titleCommitted,'Original-owner transaction did not commit');
   assert.equal(await second.page.getByText(titleA,{exact:true}).count(),1,'Unconfirmed response changed the displayed task');
   await second.page.evaluate(b=>window.documentFixture.observe(b),b);
   await second.hold();
  }finally{editing.release.resolve()}
  await within(editing.finished.promise,'Edit response was not released');
  await second.page.waitForFunction(()=>window.documentFixture.state().pending===0,{},{timeout:15000});
  await second.hold();assert.equal(row(471).title,titleCommitted);assert.deepEqual(row(473),bBefore);
  const stopped=(await second.state()).loops;
  assert.equal(stopped.starts,1);assert.equal(stopped.stops,1);
  const count=second.requests.length;
  const refused=await second.page.evaluate(async({id,a})=>{
   const f=window.documentFixture;f.observe(a);
   window.dispatchEvent(new Event('focus'));document.dispatchEvent(new Event('visibilitychange'));
   return {edit:await f.edit(id,{title:'Retired write'}),read:await f.read(),init:await f.init()}
  },{id:id(471),a});
  assert.equal(refused.edit,false);assert.equal(refused.read,false);await second.hold();
  assert.equal(second.requests.length,count,'Retired document sent another request');
  assert.deepEqual((await second.state()).loops,stopped);
  assert.ok(second.requests.every(r=>r.actor==='A'));
  cases.committedOldOwnerResponseRetired=true;cases.noRetiredTransport=true;cases.nativeLoopsStopped=true;
  // Explicit reload is the sole transition to the second account. Neither
  // the old result nor any legacy saved queue is imported or replayed.
  await second.newDocument(b);
  await second.page.getByText(titleB,{exact:true}).waitFor({timeout:15000});
  assert.equal(await second.page.getByText(titleCommitted,{exact:true}).count(),0);
  assert.equal((await second.state()).loops.starts,1);
  assert.ok(second.requests.slice(count).every(r=>r.actor==='B'));
  assert.deepEqual(await second.storage(),preservedStorage);
  assert.deepEqual(row(473),bBefore);
  // Reconnect does not auto-replay, rehydrate or restart an old document.
  const beforeOffline=second.requests.length;
  await second.page.evaluate(()=>window.dispatchEvent(new Event('offline')));
  await second.hold();
  await second.page.evaluate(()=>{window.dispatchEvent(new Event('online'));window.dispatchEvent(new Event('focus'))});
  await second.hold();assert.equal(second.requests.length,beforeOffline);
  cases.offlineReconnectRequiresReload=true;
  await second.bc.close();
  assert.deepEqual(failures,[]);
 }catch(error){
  throw Error(String(error.stack??error)+'\nNative document diagnostics: '+JSON.stringify({cases,failures,observations:observations.slice(-60)}),{cause:error})
 }finally{await browser?.close();await server?.close();await rm(workspace,{recursive:true,force:true})}
 // Test-owned ordinary rows only; no historic task, link or event cleanup.
 sql('delete from public.roadmap_tasks where id in ('+[470,472].map(n=>lit(id(n))).join(',')+');');
 assert.equal(publicState(),baseline);assert.equal(protectedState(),protectedBefore);
 t.diagnostic(JSON.stringify({nativeDocument:{...cases,actualApp:true,realSdk:true,signedOwners:2,
  savedQueueBytesPreserved:true,oldOwnerCommitPreserved:true,syntheticAuthEvents:true,
  ordinaryRuntimeSourceUnchanged:true,fullApplicationQualified:false,productionQualified:false}}));
}
