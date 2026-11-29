import {test} from 'node:test';import assert from 'node:assert/strict';
import {writeFile,rm} from 'node:fs/promises';import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';import {chromium} from 'playwright';
const root=fileURLToPath(new URL('../../.staging/session-fixture/',import.meta.url));
const key='study/MEDICINE/神経/Elite/task-1',otherKey='study/Other/task-2';
async function fixture(work){
 const path=root+'manual-tag-test.html';
 await writeFile(path,`<div id="root"></div><script type="module">
 import React from 'react';import {createRoot} from 'react-dom/client';
 import {supabase} from '/src/lib/supabase.ts';
 import {hubAccounts,preparedHubClient} from '/src/store/hub-account-sync.ts';
 import {NowStrip} from '/src/features/home/NowStrip.tsx';
 import {SharedWriteRecovery} from '/src/store/SharedWriteRecovery.tsx';
 import {useStore} from '/src/store/useStore.ts';
 await supabase.auth.getSession();
 window.A='23000000-0000-4000-8000-000000000001';window.B='23000000-0000-4000-8000-000000000002';window.owner=window.A;
 window.originalKey='study/MEDICINE/神経/Elite/task-1';window.otherKey='study/Other/task-2';
 const address={board_id:'study',item_key:'MEDICINE/神経/Elite',sub_id:'task-1',opaque:{keep:'original'}};
 const otherAddress={board_id:'study',item_key:'Other',sub_id:'task-2'};
 const row=(owner,doc,path,key,value,seq)=>({user_id:owner,doc,path,item_key:key,owner_app:'rm',updated_by:'rm',value,seq,deleted_at:null,updated_at:'2026-11-29T00:00:00Z'});
 const initial=owner=>({seq:3,receipts:{},suggestion:row(owner,'roadmap_now','suggestion','',{id:'original',title:'Original study',task:address,until:'2099-01-01T00:00:00Z'},1),
 tags:{[window.originalKey]:row(owner,'task_tags','rm',window.originalKey,{type:'study',effort:'low',level:'attacker',guessed:true,extra:{nested:['keep',7]}},2),
 [window.otherKey]:row(owner,'task_tags','rm',window.otherKey,{type:'admin',effort:'low',guessed:true},3)}});
 const storageKey=owner=>'fixture-manual-tag:'+owner;
 const load=(owner=window.owner)=>JSON.parse(localStorage.getItem(storageKey(owner))||JSON.stringify(initial(owner)));
 const persist=(s,owner=window.owner)=>localStorage.setItem(storageKey(owner),JSON.stringify(s));
 const revision=n=>String(n).padStart(32,'0');
 const snapshot=(t,owner=window.owner)=>{
  const s=load(owner),r=t.doc==='roadmap_now'?s.suggestion:s.tags[t.key];
  return {protocol:'roadmap.shared.v1',owner,target:t,record:r??null,revision:r?revision(r.seq):null};
 };
 window.server=()=>load();window.calls=[];window.mode='ok';
 window.external=(patch)=>{const s=load(),r=s.tags[window.originalKey];s.tags[window.originalKey]={...r,...patch,seq:++s.seq};persist(s)};
 window.rotate=()=>{const s=load();s.suggestion={...s.suggestion,value:{id:'other',title:'Other task',task:otherAddress,until:'2099-01-01T00:00:00Z'},seq:++s.seq};persist(s)};
 const respond=async(name,args)=>{
  const owner=window.owner,t=args.p_target;window.calls.push({name,args:structuredClone(args)});
  if(name==='ga_roadmap_shared_read')return {data:snapshot(t,owner),error:null};
  if(name!=='ga_roadmap_shared_write'||t.doc!=='task_tags'||t.path!=='rm')throw Error('Unexpected mutation '+name);
  const s=load(owner),prior=s.receipts[args.p_request_id],result={protocol:'roadmap.shared.v1',owner,target:t,request_id:args.p_request_id,expected_revision:args.p_expected_revision,change:args.p_change,
   status:prior||snapshot(t,owner).revision===args.p_expected_revision?'saved':'conflict',replayed:!!prior};
  if(result.status==='saved'){
   if(!prior){
    s.tags[t.key]=row(owner,'task_tags','rm',t.key,structuredClone(args.p_change.value),++s.seq);
    s.receipts[args.p_request_id]=revision(s.seq);persist(s,owner);
   }
   result.applied_revision=s.receipts[args.p_request_id];
  }
  result.current=snapshot(t,owner);
  if(window.mode==='hold')await new Promise(resolve=>window.finish=resolve);
  return window.mode==='lost'?{error:{code:'504'},data:null}:{error:null,data:result};
 };
 const builder=fn=>{const q={select(){return q},eq(){return q},in(){return q},setHeader(){return q},abortSignal(){return q},then(yes,no){return Promise.resolve().then(fn).then(yes,no)}};return q};
 supabase.auth.getSession=async()=>({data:{session:{user:{id:window.owner,email:'fixture@example.invalid'},access_token:'synthetic:'+window.owner}},error:null});
 supabase.from=table=>builder(()=>{
  if(table!=='akatsuki_vocab')throw Error('Unexpected table '+table);
  return {data:[{id:'task_type',schema:{values:['study','admin']}},{id:'effort',schema:{values:['low','high']}}],error:null};
 });
 supabase.rpc=(name,args)=>builder(()=>respond(name,args));
 hubAccounts.bind(window.owner);
 window.pending=()=>preparedHubClient().__hubAccount.shared.list();window.historyRows=()=>preparedHubClient().__hubAccount.shared.history();
 window.switchOwner=owner=>{window.owner=owner;hubAccounts.bind(owner)};
 const nativeSet=Storage.prototype.setItem;
 Storage.prototype.setItem=function(k,v){
  if(k.startsWith('rm-shared-write-v1:')){
   const slot=JSON.parse(v),last=slot.history.at(-1);
   if(slot.active===null&&last?.resolution==='saved'){
    const shown=document.querySelector('[aria-label="Latest manual tag result"]')||document.querySelector('[aria-label="Latest shared value"]');
    const current=load(slot.owner).tags[slot.target.key];
    if(!shown||JSON.parse(shown.textContent).seq!==current.seq)throw Error('Tag acknowledged before current row rendered');
   }
  }return nativeSet.call(this,k,v);
 };
 localStorage.setItem('offline-pack','keep');localStorage.setItem('akatsuki_outbox_rm','legacy');
 useStore.setState({hubState:'off'});
 createRoot(document.getElementById('root')).render(React.createElement(React.Fragment,null,React.createElement(NowStrip),React.createElement(SharedWriteRecovery)));window.ready=true;
 </script>`);
 let server,browser;
 try{
  server=await createServer({root,configFile:root+'vite.config.ts',server:{host:'127.0.0.1',port:0}});await server.listen();
  browser=await chromium.launch({headless:true,...(process.env.ROADMAP_TEST_CHROMIUM?{executablePath:process.env.ROADMAP_TEST_CHROMIUM}:{})});
  const context=await browser.newContext(),errors=[],url='http://127.0.0.1:'+server.httpServer.address().port+'/manual-tag-test.html';
  await context.route('http://127.0.0.1:54321/**',r=>r.fulfill({status:200,contentType:'application/json',body:'[]'}));
  async function newPage(){const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(url);await page.waitForFunction(()=>window.ready);return page}
  await work(await newPage(),newPage);assert.deepEqual(errors,[]);
 }finally{await browser?.close();await server?.close();await rm(path,{force:true})}
}
const review=async page=>{await page.getByRole('button',{name:'Review current suggestion tags',exact:true}).click();await page.getByLabel('Manual effort',{exact:true}).waitFor()};
const save=page=>page.getByRole('button',{name:'Save manual tag correction',exact:true}).click();
test('N2: actual NowStrip retains full reviewed value and exact opaque address even if suggestion changes',async()=>fixture(async page=>{
 assert.deepEqual(await page.evaluate(()=>window.calls),[]);
 await review(page);
 assert.match(await page.getByLabel('Original tag address').textContent(),/MEDICINE\/神経\/Elite/);
 assert.match(await page.getByLabel('Original tag address').textContent(),/opaque/);
 await page.getByLabel('Manual effort',{exact:true}).selectOption('high');
 await page.evaluate(()=>window.rotate());
 await save(page);await page.getByText(/Manual tag correction confirmed/).waitFor();
 const [server,calls,pending]=await page.evaluate(()=>[window.server(),window.calls,window.pending()]);
 const writes=calls.filter(c=>c.name==='ga_roadmap_shared_write');assert.equal(writes.length,1);
 assert.deepEqual(writes[0].args.p_target,{kind:'document',doc:'task_tags',path:'rm',key});
 assert.equal(writes[0].args.p_expected_revision,'00000000000000000000000000000002');
 assert.deepEqual(server.tags[key].value,{type:'study',effort:'high',level:'attacker',guessed:false,extra:{nested:['keep',7]}});
 assert.equal(server.tags[otherKey].value.effort,'low');assert.equal(server.suggestion.value.id,'other');
 assert.deepEqual(pending,[]);
}));
test('N2: two editors conflict without overwriting a newer untouched field; keep latest retains original draft',async()=>fixture(async(a,newPage)=>{
 const b=await newPage();await review(a);await review(b);
 await a.getByLabel('Manual type',{exact:true}).selectOption('admin');await save(a);
 await a.getByText(/Manual tag correction confirmed/).waitFor();
 await b.getByLabel('Manual effort',{exact:true}).selectOption('high');await save(b);
 await b.getByText(/A newer tag was kept/).waitFor();
 const [state,pending]=await b.evaluate(()=>[window.server(),window.pending()]);
 assert.equal(state.tags[key].value.type,'admin');assert.equal(state.tags[key].value.effort,'low');
 assert.equal(pending.length,1);assert.equal(pending[0].expectedRevision,'00000000000000000000000000000002');
 assert.equal(pending[0].change.value.type,'study');
 await b.getByRole('button',{name:'Retry original shared draft',exact:true}).click();await b.getByText(/A newer shared value was kept/).waitFor();
 await b.getByRole('button',{name:'Keep latest value',exact:true}).click();await b.waitForFunction(()=>window.pending().length===0);
 assert.ok((await b.evaluate(()=>window.historyRows())).some(x=>x.intent.requestId===pending[0].requestId&&x.resolution==='kept-current'));
 await review(b);await b.getByLabel('Manual effort',{exact:true}).selectOption('high');await save(b);
 await b.getByText(/Manual tag correction confirmed/).waitFor();
 const v=await b.evaluate(k=>window.server().tags[k].value,key);assert.equal(v.type,'admin');assert.equal(v.effort,'high');
}));
test('N2: lost reply retries exact request after reload and displays later tombstone before acknowledgement',async()=>fixture(async page=>{
 await review(page);await page.getByLabel('Manual effort',{exact:true}).selectOption('high');
 await page.evaluate(()=>window.mode='lost');await save(page);await page.getByText(/Shared save was not confirmed/).waitFor();
 const pending=await page.evaluate(()=>window.pending());assert.equal(pending.length,1);
 await page.evaluate(()=>window.external({deleted_at:'2026-11-29T01:00:00Z'}));
 await page.reload();await page.waitForFunction(()=>window.ready);
 await page.getByRole('button',{name:'Retry original shared draft',exact:true}).click();await page.waitForFunction(()=>window.pending().length===0);
 const write=await page.evaluate(()=>window.calls.find(c=>c.name==='ga_roadmap_shared_write'));
 assert.equal(write.args.p_request_id,pending[0].requestId);assert.deepEqual(write.args.p_change,pending[0].change);assert.equal(write.args.p_expected_revision,pending[0].expectedRevision);
 assert.match(await page.getByLabel('Latest shared value',{exact:true}).textContent(),/2026-11-29T01:00:00Z/);
 await page.getByRole('button',{name:'Review current suggestion tags',exact:true}).click();
 await page.getByText(/Manual correction cannot restore a removed tag/).waitFor();
 assert.equal(await page.getByRole('button',{name:'Save manual tag correction',exact:true}).count(),0);
 assert.deepEqual(await page.evaluate(()=>[localStorage.getItem('offline-pack'),localStorage.getItem('akatsuki_outbox_rm')]),['keep','legacy']);
}));
test('N2: late A–B–A reply cannot clear original owner draft or render stale tag',async()=>fixture(async page=>{
 await review(page);await page.getByLabel('Manual effort',{exact:true}).selectOption('high');
 await page.evaluate(()=>window.mode='hold');await save(page);await page.waitForFunction(()=>typeof window.finish==='function');
 await page.evaluate(()=>{window.switchOwner(window.B);window.switchOwner(window.A);window.finish()});
 await page.waitForFunction(()=>window.pending().length===1);
 assert.equal(await page.getByLabel('Latest manual tag result',{exact:true}).count(),0);
 assert.equal(await page.evaluate(()=>window.pending()[0].change.value.effort),'high');
}));
