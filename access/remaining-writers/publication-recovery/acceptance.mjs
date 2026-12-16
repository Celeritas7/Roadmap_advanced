// Original App and original PublicationRecovery on real signed PostgREST.
// Provider replies, explicit remote edits and response delivery faults are
// fixture inputs; every successful application response comes from PostgreSQL.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {rm} from 'node:fs/promises';
import {join} from 'node:path';
import {build,preview} from 'vite';
import {chromium} from 'playwright';
import {preparePublicationRecoveryUi} from './prepare-client.mjs';
import {publicationRejectionCases,makePublicationOwner} from './rejection-cases.mjs';

function pause(){
 let arrive,release;
 const hit=new Promise(resolve=>{arrive=resolve}),wait=new Promise(resolve=>{release=resolve});
 return {hit,wait,arrive,release};
}
export async function publicationRecoveryAcceptance(ctx){
 const {op,lit,a,b,origin,tokenFor,candidate}=ctx;
 assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
 const rejection=await publicationRejectionCases(ctx),cases={...rejection.cases},trace=[],failures=[];
 const main=await makePublicationOwner(ctx,'Original publication recovery');
 const retiring=await makePublicationOwner(ctx,'Publication retirement');
 const owners=[main,retiring],tokenOwners=new Map(owners.map(x=>[tokenFor(x.owner),x.owner]));
 const rows=(table,where='true')=>JSON.parse(op("select coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text),'[]') from "+table+' r where '+where+';'));
 const tables=['public.roadmap_tasks','public.roadmap_suggestions','public.roadmap_suggestion_answers',
  'public.roadmap_study_sessions','public.akatsuki_requests','public.akatsuki_links','public.akatsuki_cursors',
  'public.weekly_focus_entries','public.weekly_focus_history','ga_private.rm_min_sources','ga_private.rm_min_pairs',
  'ga_private.rm_min_commands','ga_private.rm_min_suggestion_receipts','ga_private.rm_wf_server_receipts',
  'public.akatsuki_state','ga_private.roadmap_publication_receipts','ga_private.roadmap_shared_receipts'];
 const witness=()=>Object.fromEntries(tables.map(t=>[t,rows(t)]));
 const clock=()=>JSON.parse(op("select jsonb_build_object('hub',(select jsonb_build_array(last_value,is_called) from public.akatsuki_seq),'answer',(select jsonb_build_array(last_value,is_called) from public.roadmap_suggestion_answers_id_seq));"));
 const baseline=witness(),isOwn=r=>owners.some(x=>r.user_id===x.owner||r.owner_id===x.owner||r.auth_user_id===x.owner);
 const heldKeys=['akatsuki_outbox_rm','akatsuki_banner_rm','rm-publication-v1:'+b,'rm-suggestion-answer-v1:'+a+':'+randomUUID()];
 const heldValues=['[]','{"legacy":{"action":"dismiss","at":1}}','opaque foreign publication bytes\n','opaque earlier owner answer bytes\n'];
 const stamp=new Date().toISOString(),user=owner=>({id:owner,aud:'authenticated',role:'authenticated',email:owner+'@example.invalid',
  app_metadata:{provider:'google',providers:['google']},user_metadata:{},created_at:stamp,updated_at:stamp,is_anonymous:false});
 const contexts=[],pages=[],holds=[];let workspace,browser,server,ui;
 const section=page=>page.locator('section[aria-label="Suggestion publication recovery"]');
 const click=(page,name)=>page.getByRole('button',{name,exact:true}).click();
 const fullRoad=async page=>{await page.getByRole('navigation',{name:'Focus road'}).getByRole('button',{name:'Menu',exact:true}).dispatchEvent('click');await page.getByRole('button',{name:/^Full road/}).dispatchEvent('click')};
 const pubKey=owner=>'rm-publication-v1:'+owner;
 const slot=(page,owner)=>page.evaluate(key=>localStorage.getItem(key),pubKey(owner));
 async function rpc(owner,name,args){
  const response=await fetch(origin+'/rpc/'+name,{method:'POST',headers:{authorization:'Bearer '+tokenFor(owner),'content-type':'application/json'},
   body:JSON.stringify(args),redirect:'error',signal:AbortSignal.timeout(10000)});
  const data=await response.json();assert.equal(response.status,200,JSON.stringify(data));return data;
 }
 const read=owner=>rpc(owner,'ga_roadmap_publication_read',{});
 async function editTask(record,suffix){
  const before=rows('public.roadmap_tasks','id='+lit(record.taskId))[0];
  const response=await fetch(origin+'/roadmap_tasks?id=eq.'+record.taskId+'&user_id=eq.'+record.owner,{method:'PATCH',
   headers:{authorization:'Bearer '+tokenFor(record.owner),'content-type':'application/json',prefer:'return=representation'},
   body:JSON.stringify({title:before.title+suffix,updated_at:new Date().toISOString()}),redirect:'error',signal:AbortSignal.timeout(10000)});
  const data=await response.json();assert.equal(response.status,200,JSON.stringify(data));assert.equal(data.length,1);
  assert.equal(data[0].id,record.taskId);assert.equal(data[0].title,before.title+suffix);return data[0];
 }
 async function makeContext(record){
  const bc=await browser.newContext({timezoneId:'UTC',viewport:{width:390,height:844}}),fault={losePublication:false,hold:null};
  contexts.push(bc);
  await bc.addInitScript(({keys,values})=>{
   if(localStorage.getItem('rm-publication-recovery-fixture-108')==='1')return;
   for(let i=0;i<keys.length;i++)localStorage.setItem(keys[i],values[i]);
   localStorage.setItem('rm-publication-recovery-fixture-108','1');
  },{keys:heldKeys,values:heldValues});
  await bc.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url()),method=request.method(),path=url.pathname;
   if(url.origin!==ui){failures.push('Unexpected external origin');return route.abort()}
   try{
    if(path==='/auth/v1/authorize'){
     assert.equal(url.searchParams.get('provider'),'google');assert.equal(url.searchParams.get('prompt'),'select_account');
     const redirect=new URL(url.searchParams.get('redirect_to'));assert.equal(redirect.origin,ui);
     redirect.hash=new URLSearchParams({access_token:tokenFor(record.owner),refresh_token:'fixture-'+randomUUID(),
      expires_at:String(Math.floor(Date.now()/1000)+3600),expires_in:'3600',token_type:'bearer',type:'signup'}).toString();
     return route.fulfill({status:302,headers:{location:redirect.toString()}});
    }
    const actor=tokenOwners.get(request.headers().authorization?.replace(/^Bearer /,''));
    if(path==='/auth/v1/user'){assert.equal(actor,record.owner);return route.fulfill({status:200,json:user(actor)})}
    if(path==='/auth/v1/logout'){assert.equal(actor,record.owner);return route.fulfill({status:204})}
    assert.ok(!path.startsWith('/auth/v1/'),'Unexpected Auth operation');
    if(!path.startsWith('/rest/v1/'))return route.continue();
    assert.equal(actor,record.owner,'Original verified account required');
    const dest=path.slice('/rest/v1'.length),headers={...request.headers()};delete headers.host;
    const started=Date.now(),response=await route.fetch({url:origin+dest+url.search,headers,maxRedirects:0,timeout:20000});
    const entry={owner:actor,method,path:dest,status:response.status(),body:request.postDataJSON(),elapsedMs:Date.now()-started};
    if(dest.startsWith('/rpc/'))entry.response=await response.json();
    trace.push(entry);
    if(fault.hold&&dest==='/rpc/ga_roadmap_publication_write'){
     const hold=fault.hold;fault.hold=null;assert.equal(response.status(),409);hold.arrive();await hold.wait;
    }
    if(fault.losePublication&&dest==='/rpc/ga_roadmap_publication_write'){
     fault.losePublication=false;fault.lost=true;assert.equal(response.status(),200);assert.equal(entry.response.status,'saved');
     return route.fulfill({status:502,json:{code:'FIXTURE_LOST_RESPONSE',message:'Response lost after actual database commit'}});
    }
    return route.fulfill({response});
   }catch(error){failures.push(String(error));return route.fulfill({status:500,json:{message:'Fixture boundary failed'}}).catch(()=>{})}
  });
  const page=await bc.newPage();pages.push(page);page.on('pageerror',error=>failures.push(error.message));page.setDefaultTimeout(20000);
  await page.goto(ui+'/');await click(page,'Continue with Google');await fullRoad(page);await click(page,'Open suggestions');await section(page).waitFor();
  const keep=async()=>assert.deepEqual(await page.evaluate(keys=>keys.map(key=>localStorage.getItem(key)),heldKeys),heldValues);
  return {page,bc,fault,keep};
 }
 async function reload(page){await page.reload();await fullRoad(page);await click(page,'Open suggestions');await section(page).waitFor()}
 async function review(page,record){
  await click(page,'Review next suggestion');await section(page).getByRole('button',{name:'Save reviewed publication',exact:true}).waitFor();
  const proposal=JSON.parse(await page.getByLabel('Proposed publication',{exact:true}).innerText());
  assert.equal(proposal.op,'publish');assert.equal(proposal.suggestion.rm_task_id,record.taskId);assert.equal(proposal.suggestion.task.board_id,'rm');
  return proposal;
 }
 const refused=async page=>{
  await section(page).getByText('publication task changed',{exact:true}).waitFor({timeout:10000});
  await section(page).getByRole('button',{name:'Keep rejected publication in history',exact:true}).waitFor();
 };
 const noArchive=async page=>assert.equal(await section(page).getByRole('button',{name:'Keep rejected publication in history',exact:true}).count(),0);
 try{
  const prepared=await preparePublicationRecoveryUi();workspace=prepared.workspace;
  await build({root:prepared.root,configFile:join(prepared.root,'vite.config.ts'),logLevel:'error'});
  server=await preview({root:prepared.root,configFile:join(prepared.root,'vite.config.ts'),logLevel:'error',preview:{host:'127.0.0.1',port:0}});
  ui='http://127.0.0.1:'+server.httpServer.address().port;browser=await chromium.launch({headless:true});
  const c=await makeContext(main),{page,fault}=c,proposal=await review(page,main);
  const remote=await editTask(main,' changed after review'),beforeRefusal=witness(),beforeClock=clock(),at=trace.length;
  await click(page,'Save reviewed publication');await refused(page);
  const originalRaw=await slot(page,main.owner),intent=JSON.parse(originalRaw).active;
  assert.deepEqual(intent.change,proposal);assert.equal(JSON.parse(originalRaw).history.length,0);
  assert.deepEqual(witness(),beforeRefusal);assert.deepEqual(clock(),beforeClock);
  const attempts=trace.slice(at).filter(r=>r.path==='/rpc/ga_roadmap_publication_write');assert.equal(attempts.length,1);
  assert.equal(attempts[0].status,409);assert.equal(attempts[0].response.code,'PT409');assert.ok(attempts[0].elapsedMs<10000);
  cases.originalReviewSaveRaceReturnsExactRejection=true;

  // Archive proof binds the original slot bytes, not just a matching request ID.
  const changedRaw=JSON.stringify(JSON.parse(originalRaw),null,2)+'\n';assert.notEqual(changedRaw,originalRaw);
  await page.evaluate(({key,raw})=>localStorage.setItem(key,raw),{key:pubKey(main.owner),raw:changedRaw});
  const keepAt=trace.length;await click(page,'Keep rejected publication in history');
  await section(page).getByText('Saved publication changed. Original work was kept.',{exact:true}).waitFor();
  assert.equal(await slot(page,main.owner),changedRaw);assert.equal(JSON.parse(changedRaw).history.length,0);
  assert.ok(trace.slice(keepAt).every(r=>r.path!=='/rpc/ga_roadmap_publication_write'));
  cases.rejectedArchiveRequiresUnchangedOriginalSlot=true;

  await reload(page);assert.equal(await slot(page,main.owner),changedRaw);await noArchive(page);
  await click(page,'Retry original publication');await refused(page);assert.equal(await slot(page,main.owner),changedRaw);
  const archiveAt=trace.length;await click(page,'Keep rejected publication in history');
  await section(page).getByText('Original request retained in history. No replacement was sent.',{exact:true}).waitFor();
  const archived=JSON.parse(await slot(page,main.owner));assert.equal(archived.active,null);
  assert.deepEqual(archived.history,[{intent,resolution:'rejected'}]);assert.deepEqual(witness(),beforeRefusal);assert.deepEqual(clock(),beforeClock);
  assert.ok(trace.slice(archiveAt).every(r=>r.path!=='/rpc/ga_roadmap_publication_write'));
  cases.reloadRequiresFreshRejectionBeforeOriginalArchive=true;
  cases.rejectedDraftHistoryRetainedWithoutReplacement=true;

  // Review the current tree after reload. A different request is saved before
  // the real commit, and only the delivery of its successful response is lost.
  const fresh=await review(page,main);assert.equal(fresh.suggestion.title,remote.title);
  fault.losePublication=true;await click(page,'Save reviewed publication');
  await section(page).getByText('Publication was not confirmed. Retry the original saved request.',{exact:true}).waitFor();
  assert.equal(fault.lost,true);await noArchive(page);
  const lostRaw=await slot(page,main.owner),lostSlot=JSON.parse(lostRaw),saved=lostSlot.active;
  assert.notEqual(saved.requestId,intent.requestId);assert.deepEqual(saved.change,fresh);assert.deepEqual(lostSlot.history,archived.history);
  assert.equal((await read(main.owner)).suggestion.id,fresh.suggestion.id);
  await editTask(main,' changed after commit');
  const beforeReplay=witness(),replayClock=clock();await reload(page);assert.equal(await slot(page,main.owner),lostRaw);await noArchive(page);
  const replayAt=trace.length;await click(page,'Retry original publication');
  await section(page).getByText('Publication confirmed. Current suggestion and banner are shown.',{exact:true}).waitFor();
  assert.deepEqual(witness(),beforeReplay);assert.deepEqual(clock(),replayClock);
  const replays=trace.slice(replayAt).filter(r=>r.path==='/rpc/ga_roadmap_publication_write');assert.equal(replays.length,1);
  assert.equal(replays[0].status,200);assert.equal(replays[0].response.replayed,true);
  assert.deepEqual(replays[0].body,{p_expected_revision:saved.expectedRevision,p_change:saved.change,p_request_id:saved.requestId});
  const completed=JSON.parse(await slot(page,main.owner));assert.equal(completed.active,null);
  assert.deepEqual(completed.history,[{intent,resolution:'rejected'},{intent:saved,resolution:'saved'}]);
  cases.freshReviewAfterRejectionUsesCurrentTask=true;
  cases.committedResponseLossNeverAuthorizesRejectedArchive=true;
  cases.exactReceiptReplayPrecedesChangedTaskValidation=true;
  await c.keep();

  // The refusal itself is real, but retirement wins while delivery is delayed.
  // An old account view cannot turn it into an archive action or consume bytes.
  const retired=await makeContext(retiring),retiredProposal=await review(retired.page,retiring);
  await editTask(retiring,' changed before retirement');const retiredBefore=witness(),retiredClock=clock();
  const hold=pause();holds.push(hold);retired.fault.hold=hold;
  await click(retired.page,'Save reviewed publication');
  let timer;try{await Promise.race([hold.hit,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Actual refusal was not observed')),15000)})])}finally{clearTimeout(timer)}
  const retiredRaw=await slot(retired.page,retiring.owner);assert.deepEqual(JSON.parse(retiredRaw).active.change,retiredProposal);
  const account=await retired.bc.newPage();await account.goto(ui+'/?login=1');
  await account.getByRole('heading',{name:'Already signed in',exact:true}).waitFor();await click(account,'Sign out');
  await retired.page.getByRole('heading',{name:'Reload required',exact:true}).waitFor();hold.release();
  await retired.page.waitForFunction(()=>!document.querySelector('section[aria-label="Suggestion publication recovery"]'));
  assert.equal(await slot(retired.page,retiring.owner),retiredRaw);assert.equal(JSON.parse(retiredRaw).history.length,0);
  assert.deepEqual(witness(),retiredBefore);assert.deepEqual(clock(),retiredClock);await retired.keep();
  cases.signOutRetainsDelayedRejectedPublication=true;

  for(const table of tables)assert.deepEqual(rows(table).filter(r=>!isOwn(r)),baseline[table].filter(r=>!isOwn(r)),'Earlier rows changed: '+table);
  assert.ok(trace.length>0);assert.ok(trace.every(r=>r.path!=='/rpc/akatsuki_publish'));
  assert.ok(trace.filter(r=>r.method!=='GET').every(r=>r.path.startsWith('/rpc/')));
  assert.deepEqual(failures,[]);cases.originalPublicationUiPreservesEarlierWork=true;
  console.log(JSON.stringify({status:'PASS_ORIGINAL_PUBLICATION_RECOVERY',cases,rejectionControls:rejection.counts,
   signedBrowserRequests:trace.length,retainedRejectedBrowserQueues:1,realSignedPostgREST:true,
   originalApp:true,originalPublicationRecovery:true,realSdkAuthLifecycle:true,
   providerRepliesSimulated:true,readResponsesSimulated:false,responseLossSimulated:true,
   remoteTaskEditsViaSignedRest:true,source26Candidate:candidate.provenance,
   actualAuthRowLockAuthorityQualified:false,privateSemanticWriterClosureVerified:false,
   productionQualified:false,installationAuthorized:false,activationAuthorized:false}));
  return {cases};
 }catch(error){
  const bodies=await Promise.all(pages.filter(p=>!p.isClosed()).map(p=>p.locator('body').innerText({timeout:1000}).catch(()=>null)));
  throw Error(String(error.stack??error)+'\n'+JSON.stringify({cases,failures,trace:trace.slice(-35),bodies}),{cause:error});
 }finally{
  for(const hold of holds)hold.release();
  try{for(const bc of contexts)await bc.close().catch(()=>{});await browser?.close()}
  finally{try{if(server)await new Promise((resolve,reject)=>server.httpServer.close(error=>error?reject(error):resolve()))}
   finally{if(workspace)await rm(workspace,{recursive:true,force:true});for(const owner of owners)owner.close()}}
 }
}
