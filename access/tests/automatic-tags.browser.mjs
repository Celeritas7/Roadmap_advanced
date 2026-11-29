import {test} from 'node:test';import assert from 'node:assert/strict';
import {writeFile,rm} from 'node:fs/promises';import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';import {chromium} from 'playwright';
const root=fileURLToPath(new URL('../../.staging/session-fixture/',import.meta.url));
async function fixture(work){
 const path=root+'auto-tag-test.html';
 await writeFile(path,`<div id="root"></div><script src="/akatsuki/akatsuki-client.js"></script><script src="/akatsuki/rm-adapter.js"></script><script type="module">
 import React from 'react';import {createRoot} from 'react-dom/client';
 import {supabase} from '/src/lib/supabase.ts';import {useStore} from '/src/store/useStore.ts';
 import {hubAccounts,preparedHubClient} from '/src/store/hub-account-sync.ts';
 import {mirrors} from '/src/store/mirror-sync.ts';import {bootHub,onTask,refreshTags} from '/src/lib/rmHub.ts';
 import {AutomaticTagResults,automaticTagViewReady} from '/src/store/AutomaticTagResults.tsx';
 import {SharedWriteRecovery} from '/src/store/SharedWriteRecovery.tsx';
 await supabase.auth.getSession();
 const id=n=>'23000000-0000-4000-8000-'+String(n).padStart(12,'0'),owner=id(1),stamp='2026-11-29T00:00:00Z';
 const address={board_id:'study',item_key:'study:MEDICINE/神経',sub_id:'one',opaque:{keep:'exact'}},key='study/study:MEDICINE/神経/one';
 const task={id:id(3),user_id:owner,parent_id:null,title:'Study Japanese',kind:'task',tags:['wf','lang'],done:false,position:0,expanded:true,streak:0,streak_day:null,created_at:stamp,updated_at:stamp};
 const payload={title:task.title,done:false},target={kind:'document',doc:'task_tags',path:'rm',key};
 const base={type:'reading',effort:null,guessed:true,extra:{nested:['keep',7]}};
 const row=(value,seq)=>({user_id:owner,doc:'task_tags',path:'rm',item_key:key,owner_app:'rm',updated_by:'rm',seq,value,deleted_at:null,updated_at:stamp});
 const initial=()=>({sequence:1,record:row(base,1),receipts:{}}),load=()=>JSON.parse(localStorage.getItem('fixture-auto-tag')||JSON.stringify(initial()));
 const persist=s=>localStorage.setItem('fixture-auto-tag',JSON.stringify(s));
 const revision=n=>String(n).padStart(32,'0');
 const snapshot=()=>{const s=load();return {protocol:'roadmap.shared.v1',owner,target,record:s.record,revision:revision(s.record.seq)}};
 window.calls=[];window.mode='ok';window.server=load;window.key=key;
 window.manual=()=>{const s=load();s.record=row({...base,type:'practice',effort:'deep',guessed:false},++s.sequence);persist(s)};
 const respond=async(name,args)=>{
  window.calls.push({name,args:structuredClone(args)});
  if(name==='ga_roadmap_receive_task_event')return {error:null,data:{seq:11,address,payload,from_app:'wf',to_app:'rm',kind:'task.upsert',last_seq:11,replayed:false,task_id:task.id,suppressed:false,source_deleted:false,tasks:[task]}};
  if(name==='ga_roadmap_ack_task_event')return {error:null,data:{seq:11,address,status:'delivered',outcome:'paired',replayed:false}};
  if(name==='ga_roadmap_shared_read')return {error:null,data:snapshot()};
  if(name!=='ga_roadmap_shared_write'||args.p_target.key!==key)throw Error('Unexpected mutation '+name);
  if(window.mode==='conflict'){window.manual();window.mode='ok'}
  const s=load(),prior=s.receipts[args.p_request_id],status=prior||snapshot().revision===args.p_expected_revision?'saved':'conflict';
  if(status==='saved'&&!prior){s.record=row(args.p_change.value,++s.sequence);s.receipts[args.p_request_id]=revision(s.sequence);persist(s)}
  const result={protocol:'roadmap.shared.v1',owner,target,request_id:args.p_request_id,expected_revision:args.p_expected_revision,change:args.p_change,status,replayed:!!prior,current:snapshot(),...(status==='saved'?{applied_revision:load().receipts[args.p_request_id]}:{})};
  return window.mode==='lost'?{data:null,error:{code:'504'}}:{data:result,error:null};
 };
 const builder=fn=>{const q={select(){return q},eq(){return q},in(){return q},setHeader(){return q},abortSignal(){return q},then(yes,no){return Promise.resolve().then(fn).then(yes,no)}};return q};
 supabase.auth.getSession=async()=>({data:{session:{user:{id:owner},access_token:'synthetic-owner'}},error:null});
 supabase.rpc=(name,args)=>builder(()=>respond(name,args));
 supabase.from=table=>builder(()=>{
  if(table==='akatsuki_task_tags'){
   const r=load().record;
   return {error:null,data:[{user_id:owner,board_id:address.board_id,item_key:address.item_key,sub_id:address.sub_id,addr_key:key,title:task.title,ctx:['@short-burst'],done:false,parked:false,deleted:false,wf_updated_at:stamp,rm_seq:r.seq,type:r.value.type??null,effort:r.value.effort??null,level:r.value.level??null,guessed:r.value.guessed}]};
  }
  if(table==='akatsuki_vocab')return {error:null,data:[{id:'task_type',schema:{values:['practice','reading']}},{id:'effort',schema:{values:['quick','deep']}},{id:'level',schema:{values:['attacker']}}]};
  throw Error('Unexpected source table '+table);
 });
 hubAccounts.bind(owner);mirrors.bind(owner);useStore.setState({tree:[],sessions:[],log:[],loading:false,initialized:true});
 // Preserve the real copied adapter/read/guess functions. Disable only the
 // fixture timer so each explicit refresh has deterministic ordering.
 const original=window.RmHub;
 window.RmHub=Object.assign((...args)=>{const hub=original(...args);hub.start=()=>()=>{};return hub},original);
 window.initialize=async()=>{await bootHub(useStore);await onTask(address,payload,11)};
 window.refresh=refreshTags;window.autoReady=automaticTagViewReady;
 window.pending=()=>preparedHubClient().__hubAccount.shared.list();window.historyRows=()=>preparedHubClient().__hubAccount.shared.history();
 const nativeSet=Storage.prototype.setItem;
 Storage.prototype.setItem=function(k,v){
  if(k.startsWith('rm-shared-write-v1:')){
   const slot=JSON.parse(v),last=slot.history.at(-1);
   if(slot.active===null&&['saved','kept-current'].includes(last?.resolution)){
    const shown=document.querySelector('[aria-label="Latest automatic tag result"]')||document.querySelector('[aria-label="Latest shared value"]');
    if(!shown||JSON.parse(shown.textContent).seq!==load().record.seq)throw Error('Generated tag closed before latest row rendered');
   }
  }return nativeSet.call(this,k,v)
 };
 localStorage.setItem('offline-pack','keep');localStorage.setItem('notes','keep');
 createRoot(document.getElementById('root')).render(React.createElement(React.Fragment,null,React.createElement(AutomaticTagResults),React.createElement(SharedWriteRecovery)));window.ready=true;
 </script>`);
 let server,browser;
 try{
  server=await createServer({root,configFile:root+'vite.config.ts',server:{host:'127.0.0.1',port:0}});await server.listen();
  browser=await chromium.launch({headless:true,...(process.env.ROADMAP_TEST_CHROMIUM?{executablePath:process.env.ROADMAP_TEST_CHROMIUM}:{})});
  const context=await browser.newContext(),errors=[],url='http://127.0.0.1:'+server.httpServer.address().port+'/auto-tag-test.html';
  await context.route('http://127.0.0.1:54321/**',r=>r.fulfill({status:200,contentType:'application/json',body:'[]'}));
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(url);await page.waitForFunction(()=>window.ready&&window.autoReady());
  await work(page);assert.deepEqual(errors,[]);
 }finally{await browser?.close();await server?.close();await rm(path,{force:true})}
}
test('N3: actual copied hub refresh uses checked mirror and R022 projection, fills missing fields once, and renders before closure',async()=>fixture(async page=>{
 assert.equal(await page.evaluate(()=>window.calls.length),0);
 await page.evaluate(()=>window.refresh());assert.equal(await page.evaluate(()=>window.calls.length),0);
 await page.evaluate(()=>window.initialize());await page.evaluate(()=>window.refresh());
 await page.getByRole('heading',{name:'Automatic tag saved',exact:true}).waitFor();
 assert.deepEqual(await page.evaluate(()=>window.server().record.value),{type:'reading',effort:'quick',level:'attacker',guessed:true,extra:{nested:['keep',7]}});
 assert.equal(await page.evaluate(()=>window.pending().length),0);
 await page.evaluate(()=>window.refresh());assert.equal(await page.evaluate(()=>window.calls.filter(c=>c.name==='ga_roadmap_shared_write').length),1);
 assert.deepEqual(await page.evaluate(()=>[localStorage.getItem('offline-pack'),localStorage.getItem('notes')]),['keep','keep']);
}));
test('N3: concurrent manual correction wins actual copied refresh and stale generated draft is archived, not reapplied',async()=>fixture(async page=>{
 await page.evaluate(()=>window.initialize());await page.evaluate(()=>window.mode='conflict');await page.evaluate(()=>window.refresh());
 await page.getByRole('heading',{name:'Newer shared tag kept',exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>window.server().record.value.guessed),false);assert.equal(await page.evaluate(()=>window.server().record.value.effort),'deep');
 assert.equal(await page.evaluate(()=>window.historyRows()[0].resolution),'kept-current');assert.equal(await page.evaluate(()=>window.pending().length),0);
 await page.evaluate(()=>window.refresh());assert.equal(await page.evaluate(()=>window.calls.filter(c=>c.name==='ga_roadmap_shared_write').length),1);
}));
test('N3: lost reply stays saved; automatic refresh never retries it and explicit exact recovery renders later manual value',async()=>fixture(async page=>{
 await page.evaluate(()=>window.initialize());await page.evaluate(()=>window.mode='lost');await page.evaluate(()=>window.refresh());
 const pending=await page.evaluate(()=>window.pending());assert.equal(pending.length,1);
 await page.evaluate(()=>window.refresh());assert.equal(await page.evaluate(()=>window.calls.filter(c=>c.name==='ga_roadmap_shared_write').length),1);
 await page.evaluate(()=>{window.manual();window.mode='ok'});
 await page.getByRole('button',{name:'Retry original shared draft',exact:true}).click();await page.waitForFunction(()=>window.pending().length===0);
 assert.match(await page.getByLabel('Latest shared value',{exact:true}).textContent(),/"guessed": false/);
 const writes=await page.evaluate(()=>window.calls.filter(c=>c.name==='ga_roadmap_shared_write'));
 assert.deepEqual(writes[1].args,writes[0].args);assert.equal(writes[1].args.p_request_id,pending[0].requestId);
}));
