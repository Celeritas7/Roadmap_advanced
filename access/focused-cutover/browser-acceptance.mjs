// Actual generated App, SDK and recovery/owner transport guards against the
// already qualified disposable PostgreSQL instance. Auth and HTTP routing are
// synthetic; the database is not PostgREST and calls are serialized on its
// one connection. Do not label this signed or independent-session acceptance.
import assert from 'node:assert/strict';
import {writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {createServer} from 'vite';
import {chromium} from 'playwright';
import {streamAcceptance} from '../stream-compatibility/acceptance.mjs';
import {prepareStreamCandidate} from '../stream-compatibility/prepare-client.mjs';
import {OWNER_COLLECTIONS} from '../client/owner-snapshot.ts';
import {pilotTableInventory} from '../acceptance/rm-a4d2e-server-witness.mjs';
import {pinned} from './pins.mjs';

const lit=v=>"'"+String(v).replaceAll("'","''")+"'";
const json=v=>lit(JSON.stringify(v))+'::jsonb';
const localApi='http://127.0.0.1:54321';
const receive='ga_roadmap_receive_task_event',ack='ga_roadmap_ack_task_event',
 next='ga_roadmap_stream_next',projection='ga_roadmap_recovery_hold_projection',visibility='ga_roadmap_mirror_visibility';
const specs=new Map(Object.values(OWNER_COLLECTIONS).map(s=>[s.table,s]));
const syncName='Synchronize / confirm saved event',refreshName='Refresh account data for delivery';
const panel=page=>page.getByRole('region',{name:'Reviewed mirror delivery'});
const visiblePanel=page=>page.getByRole('region',{name:'Weekly Focus mirror review'});
const isWrite=name=>name===receive||name===ack;
const queue=page=>page.evaluate(()=>Object.fromEntries(Object.keys(localStorage)
 .filter(k=>k.startsWith('rm-a5b-reviewed-stream:')).map(k=>[k,localStorage.getItem(k)])));
async function ready(page){
 await page.waitForFunction(()=>window.ready===true);
 await page.waitForFunction(()=>window.candidate?.candidateAccountSnapshot().canWrite===true,{},{timeout:20000});
 await panel(page).waitFor();
}
async function refresh(page){
 await panel(page).getByRole('button',{name:refreshName,exact:true}).click();
 await ready(page);
}
async function step(page,message){
 await panel(page).getByRole('button',{name:syncName,exact:true}).click();
 await panel(page).getByText(message,{exact:false}).waitFor({timeout:15000});
}
async function waitOwner(page,owner){
 await page.waitForFunction(id=>window.owner===id&&window.candidate?.candidateAccountSnapshot().canWrite===true
  &&window.store?.getState().tree.length>0&&window.store.getState().tree.every(t=>t.user_id===id),owner,{timeout:20000});
}

export async function focusedAcceptance(context){
 await streamAcceptance(context);
 const {t,sql,client,sourceEvent,legacy:x,fresh,unapproved,snapshot,predecessor}=context;
 const tables=await pilotTableInventory(sql);
 const beforeProjection=await snapshot(tables);
 await sql("set rm_a5b_mirror.fixture='synthetic-only';\n"+await pinned('mirror-visibility/projection-fixture.sql'));
 assert.equal(await snapshot(tables),beforeProjection,'Display installation changed predecessor rows');
 assert.equal(await sql('select ga_private.rm_hold_c3b3_catalog()::text;'),predecessor);
 const owner=x.owner,seq=x.seq+4,address=x.address,payload={title:'Browser exact stream update',done:false};
 const target=x.canonical,linkId=x.linkId;
 const count=()=>sql('select count(*) from public.roadmap_tasks where user_id='+lit(owner)+';');
 const preserved=()=>sql('select ga_private.rm_a5b_preserved_digest('+lit(owner)+','+json(address)+','+lit(target)+');');
 const initialCount=await count(),initialScope=await preserved();
 await sourceEvent(owner,seq,address,payload);
 const {workspace,root}=await prepareStreamCandidate();
 let server,browser;
 const errors=[],blocked=[],requests=[];
 let loseAck=false,tail=Promise.resolve();
 // PGlite uses one role/transaction state. Serialize only this fixture bridge;
 // never represent this as actual concurrently committed database sessions.
 const dbCall=work=>{const result=tail.then(work);tail=result.catch(()=>{});return result};
 const mutations=()=>requests.filter(r=>isWrite(r.name));
 try{
  const entry=join(root,'focused-cutover-test.html');
  await writeFile(entry,'<!doctype html><meta charset="utf-8"><div id="root"></div><script type="module">\n'+
   "import React from 'react';import {createRoot} from 'react-dom/client';import {supabase} from '/src/lib/supabase.ts';import '/src/index.css';\n"+
   'await supabase.auth.getSession();window.owner=sessionStorage.getItem("focused-owner")||'+JSON.stringify(owner)+';window.tokenGeneration=0;\n'+
   "const listeners=new Set();const session=()=>window.owner?{user:{id:window.owner,is_anonymous:false,email:'synthetic@example.invalid'},access_token:'synthetic:'+window.owner+':'+window.tokenGeneration}:null;\n"+
   "supabase.auth.getSession=async()=>({data:{session:session()},error:null});\n"+
   "supabase.auth.onAuthStateChange=fn=>{listeners.add(fn);queueMicrotask(()=>{if(listeners.has(fn))fn('INITIAL_SESSION',session())});return {data:{subscription:{unsubscribe(){listeners.delete(fn)}}}}};\n"+
   "window.authChange=id=>{window.owner=id;sessionStorage.setItem('focused-owner',id);for(const fn of listeners)fn('SIGNED_IN',session())};\n"+
   "const [{default:App},{useStore},candidate]=await Promise.all([import('/src/App.tsx'),import('/src/store/useStore.ts'),import('/src/lib/client-runtime.ts')]);\n"+
   "window.store=useStore;window.candidate=candidate;useStore.setState({view:'plan',theme:'trailhead'});createRoot(document.getElementById('root')).render(React.createElement(App));window.ready=true;\n</script>");
  server=await createServer({root,configFile:join(root,'vite.config.ts'),server:{host:'127.0.0.1',port:0}});
  await server.listen();
  const origin='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({headless:true,...(process.env.ROADMAP_TEST_CHROMIUM?{executablePath:process.env.ROADMAP_TEST_CHROMIUM}:{})});
  async function device(label,viewport){
   const context=await browser.newContext({viewport,timezoneId:'UTC'});
   await context.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin===origin)return route.continue();
    if(url.origin!==localApi||!url.pathname.startsWith('/rest/v1/')){
     blocked.push({label,url:request.url()});return route.abort('blockedbyclient');
    }
    const method=request.method(),name=url.pathname.split('/').at(-1),headers=request.headers();
    const reply=(data,status=200,extra={})=>route.fulfill({status,contentType:'application/json',
     headers:{'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS',
      'access-control-allow-headers':'*','access-control-expose-headers':'Content-Range,Range-Unit',...extra},
     body:JSON.stringify(data)});
    if(method==='OPTIONS')return reply(null);
    try{
     const match=/^Bearer synthetic:([0-9a-f-]{36}):\d+$/.exec(headers.authorization??'');
     assert.ok(match&&[owner,fresh.owner,unapproved.owner].includes(match[1]),'Unexpected synthetic bearer');
     const actor=match[1];
     if(method==='GET'&&specs.has(name)){
      const spec=specs.get(name);
      assert.equal(url.searchParams.get('user_id'),'eq.'+actor);
      assert.equal(url.searchParams.get('select'),spec.columns);
      assert.equal(url.searchParams.get('order'),spec.order.map(c=>c+'.asc').join(','));
      if(url.searchParams.has('offset'))assert.equal(url.searchParams.get('offset'),'0');
      if(url.searchParams.has('limit'))assert.equal(url.searchParams.get('limit'),String(spec.limit));
      assert.equal(headers.prefer,'count=exact');
      const from=' from public.'+spec.table+' where user_id='+lit(actor)+'::uuid';
      const data=await dbCall(async()=>JSON.parse(await sql(
       "begin;set local timezone='UTC';set local request.jwt.claim.sub="+lit(actor)+
       ";set local request.jwt.claims="+lit(JSON.stringify({sub:actor,role:'authenticated',is_anonymous:false}))+
       ";set local role authenticated;select jsonb_build_object('rows',(select coalesce(jsonb_agg(to_jsonb(t) order by "+spec.order.join(',')+
       "),'[]') from (select "+spec.columns+from+" order by "+spec.order.join(',')+" limit "+spec.limit+
       ") t),'count',(select count(*)"+from+"))::text;rollback;")));
      requests.push({label,actor,name,method});
      const contentRange=data.rows.length?'0-'+(data.rows.length-1)+'/'+data.count:'*/'+data.count;
      return reply(data.rows,200,{'content-range':contentRange});
     }
     if(method==='POST'&&url.pathname==='/rest/v1/rpc/'+name&&[projection,visibility,next,receive,ack].includes(name)){
      const args=request.postDataJSON();
      if(isWrite(name)){assert.deepEqual(args,{p_seq:seq});assert.equal(actor,owner);}
      else assert.deepEqual(args,{});
      requests.push({label,actor,name,method,args});
      const result=await dbCall(()=>client(actor).rpc(name,args));
      if(result.error)return reply(result.error,result.error.code==='42501'?403:409);
      if(name===ack&&label==='desktop'&&loseAck){
       loseAck=false;
       return reply({code:'503',message:'Synthetic lost ACK after real SQL commit'},503);
      }
      return reply(result.data);
     }
     throw Error('Unexpected fixture route '+method+' '+url.pathname);
    }catch(error){
     errors.push(String(error?.stack??error));return reply({code:'TEST_ROUTE_ERROR',message:'Disposable route refused'},500);
    }
   });
   const page=await context.newPage();page.setDefaultTimeout(15000);
   page.on('pageerror',error=>errors.push(String(error.stack??error)));
   await page.goto(origin+'/focused-cutover-test.html');
   await ready(page).catch(async error=>{
    throw Error(error.message+'; fixture '+JSON.stringify({errors,blocked,requests,view:await page.evaluate(()=>({account:window.candidate?.candidateAccountSnapshot(),error:window.store?.getState().error}))}));
   });
   await waitOwner(page,owner);
   return page;
  }
  const desktop=await device('desktop',{width:1280,height:900});
  const mobile=await device('mobile',{width:390,height:844});
  const key='rm-a5b-reviewed-stream:rm-mirror-v1:'+owner+':'+seq;
  assert.deepEqual(await queue(desktop),{});assert.deepEqual(await queue(mobile),{});
  assert.equal(mutations().length,0,'Opening app sent a delivery without an action');
  await refresh(desktop);
  await step(desktop,'Receive saved. Refresh account data');
  const saved=await queue(desktop);assert.deepEqual(Object.keys(saved),[key]);
  assert.equal(JSON.parse(saved[key]).event.seq,seq);
  assert.equal(await sql('select status from public.akatsuki_requests where seq='+seq+';'),'pending');
  assert.equal(await sql('select count(*) from ga_private.roadmap_hub_acknowledged where auth_user_id='+lit(owner)+' and seq='+seq+';'),'0');
  const afterReceive=await snapshot(tables);
  // The second browser retains its own queue; the same server event returns
  // the same task, not a second creation or a historical state.
  await step(mobile,'Receive saved. Refresh account data');
  assert.deepEqual(await queue(mobile),saved);
  assert.equal(await snapshot(tables),afterReceive);
  await refresh(desktop);loseAck=true;
  await step(desktop,'Delivery needs review.');
  assert.deepEqual(await queue(desktop),saved);assert.equal(loseAck,false);
  assert.equal(await sql('select status from public.akatsuki_requests where seq='+seq+';'),'delivered');
  const afterAck=await snapshot(tables);
  await refresh(mobile);
  await step(mobile,'Exact event acknowledged.');
  assert.deepEqual(await queue(mobile),{});assert.equal(await snapshot(tables),afterAck);
  // Original saved attempt remains bound to its owner across a real App
  // account transition and document reload, including a revoked other owner.
  const beforeSwitch=mutations().length;
  await desktop.evaluate(id=>window.authChange(id),fresh.owner);
  await desktop.getByRole('alert',{name:'Account change'}).waitFor();
  await desktop.waitForFunction(()=>window.store.getState().tree.length===0);
  assert.deepEqual(await queue(desktop),saved);
  await desktop.getByRole('button',{name:'Reload safely'}).click();
  await ready(desktop);await waitOwner(desktop,fresh.owner);
  await step(desktop,'Delivery needs review.');
  assert.equal(mutations().length,beforeSwitch);
  assert.deepEqual(await queue(desktop),saved);
  await desktop.evaluate(id=>window.authChange(id),owner);
  await desktop.getByRole('alert',{name:'Account change'}).waitFor();
  await desktop.getByRole('button',{name:'Reload safely'}).click();
  await ready(desktop);await waitOwner(desktop,owner);
  assert.equal(mutations().length,beforeSwitch,'Reload or account change sent a saved delivery');
  assert.deepEqual(await queue(desktop),saved);
  await step(desktop,'Exact event acknowledged.');
  assert.deepEqual(await queue(desktop),{});
  assert.equal(await snapshot(tables),afterAck);
  // The actual read-only visibility panel also works against the same
  // qualified database. Its filter never changes the main store or rows.
  const beforeView=await desktop.evaluate(()=>JSON.stringify(window.store.getState().tree));
  const mirror=visiblePanel(desktop);
  await mirror.getByRole('button',{name:'Review mirror links',exact:true}).click();
  const list=mirror.getByRole('list',{name:'Mirror review records'});
  await list.getByRole('listitem').nth(2).waitFor();
  assert.equal(await list.getByRole('listitem').count(),3);
  await mirror.getByRole('button',{name:'Linked only'}).click();
  assert.equal(await list.getByRole('listitem').count(),1);
  assert.equal(await list.getByRole('listitem').first().getAttribute('data-task-id'),target);
  await mirror.getByRole('button',{name:'Needs review'}).click();
  assert.deepEqual((await list.getByRole('listitem').evaluateAll(nodes=>nodes.map(n=>n.dataset.taskId))).sort(),[x.candidate,x.other].sort());
  await mirror.getByRole('button',{name:'All mirror records'}).click();
  assert.equal(await list.getByRole('listitem').count(),3);
  assert.equal(await desktop.evaluate(()=>JSON.stringify(window.store.getState().tree)),beforeView);
  assert.equal(await snapshot(tables),afterAck);
  assert.equal(await count(),initialCount);assert.equal(await preserved(),initialScope);
  const link=JSON.parse(await sql('select to_jsonb(l)::text from public.akatsuki_links l where id='+lit(linkId)+';'));
  assert.equal(link.b_addr.id,target);assert.equal(Number(link.seq),seq);
  const updated=JSON.parse(await sql('select to_jsonb(t)::text from public.roadmap_tasks t where id='+lit(target)+';'));
  assert.equal(updated.title,payload.title);assert.equal(updated.done,payload.done);
  for(const table of ['roadmap_mirror_receipts','roadmap_hub_received','roadmap_hub_acknowledged'])
   assert.equal(await sql('select count(*) from ga_private.'+table+' where auth_user_id='+lit(owner)+' and seq='+seq+';'),'1');
  assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);
  assert.equal(await sql('select ga_private.rm_hold_c3b3_catalog()::text;'),predecessor);
  t.diagnostic(JSON.stringify({browserSessions:2,actualApp:true,actualSdk:true,actualPostgresql:true,syntheticAuthAndHttp:true,
   newEvents:1,duplicateTaskRows:0,exactLinkRetained:true,lostAckRecovered:true,
   ownerSwitchPreservedQueue:true,visibilityFilterPreservedStore:true,productionQualified:false}));
 }finally{
  await browser?.close();await server?.close();await tail;await rm(workspace,{recursive:true,force:true});
 }
}
