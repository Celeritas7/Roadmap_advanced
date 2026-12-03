import {test} from 'node:test'
import assert from 'node:assert/strict'
import {writeFile,rm} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {createServer} from 'vite'
import {chromium} from 'playwright'

const root=fileURLToPath(new URL('../../.staging/recovery-inventory-fixture/',import.meta.url))
async function fixture(work){
 const path=root+'completion-review-test.html'
 await writeFile(path,`<div id="root"></div><script type="module">
 import React from 'react';import {createRoot} from 'react-dom/client';
 import {useStore} from '/src/store/useStore.ts';import {supabase} from '/src/lib/supabase.ts';
 import {CompletionRecovery} from '/src/store/CompletionRecovery.tsx';
 import {completions,registerCompletionView,pollCompletionReplies} from '/src/store/completion-sync.ts';
 await supabase.auth.getSession();
 const id=n=>'fc200000-0000-4000-8000-'+String(n).padStart(12,'0');
 const intent={version:1,owner:id(1),requestId:id(10),taskId:id(3),suggestionId:null};
 const slot='rm-completion-v1:'+intent.owner+':'+intent.taskId;
 const raw=JSON.stringify(intent,null,2)+'\\n';
 if(!localStorage.getItem('fixture-completion-review-seeded')){
  localStorage.setItem(slot,raw);localStorage.setItem('fixture-completion-review-seeded','yes');
  localStorage.setItem('offline-pack','keep original notes');
 }
 const history={log:[{id:id(7),notes:'Keep 日本語 history'}],sessions:[{id:id(8),feedback:{keep:'exact'},verification:'app'}]};
 useStore.setState({tree:[],...history,loading:false,initialized:true});
 window.calls=[];window.applied=[];window.mode='refused';window.owner=id(1);
 completions.bind(window.owner);registerCompletionView(result=>window.applied.push(result));
 window.pending=()=>completions.list();window.saved=()=>localStorage.getItem(slot);window.original=raw;
 window.backgroundPoll=()=>pollCompletionReplies();
 window.historyState=()=>({log:useStore.getState().log,sessions:useStore.getState().sessions});
 window.switchOwner=owner=>{window.owner=owner;completions.bind(owner)};
 window.account=id;window.currentRequest={request_id:intent.requestId,task_id:intent.taskId,closed:false};
 const denied=()=>({error:{code:'42501',message:'RM_HOLD_INDIRECT_TARGET_UNAVAILABLE'},data:null});
 const rpc=async(name,args)=>{
  window.calls.push({name,args:structuredClone(args)});
  if(name==='ga_roadmap_prepare_done'){
   const address={board_id:'board/a',item_key:'study:日本語',sub_id:'task'};
   return {error:null,data:{requested_id:args.p_request_id,request_id:intent.requestId,task_id:intent.taskId,
    closed:window.currentRequest.closed,publishable:true,effect:{from_app:'rm',to_app:'wf',kind:'task.done',src_clock:null,
    src_addr:address,idempotency_key:'rm:done:'+intent.requestId,payload:{...address,at:'2026-11-27T00:00:00Z',suggestion_id:null}}}};
  }
  if(name==='ga_roadmap_reconcile_done'){
   if(window.mode==='delayed')return new Promise(resolve=>window.finish=()=>resolve(denied()));
   if(window.mode==='generic')return {error:{code:'42501',message:'Other permission refusal'},data:null};
   if(window.mode==='refused')return denied();
   const historical=window.mode==='historical';if(historical)window.currentRequest.closed=true;
   return {error:null,data:{request_id:intent.requestId,task_id:intent.taskId,state:historical?'removed':'unpublished',
    reply_seq:historical?30:0,tasks:[],suggestion:null}};
  }
  if(name==='ga_roadmap_done_recovery')return {error:null,data:[{request_id:intent.requestId,task_id:intent.taskId,suggestion_id:null}]};
  if(name==='akatsuki_publish')throw Error('A refused completion must not be republished');
  throw Error('Unexpected RPC '+name);
 };
 supabase.auth.getSession=async()=>({data:{session:{user:{id:window.owner},access_token:'synthetic-completion-owner-token'}},error:null});
 supabase.rpc=(name,args)=>{const result=rpc(name,args);return {then:result.then.bind(result),setHeader:()=>result}};
 createRoot(document.getElementById('root')).render(React.createElement(CompletionRecovery));window.ready=true;
 </script>`)
 let server,browser
 try{
  server=await createServer({root,configFile:root+'vite.config.ts',server:{host:'127.0.0.1',port:0}});await server.listen()
  browser=await chromium.launch({headless:true,...(process.env.ROADMAP_TEST_CHROMIUM?{executablePath:process.env.ROADMAP_TEST_CHROMIUM}:{})})
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message))
  await page.route('http://127.0.0.1:54321/**',r=>r.fulfill({status:200,contentType:'application/json',body:'[]'}))
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/completion-review-test.html')
  await page.waitForFunction(()=>window.ready===true);await work(page);assert.deepEqual(errors,[])
 }finally{await browser?.close();await server?.close();await rm(path,{force:true})}
}

test('the rendered panel blocks a first-reconciliation refusal, preserves bytes across reload, and resolves only a checked historical receipt',async()=>fixture(async page=>{
 const before=await page.evaluate(()=>({saved:window.saved(),history:window.historyState(),request:structuredClone(window.currentRequest)}))
 await page.getByRole('button',{name:'Retry completion',exact:true}).click()
 await page.getByText(/Task completion blocked · Review required/).waitFor()
 assert.equal(await page.getByRole('button',{name:'Retry completion',exact:true}).count(),0)
 assert.equal(await page.getByRole('button',{name:'Check saved reply',exact:true}).count(),1)
 assert.equal(await page.getByText(/Original task was removed/).count(),0)
 assert.equal(await page.evaluate(()=>window.saved()),before.saved)
 assert.deepEqual(await page.evaluate(()=>window.currentRequest),before.request)
 assert.equal(await page.evaluate(()=>window.applied.length),0)
 assert.deepEqual(await page.evaluate(()=>window.calls.map(c=>c.name)),['ga_roadmap_prepare_done','ga_roadmap_reconcile_done'])
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
 assert.equal(await page.evaluate(()=>window.calls.length),2)
 await page.evaluate(()=>window.backgroundPoll())
 assert.deepEqual(await page.evaluate(()=>window.calls.map(c=>c.name)),['ga_roadmap_prepare_done','ga_roadmap_reconcile_done','ga_roadmap_done_recovery'])
 await page.getByRole('button',{name:'Check saved reply',exact:true}).click()
 await page.waitForFunction(()=>window.calls.length===5)
 await page.getByText(/Task completion blocked · Review required/).waitFor()
 await page.evaluate(()=>window.mode='unpublished')
 await page.getByRole('button',{name:'Check saved reply',exact:true}).click()
 await page.getByText(/has not been published/).waitFor()
 assert.equal(await page.getByRole('button',{name:'Retry completion',exact:true}).count(),0)
 assert.equal(await page.evaluate(()=>window.saved()),before.saved)
 assert.equal(await page.evaluate(()=>window.currentRequest.closed),false)
 assert.equal(await page.evaluate(()=>window.calls.some(c=>c.name==='akatsuki_publish')),false)

 await page.reload();await page.waitForFunction(()=>window.ready===true)
 assert.equal(await page.evaluate(()=>window.saved()),before.saved)
 assert.equal(await page.evaluate(()=>window.calls.length),0)
 await page.getByRole('button',{name:'Check completion replies',exact:true}).click()
 await page.getByText(/Task completion blocked · Review required/).waitFor()
 assert.deepEqual(await page.evaluate(()=>window.calls.filter(c=>c.name!=='ga_roadmap_done_recovery').map(c=>c.args.p_request_id)),[before.request.request_id,before.request.request_id])
 assert.equal(await page.evaluate(()=>window.saved()),before.saved)
 await page.evaluate(()=>window.mode='historical')
 await page.getByRole('button',{name:'Check saved reply',exact:true}).click()
 await page.waitForFunction(()=>window.pending().length===0)
 await page.getByText('Original task was removed. Its study history was retained.',{exact:true}).waitFor()
 assert.equal(await page.evaluate(()=>window.applied.length),1)
 assert.equal(await page.evaluate(()=>window.saved()),null)
 assert.equal(await page.evaluate(()=>window.calls.some(c=>c.name==='akatsuki_publish')),false)
 assert.deepEqual(await page.evaluate(()=>window.historyState()),before.history)
 assert.equal(await page.evaluate(()=>localStorage.getItem('offline-pack')),'keep original notes')
}))

test('the rendered panel cannot carry a late refusal into a new A→B→A epoch',async()=>fixture(async page=>{
 const saved=await page.evaluate(()=>window.saved())
 await page.evaluate(()=>window.mode='delayed')
 await page.getByRole('button',{name:'Retry completion',exact:true}).click()
 await page.waitForFunction(()=>!!window.finish)
 await page.evaluate(()=>{window.switchOwner(window.account(2));window.switchOwner(window.account(1));window.finish()})
 await page.getByText('Account changed. The original completion stays saved.',{exact:true}).waitFor()
 assert.equal(await page.getByText(/Task completion blocked · Review required/).count(),0)
 assert.equal(await page.getByRole('button',{name:'Check saved reply',exact:true}).count(),0)
 assert.equal(await page.evaluate(()=>window.saved()),saved)
 assert.equal(await page.evaluate(()=>window.applied.length),0)
 assert.equal(await page.evaluate(()=>window.currentRequest.closed),false)
}))

test('a generic permission refusal does not claim the specific deleted-target review state',async()=>fixture(async page=>{
 const saved=await page.evaluate(()=>window.saved())
 await page.evaluate(()=>window.mode='generic')
 await page.getByRole('button',{name:'Retry completion',exact:true}).click()
 await page.getByText('Completion reply requires review or retry. Original request stays saved.',{exact:true}).waitFor()
 assert.equal(await page.getByText(/Task completion blocked · Review required/).count(),0)
 assert.equal(await page.getByRole('button',{name:'Retry completion',exact:true}).count(),1)
 assert.equal(await page.evaluate(()=>window.saved()),saved)
 assert.equal(await page.evaluate(()=>window.calls.some(c=>c.name==='akatsuki_publish')),false)
}))
