import {test} from 'node:test';
import assert from 'node:assert/strict';
import {writeFile,rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {chromium} from 'playwright';
import {prepareRecoveryHolds} from '../prepare-recovery-holds.mjs';

const root=fileURLToPath(new URL('../../.staging/recovery-hold-fixture/',import.meta.url));
const id=n=>'ad2d0000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(1),stamp='2026-12-03T00:00:00Z';
const task=(n,title,tags=[],parent=20,kind='task')=>({id:id(n),user_id:owner,parent_id:parent===null?null:id(parent),title,tags,kind,
 done:false,expanded:true,position:n,streak:4,streak_day:null,created_at:stamp,updated_at:stamp});
const tasks=[...Array.from({length:4},(_,i)=>task(20+i,'Preserved folder '+(i+1),[],null,'group')),
 task(11,'Preserved <script>literal text</script>'),task(12,'Unresolved original',['wf']),task(13,'Conflicting evidence',['wf']),
 task(14,'Legacy link for review',['wf']),task(15,'Native task',[],21)];
const states=['held','unresolved','conflict','paired-review-required'];
const projection={owner_id:owner,qualified:false,revision:'a'.repeat(64),records:states.map((state,i)=>({task_id:id(11+i),state,row_digest:String(i+1).repeat(64)}))};
const completion={version:1,owner,requestId:id(99),taskId:id(90),suggestionId:null};
const safeJson=value=>JSON.stringify(value).replaceAll('<','\\u003c');
let prepared;

async function fixture(work,{completionMode=false,folderMode=false}={}){
 prepared??=prepareRecoveryHolds();await prepared;
 const path=root+'recovery-hold-test.html';
 await writeFile(path,`<div id="root"></div><script type="module">
 import React from 'react';import {createRoot} from 'react-dom/client';import {DndContext} from '@dnd-kit/core';
 import {useStore} from '/src/store/useStore.ts';import {supabase} from '/src/lib/supabase.ts';
 import {TaskRow} from '/src/features/tree/TaskRow.tsx';import {RecoveryHoldPanel} from '/src/store/RecoveryHoldPanel.tsx';
 import {Group} from '/src/features/tree/Group.tsx';
 import {useRecoveryAccountBlocked} from '/src/store/recovery-hold-view.ts';
 import {TaskEditRecovery} from '/src/store/TaskEditRecovery.tsx';import {CompletionRecovery} from '/src/store/CompletionRecovery.tsx';
 import {recoveryHolds,bindRecoveryTaskSnapshot,refreshRecoveryHolds} from '/src/store/recovery-hold-sync.ts';
 import {taskEdits,retryTaskEdits,discardTaskEdits} from '/src/store/task-edit-sync.ts';import {structures,retryStructure} from '/src/store/structure-sync.ts';
 import {sessionActions,startSession} from '/src/store/studySessions.ts';import {dailyResets} from '/src/store/daily-reset-sync.ts';
 import {dailyLogs,retryDailyLog} from '/src/store/daily-log-sync.ts';import {comparisonEdits,comparisonImports} from '/src/store/compareSync.ts';
 import {completions,retryCompletion,registerCompletionView} from '/src/store/completion-sync.ts';
 import {openTaskReminder} from '/src/lib/taskReminders.ts';
 await supabase.auth.getSession();
 const id=n=>'ad2d0000-0000-4000-8000-'+String(n).padStart(12,'0'),owner=id(1),tree=${safeJson(tasks)};
 window.owner=owner;window.completionViews=0;
 supabase.auth.getSession=async()=>({error:null,data:{session:{user:{id:window.owner},access_token:'synthetic-owner-token'}}});
 const bind=next=>{for(const queue of [taskEdits,structures,sessionActions,dailyResets,dailyLogs,comparisonEdits,comparisonImports,completions])queue.bind(next);recoveryHolds.bind(next)};
 bind(owner);
 const resources=[{id:id(40),task_id:id(11),label:'Keep reference',url:'https://example.invalid/study',kind:'web',position:0,created_at:'${stamp}'},
  {id:id(50),task_id:id(15),label:'Native reference',url:'https://example.invalid/native',kind:'web',position:0,created_at:'${stamp}'}];
 const log=[{id:id(41),task_id:id(11),log_date:'2026-12-03',context:null,duration_minutes:20,notes:'Keep original notes',created_at:'${stamp}'},
  {id:id(51),task_id:id(15),log_date:'2026-12-03',context:null,duration_minutes:30,notes:'Keep native history',created_at:'${stamp}'}];
 const sessions=[{id:id(43),task_id:id(11),feedback:{proof:'Keep verification'},verification:'app'},
  {id:id(53),task_id:id(15),feedback:{proof:'Keep native verification'},verification:'app'}];
 const comparisons=[{id:id(42),task_id:id(11),title:'Keep comparison',weights:{},chosen_item:null,created_at:'${stamp}',updated_at:'${stamp}'},
  {id:id(52),task_id:id(15),title:'Keep native comparison',weights:{value:2},chosen_item:null,created_at:'${stamp}',updated_at:'${stamp}'}];
 useStore.setState({tree,resources,log,sessions,comparisons,loading:false,initialized:true});
 bindRecoveryTaskSnapshot(owner,tree);
 registerCompletionView(()=>window.completionViews++);
 if(localStorage.getItem('fixture-initialized')!=='true'){
  localStorage.setItem('offline-pack-proof','retained lesson pack');
  localStorage.setItem('rm-ak-pending-done','retained legacy evidence');
  ${completionMode?`localStorage.setItem('rm-completion-v1:'+owner+':'+id(90),${safeJson(JSON.stringify(completion))});`:''}
  localStorage.setItem('fixture-initialized','true');
 }
 completions.notify();
 await refreshRecoveryHolds();
 window.state=()=>useStore.getState();
 window.evidence=()=>{const s=useStore.getState();return {tree:s.tree,resources:s.resources,log:s.log,sessions:s.sessions,comparisons:s.comparisons}};
 window.saved=()=>Object.fromEntries(Object.keys(localStorage).sort().map(k=>[k,localStorage.getItem(k)]));
 window.refresh=()=>refreshRecoveryHolds().then(()=>'',e=>e.message);
 window.switchAccount=()=>{window.owner=id(2);bind(id(2))};
 window.seedQueued=()=>{const p={version:1,owner,requestId:id(80),tasks:[{id:id(11),expectedUpdatedAt:'${stamp}',patch:{title:'Original queued rename'}}]};
  localStorage.setItem('rm-task-edit-v1:'+owner,JSON.stringify(p));taskEdits.notify();return localStorage.getItem('rm-task-edit-v1:'+owner)};
 window.retryQueued=()=>retryTaskEdits(taskEdits.list()[0]).then(()=>'',e=>e.message);
 window.prepareMutableEdit=()=>{window.mutableIntent=taskEdits.prepare([{id:id(15),expectedUpdatedAt:'${stamp}',patch:{title:'Immutable original native rename'}}]);return structuredClone(window.mutableIntent)};
 window.runMutableEdit=()=>retryTaskEdits(window.mutableIntent).then(()=>'',e=>e.message);
 window.prepareNativeComparison=()=>comparisonEdits.prepare(id(52),'${stamp}',{weights:{value:3}});
 window.retryNativeComparison=()=>useStore.getState().setCompareWeights(id(52),{value:3}).then(()=>useStore.getState().error||'',e=>e.message);
 window.pendingComparisons=()=>comparisonEdits.list();
 window.prepareNativeLog=()=>dailyLogs.prepare({task_id:id(15),log_date:'2026-12-03',context:'native check',duration_minutes:25,notes:'Retain original queued log'});
 window.retryNativeLog=()=>retryDailyLog(dailyLogs.list()[0]).then(()=>'',e=>e.message);
 window.pendingLogs=()=>dailyLogs.list();
 window.discardQueued=()=>{try{discardTaskEdits(taskEdits.list()[0]);return ''}catch(e){return e.message}};
 window.retryCompletion=()=>retryCompletion(completions.list()[0],false).then(()=>'',e=>e.message);
 window.pendingCompletion=()=>completions.list();
 window.pendingStructure=()=>structures.list();
 window.structureConfirmation=()=>structures.confirmation();
 window.retryStructure=()=>retryStructure(structures.list()[0]).then(()=>'',e=>e.message);
 window.prepareStructureDelete=numbers=>{try{const rows=useStore.getState().tree;
  structures.prepare({kind:'delete',tasks:numbers.map(n=>{const row=rows.find(t=>t.id===id(n));return {id:row.id,expected_updated_at:row.updated_at,label:row.title}})});return ''
 }catch(e){return e.message}};
 window.act=async name=>{useStore.setState({error:null});const s=useStore.getState();const calls={
  edit:()=>s.updateTask(id(11),{title:'Must stay unchanged'}),
  tags:()=>s.updateTask(id(11),{tags:['must-not-retag']}),
  toggle:()=>s.toggleTask(id(11)),
  delete:()=>s.deleteTask(id(11)),
  mixedDelete:()=>s.deleteTasks([id(15),id(11)]),
  nativeDelete:()=>s.deleteTask(id(15)),
  mixed:()=>s.updateTasks([{id:id(15),patch:{title:'Must stay native'}},{id:id(11),patch:{title:'Must stay held'}}]),
  ancestor:()=>s.deleteTask(id(20)),
  destination:()=>s.updateTask(id(15),{parent_id:id(11),position:0}),
  child:()=>s.addTask(id(11),'Must not add a child'),
  resource:()=>s.addResource(id(11),'Must not add','https://example.invalid/new'),
  resourceDelete:()=>s.deleteResource(id(40)),
  log:()=>s.addLog({task_id:id(11),log_date:'2026-12-03',duration_minutes:10,notes:'Must not add'}),
  logDelete:()=>s.deleteLog(id(41)),
  study:()=>startSession(id(11)),
  comparison:()=>s.setCompareWeights(id(42),{price:1}),
  reminder:()=>openTaskReminder(s.tree.find(t=>t.id===id(11))),
  native:()=>s.updateTask(id(15),{title:'Native confirmed'}),
  unresolved:()=>s.toggleTask(id(12)),conflict:()=>s.toggleTask(id(13)),paired:()=>s.toggleTask(id(14))
 };try{await calls[name]();return useStore.getState().error||''}catch(e){return e.message}};
 function Scene(){const rows=useStore(s=>s.tree),blocked=useRecoveryAccountBlocked();
  if(blocked)return React.createElement('main',{role:'alert'},'Account changed. Reload to review the current account.');
  return React.createElement(DndContext,{},React.createElement(RecoveryHoldPanel),
  ...(${folderMode}?rows.filter(t=>t.parent_id===null).map(row=>React.createElement(Group,{key:row.id,node:{...row,children:rows.filter(t=>t.parent_id===row.id).map(t=>({...t,children:[]}))},depth:0,dim:new Set()})):
   rows.filter(t=>t.kind==='task').map(task=>React.createElement(TaskRow,{key:task.id,task}))),React.createElement(TaskEditRecovery),React.createElement(CompletionRecovery))}
 createRoot(document.getElementById('root')).render(React.createElement(Scene));window.ready=true;
 </script>`);
 let server,browser;
 const control={projection:structuredClone(projection),calls:[],rows:structuredClone(tasks),projectionWait:null,structureWait:null,
  comparisonReplayTaskId:id(15),logReplayTaskId:id(15),completionReply:completionMode==='recorded'?'removed':'blocked'};
 try{
  server=await createServer({root,configFile:root+'vite.config.ts',server:{host:'127.0.0.1',port:0}});await server.listen();
  browser=await chromium.launch({headless:true,...(process.env.ROADMAP_TEST_CHROMIUM?{executablePath:process.env.ROADMAP_TEST_CHROMIUM}:{})});
  const context=await browser.newContext({timezoneId:'Asia/Tokyo'}),page=await context.newPage(),errors=[];
  page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
  await page.route('http://127.0.0.1:54321/**',async route=>{
   const request=route.request(),url=new URL(request.url()),name=url.pathname.split('/rpc/')[1];
   const args=request.postDataJSON();
   if(!name){await route.fulfill({status:200,contentType:'application/json',body:'[]'});return}
   control.calls.push({name,args:structuredClone(args)});
   let result,status=200;
   if(name==='ga_roadmap_recovery_hold_projection'){
    const value=structuredClone(control.projection);if(control.projectionWait)await control.projectionWait;result=value;
   }else if(name==='ga_roadmap_edit_tasks'){
    control.rows=control.rows.map(row=>{const target=args.p_tasks.find(t=>t.id===row.id);return target?{...row,...target.patch,updated_at:'2026-12-03T01:00:00Z'}:row});
    result={request_id:args.p_request_id,replayed:false,tasks:control.rows.filter(row=>args.p_tasks.some(t=>t.id===row.id))};
   }else if(name==='ga_roadmap_structure'){
    if(control.structureWait)await control.structureWait;
    const deleted=args.p_payload.tasks.map(t=>t.id);
    control.rows=control.rows.filter(row=>!deleted.includes(row.id));
    result={request_id:args.p_request_id,replayed:false,kind:'delete',tasks:[],deleted_ids:deleted};
   }else if(name==='ga_roadmap_edit_comparison'){
    result={request_id:args.p_request_id,replayed:true,comparison:{id:args.p_comparison_id,user_id:owner,task_id:control.comparisonReplayTaskId,
     title:'Keep native comparison',weights:args.p_patch.weights,chosen_item:null,created_at:stamp,updated_at:'2026-12-03T01:00:00Z'},items:[]};
   }else if(name==='ga_roadmap_add_log'){
    result={request_id:args.p_request_id,replayed:true,entry:{...args.p_entry,id:args.p_entry_id,user_id:owner,task_id:control.logReplayTaskId,created_at:stamp}};
   }else if(name==='ga_roadmap_prepare_done'){
    const address={board_id:'synthetic-board',item_key:'study:original',sub_id:'retained',extra:{exact:true}};
    result={requested_id:completion.requestId,request_id:completion.requestId,task_id:completion.taskId,closed:false,publishable:false,
     effect:{from_app:'rm',to_app:'wf',kind:'task.done',src_clock:null,idempotency_key:'rm:done:'+completion.requestId,
      src_addr:address,payload:{...address,at:stamp,suggestion_id:null}}};
   }else if(name==='ga_roadmap_reconcile_done'){
    if(control.completionReply==='blocked'){status=403;result={code:'42501',message:'RM_HOLD_INDIRECT_TARGET_UNAVAILABLE',details:null,hint:null}}
    else result={request_id:completion.requestId,task_id:completion.taskId,state:'removed',reply_seq:30,tasks:[],suggestion:null};
   }else if(name==='ga_roadmap_done_recovery')result=[];
   else {status=400;result={code:'UNEXPECTED_RPC',message:'Unexpected synthetic call '+name}}
   await route.fulfill({status,contentType:'application/json',body:JSON.stringify(result)});
  });
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/recovery-hold-test.html');
  await page.waitForFunction(()=>window.ready===true,{},{timeout:15000}).catch(error=>{error.message+='; page errors: '+JSON.stringify(errors);throw error});
  await work(page,control,context);assert.deepEqual(errors,[]);
 }finally{await browser?.close();await server?.close();await rm(path,{force:true})}
}

async function assertRetainedReadOnlyInventory(page,rows){
 const panel=page.getByRole('region',{name:'Recovery protection'});
 assert.equal(await panel.getByLabel('Recovery inventory counts').count(),0);
 assert.equal(await panel.getByRole('rowheader').count(),rows.length);
 for(const row of rows)await panel.getByRole('rowheader',{name:row.title,exact:true}).waitFor();
 for(const label of await panel.getByRole('cell').allTextContents())assert.match(label,/read.only.*check required/i);
}

test('staging shows protected identities and refuses direct, mixed, structural and indirect actions before local changes',async()=>fixture(async(page,control)=>{
 const panel=page.getByRole('region',{name:'Recovery protection'});
 await panel.getByRole('table',{name:'Protected records'}).waitFor();
 assert.equal(await panel.getByRole('row').count(),5);
 for(const title of tasks.filter(row=>states.some((_,i)=>row.id===id(11+i))).map(row=>row.title))await panel.getByRole('rowheader',{name:title,exact:true}).waitFor();
 for(const label of ['Preserved — read-only','Unresolved — review required','Conflict — review required','Linked — review required'])
  await panel.getByRole('cell',{name:label,exact:true}).waitFor();
 assert.match(await panel.getByLabel('Recovery inventory counts').textContent(),/1 native record · 4 protected records/);
 assert.match(await panel.textContent(),/Production activation remains unavailable/);
 assert.equal(await page.locator('script:not([type="module"])').count(),0);
 for(const name of ['Rename '+tasks[4].title,'Delete '+tasks[4].title,'Reminder schedule and status for '+tasks[4].title])
  assert.equal(await page.getByRole('button',{name,exact:true}).isDisabled(),true,name);
 const evidence=await page.evaluate(()=>window.evidence()),saved=await page.evaluate(()=>window.saved());
 const mutationCount=()=>control.calls.filter(call=>call.name!=='ga_roadmap_recovery_hold_projection').length;
 const before=mutationCount();
 for(const action of ['edit','tags','toggle','delete','mixed','mixedDelete','ancestor','destination','child','resource','resourceDelete','log','logDelete','study','comparison','reminder','unresolved','conflict','paired']){
  const error=await page.evaluate(name=>window.act(name),action);
  assert.match(error,/protect|read.only|review|unavailable|paused|Weekly Focus/i,action+' must refuse');
  assert.deepEqual(await page.evaluate(()=>window.evidence()),evidence,action+' changed the loaded records');
  assert.deepEqual(await page.evaluate(()=>window.saved()),saved,action+' changed saved work');
 }
 assert.equal(mutationCount(),before,'Blocked local actions must not dispatch a mutation');
 assert.equal(await page.evaluate(()=>window.act('native')),'');
 assert.equal(await page.evaluate(()=>window.state().tree.find(t=>t.id.endsWith('000000000015')).title),'Native confirmed');
 assert.deepEqual(control.calls.filter(c=>c.name!=='ga_roadmap_recovery_hold_projection').map(c=>c.name),['ga_roadmap_edit_tasks']);
 assert.equal(await page.evaluate(()=>window.state().tree.filter(t=>t.parent_id===null).length),4);
 await page.evaluate(()=>{const original=Date.now;Date.now=()=>original()+31000});
 await panel.getByText(/Protection has expired/).waitFor();
 await assertRetainedReadOnlyInventory(page,await page.evaluate(()=>window.evidence().tree));
 assert.equal(await page.getByRole('button',{name:'Rename Native confirmed',exact:true}).isDisabled(),true);
 assert.match(await page.evaluate(()=>window.act('native')),/expired|protect|read.only|unavailable|paused/i);
}));

test('existing queued work survives protection refusal, offline use and reload without unsafe retry',async()=>fixture(async(page,control,context)=>{
 const raw=await page.evaluate(()=>window.seedQueued()),key='rm-task-edit-v1:'+owner;
 const evidence=await page.evaluate(()=>window.evidence()),calls=control.calls.filter(c=>c.name!=='ga_roadmap_recovery_hold_projection').length;
 assert.match(await page.evaluate(()=>window.retryQueued()),/protect|read.only|review|unavailable|paused/i);
 assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),raw);
 assert.match(await page.evaluate(()=>window.discardQueued()),/protect|read.only|review|unavailable|paused|retain/i);
 assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),raw);
 await context.setOffline(true);
 await page.getByRole('region',{name:'Recovery protection'}).getByText(/You are offline/).waitFor();
 await assertRetainedReadOnlyInventory(page,evidence.tree);
 assert.match(await page.evaluate(()=>window.act('native')),/offline|protect|read.only|unavailable|paused/i);
 assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),raw);
 assert.deepEqual(await page.evaluate(()=>window.evidence()),evidence);
 assert.equal(control.calls.filter(c=>c.name!=='ga_roadmap_recovery_hold_projection').length,calls);
 await context.setOffline(false);await page.reload();await page.waitForFunction(()=>window.ready===true);
 assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),raw);
 assert.match(await page.evaluate(()=>window.retryQueued()),/protect|read.only|review|unavailable|paused/i);
 assert.equal(await page.evaluate(()=>localStorage.getItem('offline-pack-proof')),'retained lesson pack');
 assert.equal(await page.evaluate(()=>localStorage.getItem('rm-ak-pending-done')),'retained legacy evidence');
 assert.equal(control.calls.filter(c=>c.name!=='ga_roadmap_recovery_hold_projection').length,0);
}));

test('exact native structure deletion clears only its confirmed queue and keeps linked history and protected records',async()=>fixture(async(page,control)=>{
 const before=await page.evaluate(()=>window.evidence()),saved=await page.evaluate(()=>window.saved());
 for(const selected of [[20],[15,11]]){
  assert.match(await page.evaluate(ids=>window.prepareStructureDelete(ids),selected),/protect|read.only|review|unavailable|paused/i);
  assert.deepEqual(await page.evaluate(()=>window.pendingStructure()),[]);
  assert.deepEqual(await page.evaluate(()=>window.saved()),saved);
  assert.deepEqual(await page.evaluate(()=>window.evidence()),before);
 }
 assert.equal(await page.evaluate(()=>window.act('nativeDelete')),'');
 const pending=await page.evaluate(()=>window.pendingStructure());assert.equal(pending.length,1);
 const intent=pending[0],key='rm-structure-v1:'+owner+':'+intent.requestId;
 assert.equal(intent.attempted,false);
 assert.deepEqual(intent.payload,{kind:'delete',tasks:[{id:id(15),expected_updated_at:stamp,label:'Native task'}]});
 assert.deepEqual(await page.evaluate(()=>window.evidence()),before,'Preparing a deletion must keep the loaded tree and history');
 assert.equal(control.calls.filter(call=>call.name!=='ga_roadmap_recovery_hold_projection').length,0);
 const preparedSaved=await page.evaluate(()=>window.saved());
 assert.deepEqual(JSON.parse(preparedSaved[key]),intent);delete preparedSaved[key];assert.deepEqual(preparedSaved,saved);
 let release;control.structureWait=new Promise(resolve=>release=resolve);
 await page.evaluate(()=>{window.structureFlight=window.retryStructure()});
 await page.waitForFunction(()=>window.pendingStructure()[0]?.attempted===true);
 const inFlightSaved=await page.evaluate(()=>window.saved());
 assert.deepEqual(JSON.parse(inFlightSaved[key]),{...intent,attempted:true},'Only the allowed request attempt marker may change before the response');
 delete inFlightSaved[key];assert.deepEqual(inFlightSaved,saved);
 assert.deepEqual(await page.evaluate(()=>window.evidence()),before);
 release();assert.equal(await page.evaluate(()=>window.structureFlight),'');
 assert.deepEqual(await page.evaluate(()=>window.pendingStructure()),[]);
 assert.deepEqual(await page.evaluate(()=>window.saved()),saved,'The exact confirmed queue alone is removed');
 const expected={...before,tree:before.tree.filter(t=>t.id!==id(15)),resources:before.resources.filter(r=>r.task_id!==id(15))};
 for(const field of ['log','sessions','comparisons'])expected[field]=before[field].map(row=>row.task_id===id(15)?{...row,task_id:null}:row);
 assert.deepEqual(await page.evaluate(()=>window.evidence()),expected,'History keeps every original field except its deleted task reference');
 assert.deepEqual(control.rows,expected.tree);
 assert.equal(expected.tree.filter(t=>t.parent_id===null).length,4);
 const confirmation=await page.evaluate(()=>window.structureConfirmation());
 assert.equal(confirmation.requestId,intent.requestId);assert.deepEqual(confirmation.deletedIds,[id(15)]);
 assert.deepEqual(confirmation.submitted,intent.payload);
 assert.deepEqual(control.calls.filter(c=>c.name!=='ga_roadmap_recovery_hold_projection'),[
  {name:'ga_roadmap_structure',args:{p_payload:intent.payload,p_request_id:intent.requestId}}
 ]);
}));

test('a folder with protected children still expands locally without changing records or saved work',async()=>fixture(async(page,control,context)=>{
 const heading=page.getByRole('heading',{name:'Preserved folder 1',exact:true});await heading.waitFor();
 const expander=page.locator('[data-recovery-view="true"]').filter({has:heading});
 const rename=page.getByRole('button',{name:'Rename '+tasks[4].title,exact:true});
 assert.equal(await expander.isDisabled(),false);
 assert.equal(await page.getByRole('button',{name:'Delete group Preserved folder 1',exact:true}).isDisabled(),true);
 assert.equal(await expander.locator('.meta').count(),0,'Protected descendants cannot contribute an actionable progress count');
 const before=await page.evaluate(()=>window.evidence()),saved=await page.evaluate(()=>window.saved());
 await heading.click();await rename.waitFor({state:'hidden'});
 await heading.click();await rename.waitFor();assert.equal(await rename.isDisabled(),true);
 await context.setOffline(true);
 await page.getByRole('region',{name:'Recovery protection'}).getByText(/You are offline/).waitFor();
 await assertRetainedReadOnlyInventory(page,before.tree);
 await heading.click();await rename.waitFor({state:'hidden'});
 await heading.click();await rename.waitFor();assert.equal(await rename.isDisabled(),true);
 assert.deepEqual(await page.evaluate(()=>window.evidence()),before,'Folder visibility is local, including the original expanded value');
 assert.deepEqual(await page.evaluate(()=>window.saved()),saved);
 assert.equal(control.calls.filter(c=>c.name!=='ga_roadmap_recovery_hold_projection').length,0);
},{folderMode:true}));

test('late owner projection cannot repopulate protected titles after an account change',async()=>fixture(async(page,control)=>{
 const evidence=await page.evaluate(()=>window.evidence()),saved=await page.evaluate(()=>window.saved());
 let release;control.projectionWait=new Promise(resolve=>release=resolve);
 const count=control.calls.length;
 await page.evaluate(()=>{window.refreshFlight=window.refresh()});
 for(let i=0;i<100&&control.calls.length===count;i++)await new Promise(resolve=>setTimeout(resolve,10));
 assert.equal(control.calls.length,count+1);
 await page.evaluate(()=>window.switchAccount());release();
 assert.match(await page.evaluate(()=>window.refreshFlight),/account|owner|changed/i);
 await page.getByRole('alert').waitFor();assert.match(await page.getByRole('alert').textContent(),/Account changed/);
 assert.equal(await page.getByRole('region',{name:'Recovery protection'}).count(),0);
 assert.equal(await page.getByRole('rowheader').count(),0);
 assert.equal(await page.getByRole('button',{name:/^Rename /}).count(),0);
 assert.doesNotMatch(await page.locator('#root').textContent(),/Preserved <script>|Unresolved original|Conflicting evidence|Legacy link for review|Native task/);
 assert.deepEqual(await page.evaluate(()=>window.evidence()),evidence,'The account gate hides original records without deleting them');
 assert.deepEqual(await page.evaluate(()=>window.saved()),saved);
 assert.match(await page.evaluate(()=>window.act('native')),/account|owner|protect|unavailable|paused|reload/i);
}));

test('a comparison replay reassociated with a held task cannot clear its original native queue or apply the returned row',async()=>fixture(async(page,control)=>{
 const evidence=await page.evaluate(()=>window.evidence());
 const intent=await page.evaluate(()=>window.prepareNativeComparison());
 const key='rm-comparison-edit-v1:'+owner+':'+id(52),saved=await page.evaluate(()=>window.saved());
 assert.deepEqual(JSON.parse(saved[key]),intent);
 control.comparisonReplayTaskId=id(11);
 assert.match(await page.evaluate(()=>window.retryNativeComparison()),/preserv|protect|read.only|review|unavailable|paused/i);
 assert.deepEqual(await page.evaluate(()=>window.pendingComparisons()),[intent]);
 assert.deepEqual(await page.evaluate(()=>window.saved()),saved,'Returned association checks precede comparison queue removal');
 assert.deepEqual(await page.evaluate(()=>window.evidence()),evidence);
 assert.deepEqual(control.calls.filter(c=>c.name!=='ga_roadmap_recovery_hold_projection'),[
  {name:'ga_roadmap_edit_comparison',args:{p_comparison_id:intent.comparisonId,p_expected_updated_at:intent.expectedUpdatedAt,p_patch:intent.patch,p_request_id:intent.requestId}}
 ]);
}));

test('a daily-log replay reassociated with a held task keeps its exact native request and all original history',async()=>fixture(async(page,control)=>{
 const evidence=await page.evaluate(()=>window.evidence());
 const intent=await page.evaluate(()=>window.prepareNativeLog());
 const key='rm-daily-log-v1:'+owner,saved=await page.evaluate(()=>window.saved());
 assert.deepEqual(JSON.parse(saved[key]),intent);
 control.logReplayTaskId=id(11);
 assert.match(await page.evaluate(()=>window.retryNativeLog()),/preserv|protect|read.only|review|unavailable|paused/i);
 assert.deepEqual(await page.evaluate(()=>window.pendingLogs()),[intent]);
 assert.deepEqual(await page.evaluate(()=>window.saved()),saved,'Returned association checks precede log application and acknowledgement');
 assert.deepEqual(await page.evaluate(()=>window.evidence()),evidence);
 assert.deepEqual(control.calls.filter(c=>c.name!=='ga_roadmap_recovery_hold_projection'),[
  {name:'ga_roadmap_add_log',args:{p_entry_id:intent.entryId,p_entry:intent.entry,p_request_id:intent.requestId}}
 ]);
}));

test('mutating a caller intent during awaited protection refresh cannot retarget its native edit or receipt',async()=>fixture(async(page,control)=>{
 const evidence=await page.evaluate(()=>window.evidence()),saved=await page.evaluate(()=>window.saved());
 const intent=await page.evaluate(()=>window.prepareMutableEdit()),key='rm-task-edit-v1:'+owner;
 const raw=await page.evaluate(k=>localStorage.getItem(k),key);assert.deepEqual(JSON.parse(raw),intent);
 let release;control.projectionWait=new Promise(resolve=>release=resolve);
 const requested=page.waitForRequest(request=>new URL(request.url()).pathname.endsWith('/rpc/ga_roadmap_recovery_hold_projection'));
 try{
  await page.evaluate(()=>{window.mutableFlight=window.runMutableEdit()});await requested;
  await page.evaluate(()=>{
   window.mutableIntent.requestId='ad2d0000-0000-4000-8000-000000000088';
   window.mutableIntent.tasks[0].id='ad2d0000-0000-4000-8000-000000000011';
   window.mutableIntent.tasks[0].patch.title='Must not retarget the held record';
  });
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),raw);
  assert.deepEqual(await page.evaluate(()=>window.evidence()),evidence);
  assert.equal(control.calls.filter(c=>c.name!=='ga_roadmap_recovery_hold_projection').length,0);
 }finally{release()}
 assert.equal(await page.evaluate(()=>window.mutableFlight),'');
 assert.deepEqual(control.calls.filter(c=>c.name!=='ga_roadmap_recovery_hold_projection'),[
  {name:'ga_roadmap_edit_tasks',args:{p_tasks:intent.tasks.map(t=>({id:t.id,expected_updated_at:t.expectedUpdatedAt,patch:t.patch})),p_request_id:intent.requestId}}
 ]);
 assert.deepEqual(await page.evaluate(()=>window.saved()),saved,'Only the exact original successful request is acknowledged');
 const expected={...evidence,tree:evidence.tree.map(row=>row.id===id(15)?{...row,title:intent.tasks[0].patch.title,updated_at:'2026-12-03T01:00:00Z'}:row)};
 assert.deepEqual(await page.evaluate(()=>window.evidence()),expected);
}));

test('missing-target completion remains visibly blocked and retained across reload',async()=>fixture(async(page,control)=>{
 const key='rm-completion-v1:'+owner+':'+completion.taskId,raw=await page.evaluate(k=>localStorage.getItem(k),key);
 const before=await page.evaluate(()=>window.evidence());
 assert.match(await page.evaluate(()=>window.retryCompletion()),/blocked.*review.required/i);
 await page.locator('[aria-label="Completion recovery"]').getByText(/blocked.*review.required/i).waitFor();
 assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),raw);
 assert.equal(await page.evaluate(()=>window.completionViews),0);
 assert.deepEqual(await page.evaluate(()=>window.evidence()),before);
 assert.equal(control.calls.some(c=>c.name==='akatsuki_publish'),false);
 assert.equal(await page.evaluate(()=>window.pendingCompletion().length),1);
 await page.reload();await page.waitForFunction(()=>window.ready===true);
 assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),raw);
 assert.match(await page.evaluate(()=>window.retryCompletion()),/blocked.*review.required/i);
 assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),raw);
 assert.equal(control.calls.some(c=>c.name==='akatsuki_publish'),false);
},{completionMode:true}));

test('a separate previously recorded removal can finish exact recovery without task resurrection',async()=>fixture(async(page,control)=>{
 // This separate fixture represents history recorded before deletion; the
 // preceding missing-target fixture remains blocked with its request intact.
 const before=await page.evaluate(()=>window.evidence());
 assert.equal(await page.evaluate(()=>window.retryCompletion()),'');
 assert.equal(await page.evaluate(()=>window.pendingCompletion().length),0);
 assert.equal(await page.evaluate(()=>window.state().tree.some(t=>t.id.endsWith('000000000090'))),false);
 assert.equal(await page.evaluate(()=>window.completionViews),1);
 assert.deepEqual(await page.evaluate(()=>window.evidence()),before);
 assert.equal(control.calls.some(c=>c.name==='akatsuki_publish'),false);
},{completionMode:'recorded'}));
