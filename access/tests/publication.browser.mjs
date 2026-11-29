import {test} from 'node:test';import assert from 'node:assert/strict';
import {writeFile,rm} from 'node:fs/promises';import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';import {chromium} from 'playwright';
const root=fileURLToPath(new URL('../../.staging/session-fixture/',import.meta.url));
async function fixture(work){
 const path=root+'publication-test.html';
 await writeFile(path,`<div id="root"></div><script src="/akatsuki/akatsuki-client.js"></script><script src="/akatsuki/rm-adapter.js"></script><script type="module">
 import React from 'react';import {createRoot} from 'react-dom/client';
 import {supabase} from '/src/lib/supabase.ts';import {useStore} from '/src/store/useStore.ts';
 import {hubAccounts,preparedHubClient} from '/src/store/hub-account-sync.ts';
 import {mirrors} from '/src/store/mirror-sync.ts';
 import {suggestionAnswers} from '/src/store/suggestion-sync.ts';
 import {sessionActions} from '/src/store/studySessions.ts';
 import {bootHub,onTask} from '/src/lib/rmHub.ts';import {tick} from '/src/lib/suggester.ts';
 import {PublicationRecovery} from '/src/store/PublicationRecovery.tsx';
 await supabase.auth.getSession();
 const id=n=>'24000000-0000-4000-8000-'+String(n).padStart(12,'0'),A=id(1),B=id(2),stamp='2026-11-29T00:00:00Z';
 const native={id:id(3),user_id:A,parent_id:null,title:'Study native',kind:'task',tags:['lang'],done:false,position:0,expanded:true,streak:0,streak_day:null,created_at:stamp,updated_at:stamp};
 const address={board_id:'wf-board',item_key:'study:MEDICINE/神経',sub_id:'one',opaque:{keep:'exact'}};
 const mirror={...native,id:id(4),title:'Study mirror',tags:['wf','lang']},payload={title:mirror.title,done:false},key=address.board_id+'/'+address.item_key+'/'+address.sub_id;
 const target={kind:'document',doc:'roadmap_now',path:'suggestion',key:''},rev=n=>String(n).padStart(32,'0'),slotKey=owner=>'fixture-publication:'+owner;
 window.A=A;window.B=B;window.owner=A;window.calls=[];window.mode='ok';window.address=address;window.mirrorId=mirror.id;
 const initial=owner=>({sequence:1,receipts:{},current:{protocol:'roadmap.publication.v1',owner,revision:rev(1),suggestion:null,banner:{protocol:'roadmap.shared.v1',owner,target,revision:null,record:null}}});
 const load=(owner=window.owner)=>JSON.parse(localStorage.getItem(slotKey(owner))||JSON.stringify(initial(owner)));
 const persist=(state,owner=window.owner)=>localStorage.setItem(slotKey(owner),JSON.stringify(state));
 function setPublication(state,proposal,owner=window.owner){
  const {task_updated_at,...p}=proposal,old=state.current.banner.record,n=++state.sequence;
  const s={...p,user_id:owner,made_at:stamp,answer:null,reason:null,answer_app:null,answered_at:null,missed:null,done_at:null};
  const value=Object.fromEntries(['id','task','title','level','say','tone_step','made_at','until'].map(k=>[k,s[k]]));
  state.current={...state.current,revision:rev(n),suggestion:s,banner:{protocol:'roadmap.shared.v1',owner,target,revision:rev(n),record:{user_id:owner,doc:'roadmap_now',path:'suggestion',item_key:'',owner_app:'rm',updated_by:'rm',seq:n,deleted_at:s.task.board_id==='rm'?stamp:null,value:s.task.board_id==='rm'?old?.value??null:value}}};
 }
 window.newer=()=>{const state=load();setPublication(state,{id:'later-native',task:{board_id:'rm',item_key:'lang:root',sub_id:native.id},rm_task_id:native.id,task_updated_at:stamp,title:native.title,level:'attacker',ctx:{keep:'later'},tone_step:0,say:'Later',until:new Date(Date.now()+60000).toISOString()});persist(state)};
 window.server=()=>load();window.native=()=>useStore.setState({tree:[native]});window.rename=()=>useStore.setState(s=>({tree:s.tree.map(t=>({...t,title:'Changed after review'}))}));
 const respond=async(name,args)=>{
  const owner=window.owner;window.calls.push({name,args:structuredClone(args)});
  if(name==='ga_roadmap_receive_task_event')return {error:null,data:{seq:11,address,payload,from_app:'wf',to_app:'rm',kind:'task.upsert',last_seq:11,replayed:false,task_id:mirror.id,suppressed:false,source_deleted:false,tasks:[mirror]}};
  if(name==='ga_roadmap_ack_task_event')return {error:null,data:{seq:11,address,status:'delivered',outcome:'paired',replayed:false}};
  if(name==='ga_roadmap_publication_read')return {error:null,data:load(owner).current};
  if(name!=='ga_roadmap_publication_write')throw Error('Unexpected RPC '+name);
  const state=load(owner),prior=state.receipts[args.p_request_id],status=prior||state.current.revision===args.p_expected_revision?'saved':'conflict';
  if(window.mode==='reject')return {data:null,error:{code:'22023',message:'suggestion time requires review'}};
  if(status==='saved'&&!prior){
   const c=args.p_change;
   if(c.op==='publish')setPublication(state,c.suggestion,owner);
   else if(c.op==='clear'){
    const n=++state.sequence,old=state.current.banner.record;
    state.current={...state.current,revision:rev(n),banner:{...state.current.banner,revision:rev(n),record:{user_id:owner,doc:'roadmap_now',path:'suggestion',item_key:'',owner_app:'rm',updated_by:'rm',seq:n,deleted_at:stamp,value:old?.value??null}}};
   }
   state.receipts[args.p_request_id]=state.current.revision;persist(state,owner);
  }
  const result={protocol:'roadmap.publication.v1',owner,request_id:args.p_request_id,expected_revision:args.p_expected_revision,change:args.p_change,status,replayed:!!prior,current:state.current,...(status==='saved'?{applied_revision:state.receipts[args.p_request_id]}:{})};
  if(window.mode==='hold')await new Promise(resolve=>window.finish=resolve);
  return window.mode==='lost'?{data:null,error:{code:'504'}}:{data:result,error:null};
 };
 const builder=fn=>{const q={select(){return q},eq(){return q},or(){return q},gte(){return q},setHeader(){return q},abortSignal(){return q},then(yes,no){return Promise.resolve().then(fn).then(yes,no)}};return q};
 supabase.auth.getSession=async()=>({data:{session:{user:{id:window.owner},access_token:'synthetic-owner'}},error:null});
 supabase.rpc=(name,args)=>builder(()=>respond(name,args));
 supabase.from=table=>builder(()=>{
  if(table==='roadmap_suggestions')return {data:[],error:null};
  if(table==='akatsuki_task_tags')return {data:window.external?[{user_id:window.owner,addr_key:key,board_id:address.board_id,item_key:address.item_key,sub_id:address.sub_id,title:mirror.title,ctx:[],done:false,parked:false,deleted:false,type:'reading',effort:'medium',level:'attacker',guessed:false,wf_updated_at:stamp,rm_seq:2}]:[],error:null};
  throw Error('Unexpected table '+table);
 });
 const bind=owner=>{window.owner=owner;hubAccounts.bind(owner);mirrors.bind(owner);suggestionAnswers.bind(owner);sessionActions.bind(owner)};
 bind(A);window.bind=bind;
 useStore.setState({tree:[native],sessions:[],log:[],loading:false,initialized:true});
 const factory=window.RmHub;
 window.RmHub=Object.assign((...args)=>{const h=factory(...args);h.start=()=>()=>{};return h},factory);
 window.initialize=async(external=false)=>{window.external=external;await bootHub(useStore);if(external){useStore.setState({tree:[]});await onTask(address,payload,11)}};
 window.tick=tick;window.pending=()=>preparedHubClient().__hubAccount.publication.pending();window.historyRows=()=>preparedHubClient().__hubAccount.publication.history();
 const originalSet=Storage.prototype.setItem;
 Storage.prototype.setItem=function(k,v){
  if(k.startsWith('rm-publication-v1:')){
   const s=JSON.parse(v),last=s.history.at(-1);
   if(s.active===null&&['saved','kept-current'].includes(last?.resolution)){
    const view=document.querySelector('[aria-label="Latest publication result"]');
    if(!view||JSON.parse(view.textContent).revision!==load(s.owner).current.revision)throw Error('Publication closed before latest result rendered');
   }
  }return originalSet.call(this,k,v)
 };
 localStorage.setItem('offline-pack','keep');localStorage.setItem('akatsuki_outbox_rm','legacy');
 createRoot(document.getElementById('root')).render(React.createElement(PublicationRecovery));window.ready=true;
 </script>`);
 let server,browser;
 try{
  server=await createServer({root,configFile:root+'vite.config.ts',server:{host:'127.0.0.1',port:0}});await server.listen();
  browser=await chromium.launch({headless:true,...(process.env.ROADMAP_TEST_CHROMIUM?{executablePath:process.env.ROADMAP_TEST_CHROMIUM}:{})});
  const context=await browser.newContext(),errors=[],url='http://127.0.0.1:'+server.httpServer.address().port+'/publication-test.html';
  await context.route('http://127.0.0.1:54321/**',r=>r.fulfill({status:200,contentType:'application/json',body:'[]'}));
  async function newPage(){const p=await context.newPage();p.on('pageerror',e=>errors.push(e.message));await p.goto(url);await p.waitForFunction(()=>window.ready).catch(e=>{throw Error(e.message+'; '+errors.join(' | '))});await p.getByRole('button',{name:'Review next suggestion',exact:true}).waitFor();return p}
  await work(await newPage(),newPage);assert.deepEqual(errors,[]);
 }finally{await browser?.close();await server?.close();await rm(path,{force:true})}
}
const review=async page=>{await page.getByRole('button',{name:'Review next suggestion',exact:true}).click();await page.getByRole('button',{name:'Save reviewed publication',exact:true}).waitFor();return JSON.parse(await page.getByLabel('Proposed publication').textContent())};
const save=page=>page.getByRole('button',{name:'Save reviewed publication',exact:true}).click();
const retry=page=>page.getByRole('button',{name:'Retry original publication',exact:true}).click();
test('N4B actual copied generator reviews exact native proposal and publishes atomically; no timer or uncoupled writes',async()=>fixture(async page=>{
 await page.evaluate(()=>window.tick());assert.deepEqual(await page.evaluate(()=>window.calls),[]);
 await page.evaluate(()=>window.initialize());
 const c=await review(page);assert.equal(c.op,'publish');assert.equal(c.suggestion.task.board_id,'rm');
 assert.equal(await page.evaluate(()=>window.calls.filter(c=>c.name==='ga_roadmap_publication_write').length),0);
 await save(page);await page.getByText(/Publication confirmed/).waitFor();
 assert.equal(await page.evaluate(()=>window.pending()),null);
 const s=await page.evaluate(()=>window.server().current);assert.equal(s.suggestion.id,c.suggestion.id);assert.ok(s.banner.record.deleted_at);
 assert.equal((await review(page)).op,'sync');await save(page);await page.getByText(/Publication confirmed/).waitFor();
 assert.equal(await page.evaluate(()=>window.historyRows().length),2);
}));
test('N4B exact checked mirror address survives lost publication response and reload; later native state is rendered before closure',async()=>fixture(async page=>{
 await page.evaluate(()=>window.initialize(true));const c=await review(page);
 assert.equal(c.op,'publish');assert.deepEqual(c.suggestion.task,await page.evaluate(()=>window.address));assert.equal(c.suggestion.rm_task_id,await page.evaluate(()=>window.mirrorId));
 await page.evaluate(()=>window.mode='lost');await save(page);await page.getByText(/Publication was not confirmed/).waitFor();
 const p=await page.evaluate(()=>window.pending());assert.deepEqual(p.change,c);assert.equal(p.expectedRevision,'00000000000000000000000000000001');
 await page.evaluate(()=>window.newer());await page.reload();await page.waitForFunction(()=>window.ready);
 await retry(page);await page.getByText(/Publication confirmed/).waitFor();
 assert.equal(await page.evaluate(()=>window.pending()),null);
 const r=JSON.parse(await page.getByLabel('Latest publication result').textContent());assert.equal(r.suggestion.id,'later-native');assert.ok(r.banner.record.deleted_at);
 const sent=await page.evaluate(()=>window.calls.find(c=>c.name==='ga_roadmap_publication_write'));
 assert.deepEqual(sent.args,{p_expected_revision:p.expectedRevision,p_request_id:p.requestId,p_change:p.change});
 assert.deepEqual(await page.evaluate(()=>[localStorage.getItem('offline-pack'),localStorage.getItem('akatsuki_outbox_rm')]),['keep','legacy']);
}));
test('N4B stale review does not overwrite newer publication and explicit keep-current preserves original history',async()=>fixture(async page=>{
 await page.evaluate(()=>window.initialize());const c=await review(page);
 await page.evaluate(()=>window.newer());await save(page);await page.getByText(/Newer publication kept/).waitFor();
 const pending=await page.evaluate(()=>window.pending());assert.deepEqual(pending.change,c);
 assert.match(await page.getByLabel('Latest publication result').textContent(),/later-native/);
 await page.getByRole('button',{name:'Keep latest publication',exact:true}).click();await page.waitForFunction(()=>window.pending()===null);
 assert.deepEqual(await page.evaluate(()=>window.historyRows()),[{intent:pending,resolution:'kept-current'}]);
 assert.equal(await page.evaluate(()=>window.calls.filter(c=>c.name==='ga_roadmap_publication_write').length),1);
}));
test('N4B a task edit before save prevents a new request; delayed account response preserves original slot',async()=>fixture(async page=>{
 await page.evaluate(()=>window.initialize());await review(page);await page.evaluate(()=>window.rename());
 await save(page);await page.getByText(/Suggestion inputs changed/).waitFor();assert.equal(await page.evaluate(()=>window.pending()),null);
 page.once('dialog',d=>d.accept());await page.evaluate(()=>window.native());await review(page);
 await page.evaluate(()=>window.mode='hold');await save(page);await page.waitForFunction(()=>typeof window.finish==='function');
 await page.evaluate(()=>{window.bind(window.B);window.bind(window.A);window.finish()});
 await page.waitForFunction(()=>window.pending()!==null);assert.equal(await page.getByLabel('Latest publication result').count(),0);
 assert.equal(await page.evaluate(()=>window.pending().owner),await page.evaluate(()=>window.A));
}));
