import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFile,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {createServer} from 'vite';
import {chromium} from 'playwright';
import {prepareMirrorVisibilityCandidate} from '../mirror-visibility/prepare.mjs';
const owner='a5b20000-0000-4000-8000-000000000001',id=n=>'a5b20000-0000-4000-8000-'+String(n).padStart(12,'0');
test('isolated candidate mirror panel shows distinct same-title records, reversible review, and retires stale display', {timeout:120000},async()=>{
 const {workspace,root}=await prepareMirrorVisibilityCandidate();
 let server,browser;
 try{
  const app=await readFile(join(root,'src/App.tsx'),'utf8');assert.equal(app.split('<MirrorVisibility />').length,3);
  const stamp='2026-12-04T00:00:00+00:00',records=[
   {task_id:id(2),title:'Same title',done:false,updated_at:stamp,state:'linked',link_count:1,link_id:id(20),source_seq:'9007199254740993'},
   {task_id:id(3),title:'Same title',done:true,updated_at:stamp,state:'linked',link_count:1,link_id:id(21),source_seq:'12'},
   {task_id:id(4),title:'Same title',done:false,updated_at:stamp,state:'unlinked-review',link_count:0,link_id:null,source_seq:null}
  ];
  const report={protocol:'rm-a5b-mirror-visibility-v1',owner_id:owner,complete:true,scope:'legacy-link-display-only',task_count:5,link_count:2,unmatched_link_count:0,records,productionQualified:false,admissionEnabled:false,mutationAllowed:false};
  await writeFile(join(root,'mirror-test.html'),`<!doctype html><meta charset="utf-8"><div id="root"></div><script type="module">
   import React from 'react';import {createRoot} from 'react-dom/client';
   import {createCandidateAccountLifecycle} from '/src/lib/account-lifecycle.ts';
   import {MirrorVisibility} from '/src/store/MirrorVisibility.tsx';
   const account=createCandidateAccountLifecycle();
   account.observeSession({user:{id:${JSON.stringify(owner)}},access_token:'synthetic-only'});
   const ready=()=>{const l=account.beginRead();account.markReady(l)};ready();
   const reply=${JSON.stringify(report)};
   window.calls=0;window.retire=()=>account.invalidate('offline');window.readyAccount=ready;
   const client={rpc:async(name,args)=>{if(name!=='ga_roadmap_mirror_visibility'||Object.keys(args).length)throw Error('Unexpected call');window.calls++;return {data:structuredClone(reply),error:null}}};
   createRoot(document.getElementById('root')).render(React.createElement(MirrorVisibility,{account,client}));
  </script>`);
  server=await createServer({root,configFile:join(root,'vite.config.ts'),server:{host:'127.0.0.1',port:0}});await server.listen();
  const origin='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({headless:true});
  const context=await browser.newContext({viewport:{width:390,height:844}}),external=[],errors=[];
  await context.route('**/*',r=>{if(new URL(r.request().url()).origin===origin)return r.continue();external.push(r.request().url());return r.abort('blockedbyclient')});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/mirror-test.html');
  const panel=page.getByRole('region',{name:'Weekly Focus mirror review'});
  await panel.getByRole('button',{name:'Review mirror links'}).click();
  const items=panel.getByRole('list',{name:'Mirror review records'}).getByRole('listitem');
  await items.nth(2).waitFor();assert.equal(await items.count(),3);
  assert.equal(await items.nth(0).getAttribute('data-task-id'),id(2));
  await panel.getByRole('button',{name:'Linked only'}).click();assert.equal(await items.count(),2);
  assert.match(await panel.innerText(),/1 review records are outside/);
  await panel.getByRole('button',{name:'Needs review'}).click();assert.equal(await items.count(),1);
  assert.equal(await items.first().getAttribute('data-task-id'),id(4));
  await panel.getByRole('button',{name:'All mirror records'}).click();assert.equal(await items.count(),3);
  await page.evaluate(()=>window.retire());await panel.getByText('No current mirror review.',{exact:false}).waitFor();
  assert.equal(await items.count(),0);assert.equal(await page.evaluate(()=>window.calls),1);
  await page.evaluate(()=>window.readyAccount());await panel.getByRole('button',{name:'Review mirror links'}).click();await items.nth(2).waitFor();
  assert.equal(await items.count(),3);assert.equal(await page.evaluate(()=>window.calls),2);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 }finally{await browser?.close();await server?.close();await rm(workspace,{recursive:true,force:true})}
});
