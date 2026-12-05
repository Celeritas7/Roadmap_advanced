// Full actual Plan renderer and original durable controller, same signed
// disposable stack as #71. Fresh fixture source approvals only.
import assert from 'node:assert/strict';
import {rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {build,preview} from 'vite';
import {chromium} from 'playwright';
import {prepareAppStream} from './prepare-client.mjs';
const repo=fileURLToPath(new URL('../../',import.meta.url));
const receive='ga_roadmap_receive_task_event',ack='ga_roadmap_ack_task_event',next='ga_roadmap_stream_next',snapshot='ga_roadmap_minimum_snapshot';
const allowed=new Set([receive,ack,next,snapshot]);
const key='rm-a5c-native-document-session',prefix='rm-a5b-reviewed-stream:rm-mirror-v1:';
export async function appStreamAcceptance(context){
 const {sql,t,owner,other,id,address,lit,json,send,permit,origin,signed,protectedState}=context;
 assert.match(context.names,/^rm-min-[0-9a-f]{12}$/);assert.equal(context.db,context.names+'-db');
 assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
 const before=protectedState(),a={owner,token:signed(owner)},b={owner:other,token:signed(other)};
 const source=id(52),addr=address(52),seq=124,seq2=125;
 const title='Synthetic integrated Plan mirror',edited='Synthetic integrated Plan revised';
 const otherTitle='Other owner task must stay separate';
 const retained={
  'rm-ak-pending-done':'{"synthetic":"legacy pending; retain"}',
  'rm-ak-reply-seq':'119',
  'akatsuki_outbox_rm':'[{"synthetic":"old outbox; retain"}]',
  [prefix+other+':synthetic']:'{"synthetic":"other owner queue; retain"}',
 };
 assert.equal(sql('select count(*) from ga_private.rm_min_sources where id='+lit(source)+';'),'0');
 send(seq,addr,{title,done:false});
 sql('insert into ga_private.rm_min_sources(id,owner_id,address,root_id,first_seq,creation_review,enabled) values('+
  [lit(source),lit(owner),json(addr),lit(id(1)),seq,"'Synthetic individually reviewed App stream source'",'true'].join(',')+');');
 permit(seq,source);
 // A genuine same-title ordinary task is not a duplicate. Its distinct ID
 // must survive the filter and never become a mirror target.
 sql("insert into public.roadmap_tasks(id,user_id,parent_id,title,tags) values("+[lit(id(480)),lit(owner),lit(id(1)),lit(title),"array['dx']"].join(',')+");"+
  "insert into public.roadmap_tasks(id,user_id,title,tags) values("+[lit(id(481)),lit(other),lit(otherTitle),"array['dx']"].join(',')+");");
 const ordinary=sql('select to_jsonb(t)::text from public.roadmap_tasks t where id='+lit(id(480))+';');
 const originalOther=sql('select to_jsonb(t)::text from public.roadmap_tasks t where id='+lit(id(481))+';');
 const taskId=()=>sql('select task_id from ga_private.rm_min_pairs where source_id='+lit(source)+';');
 const receipt=n=>sql('select coalesce((select (ack_result is not null)::text from ga_private.rm_min_receipts where seq='+n+'),'+"'missing'"+');');
 const {workspace,root}=await prepareAppStream();
 let browser,server,page;
 const requests=[],failures=[],cases={};
 let loseAck=false;
 try{
  execFileSync(process.execPath,[resolve(repo,'node_modules/typescript/bin/tsc'),'--noEmit','--project',join(root,'tsconfig.json')],{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:60000});
  await build({root,configFile:join(root,'vite.config.ts'),logLevel:'error'});
  server=await preview({root,configFile:join(root,'vite.config.ts'),logLevel:'error',preview:{host:'127.0.0.1',port:0}});
  const ui='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({headless:true,...(process.env.ROADMAP_TEST_CHROMIUM?{executablePath:process.env.ROADMAP_TEST_CHROMIUM}:{})});
  const bc=await browser.newContext({timezoneId:'UTC'});
  await bc.addInitScript(({key,config,retained})=>{
   if(!sessionStorage.getItem(key))sessionStorage.setItem(key,JSON.stringify(config));
   for(const [k,v] of Object.entries(retained))if(localStorage.getItem(k)===null)localStorage.setItem(k,v);
  },{key,config:{origin,...a},retained});
  await bc.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url()),method=req.method();
   if(url.origin===ui)return route.continue();
   if(url.origin!==origin){failures.push('External request: '+url.origin);return route.abort()}
   if(method==='OPTIONS')return route.continue();
   const actor=req.headers().authorization==='Bearer '+a.token?'A':req.headers().authorization==='Bearer '+b.token?'B':'unknown';
   const name=url.pathname.startsWith('/rpc/')?url.pathname.slice(5):null;
   requests.push({actor,method,name,path:url.pathname});
   if(actor==='unknown'){failures.push('Unknown token');return route.abort()}
   if(name===ack&&loseAck){
    loseAck=false;const response=await route.fetch();
    assert.equal(response.status(),200);
    return route.fulfill({response,status:502,json:{code:'FIXTURE_LOST_ACK',message:'Response lost after server confirmation'}});
   }
   return route.continue();
  });
  page=await bc.newPage();page.on('pageerror',e=>failures.push(e.message));
  const state=()=>page.evaluate(()=>window.documentFixture.state());
  const queue=()=>page.evaluate(prefix=>Object.fromEntries(Object.keys(localStorage).filter(k=>k.startsWith(prefix)).map(k=>[k,localStorage.getItem(k)])),prefix+owner+':');
  const saved=()=>page.evaluate(keys=>Object.fromEntries(keys.map(k=>[k,localStorage.getItem(k)])),Object.keys(retained));
  const message=async(text)=>{await page.getByTestId('mirror-message').filter({hasText:text}).waitFor({timeout:20000})};
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  const open=async()=>{
   await page.waitForFunction(()=>window.documentFixture?.state().account.status==='ready',{},{timeout:20000});
   await click('Review Weekly Focus mirrors');
   await click('Refresh mirror view');await message('Current complete task view loaded.');
  };
  const refresh=async()=>{await click('Refresh mirror view');await message('Current complete task view loaded.')};
  const step=async(msg)=>{await click('Synchronize / confirm');await message(msg)};
  const task=()=>page.locator('[data-task="'+taskId()+'"]');
  await page.goto(ui+'/?plan=dx');
  await open();
  const canonical=(await state()).tree.map(r=>r.id).sort();
  // Reversible filter only changes rendering; the ordinary task remains,
  // and exact retained unlinked/tagged candidates stay in canonical memory.
  const oldCandidate=page.locator('[data-task="'+id(10)+'"]');
  assert.equal(await oldCandidate.count(),1);
  await click('Linked mirrors only');
  await page.waitForFunction(id=>!document.querySelector('[data-task="'+id+'"]'),id(10));
  assert.deepEqual((await state()).tree.map(r=>r.id).sort(),canonical);
  assert.equal(await page.locator('[data-task="'+id(480)+'"]').count(),1);
  assert.equal(await page.getByRole('button',{name:'Synchronize / confirm',exact:true}).isDisabled(),true);
  await click('All records');await oldCandidate.waitFor();
  assert.deepEqual((await state()).tree.map(r=>r.id).sort(),canonical);
  cases.reversibleActualPlanProjection=true;
  // Native writes are held while the native store remains intact.
  const requestCount=requests.length,originalTree=JSON.stringify((await state()).tree);
  assert.equal(await page.evaluate(id=>window.documentFixture.edit(id,{title:'must remain held'}),id(480)),false);
  assert.equal(requests.length,requestCount);assert.equal(JSON.stringify((await state()).tree),originalTree);
  cases.nativeWritesHeld=true;
  await step('Receive saved.');
  assert.equal(receipt(seq),'false');assert.ok(taskId());assert.equal(await task().count(),0);
  const originalQueue=await queue();assert.equal(Object.keys(originalQueue).length,1);
  await refresh();await task().waitFor({timeout:15000});
  assert.equal(await task().locator('.jtitle').textContent(),title);
  assert.equal(await page.locator('[data-task="'+id(480)+'"]').count(),1);
  // ACK actually commits but its reply is lost. No local queue may be
  // removed until the exact replay succeeds after a new document readback.
  loseAck=true;await step('Delivery was not confirmed.');
  assert.equal(receipt(seq),'true');assert.deepEqual(await queue(),originalQueue);
  const firstId=taskId();
  const afterLost=requests.length;
  await page.reload();await open();await task().waitFor();
  assert.deepEqual(await queue(),originalQueue);
  assert.equal(requests.slice(afterLost).filter(r=>[receive,ack,next].includes(r.name)).length,0,'Reload or refresh replayed saved work');
  await step('Delivery confirmed.');
  assert.deepEqual(await queue(),{});assert.equal(taskId(),firstId);
  await refresh();await task().waitFor();cases.lostAckRecoveredInActualPlan=true;
  // A continuation must reuse the exact task. Switch owner after receive,
  // before ACK, and then explicitly reload the original account.
  send(seq2,addr,{title:edited,done:true});permit(seq2,source);
  await step('Receive saved.');assert.equal(receipt(seq2),'false');assert.equal(taskId(),firstId);
  const continuationQueue=await queue();assert.equal(Object.keys(continuationQueue).length,1);
  await page.evaluate(b=>window.documentFixture.observe(b),b);
  await page.getByRole('heading',{name:'Reload required'}).waitFor();
  assert.deepEqual((await state()).tree,[]);assert.deepEqual(await queue(),continuationQueue);assert.deepEqual(await saved(),retained);
  const switchStart=requests.length;
  await page.evaluate(({key,config})=>sessionStorage.setItem(key,JSON.stringify(config)),{key,config:{origin,...b}});
  await page.reload();
  await page.waitForFunction(()=>window.documentFixture?.state().account.status==='ready');
  await page.getByText(otherTitle,{exact:true}).waitFor();
  assert.equal(await page.locator('[data-task="'+firstId+'"]').count(),0);
  assert.deepEqual(await queue(),continuationQueue);
  assert.ok(requests.slice(switchStart).every(r=>r.actor==='B'&&!allowed.has(r.name)));
  await page.evaluate(({key,config})=>sessionStorage.setItem(key,JSON.stringify(config)),{key,config:{origin,...a}});
  await page.reload();await open();await task().waitFor();
  assert.equal(await task().locator('.jtitle').textContent(),edited);
  assert.equal(await task().locator('button.jck').getAttribute('aria-pressed'),'true');
  await step('Delivery confirmed.');assert.equal(receipt(seq2),'true');assert.deepEqual(await queue(),{});
  assert.equal(taskId(),firstId);assert.deepEqual(await saved(),retained);
  assert.equal(sql('select count(*) from ga_private.rm_min_pairs where source_id='+lit(source)+';'),'1');
  assert.equal(sql("select count(*) from public.akatsuki_links where user_id="+lit(owner)+" and a_app='wf' and b_app='rm' and a_addr="+json(addr)+';'),'1');
  assert.equal(sql('select to_jsonb(t)::text from public.roadmap_tasks t where id='+lit(id(480))+';'),ordinary);
  assert.equal(sql('select to_jsonb(t)::text from public.roadmap_tasks t where id='+lit(id(481))+';'),originalOther);
  assert.equal(protectedState(),before);assert.equal(sql('select status from public.akatsuki_requests where seq=103;'),'pending');
  assert.deepEqual(failures,[]);cases.accountRetiredPendingDelivery=true;cases.exactContinuationIdentity=true;
 }catch(error){throw Error(String(error.stack??error)+'\nIntegrated Plan diagnostics: '+JSON.stringify({cases,failures,requests:requests.slice(-40),state:page?await page.evaluate(()=>window.documentFixture?.state()).catch(()=>null):null}),{cause:error})}
 finally{await browser?.close();await server?.close();await rm(workspace,{recursive:true,force:true})}
 // New fixture rows/receipts are deliberately retained for the following
 // full fresh-cluster restore. Do not delete or alter any prior records.
 t.diagnostic(JSON.stringify({appStream:{...cases,actualPlan:true,canonicalTreePreserved:true,
  retainedLegacy:true,otherOwnerQueuePreserved:true,distinctSameTitleOrdinaryTask:true,
  syntheticReviewedEvents:2,newMirrorTargets:1,productionQualified:false,fullApplicationQualified:false}}));
}
