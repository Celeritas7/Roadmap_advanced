import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {createServer} from 'vite';
import {chromium} from 'playwright';

const root=fileURLToPath(new URL('../../.staging/recovery-inventory-fixture/',import.meta.url));
const id=n=>'fa4d2000-0000-4000-8000-'+String(n).padStart(12,'0');
const A=id(1),B=id(2),stamp='2026-12-03T00:00:00Z';
const states=['held','unresolved','conflict','paired-review-required'];
const unsafeTitle='Retained 日本語 <img src=x onerror="window.holdXss=true">';
function task(owner,n,title,tags=[],kind='task',parent_id=null){return {id:id(n),user_id:owner,parent_id,title,tags,kind,
 done:false,position:n,expanded:true,streak:0,streak_day:null,created_at:stamp,updated_at:stamp};}
function ownerView(owner){
 const offset=owner===A?0:1000,prefix=owner===A?'A':'B';
 const tasks=[
  task(owner,110+offset,prefix+' work folder',['dx'],'group'),
  task(owner,111+offset,prefix+' retained work folder',[],'group'),
  task(owner,112+offset,prefix+' study folder',['lang'],'group'),
  task(owner,113+offset,prefix+' retained study folder',[],'group'),
  task(owner,100+offset,owner===A?unsafeTitle:'B private preserved record',['wf'],'task',id(110+offset)),
  task(owner,101+offset,prefix+' unresolved weekly note',['wf'],'task',id(111+offset)),
  task(owner,102+offset,prefix+' conflicting source evidence',['wf'],'task',id(112+offset)),
  task(owner,103+offset,prefix+' paired record awaiting review',['wf'],'task',id(112+offset)),
  task(owner,104+offset,prefix+' ordinary native task',[],'task',id(113+offset))
 ];
 return {tasks,resources:[{id:id(800+offset),user_id:owner,task_id:id(100+offset),label:'Retained resource',url:'https://example.invalid/read',kind:'link',position:0,created_at:stamp}],
  log:[],sessions:[],comparisons:[],comparisonItems:[]};
}
function projection(owner=A,revision='a'){
 const offset=owner===A?0:1000;
 return {owner_id:owner,qualified:false,revision:revision.repeat(64),records:states.map((state,index)=>({
  task_id:id(100+offset+index),state,row_digest:String(index+1).repeat(64)}))};
}
const fixtures={A,B,views:{[A]:ownerView(A),[B]:ownerView(B)},projections:{[A]:projection(A),[B]:projection(B)}};
// The focus road is the home screen; the old home lives behind Menu > Full road.
// dispatchEvent leaves the lane prompt unanswered, so no check-in is written.
async function fullRoad(page){await page.getByRole('navigation',{name:'Focus road'}).getByRole('button',{name:'Menu',exact:true}).dispatchEvent('click');await page.getByRole('button',{name:/^Full road/}).dispatchEvent('click');}
const panel=page=>page.getByRole('region',{name:'Recovery hold inventory'});
const isReady=page=>page.waitForFunction(()=>document.querySelector('[aria-label="Recovery hold inventory"]')?.getAttribute('data-current')==='true');
const isUnavailable=page=>page.waitForFunction(()=>document.querySelector('[aria-label="Recovery hold inventory"]')?.getAttribute('data-current')==='false');

// Real React/controller/browser storage with synthetic responses. Deferred
// replies intentionally ignore cancellation so account/generation checks are
// exercised even when a transport still delivers an old result.
async function fixture(work,{app=false}={}){
 const file='recovery-hold-inventory-'+randomUUID()+'.html',path=join(root,file);
 const backend={view:ownerView(A),projection:projection(A),requests:[],blocked:[],mode:'ok'};
 if(app){
  // Inbox intentionally excludes WF mirrors. Exercise its existing native
  // parked population with one held row and one ordinary row, while keeping
  // the other three protected mirror states in the full tree and inventory.
  backend.view.tasks.find(row=>row.id===id(100)).tags=['parked'];
  backend.view.tasks.find(row=>row.id===id(104)).tags=['parked'];
  backend.view.tasks.find(row=>row.id===id(111)).tags=['dx'];
  backend.view.tasks.find(row=>row.id===id(113)).tags=['lang'];
 }
 const shared=`
 import React from 'react';import {createRoot} from 'react-dom/client';
 import {supabase} from '/src/lib/supabase.ts';import '/src/index.css';
 const fixtures=${JSON.stringify(fixtures)};window.fixtures=fixtures;window.owner=fixtures.A;
 await supabase.auth.getSession();
 const authListeners=new Set();
 const session=()=>window.owner?{user:{id:window.owner,is_anonymous:false,email:'synthetic@example.invalid'},access_token:'synthetic:'+window.owner}:null;
 supabase.auth.getSession=async()=>({data:{session:session()},error:null});
 supabase.auth.onAuthStateChange=fn=>{authListeners.add(fn);queueMicrotask(()=>{if(authListeners.has(fn))fn('INITIAL_SESSION',session())});return {data:{subscription:{unsubscribe(){authListeners.delete(fn)}}}}};
 window.authChange=owner=>{window.owner=owner;for(const fn of authListeners)fn(owner?'SIGNED_IN':'SIGNED_OUT',session())};
 `;
 const focused=`
 const [{RecoveryHoldInventory},{createRecoveryHolds},{accountScope},{openHubOutbox}]=await Promise.all([
  import('/src/store/RecoveryHoldInventory.tsx'),import('/src/store/recovery-hold-contract.mjs'),
  import('/src/store/hub-account.ts'),import('/src/store/hub-outbox.ts')]);
 window.online=true;window.mode='ok';window.calls=[];window.pending=new Map();
 const controller=createRecoveryHolds({online:()=>window.online,client:{rpc:async(name,args)=>{
  if(name!=='ga_roadmap_recovery_hold_projection')throw Error('Unexpected mutation RPC '+name);
  const index=window.calls.length,owner=controller.context().owner;window.calls.push({name,args:structuredClone(args),owner});
  if(window.mode==='hold')return new Promise(resolve=>window.pending.set(index,resolve));
  if(window.mode==='throw')throw Error('Synthetic transport unavailable');
  if(window.mode==='custom')return structuredClone(window.reply);
  return {data:structuredClone(fixtures.projections[owner]),error:null};
 }}});
 window.controller=controller;
 window.bind=owner=>{window.owner=owner;const context=controller.bind(owner);if(owner)controller.setView(context,fixtures.views[owner])};
 window.request=()=>{const before=window.calls.length;void controller.refresh();return window.calls.length>before?before:null};
 window.answer=(index,data,error=null)=>{const resolve=window.pending.get(index);if(!resolve)throw Error('Unknown pending projection '+index);window.pending.delete(index);resolve({data,error})};
 window.bind(fixtures.A);
 localStorage.setItem('offline-pack','retain offline 日本語 pack');localStorage.setItem('notes','retain personal notes');
 localStorage.setItem('rm-ak-pending-done','retain legacy completion evidence');localStorage.setItem('akatsuki_outbox_rm','retain legacy queue bytes');
 localStorage.setItem('rm-task-edit-v1:'+fixtures.A,JSON.stringify({version:1,owner:fixtures.A,requestId:'${id(950)}',tasks:[{id:'${id(104)}',expectedUpdatedAt:'${stamp}',patch:{title:'Retain unsent draft'}}]}));
 const database=openHubOutbox(),scopes=[accountScope(fixtures.A),accountScope(fixtures.B)];
 for(const [index,scope] of scopes.entries())await database.add(scope,'rm',{from_app:'rm',to_app:'wf',kind:'task.done',src_addr:{id:'saved-'+index},src_clock:null,payload:{notes:'Retain exact history 日本語',nested:{keep:true}},idempotency_key:'saved-'+index});
 window.storageProof=async()=>JSON.stringify({local:Object.fromEntries(Object.keys(localStorage).sort().map(key=>[key,localStorage.getItem(key)])),queues:await Promise.all(scopes.map(scope=>database.list(scope,'rm')))});
 window.storageBefore=await window.storageProof();window.closeDatabase=()=>database.close();
 await controller.refresh();
 const mount=createRoot(document.getElementById('root'));
 mount.render(React.createElement('main',{className:'rm', 'data-theme':'trailhead',style:{height:'auto',minHeight:'100vh',padding:'24px',maxWidth:'1100px',margin:'0 auto'}},React.createElement(RecoveryHoldInventory,{controller})));
 window.unmount=()=>mount.unmount();window.ready=true;
 `;
 const application=`
 const [{default:App},{useStore},runtime]=await Promise.all([import('/src/App.tsx'),import('/src/store/useStore.ts'),import('/src/store/recovery-hold-sync.ts')]);
 window.store=useStore;window.runtime=runtime;
 useStore.setState({view:'plan',theme:'trailhead'});
 createRoot(document.getElementById('root')).render(React.createElement(App));window.ready=true;
 // The current App routes Plan to folder tiles. Render its retained Tree
 // component separately against the same real store to check TaskRow controls.
 window.mountFullTree=async()=>{const {Tree}=await import('/src/features/tree/Tree.tsx');
  const node=document.createElement('div');node.dataset.testid='full-tree-render';document.body.append(node);
  const treeRoot=createRoot(node);treeRoot.render(React.createElement(Tree));window.unmountFullTree=()=>{treeRoot.unmount();node.remove()}};
 `;
 await writeFile(path,'<div id="root"></div><script type="module">'+shared+(app?application:focused)+'</script>');
 let server,browser;const errors=[];
 try{
  server=await createServer({root,configFile:join(root,'vite.config.ts'),server:{host:'127.0.0.1',port:0}});await server.listen();
  const origin='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({headless:true,...(process.env.ROADMAP_TEST_CHROMIUM?{executablePath:process.env.ROADMAP_TEST_CHROMIUM}:{})});
  const context=await browser.newContext({viewport:{width:1180,height:900},acceptDownloads:true});
  await context.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url());
   if(url.origin===origin)return route.continue();
   if(url.origin!=='http://127.0.0.1:54321'){backend.blocked.push(request.url());return route.abort('blockedbyclient')}
   if(!app)return route.fulfill({status:200,contentType:'application/json',body:'[]'});
   const name=url.pathname.split('/').at(-1),method=request.method(),headers=request.headers();
   const args=method==='POST'?request.postDataJSON():null;
   backend.requests.push({name,method,args,authorization:headers.authorization,query:url.search});
   const respond=(data,status=200,extra={})=>route.fulfill({status,contentType:'application/json',headers:{
    'access-control-allow-origin':'*','access-control-expose-headers':'Content-Range,Range-Unit',...extra},body:JSON.stringify(data)});
   if(method==='OPTIONS')return respond(null,200,{'access-control-allow-headers':'*'});
   if(name==='ga_roadmap_recovery_hold_projection'&&method==='POST'){
    if(backend.mode==='deny')return respond({code:'42501',message:'RM_HOLD_READ_DENIED'},403);
    return respond(backend.projection);
   }
   if(name==='ga_roadmap_edit_tasks'&&method==='POST'){
    assert.equal(headers.authorization,'Bearer synthetic:'+A);
    assert.equal(args.p_tasks.length,1);assert.equal(args.p_tasks[0].id,id(104));
    const row=backend.view.tasks.find(row=>row.id===id(104));
    assert.equal(args.p_tasks[0].expected_updated_at,row.updated_at);
    Object.assign(row,args.p_tasks[0].patch,{updated_at:'2026-12-03T01:00:00Z'});
    return respond({request_id:args.p_request_id,replayed:false,tasks:[row]});
   }
   const table={roadmap_tasks:backend.view.tasks,roadmap_daily_logs:backend.view.log,roadmap_task_resources:backend.view.resources,
    roadmap_study_sessions:backend.view.sessions,roadmap_comparisons:backend.view.comparisons,roadmap_comparison_items:backend.view.comparisonItems,
    roadmap_user_settings:[],roadmap_role_locations:[]};
   if(method==='GET'&&Object.hasOwn(table,name)){
    const rows=table[name];return respond(rows,200,{'content-range':rows.length?'0-'+(rows.length-1)+'/'+rows.length:'*/0'});
   }
   backend.blocked.push(method+' '+url.pathname);return respond({code:'TEST_UNEXPECTED_ROUTE',message:'Unexpected fixture route'},500);
  });
  const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
  await page.goto(origin+'/'+file);await page.waitForFunction(()=>window.ready===true).catch(error=>{throw Error(error.message+'; page errors: '+errors.join(' | '))});
  await panel(page).waitFor();await (app?page.waitForFunction(()=>
   document.querySelector('[aria-label="Recovery hold inventory"]')?.getAttribute('data-current')==='true'||
   window.store?.getState().error&&!window.store.getState().loading).then(()=>{
    return page.evaluate(()=>document.querySelector('[aria-label="Recovery hold inventory"]')?.getAttribute('data-current')).then(current=>assert.equal(current,'true','App load failed'))
   }):isReady(page)).catch(async error=>{
   const state=await page.evaluate(()=>({snapshot:window.runtime?.recoveryHolds.snapshot(),
    store:window.store?{loading:window.store.getState().loading,error:window.store.getState().error,tree:window.store.getState().tree.length}:null}));
   throw Error(error.message+'; fixture state '+JSON.stringify({state,requests:backend.requests,blocked:backend.blocked,errors}),{cause:error});
  });
  await work(page,backend,context).catch(error=>{if(errors.length)throw Error(error.message+'; page errors: '+errors.join(' | '),{cause:error});throw error});
  if(!app){assert.equal(await page.evaluate(()=>window.storageProof()),await page.evaluate(()=>window.storageBefore),'Recovery UI changed queues, offline packs or notes');
   assert.ok((await page.evaluate(()=>window.calls)).every(call=>call.name==='ga_roadmap_recovery_hold_projection'&&Object.keys(call.args).length===0));
   await page.evaluate(()=>window.closeDatabase());}
  assert.deepEqual(backend.blocked,[],'A hosted URL, mutation or unreviewed fallback was attempted');assert.deepEqual(errors,[]);
 }finally{await browser?.close();await server?.close();await rm(path,{force:true})}
}

test('actual recovery inventory renders all protected states safely and exports the complete unqualified snapshot',async()=>fixture(async page=>{
 const inventory=panel(page);
 assert.equal(await inventory.getByText('Not qualified for recovery',{exact:true}).count(),1);
 for(const label of ['Preserved','Unresolved','Conflicting evidence','Pair review required'])assert.equal(await inventory.getByLabel(label+' count',{exact:true}).innerText(),'1');
 assert.equal(await inventory.locator('[data-task-id]').count(),4);assert.ok((await inventory.innerText()).includes(unsafeTitle));
 assert.equal(await inventory.locator('img').count(),0);assert.equal(await page.evaluate(()=>window.holdXss),undefined);
 assert.equal(await inventory.getByRole('button').count(),2);
 assert.equal(await inventory.getByRole('button',{name:/activate|release|admit|delete|restore/i}).count(),0);
 const downloaded=page.waitForEvent('download');await inventory.getByRole('button',{name:'Export protected inventory',exact:true}).click();
 const file=await downloaded;assert.equal(file.suggestedFilename(),'roadmap-recovery-inventory.json');
 assert.deepEqual(JSON.parse(await readFile(await file.path(),'utf8')),projection());
 if(process.env.ROADMAP_HOLD_SCREENSHOT_DIR){
  await mkdir(process.env.ROADMAP_HOLD_SCREENSHOT_DIR,{recursive:true});
  await inventory.screenshot({path:join(process.env.ROADMAP_HOLD_SCREENSHOT_DIR,'recovery-hold-inventory-desktop.png')});
 }
 await page.setViewportSize({width:390,height:844});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,'Mobile inventory overflows the viewport');
 if(process.env.ROADMAP_HOLD_SCREENSHOT_DIR)await inventory.screenshot({path:join(process.env.ROADMAP_HOLD_SCREENSHOT_DIR,'recovery-hold-inventory-mobile.png')});
 await inventory.getByRole('list',{name:'Protected records'}).focus();await page.keyboard.press('End');
 await page.waitForFunction(()=>document.querySelector('ul.rhi-list')?.scrollTop>0);
}));

test('actual recovery UI clears on A–B–A transitions and never renders a late prior-owner result',async()=>fixture(async page=>{
 await page.evaluate(()=>{window.mode='hold';window.oldA=window.request();window.bind(window.fixtures.B)});await isUnavailable(page);
 assert.equal(await panel(page).locator('[data-task-id]').count(),0);
 await page.evaluate(()=>{window.bRequest=window.request();window.answer(window.bRequest,window.fixtures.projections[window.fixtures.B])});await isReady(page);
 assert.ok((await panel(page).innerText()).includes('B private preserved record'));assert.ok(!(await panel(page).innerText()).includes('Retained 日本語'));
 await page.evaluate(()=>{window.bind(window.fixtures.A);window.newA=window.request();window.answer(window.newA,window.fixtures.projections[window.fixtures.A])});await isReady(page);
 await page.evaluate(()=>window.answer(window.oldA,{...window.fixtures.projections[window.fixtures.A],qualified:true}));
 assert.equal(await page.evaluate(()=>window.controller.snapshot().status),'ready');assert.ok(!(await panel(page).innerText()).includes('B private preserved record'));
 await page.evaluate(()=>window.bind(null));await isUnavailable(page);
 assert.equal(await panel(page).locator('[data-task-id]').count(),0);assert.equal(await panel(page).getByRole('button',{name:'Refresh recovery status'}).isDisabled(),true);
 assert.equal(await panel(page).getByRole('button',{name:'Export protected inventory'}).isDisabled(),true);
}));

test('latest recovery read wins without ordering opaque revisions; conflicting same-revision evidence fails closed',async()=>fixture(async page=>{
 await page.evaluate(()=>{window.mode='hold';window.older=window.request();window.newer=window.request()});
 const current=projection(A,'b');current.records[0].row_digest='f'.repeat(64);
 await page.evaluate(value=>window.answer(window.newer,value),current);await isReady(page);
 await page.evaluate(value=>window.answer(window.older,value),projection(A,'a'));
 assert.equal(await page.evaluate(()=>window.controller.snapshot().projection.revision),'b'.repeat(64));
 const conflicting=structuredClone(current);conflicting.records[0].state='unresolved';
 await page.evaluate(value=>{window.conflict=window.request();window.answer(window.conflict,value)},conflicting);await isUnavailable(page);
 assert.equal(await page.evaluate(()=>window.controller.snapshot().reason),'revision-conflict');
 assert.equal(await panel(page).getByRole('button',{name:'Export protected inventory'}).isDisabled(),true);
 assert.equal(await panel(page).locator('[data-task-id]').count(),0);
}));

test('unknown, incomplete, malformed, foreign and qualified responses never become current inventory',async()=>fixture(async page=>{
 const base=projection(),bad=[null,{}, {...base,owner_id:B},{...base,qualified:true},{...base,revision:null},{...base,revision:'not-a-revision'},
  {...base,records:undefined},{...base,records:base.records.slice(1)}, {...base,records:[...base.records,base.records[0]]},
  {...base,records:base.records.map((row,index)=>index?row:{...row,state:'ordinary'})},
  {...base,records:base.records.map((row,index)=>index?row:{...row,row_digest:'invalid'})},
  {...base,records:base.records.map((row,index)=>index?row:{...row,task_id:id(999)})},
  {...base,private_before_image:'must never render'}];
 for(const response of bad){
  await page.evaluate(value=>{window.mode='custom';window.reply={data:value,error:null}},response);
  await panel(page).getByRole('button',{name:'Refresh recovery status'}).click();await isUnavailable(page);
  await page.waitForFunction(()=>window.controller.snapshot().status!=='loading');
  assert.equal(await page.evaluate(()=>window.controller.snapshot().projection),null);
  assert.equal(await panel(page).locator('[data-task-id]').count(),0);assert.equal(await panel(page).getByRole('button',{name:'Export protected inventory'}).isDisabled(),true);
  assert.ok(!(await panel(page).innerText()).includes('must never render'));assert.equal(await panel(page).getByText('Not qualified for recovery',{exact:true}).count(),1);
 }
 for(const error of [{code:'42501',message:'private server detail'},{code:'PGRST202',message:'missing function'}]){
  await page.evaluate(value=>{window.reply={data:null,error:value}},error);await panel(page).getByRole('button',{name:'Refresh recovery status'}).click();
  await page.waitForFunction(()=>window.controller.snapshot().status==='unavailable');assert.ok(!(await panel(page).innerText()).includes(error.message));
 }
}));

test('changed views, offline transitions and a late response retain no stale export or action proof',async()=>fixture(async page=>{
 await page.evaluate(taskId=>{window.before=window.controller.assertIntent({taskIds:[taskId]})},id(104));
 await page.evaluate(taskId=>{const view=structuredClone(window.fixtures.views[window.fixtures.A]);view.tasks.find(row=>row.id===taskId).title='Newer local ordinary title';window.controller.setView(window.controller.context(),view)},id(104));
 await isUnavailable(page);assert.equal(await panel(page).getByRole('button',{name:'Export protected inventory'}).isDisabled(),true);
 assert.match(await page.evaluate(()=>{try{window.controller.assertProof(window.before)}catch(error){return error.code}}),/^RM_HOLD_/);
 await page.evaluate(()=>{window.mode='hold';window.offlineRead=window.request();window.online=false;window.controller.invalidate('offline')});await isUnavailable(page);
 assert.ok((await panel(page).innerText()).includes('Offline'));
 await page.evaluate(()=>window.answer(window.offlineRead,window.fixtures.projections[window.fixtures.A]));
 assert.equal(await page.evaluate(()=>window.controller.snapshot().status),'unavailable');
 const calls=await page.evaluate(()=>window.calls.length);await panel(page).getByRole('button',{name:'Refresh recovery status'}).click();assert.equal(await page.evaluate(()=>window.calls.length),calls);
 await page.evaluate(()=>{window.online=true;window.mode='throw'});await panel(page).getByRole('button',{name:'Refresh recovery status'}).click();
 await page.waitForFunction(()=>window.controller.snapshot().status==='unavailable');
 await page.evaluate(()=>window.mode='ok');await panel(page).getByRole('button',{name:'Refresh recovery status'}).click();await isReady(page);
 assert.equal(await panel(page).getByLabel('Preserved count',{exact:true}).innerText(),'1');
}));

test('actual staged App mounts the inventory, guards Store mutations before queue creation and retains ordinary checked edits',async()=>fixture(async(page,backend,context)=>{
 const inventory=panel(page);assert.equal(await inventory.getByText('Not qualified for recovery',{exact:true}).count(),1);
 assert.ok((await inventory.innerText()).includes(unsafeTitle));
 assert.deepEqual(await page.locator('.pf-count').allTextContents().then(counts=>counts.filter(count=>count!=='0/0').sort()),['0/2','0/3'],'Plan history lost protected records');
 assert.equal(await inventory.locator('[data-task-id]').count(),4);
 const downloaded=page.waitForEvent('download');await inventory.getByRole('button',{name:'Export protected inventory'}).click();
 assert.deepEqual(JSON.parse(await readFile(await (await downloaded).path(),'utf8')),projection());
 await page.evaluate(()=>window.mountFullTree());
 const fullTree=page.getByTestId('full-tree-render');await fullTree.locator('[data-recovery-read-only]').first().waitFor();
 assert.equal(await fullTree.locator('[data-recovery-read-only="true"]').count(),4);
 assert.equal(await fullTree.locator('[data-recovery-read-only="false"]').count(),1);
 for(const row of await fullTree.locator('[data-recovery-read-only="true"]').all()){
  assert.equal(await row.getByText('Read-only — recovery review required.',{exact:true}).count(),1);
  for(const control of await row.getByRole('button').all())assert.equal(await control.isDisabled(),true);
 }
 assert.equal(await fullTree.locator('[data-recovery-read-only="false"]').getByRole('button',{name:'Mark as done',exact:true}).isEnabled(),true);
 await page.evaluate(()=>window.unmountFullTree());
 await page.evaluate(()=>window.store.getState().setView('home'));await fullRoad(page);
 await page.getByLabel('Ordinary actionable open count',{exact:true}).waitFor();
 assert.equal(await page.getByLabel('Ordinary actionable open count',{exact:true}).innerText(),'1');
 assert.equal(await page.locator('.home-rows .row').count(),1);
 assert.equal(await page.locator('.home-rows .row .title-c').innerText(),'A ordinary native task');
 assert.equal(await inventory.locator('[data-task-id]').count(),4);
 await page.evaluate(()=>window.store.getState().setView('inbox'));
 const inbox=page.locator('section.inbox');await inbox.waitFor();
 assert.equal(await inbox.getByRole('status',{name:'Inbox ordinary eligibility'}).innerText(),'1 ordinary items available; 1 read-only records remain visible.');
 assert.equal(await inbox.locator('.ib-list [data-task]').count(),2);
 const heldInbox=inbox.locator('[data-task="'+id(100)+'"]');
 assert.equal(await heldInbox.getByRole('checkbox').isDisabled(),true);
 assert.equal(await heldInbox.getByRole('button',{name:'Keep',exact:true}).isDisabled(),true);
 assert.equal(await heldInbox.getByRole('button',{name:'Delete',exact:true}).isDisabled(),true);
 assert.equal(await heldInbox.getByRole('combobox',{name:'Move to folder',exact:true}).isDisabled(),true);
 assert.equal(await inbox.locator('[data-task="'+id(104)+'"]').getByRole('checkbox').isEnabled(),true);
 if(process.env.ROADMAP_HOLD_SCREENSHOT_DIR){
  await mkdir(process.env.ROADMAP_HOLD_SCREENSHOT_DIR,{recursive:true});
  await inbox.scrollIntoViewIfNeeded();
  await page.screenshot({path:join(process.env.ROADMAP_HOLD_SCREENSHOT_DIR,'recovery-hold-app-desktop.png')});
 }
 await inbox.getByRole('checkbox',{name:'Select all 1',exact:true}).check();
 assert.equal(await inbox.locator('.ib-list input:checked').count(),1);
 assert.equal(await heldInbox.getByRole('checkbox').isChecked(),false);
 await inbox.getByRole('button',{name:'Clear',exact:true}).click();
 await page.evaluate(folder=>window.store.getState().setInboxFolder(folder),id(110));
 await inbox.getByRole('button',{name:'Keep all 0',exact:true}).waitFor();
 assert.equal(await inbox.getByRole('button',{name:'Keep all 0',exact:true}).isDisabled(),true);
 await page.evaluate(()=>{window.store.getState().setInboxFolder('all');window.store.getState().setView('plan')});
 assert.equal(await page.evaluate(()=>window.store.getState().tree.length),9,'Presentation filtering changed the complete owned task view');
 const before=await page.evaluate(()=>({tree:structuredClone(window.store.getState().tree),resources:structuredClone(window.store.getState().resources),local:Object.fromEntries(Object.keys(localStorage).sort().map(key=>[key,localStorage.getItem(key)]))}));
 const mutationCount=()=>backend.requests.filter(request=>request.name!=='ga_roadmap_recovery_hold_projection'&&request.method!=='GET'&&request.method!=='OPTIONS').length;
 assert.equal(mutationCount(),0);
 const errors=await page.evaluate(async identifiers=>{
  const state=window.store.getState(),results=[];
  for(const action of [()=>state.updateTask(identifiers.held,{title:'Must not change'}),
   ()=>state.updateTasks([{id:identifiers.ordinary,patch:{title:'Mixed must not change'}},{id:identifiers.held,patch:{title:'Must not change'}}]),
   ()=>state.deleteTask(identifiers.folder),()=>state.deleteResource(identifiers.resource)]){
   try{await action();results.push(null)}catch(error){results.push(error.message)}
  }
  return results;
 },{held:id(100),ordinary:id(104),folder:id(110),resource:id(800)});
 assert.ok(errors.every(message=>typeof message==='string'&&message.length>0),JSON.stringify(errors));assert.equal(mutationCount(),0);
 assert.deepEqual(await page.evaluate(()=>({tree:window.store.getState().tree,resources:window.store.getState().resources,local:Object.fromEntries(Object.keys(localStorage).sort().map(key=>[key,localStorage.getItem(key)]))})),before);
 await page.evaluate(async taskId=>{await window.store.getState().updateTask(taskId,{title:'Ordinary native edit confirmed'})},id(104));
 assert.equal(mutationCount(),1);assert.equal(backend.requests.find(request=>request.name==='ga_roadmap_edit_tasks').args.p_tasks[0].id,id(104));
 assert.equal(await page.evaluate(taskId=>window.store.getState().tree.find(row=>row.id===taskId).title,id(104)),'Ordinary native edit confirmed');
 assert.deepEqual(await page.evaluate(()=>window.store.getState().tree.filter(row=>row.kind==='group')),before.tree.filter(row=>row.kind==='group'));
 assert.equal(await page.evaluate(()=>localStorage.getItem('rm-task-edit-v1:'+window.fixtures.A)),null);
 assert.ok(backend.requests.filter(request=>request.name==='ga_roadmap_recovery_hold_projection').every(request=>request.authorization==='Bearer synthetic:'+A));
 backend.projection={...projection(A,'b'),records:[...projection(A,'b').records,{task_id:id(104),state:'held',row_digest:'5'.repeat(64)}]};
 await inventory.getByRole('button',{name:'Refresh recovery status'}).click();await isReady(page);
 await page.evaluate(()=>window.store.getState().setView('home'));await fullRoad(page);
 await page.getByLabel('Ordinary actionable open count',{exact:true}).waitFor();
 assert.equal(await page.getByLabel('Ordinary actionable open count',{exact:true}).innerText(),'0');
 assert.equal(await page.locator('.rv-empty').innerText(),'No checked ordinary next steps.');
 assert.equal(await inventory.locator('[data-task-id]').count(),5,'The newly protected ordinary row was lost instead of retained');
 assert.equal(await page.evaluate(()=>window.store.getState().tree.length),9);
 assert.equal(await page.getByText(/All clear/).count(),0,'Zero ordinary actions was presented as completed work');
 await context.setOffline(true);await isUnavailable(page);
 await page.evaluate(()=>window.store.getState().setView('home'));await fullRoad(page);
 await page.getByLabel('Ordinary actionable open count',{exact:true}).waitFor({timeout:5000}).catch(async error=>{
  throw Error(error.message+'; offline App state '+JSON.stringify(await page.evaluate(()=>({
   store:{view:window.store.getState().view,loading:window.store.getState().loading,error:window.store.getState().error,tree:window.store.getState().tree.length},
   snapshot:window.runtime.recoveryHolds.snapshot(),body:document.body.innerText
  }))),{cause:error});
 });
 assert.equal(await page.getByLabel('Ordinary actionable open count',{exact:true}).innerText(),'—');
 assert.equal(await page.locator('.rv-empty').innerText(),'Refresh recovery status before acting.');
 assert.equal(await page.getByText(/All clear/).count(),0,'Unavailable evidence was presented as completed work');
 const afterEdit=mutationCount();const denied=await page.evaluate(async taskId=>{try{await window.store.getState().updateTask(taskId,{title:'Offline must not change'})}catch(error){return error.message}},id(104));
 assert.ok(denied);assert.equal(mutationCount(),afterEdit);assert.equal(await page.evaluate(()=>localStorage.getItem('rm-task-edit-v1:'+window.fixtures.A)),null);
}, {app:true}));
