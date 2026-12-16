import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {writeFile,readFile,mkdtemp,mkdir,cp,rm} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {join,dirname} from 'node:path';
import {createServer} from 'vite';
import {chromium} from 'playwright';
import {prepareClientCandidate} from '../prepare-client-candidate.mjs';

const repository=fileURLToPath(new URL('../../',import.meta.url));
let workspace,root;
const id=n=>'fa5a0000-0000-4000-8000-'+String(n).padStart(12,'0');
const A=id(1),B=id(2),stamp='2026-12-03T00:00:00Z';
const states=['held','unresolved','conflict','paired-review-required'];
const copy=value=>structuredClone(value);
const offset=owner=>owner===A?0:1000;
const taskId=(owner,n)=>id(n+offset(owner));
function task(owner,n,title,tags=[],kind='task',parent_id=null){return {
 id:taskId(owner,n),user_id:owner,parent_id,title,tags,kind,done:false,position:n,expanded:true,
 streak:0,streak_day:null,created_at:stamp,updated_at:stamp,
};}
function view(owner){
 const prefix=owner===A?'A':'B',parent=taskId(owner,114),today=new Date().toISOString().slice(0,10);
 return {
  roadmap_tasks:[
   ...states.map((state,i)=>task(owner,110+i,prefix+' original root '+(i+1),['dx'],'group')),
   ...states.map((state,i)=>task(owner,100+i,prefix+' protected '+state,i===0?['dx']:['wf'],'task',taskId(owner,110+i))),
   task(owner,114,prefix+' ordinary folder',['dx'],'group'),
   task(owner,115,prefix+' destination folder',['dx'],'group'),
   task(owner,104,prefix+' native task',['dx'],'task',parent),
   task(owner,105,prefix+' daily task',['dx','daily-routine'],'task',parent),
   task(owner,106,prefix+' inbox task',['dx','parked'],'task',parent),
   task(owner,107,prefix+' task with history',['dx'],'task',parent),
  ],
  roadmap_task_resources:[
   {id:taskId(owner,800),user_id:owner,task_id:taskId(owner,104),label:'Synthetic reference one',url:'https://example.invalid/one',kind:'web',position:0,created_at:stamp},
   {id:taskId(owner,801),user_id:owner,task_id:taskId(owner,104),label:'Synthetic reference two',url:'https://example.invalid/two',kind:'web',position:1,created_at:stamp},
   {id:taskId(owner,802),user_id:owner,task_id:taskId(owner,107),label:'Historical link',url:'https://example.invalid/history',kind:'web',position:0,created_at:stamp},
  ],
  roadmap_daily_logs:[{id:taskId(owner,810),user_id:owner,task_id:taskId(owner,107),log_date:today,context:null,duration_minutes:12,notes:'Retained historical note 日本語',created_at:stamp}],
  roadmap_study_sessions:[{id:taskId(owner,820),user_id:owner,task_id:taskId(owner,107),day_key:today,source:'roadmap',started_at:stamp,completed_at:stamp,duration_min:12,feedback:{keep:'original feedback'},verification:'manual',created_at:stamp}],
  roadmap_comparisons:[],roadmap_comparison_items:[],roadmap_user_settings:[],roadmap_role_locations:[],
 };
}
function projection(owner){return {owner_id:owner,qualified:false,revision:(owner===A?'a':'b').repeat(64),
 records:states.map((state,i)=>({task_id:taskId(owner,100+i),state,row_digest:String(i+1).repeat(64)}))};}
const candidate=page=>page.getByRole('status',{name:'Client candidate status'});
async function ready(page){await page.waitForFunction(()=>window.candidate?.candidateAccountSnapshot().canWrite===true,{},{timeout:15000});}
async function refresh(page){
 await page.getByRole('button',{name:'Refresh account data',exact:true}).click();await ready(page);
}
// The focus road is the home screen; the old home lives behind Menu > Full road.
// dispatchEvent leaves the lane prompt unanswered, so no check-in is written.
async function fullRoad(page){await page.getByRole('navigation',{name:'Focus road'}).getByRole('button',{name:'Menu',exact:true}).dispatchEvent('click');await page.getByRole('button',{name:/^Full road/}).dispatchEvent('click');}
async function editor(page){
 await page.getByRole('tab',{name:'Plan',exact:true}).click();
 const section=page.locator('details.client-task-editor');
 if(await section.getAttribute('open')===null)await section.getByText('Edit task folders',{exact:true}).click();
 return section;
}
const rowByTitle=(page,title)=>page.locator('.client-task-editor .row').filter({has:page.locator('.title-c',{hasText:title})});
const queued=page=>page.evaluate(()=>Object.fromEntries(Object.keys(localStorage).filter(key=>/^rm-(task-edit|task-create|structure|session-action|daily-log)-v1:/.test(key)).sort().map(key=>[key,localStorage.getItem(key)])));
const mutationRequests=backend=>backend.requests.filter(row=>row.method==='POST'&&row.name!=='ga_roadmap_recovery_hold_projection');
async function until(check){
 const deadline=Date.now()+10000;
 while(!check()){if(Date.now()>=deadline)throw Error('Timed out waiting for the synthetic transport');await new Promise(resolve=>setTimeout(resolve,20));}
}

before(async()=>{
 // Independent source/output prevents a review build from replacing the files
 // beneath a running browser. It uses the exact same verified composition.
 workspace=await mkdtemp(join(repository,'.staging/client-browser-source-'));
 const baseline=JSON.parse(await readFile(new URL('../client/source-baseline.json',import.meta.url),'utf8'));
 for(const file of Object.keys(baseline.runtime)){
  await mkdir(dirname(join(workspace,file)),{recursive:true});await cp(join(repository,file),join(workspace,file));
 }
 root=await prepareClientCandidate(workspace);
});
after(async()=>{if(workspace)await rm(workspace,{recursive:true,force:true});});

test('generated index starts signed out with local assets and no external requests',async()=>{
 let server,browser;const external=[],errors=[];
 try{
  server=await createServer({root,configFile:join(root,'vite.config.ts'),server:{host:'127.0.0.1',port:0}});await server.listen();
  const origin='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({headless:true,...(process.env.ROADMAP_TEST_CHROMIUM?{executablePath:process.env.ROADMAP_TEST_CHROMIUM}:{})});
  const context=await browser.newContext();
  await context.route('**/*',async route=>{
   if(new URL(route.request().url()).origin===origin)return route.continue();
   external.push(route.request().url());return route.abort('blockedbyclient');
  });
  const page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',error=>errors.push(error.message));
  await page.goto(origin+'/');await page.getByRole('heading',{name:'Sign in to Roadmap',exact:true}).waitFor();
  await page.waitForLoadState('networkidle');
  assert.equal(await page.getByRole('textbox',{name:'Email',exact:true}).isVisible(),true);
  assert.equal(await page.locator('.client-task-editor').count(),0);
  assert.match(await page.locator('body').innerText(),/local test service/);
  assert.doesNotMatch(await page.locator('body').innerText(),/anon-readable|Connected to Akatsuki|Continue without syncing/);
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
 }finally{await browser?.close();await server?.close();}
});

// Actual App, SDK/fetch, candidate lifecycle, checked controllers and storage.
// Only auth identity and the isolated loopback server are synthetic. No live
// endpoint can pass either the candidate boundary or this transport allowlist.
async function fixture(work){
 const file='client-candidate-'+randomUUID()+'.html',path=join(root,file);
 const backend={views:{[A]:view(A),[B]:view(B)},requests:[],blocked:[],receipts:new Map(),modes:new Map(),deferred:[],deferRead:false,missingCount:false,tick:0};
 const nextStamp=()=>new Date(Date.parse(stamp)+(++backend.tick)*1000).toISOString();
 const apply=(owner,name,args)=>{
  const data=backend.views[owner],key=owner+':'+name+':'+args.p_request_id;
  if(backend.receipts.has(key))return {...copy(backend.receipts.get(key)),replayed:true};
  let result;
  if(name==='ga_roadmap_edit_tasks'){
   const rows=args.p_tasks.map(target=>{
    const row=data.roadmap_tasks.find(row=>row.id===target.id);
    assert.ok(row,'Edit target must belong to the bearer owner');assert.equal(row.updated_at,target.expected_updated_at);
    Object.assign(row,copy(target.patch),{updated_at:nextStamp()});return copy(row);
   });result={request_id:args.p_request_id,replayed:false,tasks:rows};
  }else if(name==='ga_roadmap_create_tasks'){
   const payload=args.p_payload;assert.equal(payload.kind,'task');assert.equal(payload.items.length,1);
   assert.ok(data.roadmap_tasks.some(row=>row.id===payload.parent_id&&row.kind==='group'));
   const item=payload.items[0];assert.ok(!data.roadmap_tasks.some(row=>row.id===item.id));
   const row={...task(owner,999,item.title,item.tags,'task',payload.parent_id),id:item.id,updated_at:nextStamp()};
   data.roadmap_tasks.push(row);result={request_id:args.p_request_id,replayed:false,tasks:[copy(row)]};
  }else if(name==='ga_roadmap_structure'){
   const payload=args.p_payload,ids=payload.tasks.map(target=>target.id);
   for(const target of payload.tasks){const row=data.roadmap_tasks.find(row=>row.id===target.id);assert.ok(row);assert.equal(row.updated_at,target.expected_updated_at);}
   if(payload.kind==='delete'){
    data.roadmap_tasks=data.roadmap_tasks.filter(row=>!ids.includes(row.id));
    data.roadmap_task_resources=data.roadmap_task_resources.filter(row=>!ids.includes(row.task_id));
    for(const table of ['roadmap_daily_logs','roadmap_study_sessions','roadmap_comparisons'])data[table]=data[table].map(row=>ids.includes(row.task_id)?{...row,task_id:null}:row);
    result={request_id:args.p_request_id,replayed:false,kind:'delete',tasks:[],deleted_ids:ids};
   }else{
    const rows=[];
    if(payload.folder){const folder={...task(owner,998,payload.folder.title,payload.folder.tags,'group',payload.folder.parent_id),id:payload.folder.id,updated_at:nextStamp()};data.roadmap_tasks.push(folder);rows.push(copy(folder));}
    for(const target of payload.tasks){const row=data.roadmap_tasks.find(row=>row.id===target.id);Object.assign(row,{parent_id:target.parent_id,position:target.position,updated_at:nextStamp()});rows.push(copy(row));}
    result={request_id:args.p_request_id,replayed:false,kind:'move',tasks:rows,deleted_ids:[]};
   }
  }else if(name==='ga_roadmap_set_daily_task'){
   const row=data.roadmap_tasks.find(row=>row.id===args.p_task_id);assert.ok(row?.tags.includes('daily-routine'));assert.equal(row.updated_at,args.p_expected_updated_at);
   Object.assign(row,{done:args.p_done,updated_at:nextStamp(),streak:args.p_done?1:0,streak_day:args.p_done?args.p_day_key:null});
   const session={id:taskId(owner,821),user_id:owner,task_id:row.id,day_key:args.p_day_key,source:'roadmap',started_at:stamp,completed_at:args.p_done?row.updated_at:null,duration_min:null,feedback:{},verification:'manual',created_at:stamp};
   data.roadmap_study_sessions=[...data.roadmap_study_sessions.filter(old=>old.id!==session.id),session];
   result={request_id:args.p_request_id,replayed:false,task:copy(row),session:copy(session)};
  }else if(name==='ga_roadmap_add_log'){
   const entry={...copy(args.p_entry),id:args.p_entry_id,user_id:owner,created_at:nextStamp()};
   data.roadmap_daily_logs.push(entry);result={request_id:args.p_request_id,replayed:false,entry};
  }else throw Error('Unreviewed fixture mutation '+name);
  backend.receipts.set(key,copy(result));return result;
 };
 await writeFile(path,`<div id="root"></div><script type="module">
 import React from 'react';import {createRoot} from 'react-dom/client';import {supabase} from '/src/lib/supabase.ts';import '/src/index.css';
 await supabase.auth.getSession();
 window.owner=sessionStorage.getItem('candidate-test-owner')||'${A}';window.tokenGeneration=0;
 const listeners=new Set();
 const session=()=>window.owner?{user:{id:window.owner,is_anonymous:false,email:'synthetic@example.invalid'},access_token:'synthetic:'+window.owner+':'+window.tokenGeneration}:null;
 supabase.auth.getSession=async()=>({data:{session:session()},error:null});
 supabase.auth.onAuthStateChange=callback=>{listeners.add(callback);queueMicrotask(()=>{if(listeners.has(callback))callback('INITIAL_SESSION',session())});return {data:{subscription:{unsubscribe(){listeners.delete(callback)}}}}};
 window.authChange=owner=>{window.owner=owner;sessionStorage.setItem('candidate-test-owner',owner||'');for(const callback of listeners)callback(owner?'SIGNED_IN':'SIGNED_OUT',session())};
 window.refreshToken=()=>{window.tokenGeneration++;for(const callback of listeners)callback('TOKEN_REFRESHED',session())};
 window.setOnline=online=>{Object.defineProperty(navigator,'onLine',{value:online,configurable:true});window.dispatchEvent(new Event(online?'online':'offline'))};
 const [{default:App},{useStore},candidate,holds]=await Promise.all([import('/src/App.tsx'),import('/src/store/useStore.ts'),import('/src/lib/client-runtime.ts'),import('/src/store/recovery-hold-sync.ts')]);
 window.store=useStore;window.candidate=candidate;window.holds=holds;
 useStore.setState({view:'plan',theme:'trailhead'});
 createRoot(document.getElementById('root')).render(React.createElement(App));window.ready=true;
 </script>`);
 let server,browser;const errors=[];
 try{
  server=await createServer({root,configFile:join(root,'vite.config.ts'),server:{host:'127.0.0.1',port:0}});await server.listen();
  const origin='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({headless:true,...(process.env.ROADMAP_TEST_CHROMIUM?{executablePath:process.env.ROADMAP_TEST_CHROMIUM}:{})});
  const context=await browser.newContext({viewport:{width:1240,height:900},timezoneId:'UTC'});
  await context.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url());
   if(url.origin===origin)return route.continue();
   if(url.origin!=='http://127.0.0.1:54321'){backend.blocked.push(request.url());return route.abort('blockedbyclient');}
   const name=url.pathname.split('/').at(-1),method=request.method(),headers=request.headers();
   const respond=(data,status=200,extra={})=>route.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*','access-control-expose-headers':'Content-Range,Range-Unit',...extra},body:JSON.stringify(data)});
   if(method==='OPTIONS')return respond(null,200,{'access-control-allow-headers':'*'});
   const args=method==='POST'?request.postDataJSON():null,owner=headers.authorization?.split(':')[1];
   backend.requests.push({name,method,args:copy(args),owner,authorization:headers.authorization,query:url.search});
   if(![A,B].includes(owner)){backend.blocked.push('Missing owner token');return respond({code:'42501',message:'Synthetic signed owner required'},403);}
   if(name==='ga_roadmap_recovery_hold_projection'&&method==='POST')return respond(projection(owner));
   if(method==='GET'&&Object.hasOwn(backend.views[owner],name)){
    assert.equal(url.searchParams.get('user_id'),'eq.'+owner,'Every owner snapshot read must filter its signed owner');
    const rows=copy(backend.views[owner][name]);
    const extra=backend.missingCount?{}:{'content-range':rows.length?'0-'+(rows.length-1)+'/'+rows.length:'*/0'};
    if(backend.deferRead&&name==='roadmap_tasks'){
     backend.deferRead=false;await new Promise(resolve=>backend.deferred.push({kind:'read',owner,release:async()=>{await respond(rows,200,extra);resolve();}}));return;
    }
    return respond(rows,200,extra);
   }
   if(method==='POST'&&['ga_roadmap_edit_tasks','ga_roadmap_create_tasks','ga_roadmap_structure','ga_roadmap_set_daily_task','ga_roadmap_add_log'].includes(name)){
    const mode=backend.modes.get(name);
    if(mode==='deny')return respond({code:'42501',message:'Synthetic permission denied'},403);
    if(mode==='hold'){
     await new Promise(resolve=>backend.deferred.push({kind:'write',owner,release:async()=>{await respond(apply(owner,name,args));resolve();}}));return;
    }
    const result=apply(owner,name,args);
    if(mode==='lost')return respond({code:'503',message:'Synthetic reply lost after commit'},503);
    return respond(result);
   }
   backend.blocked.push(method+' '+url.pathname);return respond({code:'TEST_UNEXPECTED_ROUTE',message:'Unexpected fixture route'},500);
  });
  const page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',error=>errors.push(error.message));
  page.on('dialog',dialog=>void dialog.accept());
  await page.goto(origin+'/'+file);await page.waitForFunction(()=>window.ready===true).catch(error=>{throw Error(error.message+'; fixture bootstrap '+JSON.stringify({errors,blocked:backend.blocked,requests:backend.requests}),{cause:error});});
  await ready(page).catch(async error=>{throw Error(error.message+'; '+JSON.stringify(await page.evaluate(()=>({candidate:window.candidate?.candidateAccountSnapshot(),error:window.store?.getState().error})))+'; '+JSON.stringify({errors,requests:backend.requests,blocked:backend.blocked}),{cause:error});});
  await work(page,backend,context);
  assert.deepEqual(backend.blocked,[],'Candidate attempted an external URL or unchecked route');assert.deepEqual(errors,[]);
 }finally{
  for(const pending of backend.deferred.splice(0))await pending.release().catch(()=>{});
  await browser?.close();await server?.close();await rm(path,{force:true});
 }
}

test('candidate actual App exposes supported editing and explains unavailable controls without writes',async()=>fixture(async(page,backend)=>{
 const before=copy(backend.views[A]);await editor(page);
 const native=rowByTitle(page,'A native task'),daily=rowByTitle(page,'A daily task');
 assert.equal(await native.getByRole('button',{name:'Mark as done',exact:true}).isDisabled(),true);
 assert.match(await native.getByRole('button',{name:'Mark as done',exact:true}).getAttribute('title'),/checked server route/);
 assert.equal(await daily.getByRole('button',{name:'Mark as done',exact:true}).isEnabled(),true);
 assert.equal(await native.getByRole('button',{name:'Delete A native task',exact:true}).isEnabled(),true);
 assert.equal(await native.getByRole('button',{name:'Reminder schedule and status for A native task'}).isDisabled(),true);
 for(let i=0;i<4;i++)assert.equal(await page.getByRole('button',{name:'Delete group A original root '+(i+1),exact:true}).isDisabled(),true);
 const protectedRow=rowByTitle(page,'A protected held');assert.equal(await protectedRow.getByRole('button',{name:'Delete A protected held',exact:true}).isDisabled(),true);
 const firstGroup=page.locator('.client-task-editor .group').filter({has:page.locator('.ghead h2',{hasText:'A original root 1'})}).first();
 await firstGroup.locator('.ghead').first().click();assert.equal(await protectedRow.count(),0);
 await firstGroup.locator('.ghead').first().click();assert.equal(await protectedRow.count(),1);
 await page.getByRole('button',{name:'Settings',exact:true}).click();
 const settings=page.getByRole('dialog');assert.equal(await settings.getByRole('button',{name:'Places',exact:true}).isDisabled(),true);
 assert.equal(await settings.getByRole('button',{name:'Appearance',exact:true}).isEnabled(),true);
 await settings.getByRole('button',{name:'Close settings',exact:true}).click();
 await page.getByRole('button',{name:/Capture/}).click();
 const capture=page.getByRole('dialog',{name:'Quick capture'});await capture.getByRole('textbox',{name:'Capture a task'}).fill('Keep my typed synthetic draft');
 await capture.getByRole('textbox',{name:'Capture a task'}).press('Enter');assert.equal(await capture.getByRole('button',{name:'Add',exact:true}).isDisabled(),true);
 await capture.getByRole('button',{name:'Done',exact:true}).click();await page.getByRole('button',{name:/Capture/}).click();
 assert.equal(await capture.getByRole('textbox',{name:'Capture a task'}).inputValue(),'Keep my typed synthetic draft');await capture.getByRole('button',{name:'Done',exact:true}).click();
 await page.getByRole('tab',{name:'Home',exact:true}).click();await fullRoad(page);
 await page.getByRole('button',{name:'Resources for "A native task" (2)'}).first().click();
 const resources=page.getByRole('menu',{name:'Resources for A native task'});assert.equal(await resources.getByRole('button',{name:'Remove Synthetic reference one'}).isDisabled(),true);
 assert.equal(await resources.getByRole('button',{name:'＋ Add link'}).isDisabled(),true);
 assert.equal(await page.getByRole('button',{name:'Delete log entry'}).isDisabled(),true);
 assert.deepEqual(mutationRequests(backend),[]);assert.deepEqual(await queued(page),{});assert.deepEqual(backend.views[A],before);
}));

test('candidate actual App confirms ordinary rename, explicit-parent create, folder move, deletion and daily actions',async()=>fixture(async(page,backend)=>{
 const preserved=copy(backend.views[A].roadmap_tasks.filter(row=>[100,101,102,103,110,111,112,113].some(n=>row.id===id(n))));
 const oldHistory=copy({log:backend.views[A].roadmap_daily_logs[0],session:backend.views[A].roadmap_study_sessions[0]});
 await editor(page);await rowByTitle(page,'A native task').locator('.title-c').dblclick();
 await page.getByRole('textbox',{name:'Task name',exact:true}).fill('A renamed native task');await page.getByRole('button',{name:'Save task name',exact:true}).click();
 await page.waitForFunction(task=>window.store.getState().tree.find(row=>row.id===task)?.title==='A renamed native task',id(104));
 await refresh(page);await editor(page);
 const ordinary=page.locator('.client-task-editor .group').filter({has:page.locator('.ghead h2',{hasText:'A ordinary folder'})}).first();
 await ordinary.getByRole('button',{name:'+ add task',exact:true}).click();await ordinary.getByRole('textbox',{name:'New task name'}).fill('A newly created task');
 await ordinary.getByRole('button',{name:'Add task',exact:true}).click();await page.waitForFunction(()=>window.store.getState().tree.some(row=>row.title==='A newly created task'));
 const created=backend.views[A].roadmap_tasks.find(row=>row.title==='A newly created task');assert.equal(created.parent_id,id(114));await refresh(page);
 await page.getByRole('tab',{name:/^Inbox/}).click();await page.getByRole('combobox',{name:'Move to folder',exact:true}).selectOption(id(115));
 await page.waitForFunction(ids=>window.store.getState().tree.find(row=>row.id===ids.task)?.parent_id===ids.parent,{task:id(106),parent:id(115)});await refresh(page);
 await editor(page);await rowByTitle(page,'A task with history').getByRole('button',{name:'Delete A task with history',exact:true}).click();
 assert.ok(backend.views[A].roadmap_tasks.some(row=>row.id===id(107)),'Reviewing a deletion must not send it');
 await page.getByRole('button',{name:'Confirm deletion',exact:true}).click();await page.waitForFunction(task=>!window.store.getState().tree.some(row=>row.id===task),id(107));
 assert.deepEqual(backend.views[A].roadmap_daily_logs[0],{...oldHistory.log,task_id:null});assert.deepEqual(backend.views[A].roadmap_study_sessions[0],{...oldHistory.session,task_id:null});
 assert.equal(backend.views[A].roadmap_task_resources.some(row=>row.task_id===id(107)),false);await refresh(page);
 await editor(page);await rowByTitle(page,'A daily task').getByRole('button',{name:'Mark as done',exact:true}).click();
 await page.waitForFunction(task=>window.store.getState().tree.find(row=>row.id===task)?.done===true,id(105));await refresh(page);
 await page.getByRole('tab',{name:'Home',exact:true}).click();await fullRoad(page);await page.getByRole('button',{name:'+ log something',exact:true}).click();
 await page.getByRole('combobox',{name:'Task',exact:true}).selectOption(id(104));await page.getByRole('spinbutton',{name:'Duration in minutes'}).fill('18');
 await page.getByRole('textbox',{name:'Notes',exact:true}).fill('Synthetic checked log');await page.getByRole('button',{name:'Log',exact:true}).click();
 await page.waitForFunction(()=>window.store.getState().log.some(row=>row.notes==='Synthetic checked log'));
 assert.deepEqual(await queued(page),{});
 assert.deepEqual(backend.views[A].roadmap_tasks.filter(row=>preserved.some(old=>old.id===row.id)),preserved);
 assert.deepEqual(new Set(mutationRequests(backend).map(row=>row.name)),new Set(['ga_roadmap_edit_tasks','ga_roadmap_create_tasks','ga_roadmap_structure','ga_roadmap_set_daily_task','ga_roadmap_add_log']));
}));

test('uncertain native save keeps exact retry through offline, reload and explicit receipt replay',async()=>fixture(async(page,backend)=>{
 backend.modes.set('ga_roadmap_edit_tasks','lost');await editor(page);await rowByTitle(page,'A native task').locator('.title-c').dblclick();
 await page.getByRole('textbox',{name:'Task name',exact:true}).fill('A saved once on server');await page.getByRole('button',{name:'Save task name',exact:true}).click();
 await page.getByText('Task save was not confirmed. Original edits stay saved.',{exact:true}).first().waitFor();
 const saved=await queued(page);assert.equal(Object.keys(saved).length,1);const sent=copy(mutationRequests(backend)[0]);
 assert.equal(await page.evaluate(task=>window.store.getState().tree.find(row=>row.id===task).title,id(104)),'A native task');
 await page.evaluate(()=>window.setOnline(false));await page.waitForFunction(()=>window.candidate.candidateAccountSnapshot().status==='offline');
 assert.match(await candidate(page).innerText(),/Offline/);assert.equal(await page.getByRole('textbox',{name:'Task name',exact:true}).inputValue(),'A saved once on server');
 assert.equal(await page.evaluate(task=>window.store.getState().tree.find(row=>row.id===task).title,id(104)),'A native task');
 await page.getByRole('button',{name:'Retry task edits',exact:true}).click();assert.equal(mutationRequests(backend).length,1);assert.deepEqual(await queued(page),saved);
 await page.evaluate(()=>window.setOnline(true));await page.waitForFunction(()=>window.candidate.candidateAccountSnapshot().status==='stale');
 assert.equal(mutationRequests(backend).length,1);assert.deepEqual(await queued(page),saved);
 backend.modes.delete('ga_roadmap_edit_tasks');await page.reload();await ready(page);assert.deepEqual(await queued(page),saved);
 assert.equal(mutationRequests(backend).length,1,'Reload must not automatically resend the saved request');
 await page.getByRole('button',{name:'Retry task edits',exact:true}).click();await page.waitForFunction(owner=>!localStorage.getItem('rm-task-edit-v1:'+owner),A);
 assert.equal(mutationRequests(backend).length,2);assert.deepEqual(mutationRequests(backend)[1].args,sent.args);assert.equal(backend.receipts.size,1);
 assert.equal(backend.views[A].roadmap_tasks.filter(row=>row.id===id(104)).length,1);
}));

test('protected or mixed work is refused before local tree changes, durable prepare or transport',async()=>fixture(async(page,backend)=>{
 const before=await page.evaluate(()=>JSON.stringify(window.store.getState().tree)),saved=await queued(page),calls=mutationRequests(backend).length;
 const errors=await page.evaluate(async ids=>{
  const state=window.store.getState(),attempt=fn=>Promise.resolve().then(fn).then(()=>null,error=>error.message);
  const errors=[];
  errors.push(await attempt(()=>state.updateTask(ids.held,{title:'Forbidden title'})));
  errors.push(await attempt(()=>state.deleteTask(ids.root)));
  errors.push(await attempt(()=>state.updateTasks([{id:ids.native,patch:{title:'Mixed native'}},{id:ids.held,patch:{title:'Mixed held'}}])));
  return errors;
 },{held:id(100),root:id(110),native:id(104)});
 assert.ok(errors.every(message=>typeof message==='string'&&/recovery|hold|protected|checked|read-only/i.test(message)),JSON.stringify(errors));assert.equal(await page.evaluate(()=>JSON.stringify(window.store.getState().tree)),before);
 assert.deepEqual(await queued(page),saved);assert.equal(mutationRequests(backend).length,calls);
}));

test('actual App rejects a delayed A read through A to B to A and requires an explicit safe reload',async()=>fixture(async(page,backend)=>{
 backend.deferRead=true;await page.getByRole('button',{name:'Refresh account data',exact:true}).click();
 await page.waitForFunction(()=>window.candidate.candidateAccountSnapshot().status==='loading');
 await until(()=>backend.deferred.some(row=>row.kind==='read'));
 await page.evaluate(owner=>window.authChange(owner),B);await page.evaluate(owner=>window.authChange(owner),A);
 await page.waitForFunction(()=>window.candidate.candidateAccountSnapshot().status==='reload-required');
 const pending=backend.deferred.shift();await pending.release();
 await page.waitForFunction(()=>window.store.getState().tree.length===0);
 assert.equal(await page.getByText('A native task',{exact:true}).isVisible(),false);assert.equal(await page.getByText('B native task',{exact:true}).isVisible(),false);
 assert.equal(await page.evaluate(()=>window.candidate.candidateAccountSnapshot().canWrite),false);
 await page.reload();await ready(page);assert.ok(await page.evaluate(owner=>window.store.getState().tree.every(row=>row.user_id===owner),A));
}));

test('late native reply cannot alter the new account or erase the original account retry',async()=>fixture(async(page,backend)=>{
 backend.modes.set('ga_roadmap_edit_tasks','hold');await editor(page);await rowByTitle(page,'A native task').locator('.title-c').dblclick();
 await page.getByRole('textbox',{name:'Task name',exact:true}).fill('A private pending title');await page.getByRole('button',{name:'Save task name',exact:true}).click();
 await page.waitForFunction(owner=>localStorage.getItem('rm-task-edit-v1:'+owner)!==null,A);
 await until(()=>backend.deferred.some(row=>row.kind==='write'));
 const saved=await queued(page);await page.evaluate(owner=>window.authChange(owner),B);
 await page.waitForFunction(()=>window.candidate.candidateAccountSnapshot().status==='reload-required');
 const pending=backend.deferred.shift();await pending.release();assert.deepEqual(await queued(page),saved);
 assert.equal(await page.getByText('A private pending title',{exact:true}).isVisible(),false);
 backend.modes.delete('ga_roadmap_edit_tasks');await page.reload();await ready(page);await editor(page);
 assert.equal(await rowByTitle(page,'B native task').count(),1);assert.equal(await rowByTitle(page,'A native task').count(),0);
 assert.equal(await page.getByRole('button',{name:'Retry task edits',exact:true}).count(),0);assert.deepEqual(await queued(page),saved);
 assert.ok(await page.evaluate(owner=>window.store.getState().tree.every(row=>row.user_id===owner),B));
}));

test('incomplete owner snapshot retires actionable UI while retaining the current account records',async()=>fixture(async(page,backend)=>{
 await editor(page);const before=await page.evaluate(()=>JSON.stringify(window.store.getState().tree));backend.missingCount=true;
 await page.getByRole('button',{name:'Refresh account data',exact:true}).click();
 await page.waitForFunction(()=>!window.candidate.candidateAccountSnapshot().canWrite&&window.candidate.candidateAccountSnapshot().status!=='loading');
 assert.equal(await page.evaluate(()=>JSON.stringify(window.store.getState().tree)),before);
 assert.equal(await rowByTitle(page,'A daily task').getByRole('button',{name:'Mark as done',exact:true}).isDisabled(),true);
 assert.deepEqual(await queued(page),{});assert.deepEqual(mutationRequests(backend),[]);
 backend.missingCount=false;await refresh(page);assert.equal(await rowByTitle(page,'A daily task').getByRole('button',{name:'Mark as done',exact:true}).isEnabled(),true);
}));
