// Real browser storage and unchanged delivery controllers use signed requests
// against the same disposable PostgREST/PG stack. Only failure injection alters
// an HTTP reply, after the genuine server transaction has completed.
import assert from 'node:assert/strict';
import {rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {preview,build} from 'vite';
import {chromium} from 'playwright';
import {prepareMinimumClient} from './prepare-client.mjs';

const repo=fileURLToPath(new URL('../../',import.meta.url));
const receive='ga_roadmap_receive_task_event',ack='ga_roadmap_ack_task_event',next='ga_roadmap_stream_next',snapshotRoute='ga_roadmap_minimum_snapshot';
const readQueue=page=>page.evaluate(()=>window.minimumFixture.queue());
const state=page=>page.evaluate(()=>({account:window.minimumFixture?.account(),queue:window.minimumFixture?.queue(),
 canonical:window.minimumFixture?.canonical(),displayed:window.minimumFixture?.displayed(),
 url:location.href,documentState:document.readyState,scripts:Array.from(document.scripts,s=>s.src),text:document.body.innerText.slice(0,5000)}));
async function ready(page){
 await page.waitForFunction(()=>window.minimumFixture?.ready===true&&window.minimumFixture.account().canWrite===true,{},{timeout:20000});
}
async function refresh(page){
 await page.getByRole('button',{name:'Refresh task view',exact:true}).click();await ready(page);
 await page.getByRole('status').filter({hasText:'Current task view loaded.'}).waitFor();
}
async function step(page,message){
 await page.getByRole('button',{name:'Synchronize / confirm saved event',exact:true}).click();
 await page.getByRole('status').filter({hasText:message}).waitFor({timeout:20000});
}
const ids=rows=>rows.map(row=>row.id).sort();
export async function browserAcceptance(context){
 const {t,origin,owner,other,signed,sql,lit,json,id,address,send,permit,publicState,protectedState,checkpoint,restore}=context;
 const {workspace,root}=await prepareMinimumClient();
 let server,browser,desktop,mobile;
 const errors=[],blocked=[],requests=[],browserDiagnostics=[];
 let loseAck=false,corruptSnapshot=false;
 const mutations=()=>requests.filter(r=>r.name===receive||r.name===ack);
 const pairTask=source=>sql('select task_id from ga_private.rm_min_pairs where source_id='+lit(id(source))+';');
 const identity=()=>sql("select jsonb_build_array((select to_jsonb(p) from ga_private.rm_min_pairs p where source_id="+lit(id(43))+
  "),(select to_jsonb(r) from ga_private.rm_min_receipts r where owner_id="+lit(owner)+" and seq=111),"+
  "(select to_jsonb(l) from public.akatsuki_links l where user_id="+lit(owner)+" and a_addr="+json(address(4))+"))::text;");
 const originalPreserved=protectedState();
 // Derive neither the expected identities nor the preservation requirement
 // from browser output. The runner declares the exact synthetic inventory.
 const expectedOtherIds=[...(context.expectedOtherTaskIds??[id(20)])].sort();
 const otherState=()=>JSON.parse(sql("select coalesce(jsonb_agg(to_jsonb(t) order by t.id),'[]'::jsonb)::text from public.roadmap_tasks t where t.user_id="+lit(other)+';'));
 const originalOtherRows=otherState();
 assert.deepEqual(ids(originalOtherRows),expectedOtherIds,'Unexpected second-owner fixture inventory before checkpoint');
 try{
  execFileSync(process.execPath,[resolve(repo,'node_modules/typescript/bin/tsc'),'--noEmit','--project',join(root,'tsconfig.json')],{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:60000});
  await build({root,configFile:join(root,'vite.config.ts'),logLevel:'error'});
  // Exercise the built candidate. Vite's dev client reconnects its WebSocket
  // after an offline transition and can initiate an unrelated page reload.
  // That must not race the explicit account/recovery navigations under test.
  server=await preview({root,configFile:join(root,'vite.config.ts'),logLevel:'error',preview:{host:'127.0.0.1',port:0}});
  const uiOrigin='http://127.0.0.1:'+server.httpServer.address().port;
  const html=await fetch(uiOrigin,{signal:AbortSignal.timeout(10000)});
  assert.equal(html.status,200);assert.doesNotMatch(await html.text(),/@vite\/client|@react-refresh/,'The fixture must serve the built candidate without a dev reload client');
  browser=await chromium.launch({headless:true,...(process.env.ROADMAP_TEST_CHROMIUM?{executablePath:process.env.ROADMAP_TEST_CHROMIUM}:{})});
  async function device(label,viewport){
   const ctx=await browser.newContext({viewport,timezoneId:'UTC'});
   await ctx.addInitScript(({origin,owner,token})=>{
    if(!sessionStorage.getItem('rm-a5c-minimum-session'))sessionStorage.setItem('rm-a5c-minimum-session',JSON.stringify({origin,owner,token}));
   },{origin,owner,token:signed(owner)});
   await ctx.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin===uiOrigin)return route.continue();
    if(url.origin!==origin){blocked.push({label,url:req.url()});return route.abort('blockedbyclient')}
    if(req.method()==='OPTIONS')return route.continue();
    const name=url.pathname.split('/').at(-1);
    if(req.method()!=='POST'||url.pathname!=='/rpc/'+name||![receive,ack,next,snapshotRoute].includes(name)){
     blocked.push({label,url:req.url(),method:req.method()});return route.abort('blockedbyclient');
    }
    const args=req.postDataJSON();requests.push({label,name,args});
    try{
     if(label==='desktop'&&name===ack&&args.p_seq===111&&loseAck){
      loseAck=false;const reply=await route.fetch();assert.equal(reply.status(),200,await reply.text());
      const body=await reply.json();assert.equal(body.status,'delivered');
      return route.fulfill({response:reply,status:503,json:{code:'FIXTURE_ACK_LOST',message:'Synthetic reply lost after committed ACK'}});
     }
     if(label==='desktop'&&name===snapshotRoute&&corruptSnapshot){
      corruptSnapshot=false;const reply=await route.fetch();assert.equal(reply.status(),200,await reply.text());
      return route.fulfill({response:reply,json:{...await reply.json(),complete:false}});
     }
     return route.continue();
    }catch(error){errors.push(String(error.stack??error));return route.abort('failed')}
   });
   const page=await ctx.newPage();page.setDefaultTimeout(20000);
   page.on('pageerror',error=>errors.push(String(error.stack??error)));
   page.on('console',entry=>{if(entry.type()==='error'&&browserDiagnostics.length<40)browserDiagnostics.push({label,kind:'console',message:entry.text().slice(0,1000)})});
   page.on('requestfailed',request=>{if(browserDiagnostics.length<40)browserDiagnostics.push({label,kind:'requestfailed',url:request.url(),error:request.failure()?.errorText})});
   await page.goto(uiOrigin);await ready(page);return page;
  }
  desktop=await device('desktop',{width:1280,height:900});mobile=await device('mobile',{width:390,height:844});
  assert.equal(mutations().length,0,'Opening a browser delivered an event');
  const beforeTasks=Number(sql('select count(*) from public.roadmap_tasks where user_id='+lit(owner)+';'));
  // Both signed devices start from the same complete snapshot. Neither has
  // permission to acknowledge until its normal view has read back the task.
  await Promise.all([step(desktop,'Receive saved.'),step(mobile,'Receive saved.')]);
  const desktopOriginal=await readQueue(desktop),mobileOriginal=await readQueue(mobile);
  assert.equal(Object.keys(desktopOriginal).length,1);assert.deepEqual(desktopOriginal,mobileOriginal);
  const taskA=pairTask(43);assert.match(taskA,/^[0-9a-f-]{36}$/);
  assert.equal(Number(sql('select count(*) from public.roadmap_tasks where user_id='+lit(owner)+';')),beforeTasks+1);
  assert.equal(sql('select ack_result is null from ga_private.rm_min_receipts where seq=111;'),'t');
  assert.equal(mutations().filter(r=>r.name===ack).length,0,'Receive was acknowledged before visible readback');
  await Promise.all([refresh(desktop),refresh(mobile)]);
  assert.equal(await desktop.locator('[data-task="'+taskA+'"]').count(),1);
  assert.equal(await mobile.locator('[data-task="'+taskA+'"]').count(),1);
  loseAck=true;await step(desktop,'Delivery was not confirmed.');
  assert.deepEqual(await readQueue(desktop),desktopOriginal,'Lost ACK removed or rewrote the original intent');
  assert.equal(sql('select ack_result is not null from ga_private.rm_min_receipts where seq=111;'),'t');
  await step(mobile,'Delivery confirmed.');assert.deepEqual(await readQueue(mobile),{});
  const committedIdentity=identity(),beforeReload=mutations().length;
  await desktop.reload();await ready(desktop);
  assert.equal(mutations().length,beforeReload,'Reload automatically retried saved work');
  assert.deepEqual(await readQueue(desktop),desktopOriginal);
  // The complete logical checkpoint is taken after the real ACK committed,
  // while this device still retains the exact original request. No writes
  // occur between checkpoint and restore.
  await checkpoint();await restore();
  assert.equal(identity(),committedIdentity,'Restoration changed task/link/receipt identity');
  assert.deepEqual(otherState(),originalOtherRows,'Restore changed the exact second-owner rows');
  await desktop.reload();await ready(desktop);
  assert.equal(mutations().length,beforeReload,'Restoration/reload automatically sent saved work');
  assert.deepEqual(await readQueue(desktop),desktopOriginal);
  await step(desktop,'Delivery confirmed.');assert.deepEqual(await readQueue(desktop),{});
  assert.equal(identity(),committedIdentity,'Explicit replay changed the restored genuine receipt');
  await refresh(desktop);
  await step(desktop,'Receive saved.');await refresh(desktop);await step(desktop,'Delivery confirmed.');await refresh(desktop);
  const taskB=pairTask(44);assert.notEqual(taskA,taskB);
  assert.equal(Number(sql('select count(*) from public.roadmap_tasks where user_id='+lit(owner)+';')),beforeTasks+2);
  assert.equal(await desktop.locator('[data-task="'+taskA+'"]').count(),1);
  assert.equal(await desktop.locator('[data-task="'+taskB+'"]').count(),1);
  assert.equal(await desktop.locator('[data-task="'+id(60)+'"]').count(),1,'Ordinary equal-title task is missing');
  const allRows=(await state(desktop)).canonical,viewBefore=publicState();
  assert.equal(await desktop.locator('[data-task="'+id(10)+'"]').count(),1);
  assert.equal(await desktop.locator('[data-task="'+id(11)+'"]').count(),1);
  await desktop.getByRole('button',{name:'Linked mirrors only',exact:true}).click();
  assert.equal(await desktop.locator('[data-task="'+id(10)+'"]').count(),0);
  assert.equal(await desktop.locator('[data-task="'+id(11)+'"]').count(),0);
  for(const task of [taskA,taskB,id(60)])assert.equal(await desktop.locator('[data-task="'+task+'"]').count(),1);
  assert.deepEqual((await state(desktop)).canonical,allRows,'Filter rewrote canonical task rows');
  const linkedCount=await desktop.locator('.pf-folder').filter({has:desktop.locator('.pf-name',{hasText:'DX Engineer'})}).locator('.pf-count').textContent();
  await desktop.getByRole('button',{name:'All records',exact:true}).click();
  assert.deepEqual(ids((await state(desktop)).displayed),ids(allRows));
  const allCount=await desktop.locator('.pf-folder').filter({has:desktop.locator('.pf-name',{hasText:'DX Engineer'})}).locator('.pf-count').textContent();
  assert.notEqual(linkedCount,allCount,'Normal folder counts did not use the display projection');
  assert.equal(publicState(),viewBefore,'Changing the display filter changed database rows');
  // Receive an exact continuation, then cross offline and account boundaries
  // without claiming or deleting its durable queue entry.
  send(113,address(4),{title:'Retained during account switch',done:false});permit(113,id(43));
  await step(desktop,'Receive saved.');await refresh(desktop);
  const retained=await readQueue(desktop),beforeOffline=mutations().length;
  await desktop.context().setOffline(true);
  await desktop.waitForFunction(()=>window.minimumFixture.account().status==='offline');
  assert.deepEqual(await readQueue(desktop),retained);
  assert.equal(await desktop.getByRole('button',{name:'Linked mirrors only',exact:true}).isDisabled(),true);
  await desktop.context().setOffline(false);
  await desktop.waitForFunction(()=>window.minimumFixture.account().status==='stale');
  await desktop.waitForTimeout(250);
  assert.equal(mutations().length,beforeOffline,'Reconnect automatically sent saved work');
  await desktop.evaluate(({owner,token})=>window.minimumFixture.changeOwner(owner,token),{owner:other,token:signed(other)});
  assert.equal((await state(desktop)).displayed.length,0,'Prior-owner rows survived account switch');
  assert.deepEqual(await readQueue(desktop),retained);
  await desktop.reload();await ready(desktop);
  const otherRows=(await state(desktop)).canonical;
  assert.deepEqual(ids(otherRows),expectedOtherIds);
  assert.deepEqual([...otherRows].sort((a,b)=>a.id.localeCompare(b.id)),originalOtherRows,'Account reload did not recover the exact retained second-owner rows');
  assert.ok(otherRows.every(row=>row.user_id===other));
  assert.deepEqual(await readQueue(desktop),retained);
  assert.equal(mutations().length,beforeOffline,'Account change/reload delivered another account’s intent');
  await desktop.evaluate(({owner,token})=>window.minimumFixture.changeOwner(owner,token),{owner,token:signed(owner)});
  await desktop.reload();await ready(desktop);await step(desktop,'Delivery confirmed.');await refresh(desktop);
  assert.deepEqual(await readQueue(desktop),{});assert.equal(pairTask(43),taskA);
  // Persistent application conflicts must return once through signed HTTP and
  // retain the original request. This failure happens after task mutation but
  // before its genuine receive receipt, so rollback must preserve public rows.
  send(114,address(5),{title:'Retained after receipt refusal',done:false});permit(114,id(44));
  sql("create function public.rm_min_browser_skip_receipt() returns trigger language plpgsql as $$begin if new.seq=114 then return null;end if;return new;end$$;create trigger rm_min_browser_skip_receipt before insert on ga_private.rm_min_receipts for each row execute function public.rm_min_browser_skip_receipt();");
  const beforeConflict=publicState();await step(desktop,'Review required.');
  const conflictIntent=await readQueue(desktop);assert.equal(Object.keys(conflictIntent).length,1);
  assert.equal(publicState(),beforeConflict,'Rejected receipt changed public rows');
  assert.equal(sql('select last_seq from ga_private.rm_min_pairs where source_id='+lit(id(44))+';'),'112');
  sql('drop trigger rm_min_browser_skip_receipt on ga_private.rm_min_receipts;drop function public.rm_min_browser_skip_receipt();');
  await refresh(desktop);assert.deepEqual(await readQueue(desktop),conflictIntent);
  await step(desktop,'Receive saved.');await refresh(desktop);await step(desktop,'Delivery confirmed.');await refresh(desktop);
  assert.deepEqual(await readQueue(desktop),{});assert.equal(pairTask(44),taskB);
  // A malformed read cannot replace the complete previous owner snapshot or
  // keep a linked-only filter active on unconfirmed evidence.
  await desktop.getByRole('button',{name:'Linked mirrors only',exact:true}).click();
  const beforeBadRead=(await state(desktop)).canonical;
  corruptSnapshot=true;await desktop.getByRole('button',{name:'Refresh task view',exact:true}).click();
  await desktop.getByRole('status').filter({hasText:'Task view needs refresh.'}).waitFor();
  assert.deepEqual((await state(desktop)).canonical,beforeBadRead);
  assert.deepEqual(ids((await state(desktop)).displayed),ids(beforeBadRead));
  assert.equal(await desktop.getByRole('button',{name:'Linked mirrors only',exact:true}).isDisabled(),true);
  await refresh(desktop);
  // Refusing durable storage must happen before receive. This is real browser
  // Storage failure injection, scoped only to the new reviewed-stream slot.
  send(115,address(4),{title:'Retry after storage refusal',done:false});permit(115,id(43));
  const beforeStorage=mutations().length;
  await desktop.evaluate(()=>{
   const original=Storage.prototype.setItem;
   Object.defineProperty(window,'restoreFixtureStorage',{value:()=>{Storage.prototype.setItem=original},configurable:true});
   Storage.prototype.setItem=function(key,value){if(key.startsWith('rm-a5b-reviewed-stream:'))throw new DOMException('Synthetic quota failure','QuotaExceededError');return original.call(this,key,value)};
  });
  await step(desktop,'Delivery was not confirmed.');
  assert.equal(mutations().length,beforeStorage,'Receive ran without a durable saved intent');
  assert.deepEqual(await readQueue(desktop),{});
  assert.equal(sql('select count(*) from ga_private.rm_min_receipts where seq=115;'),'0');
  await desktop.evaluate(()=>{window.restoreFixtureStorage();delete window.restoreFixtureStorage});
  await refresh(desktop);await step(desktop,'Receive saved.');await refresh(desktop);await step(desktop,'Delivery confirmed.');await refresh(desktop);
  assert.deepEqual(await readQueue(desktop),{});
  assert.equal(pairTask(43),taskA);assert.equal(pairTask(44),taskB);
  assert.equal(protectedState(),originalPreserved,'Browser tests changed protected legacy rows');
  assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);
  t.diagnostic(JSON.stringify({signedBrowserContexts:2,builtBrowserAssets:true,normalPlanRendering:true,reversibleLinkedFilter:true,
   canonicalRowsPreserved:true,lostAckRestoredWithSameIdentity:true,explicitRetryOnly:true,accountQueueIsolation:true,
   storageFailureBeforeReceive:true,deterministicConflictRollback:true,exactSecondOwnerRowsRestored:expectedOtherIds.length,
   fullApplicationQualified:false,productionQualified:false}));
 }catch(error){
  const diagnostic={errors,blocked,requests,browserDiagnostics,desktop:desktop?await state(desktop).catch(()=>null):null,mobile:mobile?await state(mobile).catch(()=>null):null};
  throw Error(String(error.stack??error)+'\nMinimum browser state: '+JSON.stringify(diagnostic),{cause:error});
 }finally{
  await browser?.close();await server?.close();await rm(workspace,{recursive:true,force:true});
 }
}
