// Extend #69 after its unchanged before-cases. No real owner or hosted target.
import assert from 'node:assert/strict';
import {rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {build,preview} from 'vite';
import {chromium} from 'playwright';
import {nativeSafetySql} from './session-source.mjs';
import {prepareNativeSafety} from './prepare-client.mjs';
const repo=fileURLToPath(new URL('../../',import.meta.url));
const route='ga_roadmap_native_patch';

export async function nativeSafetyAcceptance(context){
 const {sql,t,owner,other,id,lit,json,origin,signed,secret,publicState,protectedState}=context;
 assert.match(context.names,/^rm-min-[0-9a-f]{12}$/);
 assert.equal(context.db,context.names+'-db');
 assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
 const baseline=publicState(),protectedBefore=protectedState(),day='2099-12-05';
 assert.equal(sql('select count(*) from public.roadmap_tasks where id in ('+[450,451,452,453,454,455,456,457,460].map(n=>lit(id(n))).join(',')+');'),'0');
 // Negative control: an invalid historical association predating the guard
 // must remain exactly as it was, not be adopted by a later session call.
 sql("insert into public.roadmap_tasks(id,user_id,title) values("+[lit(id(457)),lit(owner),"'Synthetic historical conflict'"].join(',')+");"+
  "insert into public.roadmap_study_sessions(id,user_id,task_id,day_key,source) values("+[lit(id(458)),lit(other),lit(id(457)),lit(day),"'synthetic-conflict'"].join(',')+");");
 const beforeInstall=publicState();
 const candidate=await nativeSafetySql(context);
 sql("set rm_native_safety.fixture='synthetic-only';\n"+candidate.sql);
 assert.equal(publicState(),beforeInstall,'Installation touched existing rows');
 const request=async(path,method='GET',body,token=signed(owner))=>{
  const response=await fetch(origin+'/'+path,{method,headers:{'Content-Type':'application/json',Prefer:'return=representation',...(token?{Authorization:'Bearer '+token}:{})},
   ...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.timeout(15000)});
  const text=await response.text();return {status:response.status,body:text?JSON.parse(text):null};
 };
 const rpc=(name,args,token)=>request('rpc/'+name,'POST',args,token);
 const good=(r,status=200)=>{assert.equal(r.status,status,JSON.stringify(r));return r.body};
 const deny=(r,code,message)=>{assert.ok(r.status>=400,JSON.stringify(r));if(code)assert.equal(r.body?.code,code,JSON.stringify(r));if(message)assert.equal(r.body?.message,message)};
 const task=n=>JSON.parse(sql('select to_jsonb(t) from public.roadmap_tasks t where id='+lit(id(n))+';'));
 const exact=(n,patch)=>({id:id(n),expected_updated_at:task(n).updated_at,patch});
 const patch=(changes,token)=>rpc(route,{p_changes:changes},token);
 sql("notify pgrst, 'reload schema';");
 let ready=false;
 for(let i=0;i<120;i++){
  const r=await patch([]);
  if(r.body?.code==='22023'){ready=true;break}
  assert.ok(['PGRST202','PGRST002'].includes(r.body?.code),JSON.stringify(r));await delay(250);
 }
 assert.ok(ready,'Native patch endpoint not ready');
 const anonymous=signed(owner,secret,true),beforeAuth=publicState();
 assert.deepEqual(good(await request('roadmap_tasks?select=id','GET',undefined,anonymous)),[]);
 deny(await request('roadmap_tasks','POST',{id:id(459),title:'Denied anonymous'},anonymous),'42501');
 deny(await patch([exact(12,{title:'Denied anonymous'})],anonymous),'42501','RM_NATIVE_ACTOR_DENIED');
 deny(await rpc('roadmap_start_session',{p_task_id:id(12),p_day_key:day,p_source:'synthetic-safety'},null));
 deny(await rpc('roadmap_start_session',{p_task_id:id(12),p_day_key:day,p_source:'synthetic-safety'},anonymous),'42501','RM_NATIVE_ACTOR_DENIED');
 deny(await rpc('roadmap_start_session',{p_task_id:id(12),p_day_key:day,p_source:'synthetic-safety'},signed(other)),'42501','RM_NATIVE_SESSION_TASK_REQUIRED');
 deny(await rpc('roadmap_start_session',{p_task_id:id(20),p_day_key:day,p_source:'synthetic-safety'}),'42501','RM_NATIVE_SESSION_TASK_REQUIRED');
 deny(await rpc('roadmap_complete_session',{p_task_id:id(12),p_source:'synthetic-safety',p_day_key:day},anonymous),'42501','RM_NATIVE_ACTOR_DENIED');
 deny(await request('roadmap_study_sessions','POST',{id:id(459),task_id:id(20),day_key:day,source:'synthetic-safety'}),'42501','RM_NATIVE_SESSION_TASK_REQUIRED');
 const conflictArgs={p_task_id:id(457),p_day_key:day,p_source:'synthetic-safety'};
 deny(await rpc('roadmap_start_session',conflictArgs),'42501','RM_NATIVE_SESSION_OWNER_REQUIRED');
 deny(await rpc('roadmap_complete_session',conflictArgs),'42501','RM_NATIVE_SESSION_OWNER_REQUIRED');
 assert.equal(publicState(),beforeAuth,'Refused native calls changed rows');
 // Ordinary task and session positive controls; synthetic IDs only.
 sql("insert into public.roadmap_tasks(id,user_id,title,kind) values("+[lit(id(450)),lit(owner),"'Native safety root'","'group'"].join(',')+");"+
  "insert into public.roadmap_tasks(id,user_id,parent_id,title,position) values"+
  [451,452,453].map((n,i)=>'('+[lit(id(n)),lit(owner),lit(id(450)),lit('Native safety '+n),i].join(',')+')').join(',')+";"+
  "insert into public.roadmap_tasks(id,user_id,parent_id,title,position) values("+[lit(id(456)),lit(owner),lit(id(5)),"'Synthetic mixed reorder'",100].join(',')+");"+
  "insert into public.roadmap_tasks(id,user_id,parent_id,title,kind,position) values("+[lit(id(460)),lit(owner),lit(id(450)),"'Synthetic cycle group'","'group'",10].join(',')+");");
 const ownArgs={p_task_id:id(451),p_day_key:day,p_source:'synthetic-safety'};
 const sid=good(await rpc('roadmap_start_session',ownArgs));
 assert.match(sid,/^[0-9a-f-]{36}$/);
 const sessionRow=()=>sql('select to_jsonb(s) from public.roadmap_study_sessions s where id='+lit(sid)+';');
 const sessionBefore=sessionRow();
 assert.equal(good(await rpc('roadmap_start_session',ownArgs)),sid);
 assert.equal(sessionRow(),sessionBefore);
 assert.equal(good(await rpc('roadmap_complete_session',ownArgs)),sid);
 const complete=sessionRow();
 deny(await request('roadmap_study_sessions?id=eq.'+sid,'PATCH',{task_id:id(20)}),'42501','RM_NATIVE_SESSION_TASK_REQUIRED');
 assert.equal(sessionRow(),complete);
 good(await request('roadmap_study_sessions?id=eq.'+sid,'PATCH',{completed_at:null,verification:'manual'}));
 assert.equal(JSON.parse(sessionRow()).completed_at,null);
 good(await request('roadmap_study_sessions?id=eq.'+sid,'DELETE'));
 // id 12 sorts before protected id 14. The first ordinary update can run
 // before the second is refused, but the transaction must roll back both.
 const beforeBatch=publicState();
 deny(await patch([exact(12,{title:'Must rollback'}),exact(14,{title:'Protected'})]),'42501','RM_MIN_CHECKED_WRITER_REQUIRED');
 deny(await patch([exact(451,{title:'Must rollback'}),exact(11,{title:'Linked-only protected'})]),'42501','RM_MIN_CHECKED_WRITER_REQUIRED');
 deny(await patch([exact(451,{title:'Must rollback'}),exact(20,{title:'Other owner'})]),'PT409','RM_NATIVE_ROW_STALE_OR_UNAVAILABLE');
 deny(await patch([exact(451,{position:7}),exact(451,{position:8})]),'22023','RM_NATIVE_DUPLICATE_ID');
 deny(await patch([{...exact(451,{position:7}),patch:{user_id:other}}]),'22023','RM_NATIVE_PATCH_INVALID');
 deny(await patch([{...exact(451,{title:'Stale'}),expected_updated_at:'2000-01-01T00:00:00Z'}]),'PT409','RM_NATIVE_ROW_STALE_OR_UNAVAILABLE');
 deny(await patch([exact(450,{parent_id:id(450)})]),'PT409','RM_NATIVE_PARENT_REQUIRED');
 deny(await patch([exact(450,{parent_id:id(460)})]),'PT409','RM_NATIVE_PARENT_CYCLE');
 assert.equal(publicState(),beforeBatch);
 const committed=good(await patch([exact(451,{title:'Edited ordinary',position:2}),exact(452,{position:0}),exact(453,{position:1,tags:['parked']})]));
 assert.equal(committed.length,3);assert.equal(task(451).title,'Edited ordinary');assert.equal(task(452).position,0);
 assert.deepEqual(task(453).tags,['parked']);
 // Seed stale daily rows with explicit timestamps; no trigger is disabled.
 sql("insert into public.roadmap_tasks(id,user_id,parent_id,title,position,done,tags,updated_at) values"+
  [454,455].map((n,i)=>'('+[lit(id(n)),lit(owner),lit(id(450)),lit('Synthetic daily '+n),3+i,'true',"array['daily-routine']","'2000-01-01T00:00:00Z'"].join(',')+')').join(',')+";");
 // Synthetic negative control: one reset fails while an unrelated one can
 // succeed. Neither row may change the displayed checkbox optimistically.
 sql("create function public.rm_native_fixture_refuse_daily() returns trigger language plpgsql as $$begin if old.id="+lit(id(454))+"::uuid and new.done=false then raise exception 'RM_NATIVE_FIXTURE_RESET_REFUSED' using errcode='42501';end if;return new;end$$;"+
  "create trigger rm_native_fixture_refuse_daily before update on public.roadmap_tasks for each row execute function public.rm_native_fixture_refuse_daily();");
 const {workspace,root}=await prepareNativeSafety();
 let server,browser,page;
 const failures=[],attempts=[];let loseReply=false,failRead=false;
 try{
  execFileSync(process.execPath,[resolve(repo,'node_modules/typescript/bin/tsc'),'--noEmit','--project',join(root,'tsconfig.json')],{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:60000});
  await build({root,configFile:join(root,'vite.config.ts'),logLevel:'error'});
  server=await preview({root,configFile:join(root,'vite.config.ts'),logLevel:'error',preview:{host:'127.0.0.1',port:0}});
  const ui='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({headless:true,...(process.env.ROADMAP_TEST_CHROMIUM?{executablePath:process.env.ROADMAP_TEST_CHROMIUM}:{})});
  const bc=await browser.newContext({timezoneId:'UTC'});
  await bc.addInitScript(config=>sessionStorage.setItem('rm-a5c-legacy-caller-session',JSON.stringify(config)),{origin,owner,token:signed(owner)});
  await bc.route('**/*',async r=>{
   const req=r.request(),u=new URL(req.url());
   if(u.origin===ui)return r.continue();
   if(u.origin!==origin){failures.push('External request: '+req.url());return r.abort()}
   if(req.method()==='OPTIONS')return r.continue();
   if(u.pathname==='/rpc/'+route&&req.method()==='POST'){
    attempts.push(req.postDataJSON());
    if(loseReply){
     loseReply=false;const response=await r.fetch();assert.equal(response.status(),200,await response.text());
     return r.fulfill({response,status:502,json:{code:'SYNTHETIC_LOST_REPLY',message:'Committed response lost'}});
    }
    return r.continue();
   }
   if(u.pathname==='/roadmap_tasks'&&req.method()==='GET'){
    if(failRead){failRead=false;return r.fulfill({status:403,headers:{'access-control-allow-origin':'*','content-type':'application/json'},json:{code:'FIXTURE_READBACK_DENIED',message:'Synthetic readback unavailable'}})}
    return r.continue();
   }
   failures.push('Unexpected request: '+req.method()+' '+u.pathname);return r.abort();
  });
  page=await bc.newPage();page.on('pageerror',e=>failures.push(String(e.stack??e)));
  await page.goto(ui);await page.waitForFunction(()=>window.nativeSafetyFixture?.ready===true,{},{timeout:20000});
  const state=()=>page.evaluate(()=>window.nativeSafetyFixture.state());
  const browserRow=async n=>(await state()).tree.find(x=>x.id===id(n));
  const batch=changes=>page.evaluate(async changes=>{
   try{await window.nativeSafetyFixture.batch(changes);return true}catch{return false}
  },changes);
  const reorder=(taskId,index)=>page.evaluate(async ({taskId,index})=>{
   try{await window.nativeSafetyFixture.reorder(taskId,index);return true}catch{return false}
  },{taskId,index});
  const rowBefore=await browserRow(451),dbBefore=publicState();
  assert.equal(await batch([{id:id(451),patch:{title:'Rollback in store'}},{id:id(11),patch:{title:'Protected'}}]),false);
  assert.equal(publicState(),dbBefore);assert.deepEqual(await browserRow(451),rowBefore);
  assert.match((await state()).error,/review/);
  assert.equal(await reorder(id(451),0),true);
  assert.equal(task(451).position,0);assert.equal((await browserRow(451)).position,0);
  const mixedBefore=publicState();
  assert.equal(await reorder(id(456),0),false);
  assert.equal(publicState(),mixedBefore);assert.equal((await browserRow(456)).position,task(456).position);
  // Lost success response: actual commit is read back, never blindly resent.
  const n=attempts.length;loseReply=true;
  assert.equal(await batch([{id:id(451),patch:{title:'Committed, reply lost'}}]),false);
  assert.equal(attempts.length,n+1);assert.equal(task(451).title,'Committed, reply lost');
  assert.equal((await browserRow(451)).title,task(451).title);
  // Failed readback retains the last confirmed display and an explicit error.
  const old=await browserRow(451);loseReply=true;failRead=true;
  assert.equal(await batch([{id:id(451),patch:{title:'Committed, readback unavailable'}}]),false);
  assert.deepEqual(await browserRow(451),old);assert.match((await state()).error,/review/);
  await page.evaluate(()=>window.nativeSafetyFixture.refresh());
  assert.equal((await browserRow(451)).title,task(451).title);
  // The daily rows were included in the prior reorder, which updated their
  // timestamps. Recreate only the synthetic stale state using a fresh pair.
  sql("delete from public.roadmap_tasks where id in ("+lit(id(454))+','+lit(id(455))+");"+
   "insert into public.roadmap_tasks(id,user_id,parent_id,title,position,done,tags,updated_at) values"+
   [454,455].map((n,i)=>'('+[lit(id(n)),lit(owner),lit(id(450)),lit('Synthetic daily '+n),3+i,'true',"array['daily-routine']","'2000-01-01T00:00:00Z'"].join(',')+')').join(',')+";");
  await page.evaluate(()=>window.nativeSafetyFixture.refresh());
  await page.evaluate(()=>window.nativeSafetyFixture.reset());
  assert.equal(task(454).done,true);assert.equal((await browserRow(454)).done,true);
  assert.equal(task(455).done,false);assert.equal((await browserRow(455)).done,false);
  assert.match((await state()).error,/Daily reset needs review/);
  sql('drop trigger rm_native_fixture_refuse_daily on public.roadmap_tasks;drop function public.rm_native_fixture_refuse_daily();');
  await page.evaluate(()=>window.nativeSafetyFixture.reset());
  assert.equal(task(454).done,false);assert.equal((await browserRow(454)).done,false);
  assert.deepEqual(failures,[]);
 }catch(e){throw Error(String(e.stack??e)+'\nNative browser: '+JSON.stringify({failures,attempts:attempts.length,state:page?await page.evaluate(()=>window.nativeSafetyFixture?.state()).catch(()=>null):null}),{cause:e})}
 finally{await browser?.close();await server?.close();await rm(workspace,{recursive:true,force:true})}
 // Remove only the explicit synthetic rows this test created. All earlier
 // fixture records, retained links, receipts and events remain untouched.
 sql("delete from public.roadmap_tasks where id in ("+[450,456,457].map(n=>lit(id(n))).join(',')+");");
 assert.equal(publicState(),baseline);assert.equal(protectedState(),protectedBefore);
 t.diagnostic(JSON.stringify({nativeSafety:{source:candidate.source,routines:candidate.routines,
  restrictiveOwnerPolicies:2,sessionAssociationGuard:true,atomicBatch:true,staleVersionHeld:true,
  mixedBatchRollback:true,mixedReorderRollback:true,confirmedDailyReset:true,lostReplyReadback:true,
  failedReadbackRetainsConfirmedView:true,existingRowsPreserved:true,fullApplicationQualified:false,productionQualified:false}}));
}
