import {test} from 'node:test';import assert from 'node:assert/strict';
import {writeFile,rm} from 'node:fs/promises';import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';import {chromium} from 'playwright';
const root=fileURLToPath(new URL('../../.staging/session-fixture/',import.meta.url));
async function fixture(work){
 const path=root+'place-settings-test.html';
 await writeFile(path,`<div id="root"></div><script type="module">
 import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
 import {supabase} from '/src/lib/supabase.ts';
 import {hubAccounts,preparedHubClient} from '/src/store/hub-account-sync.ts';
 import {SharedWriteRecovery} from '/src/store/SharedWriteRecovery.tsx';
 import {SettingsModal} from '/src/features/settings/SettingsModal.tsx';
 await supabase.auth.getSession();
 window.A='23000000-0000-4000-8000-000000000001';window.B='23000000-0000-4000-8000-000000000002';window.owner=window.A;
 const stamp='2026-11-29T00:00:00Z',revision=n=>String(n).padStart(32,'0');
 const initial=owner=>({seq:2,receipts:{},rows:Object.fromEntries(['a','b'].map((id,i)=>[id,{id,user_id:owner,label:owner===window.A?['Alpha','Beta'][i]:['Other Alpha','Other Beta'][i],class:'cafe',aliases:['alias-'+id],ord:(i+1)*10,lat:35.9,lng:139.6,radius_m:80,retired_at:null,seq:i+1}]))});
 const key=owner=>'fixture-places:'+owner;
 const load=(owner=window.owner)=>JSON.parse(localStorage.getItem(key(owner))||JSON.stringify(initial(owner)));
 const persist=(s,owner=window.owner)=>localStorage.setItem(key(owner),JSON.stringify(s));
 const snap=(t,owner=window.owner)=>{const r=load(owner).rows[t.id];return {protocol:'roadmap.shared.v1',owner,target:t,record:r??null,revision:r?revision(r.seq):null}};
 window.external=(id,patch)=>{const s=load();s.rows[id]={...(s.rows[id]??{id,user_id:window.owner,class:'cafe',aliases:[],ord:100,lat:null,lng:null,radius_m:null,retired_at:null}),...patch,seq:++s.seq};persist(s)};
 window.server=()=>load();window.calls=[];window.failId=null;window.holdId=null;
 const response=async(name,args)=>{
  const owner=window.owner,t=args.p_target;window.calls.push({name,args:structuredClone(args)});
  if(name==='ga_roadmap_shared_read')return {data:snap(t,owner),error:null};
  if(name!=='ga_roadmap_shared_write')throw Error('Unexpected mutation '+name);
  const s=load(owner),old=s.rows[t.id],prior=s.receipts[args.p_request_id],change=args.p_change;
  const r={protocol:'roadmap.shared.v1',owner,target:t,request_id:args.p_request_id,expected_revision:args.p_expected_revision,change,replayed:!!prior,status:prior||snap(t,owner).revision===args.p_expected_revision?'saved':'conflict'};
  if(r.status==='saved'){
   if(!prior){
    if(change.op==='create'&&Object.values(s.rows).some(p=>!p.retired_at&&p.label.toLowerCase()===change.label.toLowerCase()))return {data:null,error:{code:'23505',message:'place name matches another saved place; review places'}};
    const updated=change.op==='create'?{id:t.id,user_id:owner,label:change.label,class:change.class,ord:change.ord,aliases:change.aliases,lat:null,lng:null,radius_m:null,retired_at:null}:
     change.op==='edit'?{...old,...change.patch,aliases:change.patch.label&&change.patch.label!==old.label?[...old.aliases,old.label]:old.aliases}:
     {...old,retired_at:change.op==='retire'?stamp:null};
    s.rows[t.id]={...updated,seq:++s.seq};s.receipts[args.p_request_id]=revision(s.seq);persist(s,owner);
   }
   r.applied_revision=s.receipts[args.p_request_id];
  }
  r.current=snap(t,owner);
  if(window.holdId===t.id)await new Promise(resolve=>window.finish=resolve);
  return window.failId===t.id?{data:null,error:{code:'504'}}:{data:r,error:null};
 };
 const builder=fn=>{const q={select(){return q},eq(){return q},order(){return q},setHeader(){return q},abortSignal(){return q},then(yes,no){return Promise.resolve().then(fn).then(yes,no)}};return q};
 supabase.auth.getSession=async()=>({data:{session:{user:{id:window.owner,email:'fixture@example.invalid'},access_token:'synthetic:'+window.owner}},error:null});
 supabase.from=table=>builder(()=>({data:table==='akatsuki_places'?Object.values(load().rows).map(p=>({id:p.id})):[],error:null}));
 supabase.rpc=(name,args)=>builder(()=>response(name,args));
 hubAccounts.bind(window.owner);
 window.pending=()=>preparedHubClient().__hubAccount.shared.list();window.historyRows=()=>preparedHubClient().__hubAccount.shared.history();
 window.switchOwner=owner=>{window.owner=owner;hubAccounts.bind(owner)};
 const nativeSet=Storage.prototype.setItem;
 Storage.prototype.setItem=function(k,v){
  if(k.startsWith('rm-shared-write-v1:')){
   const slot=JSON.parse(v),last=slot.history.at(-1);
   if(slot.active===null&&last?.resolution==='saved'){
    const shown=document.querySelector('[aria-label="Latest place result"]')||document.querySelector('[aria-label="Latest shared value"]');
    const latest=load(slot.owner).rows[slot.target.id];
    if(!shown||JSON.parse(shown.textContent).seq!==latest.seq)throw Error('Saved place cleared before current row rendered');
   }
  }return nativeSet.call(this,k,v)
 };
 localStorage.setItem('offline-pack','keep');localStorage.setItem('legacy-places','keep');
 function Scene(){const [open,setOpen]=useState(false);return React.createElement(React.Fragment,null,
 React.createElement('button',{onClick:()=>setOpen(true)},'Open settings'),
 open&&React.createElement(SettingsModal,{onClose:()=>setOpen(false)}),React.createElement(SharedWriteRecovery))}
 createRoot(document.getElementById('root')).render(React.createElement(Scene));window.ready=true;
 </script>`);
 let server,browser;
 try{
  server=await createServer({root,configFile:root+'vite.config.ts',server:{host:'127.0.0.1',port:0}});await server.listen();
  browser=await chromium.launch({headless:true,...(process.env.ROADMAP_TEST_CHROMIUM?{executablePath:process.env.ROADMAP_TEST_CHROMIUM}:{})});
  const context=await browser.newContext(),errors=[],url='http://127.0.0.1:'+server.httpServer.address().port+'/place-settings-test.html';
  await context.route('http://127.0.0.1:54321/**',r=>r.fulfill({status:200,contentType:'application/json',body:'[]'}));
  async function newPage(){const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(url);await page.waitForFunction(()=>window.ready);return page}
  await work(await newPage(),newPage);assert.deepEqual(errors,[]);
 }finally{await browser?.close();await server?.close();await rm(path,{force:true})}
}
async function open(page){
 await page.getByRole('button',{name:'Open settings',exact:true}).click();
 await page.getByRole('button',{name:'Places',exact:true}).click();
 await page.getByLabel('Label for Alpha',{exact:true}).waitFor();
}
const save=page=>page.getByRole('button',{name:'Save',exact:true}).click();
const close=page=>page.getByRole('button',{name:'Close settings',exact:true}).click();
test('N1: real settings retains partial lost reply, exact request and later retired row through reload',async()=>fixture(async page=>{
 await open(page);
 await page.getByLabel('Label for Alpha',{exact:true}).fill('Alpha renamed');
 await page.getByLabel('Label for Beta',{exact:true}).fill('Beta renamed');
 await page.evaluate(()=>window.failId='b');await save(page);
 await page.getByText(/Some place changes are unconfirmed/).waitFor();
 const pending=await page.evaluate(()=>window.pending());assert.equal(pending.length,1);assert.equal(pending[0].target.id,'b');
 const first=await page.evaluate(()=>window.server());assert.equal(first.rows.a.label,'Alpha renamed');assert.equal(first.rows.a.lat,35.9);assert.deepEqual(first.rows.a.aliases,['alias-a','Alpha']);
 assert.equal(first.rows.b.label,'Beta renamed');
 await page.evaluate(()=>window.external('b',{label:'Beta later',retired_at:'2026-11-29T01:00:00Z'}));
 await page.reload();await page.waitForFunction(()=>window.ready);
 await page.getByRole('button',{name:'Retry original shared draft',exact:true}).click();
 await page.waitForFunction(()=>window.pending().length===0);
 const retry=await page.evaluate(()=>window.calls.find(c=>c.name==='ga_roadmap_shared_write'));assert.equal(retry.args.p_request_id,pending[0].requestId);assert.equal(retry.args.p_expected_revision,pending[0].expectedRevision);
 assert.match(await page.getByLabel('Latest shared value',{exact:true}).textContent(),/Beta later/);
 assert.match(await page.getByLabel('Latest shared value',{exact:true}).textContent(),/2026-11-29T01:00:00Z/);
 assert.equal(await page.evaluate(()=>localStorage.getItem('offline-pack')),'keep');
 assert.equal(await page.evaluate(()=>localStorage.getItem('legacy-places')),'keep');
}));
test('N1: two actual settings editors retain a stale retirement and never overwrite a newer rename',async()=>fixture(async(a,newPage)=>{
 const b=await newPage();await open(a);await open(b);
 await a.getByLabel('Label for Alpha',{exact:true}).fill('Alpha newer');await save(a);
 await a.getByLabel('Label for Alpha newer',{exact:true}).waitFor();await a.waitForFunction(()=>window.pending().length===0);
 await b.getByRole('button',{name:'Retire Alpha',exact:true}).click();await save(b);
 await b.getByText(/Some place changes are unconfirmed/).waitFor();
 const s=await b.evaluate(()=>window.server());assert.equal(s.rows.a.label,'Alpha newer');assert.equal(s.rows.a.retired_at,null);
 const p=await b.evaluate(()=>window.pending());assert.equal(p.length,1);assert.equal(p[0].expectedRevision,'00000000000000000000000000000001');assert.equal(p[0].change.op,'retire');
 await close(b);await b.getByRole('button',{name:'Retry original shared draft',exact:true}).click();
 await b.getByText(/A newer shared value was kept/).waitFor();
 await b.getByRole('button',{name:'Keep latest value',exact:true}).click();await b.waitForFunction(()=>window.pending().length===0);
 assert.ok((await b.evaluate(()=>window.historyRows())).some(x=>x.intent.requestId===p[0].requestId&&x.resolution==='kept-current'));
}));
test('N1: concurrent same-label creation does not mint another ID after refusal',async()=>fixture(async page=>{
 await open(page);
 await page.evaluate(()=>window.external('competitor',{label:'New cafe'}));
 await page.getByPlaceholder('New place — e.g. Café Veloce').fill('New cafe');
 await page.getByRole('button',{name:'+ Add',exact:true}).click();
 await page.getByText(/Couldn't add/).waitFor();
 const p=await page.evaluate(()=>window.pending());assert.equal(p.length,1);assert.match(p[0].target.id,/^rm-/);assert.equal(p[0].expectedRevision,null);assert.equal(p[0].change.op,'create');
 await page.getByRole('button',{name:'+ Add',exact:true}).click();
 await page.getByText(/Resolve the saved place creation/).waitFor();
 assert.deepEqual(await page.evaluate(()=>window.pending()),p);
 assert.equal(await page.evaluate(()=>window.calls.filter(c=>c.name==='ga_roadmap_shared_write').length),1);
 assert.equal(await page.evaluate(()=>Object.values(window.server().rows).filter(p=>p.label==='New cafe').length),1);
 await close(page);
 await page.getByRole('button',{name:'Retry original shared draft',exact:true}).click();
 await page.getByText(/The server refused the duplicate place name/).waitFor();
 await page.getByRole('button',{name:'Keep rejected draft in history',exact:true}).click();
 await page.waitForFunction(()=>window.pending().length===0);
 assert.ok((await page.evaluate(()=>window.historyRows())).some(x=>x.intent.requestId===p[0].requestId&&x.resolution==='rejected'));
 await open(page);
 await page.getByPlaceholder('New place — e.g. Café Veloce').fill('Different cafe');
 await page.getByRole('button',{name:'+ Add',exact:true}).click();
 await page.getByLabel('Label for Different cafe',{exact:true}).waitFor();
 await page.waitForFunction(()=>window.pending().length===0);
}));
test('N1: explicit restore is distinct and delayed A–B–A result cannot clear an original place draft',async()=>fixture(async page=>{
 await page.evaluate(()=>window.external('b',{retired_at:'2026-11-29T01:00:00Z'}));await open(page);
 await page.getByText('Retired · 1',{exact:true}).click();
 await page.getByRole('button',{name:'Restore on save',exact:true}).click();await save(page);
 await page.getByLabel('Label for Beta',{exact:true}).waitFor();await page.waitForFunction(()=>window.pending().length===0);
 assert.equal(await page.evaluate(()=>window.calls.find(c=>c.name==='ga_roadmap_shared_write').args.p_change.op),'restore');
 assert.equal(await page.evaluate(()=>window.server().rows.b.lat),35.9);
 await page.getByLabel('Label for Alpha',{exact:true}).fill('Alpha held');await page.evaluate(()=>window.holdId='a');await save(page);
 await page.waitForFunction(()=>typeof window.finish==='function');
 await page.evaluate(()=>{window.switchOwner(window.B);window.switchOwner(window.A);window.finish()});
 await page.waitForFunction(()=>window.pending().length===1);
 assert.equal(await page.getByLabel('Latest place result',{exact:true}).count(),0);
 assert.equal(await page.evaluate(()=>window.pending()[0].change.patch.label),'Alpha held');
}));
