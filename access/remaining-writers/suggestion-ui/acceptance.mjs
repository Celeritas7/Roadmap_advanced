// The original App, original suggestion components and locked SDK use real
// signed PostgREST. Only OAuth/provider replies and response faults are simulated.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {build,preview} from 'vite';
import {chromium} from 'playwright';
import {prepareSuggestionUi} from './prepare-client.mjs';
import {publicationControls} from './publication-controls.mjs';

function pause(){
 let arrive,release;
 const hit=new Promise(resolve=>{arrive=resolve}),wait=new Promise(resolve=>{release=resolve});
 return {hit,wait,arrive,release};
}
export async function originalSuggestionUiAcceptance(ctx){
 const {op,lit,json,a,b,origin,tokenFor,source,publication,reads,protected:scope}=ctx;
 assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
 const controls=await publicationControls(ctx),cases={...controls.cases},trace=[],failures=[];
 // Two fresh native tasks make the original ranking path independently
 // executable. These synthetic additions never replace an existing task.
 const nativeTaskIds=[randomUUID(),randomUUID()];
 op('insert into public.roadmap_tasks(id,user_id,title,kind,tags,done) values '+
  nativeTaskIds.map((id,n)=>'('+[lit(id),lit(a),lit('Original native suggestion '+n),"'task'","array['high','short-burst','low-ok']",'false'].join(',')+')').join(',')+';');
 const rows=(table,where='true')=>JSON.parse(op("select coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text),'[]') from "+table+' r where '+where+';'));
 const tables=['public.roadmap_tasks','public.roadmap_suggestions','public.roadmap_suggestion_answers',
  'public.roadmap_study_sessions','public.akatsuki_requests','public.akatsuki_cursors','public.akatsuki_links',
  'public.weekly_focus_entries','public.weekly_focus_history','ga_private.roadmap_answer_receipts',
  'ga_private.roadmap_consumer_received','ga_private.roadmap_consumer_acknowledged',
  'ga_private.rm_min_sources','ga_private.rm_min_pairs','ga_private.rm_min_commands',
  'ga_private.rm_min_suggestion_receipts','ga_private.rm_wf_server_receipts',
  'public.akatsuki_state','ga_private.roadmap_publication_receipts','ga_private.roadmap_shared_receipts'];
 const witness=()=>Object.fromEntries(tables.map(t=>[t,rows(t)]));
 const clock=()=>JSON.parse(op("select jsonb_build_object('hub',(select jsonb_build_array(last_value,is_called) from public.akatsuki_seq),'answer',(select jsonb_build_array(last_value,is_called) from public.roadmap_suggestion_answers_id_seq));"));
 const frozenTables=['public.roadmap_tasks','public.weekly_focus_entries','public.weekly_focus_history',
  'ga_private.rm_min_sources','ga_private.rm_min_pairs','ga_private.rm_min_commands',
  'ga_private.rm_min_suggestion_receipts','ga_private.rm_wf_server_receipts'];
 const frozen=Object.fromEntries(frozenTables.map(t=>[t,rows(t)]));
 const rpc=async(name,args,owner=a)=>{
  const response=await fetch(origin+'/rpc/'+name,{method:'POST',headers:{authorization:'Bearer '+tokenFor(owner),'content-type':'application/json'},
   body:JSON.stringify(args),redirect:'error',signal:AbortSignal.timeout(15000)});
  const data=await response.json();assert.equal(response.status,200,JSON.stringify(data));return data;
 };
 const read=()=>rpc('ga_roadmap_publication_read',{});
 const prefix='sg-ui-browser-'+randomUUID()+'-';let serial=0;
 async function publishNext(){
  const snapshot=await read(),task=rows('public.roadmap_tasks','id='+lit(scope.taskId))[0];
  assert.ok(snapshot.suggestion?.answer&&snapshot.suggestion.answer!=='start');
  const proposal={id:prefix+(++serial),task:scope.address,rm_task_id:scope.taskId,task_updated_at:task.updated_at,
   title:task.title,level:null,ctx:{browserRace:serial},tone_step:0,say:'Original banner race '+serial,
   until:new Date(Date.now()+30*60*1000).toISOString()};
  const result=await rpc('ga_roadmap_publication_write',{p_expected_revision:snapshot.revision,
   p_change:{op:'publish',replace_reason:null,suggestion:proposal},p_request_id:randomUUID()});
  assert.equal(result.status,'saved');assert.equal(result.current.suggestion.id,proposal.id);return result.current;
 }
 const stamp=new Date().toISOString(),tokenOwners=new Map([[tokenFor(a),a],[tokenFor(b),b]]);
 const user=owner=>({id:owner,aud:'authenticated',role:'authenticated',email:owner+'@example.invalid',
  app_metadata:{provider:'google',providers:['google']},user_metadata:{},created_at:stamp,updated_at:stamp,is_anonymous:false});
 const answerPrefix='rm-suggestion-answer-v1:'+a+':',bannerKey='akatsuki_banner_rm:'+a,pubKey='rm-publication-v1:'+a;
 const retainedKeys=['akatsuki_outbox_rm','wf_sb_auth','akatsuki_banner_rm','rm-suggestion-answer-v1:'+b+':'+randomUUID()];
 const retainedValues=['[]','unrelated app session','{"legacy":{"action":"dismiss","at":1}}','opaque foreign saved answer'];
 const contexts=[],pages=[],kept=[],holds=[];let workspace,browser,server,ui;
 const waitForHold=async hold=>{
  let timer;
  try{await Promise.race([hold.hit,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Expected real committed response was not observed')),20000)})])}
  finally{clearTimeout(timer)}
 };
 const queue=page=>page.evaluate(prefix=>Object.fromEntries(Object.keys(localStorage).filter(k=>k.startsWith(prefix)).sort().map(k=>[k,localStorage.getItem(k)])),answerPrefix);
 const slot=page=>page.evaluate(k=>localStorage.getItem(k),pubKey);
 const banner=page=>page.locator('body > div[role="status"]').last();
 const native=page=>page.locator('section[aria-label="Right now"]');
 const recovery=page=>page.locator('section[aria-label="Suggestion answer recovery"]');
 const publications=page=>page.locator('section[aria-label="Suggestion publication recovery"]');
 const click=(page,name)=>page.getByRole('button',{name,exact:true}).click();
 const fullRoad=async page=>{await page.getByRole('navigation',{name:'Focus road'}).getByRole('button',{name:'Menu',exact:true}).dispatchEvent('click');await page.getByRole('button',{name:/^Full road/}).dispatchEvent('click')};
 const quiet=async page=>{
  await page.waitForFunction(()=>![...document.querySelectorAll('section[aria-label="Suggestion answer recovery"] button')].some(b=>b.disabled));
 };
 let bannerSource;
 async function context({oldRace=false,saved=[]}={}){
  const bc=await browser.newContext({timezoneId:'UTC',viewport:{width:390,height:844}}),fault={hold:null,loseAnswer:false,losePublication:false};
  contexts.push(bc);
  await bc.addInitScript(({keys,values,saved})=>{
   const initialized='rm-fixture-initialized-107';
   if(localStorage.getItem(initialized)==='1')return;
   for(const [k,v] of [...keys.map((k,i)=>[k,values[i]]),...saved])localStorage.setItem(k,v);
   localStorage.setItem(initialized,'1');
  },{keys:retainedKeys,values:retainedValues,saved});
  await bc.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url()),method=request.method(),path=url.pathname;
   if(url.origin!==ui){failures.push('Unexpected external origin');return route.abort()}
   try{
    if(oldRace&&path==='/suggestion-context/akatsuki-banner.js'){
     assert.equal(bannerSource.split('markAnswered(answeredId, action)').length,3);
     return route.fulfill({status:200,contentType:'application/javascript',body:bannerSource.replaceAll('markAnswered(answeredId, action)','markAnswered(current.id, action)')});
    }
    if(path==='/auth/v1/authorize'){
     assert.equal(url.searchParams.get('provider'),'google');assert.equal(url.searchParams.get('prompt'),'select_account');
     const redirect=new URL(url.searchParams.get('redirect_to'));assert.equal(redirect.origin,ui);
     redirect.hash=new URLSearchParams({access_token:tokenFor(a),refresh_token:'fixture-'+randomUUID(),
      expires_at:String(Math.floor(Date.now()/1000)+3600),expires_in:'3600',token_type:'bearer',type:'signup'}).toString();
     return route.fulfill({status:302,headers:{location:redirect.toString()}});
    }
    const actor=tokenOwners.get(request.headers().authorization?.replace(/^Bearer /,''));
    if(path==='/auth/v1/user'){assert.ok(actor);return route.fulfill({status:200,json:user(actor)})}
    if(path==='/auth/v1/logout'){assert.ok(actor);return route.fulfill({status:204})}
    assert.ok(!path.startsWith('/auth/v1/'),'Unexpected Auth operation');
    if(!path.startsWith('/rest/v1/'))return route.continue();
    assert.equal(actor,a,'Browser data must use its original verified owner');
    const dest=path.slice('/rest/v1'.length),headers={...request.headers()};delete headers.host;
    const response=await route.fetch({url:origin+dest+url.search,headers,maxRedirects:0,timeout:20000});
    const entry={owner:actor,method,path:dest,status:response.status(),body:request.postDataJSON()};
    if(dest.startsWith('/rpc/')&&response.status()>=400)entry.error=await response.json();
    trace.push(entry);
    if(fault.hold&&dest===fault.hold.path){
     const hold=fault.hold;fault.hold=null;assert.equal(response.status(),200);hold.arrive();await hold.wait;
    }
    if(fault.loseAnswer&&dest==='/rpc/ga_roadmap_answer_local_suggestion'||fault.losePublication&&dest==='/rpc/ga_roadmap_publication_write'){
     assert.equal(response.status(),200);
     if(dest.endsWith('answer_local_suggestion')){fault.loseAnswer=false;fault.answerLost=true}
     else{fault.losePublication=false;fault.publicationLost=true}
     return route.fulfill({status:502,json:{code:'FIXTURE_LOST_RESPONSE',message:'Response lost after actual database commit'}});
    }
    return route.fulfill({response});
   }catch(error){failures.push(String(error));return route.fulfill({status:500,json:{message:'Fixture boundary failed'}}).catch(()=>{})}
  });
  const page=await bc.newPage();pages.push(page);page.on('pageerror',error=>failures.push(error.message));page.setDefaultTimeout(20000);
  await page.goto(ui+'/');await click(page,'Continue with Google');await fullRoad(page);
  await page.getByRole('button',{name:'Open suggestions',exact:true}).waitFor();
  await click(page,'Open suggestions');await native(page).waitFor();await publications(page).waitFor();
  const keep=async()=>{
   const values=await page.evaluate(keys=>keys.map(k=>localStorage.getItem(k)),retainedKeys);assert.deepEqual(values,retainedValues);
   return queue(page);
  };
  return {bc,page,fault,keep};
 }
 async function reload(page){await page.reload();await fullRoad(page);await click(page,'Open suggestions');await native(page).waitFor();await publications(page).waitFor()}
 async function race(oldRace){
  const c=await context({oldRace}),{page,fault}=c,first=(await read()).suggestion;
  await banner(page).getByRole('button',{name:'✕',exact:true}).waitFor();
  const held=pause();holds.push(held);fault.hold={...held,path:'/rpc/ga_roadmap_answer_local_suggestion'};
  await banner(page).getByRole('button',{name:'✕',exact:true}).click();await waitForHold(held);
  const saved=await queue(page);assert.equal(Object.keys(saved).length,1);
  assert.equal(rows('public.roadmap_suggestions','id='+lit(first.id))[0].answer,'dismiss');
  const next=await publishNext();await click(page,'Refresh current suggestions');
  await banner(page).getByText(next.suggestion.say,{exact:true}).waitFor();
  held.release();
  await page.waitForFunction(({key,id})=>!!JSON.parse(localStorage.getItem(key)||'{}')[id],{key:bannerKey,id:oldRace?next.suggestion.id:first.id});
  await quiet(page);assert.deepEqual(await queue(page),{});
  const remembered=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)||'{}'),bannerKey);
  if(oldRace){assert.equal(remembered[first.id],undefined);assert.ok(remembered[next.suggestion.id]);assert.equal(await banner(page).isVisible(),false)}
  else{assert.ok(remembered[first.id]);assert.equal(remembered[next.suggestion.id],undefined);assert.ok(await banner(page).isVisible());assert.match(await banner(page).innerText(),new RegExp(next.suggestion.say))}
  await c.keep();await c.bc.close();
 }
 try{
  const prepared=await prepareSuggestionUi();workspace=prepared.workspace;
  bannerSource=await readFile(join(prepared.root,'public/suggestion-context/akatsuki-banner.js'),'utf8');
  await build({root:prepared.root,configFile:join(prepared.root,'vite.config.ts'),logLevel:'error'});
  server=await preview({root:prepared.root,configFile:join(prepared.root,'vite.config.ts'),logLevel:'error',preview:{host:'127.0.0.1',port:0}});
  ui='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({headless:true});
  await race(true);cases.originalBannerRaceReproduced=true;
  await race(false);cases.originalBannerAnsweredIdentityRetained=true;

  // The original reason prompt reaches the unchanged protected answer fence.
  const protectedClient=await context(),protectedId=(await read()).suggestion.id;
  protectedClient.page.once('dialog',dialog=>dialog.accept('Keep this original parking reason'));
  const heldBefore=witness(),heldStart=trace.length;
  await banner(protectedClient.page).getByRole('button',{name:'Skip',exact:true}).click();
  await recovery(protectedClient.page).getByText('Access denied or saving paused. The answer stays saved.',{exact:true}).waitFor();
  await quiet(protectedClient.page);
  const protectedQueue=await protectedClient.keep();assert.equal(Object.keys(protectedQueue).length,1);
  assert.equal(JSON.parse(Object.values(protectedQueue)[0]).payload.suggestion_id,protectedId);
  assert.deepEqual(witness(),heldBefore);
  assert.ok(trace.slice(heldStart).some(r=>r.path==='/rpc/ga_roadmap_answer_local_suggestion'&&r.status===403&&r.error.code==='42501'));
  kept.push({client:protectedClient,queue:protectedQueue});cases.originalBannerProtectedSkipHeld=true;

  // A real SDK sign-out retires the actual document before a committed answer
  // response returns. The retained queue cannot be adopted by the old view.
  const retired=await context(),hold=pause();holds.push(hold);retired.fault.hold={...hold,path:'/rpc/ga_roadmap_answer_local_suggestion'};
  await banner(retired.page).getByRole('button',{name:'✕',exact:true}).click();await waitForHold(hold);
  const retirementQueue=await queue(retired.page);assert.equal(Object.keys(retirementQueue).length,1);
  const account=await retired.bc.newPage();await account.goto(ui+'/?login=1');
  await account.getByRole('heading',{name:'Already signed in',exact:true}).waitFor();await click(account,'Sign out');
  await retired.page.getByRole('heading',{name:'Reload required',exact:true}).waitFor();hold.release();
  await retired.page.waitForFunction(()=>!document.querySelector('section[aria-label="Right now"]'));
  assert.deepEqual(await queue(retired.page),retirementQueue);assert.equal(await banner(retired.page).isVisible(),false);
  kept.push({client:retired,queue:retirementQueue});cases.signOutRetainsDelayedSuggestionAnswer=true;

  // Use the actual existing review/save controls to publish a native offer.
  const c=await context(),{page,fault}=c;
  const review=async()=>{
   await click(page,'Review next suggestion');await publications(page).getByRole('button',{name:'Save reviewed publication',exact:true}).waitFor();
   const proposal=JSON.parse(await page.getByLabel('Proposed publication',{exact:true}).innerText());
   assert.equal(proposal.op,'publish');assert.equal(proposal.suggestion.task.board_id,'rm');
   assert.ok(nativeTaskIds.includes(proposal.suggestion.rm_task_id),'Review must choose a fresh eligible native fixture task');return proposal;
  };
  const firstNative=await review();fault.losePublication=true;await click(page,'Save reviewed publication');
  await publications(page).getByText('Publication was not confirmed. Retry the original saved request.',{exact:true}).waitFor();
  assert.equal(fault.publicationLost,true);const savedPublication=await slot(page),pubIntent=JSON.parse(savedPublication).active;
  assert.deepEqual(pubIntent.change,firstNative);assert.equal((await read()).suggestion.id,firstNative.suggestion.id);
  const afterPublication=witness(),pubClock=clock();await reload(page);assert.equal(await slot(page),savedPublication);
  await click(page,'Retry original publication');
  await publications(page).getByText('Publication confirmed. Current suggestion and banner are shown.',{exact:true}).waitFor();
  assert.deepEqual(witness(),afterPublication);assert.deepEqual(clock(),pubClock);
  const recoveredSlot=JSON.parse(await slot(page));assert.equal(recoveredSlot.active,null);
  assert.deepEqual(recoveredSlot.history[0],{intent:pubIntent,resolution:'saved'});
  cases.originalPublicationLostResponseReloadRetry=true;
  const beforeSkip=rows('public.roadmap_suggestion_answers').length;
  await native(page).getByRole('button',{name:'Skip',exact:true}).click();
  await recovery(page).getByText('Suggestion answer confirmed.',{exact:true}).waitFor();await quiet(page);
  assert.deepEqual(await queue(page),{});
  const skipped=rows('public.roadmap_suggestions','id='+lit(firstNative.suggestion.id))[0];
  assert.equal(skipped.answer,'skip');assert.equal(skipped.answer_app,'rm');assert.equal(skipped.reason,'skipped in Roadmap');
  assert.equal(rows('public.roadmap_suggestion_answers').length,beforeSkip+1);
  cases.originalNativeSkipUsesRmIdentity=true;

  const secondNative=await review();await click(page,'Save reviewed publication');
  await publications(page).getByText('Publication confirmed. Current suggestion and banner are shown.',{exact:true}).waitFor();
  fault.loseAnswer=true;await native(page).getByRole('button',{name:'Start',exact:true}).click();
  await recovery(page).getByText('Answer was not confirmed. The original stays saved.',{exact:true}).waitFor();await quiet(page);
  assert.equal(fault.answerLost,true);const savedAnswer=await queue(page);assert.equal(Object.keys(savedAnswer).length,1);
  const nativeIntent=JSON.parse(Object.values(savedAnswer)[0]);assert.equal(nativeIntent.payload.from_app,'rm');
  assert.equal(nativeIntent.payload.suggestion_id,secondNative.suggestion.id);
  const started=rows('public.roadmap_suggestions','id='+lit(secondNative.suggestion.id))[0];assert.equal(started.answer,'start');
  assert.equal(rows('public.roadmap_suggestion_answers','suggestion_id='+lit(started.id)).length,1);
  const sessions=rows('public.roadmap_study_sessions','task_id='+lit(started.rm_task_id)+' and day_key='+lit(nativeIntent.payload.day_key));assert.equal(sessions.length,1);
  const afterStart=witness(),startClock=clock();await reload(page);assert.deepEqual(await queue(page),savedAnswer);
  await recovery(page).getByRole('button',{name:'Retry suggestion answer',exact:true}).click();
  await recovery(page).getByText('Suggestion answer confirmed.',{exact:true}).waitFor();await quiet(page);
  assert.deepEqual(await queue(page),{});assert.deepEqual(witness(),afterStart);assert.deepEqual(clock(),startClock);
  await native(page).getByText('started · tick it in the tree when done',{exact:true}).waitFor();
  assert.ok(trace.some(r=>r.method==='GET'&&r.path==='/roadmap_study_sessions'&&r.status===200));
  cases.originalNativeStartLostResponseReloadRetry=true;
  await c.keep();

  // The old, validly shaped payload is reviewed as saved. New click identity
  // is not a migration of an existing user's answer or request ID.
  const oldIntent={version:1,owner:a,requestId:randomUUID(),payload:{...nativeIntent.payload,from_app:'roadmap'}},
   oldKey=answerPrefix+oldIntent.requestId,oldRaw=JSON.stringify(oldIntent,null,2)+'\n';
  const old=await context({saved:[[oldKey,oldRaw]]}),oldBefore=witness(),oldClock=clock(),oldAt=trace.length;
  await recovery(old.page).getByRole('button',{name:'Retry suggestion answer',exact:true}).click();
  await recovery(old.page).getByText('Answer was not confirmed. The original stays saved.',{exact:true}).waitFor();await quiet(old.page);
  assert.deepEqual(await queue(old.page),{[oldKey]:oldRaw});assert.deepEqual(witness(),oldBefore);assert.deepEqual(clock(),oldClock);
  assert.ok(trace.slice(oldAt).some(r=>r.path==='/rpc/ga_roadmap_answer_local_suggestion'&&r.error?.code==='22023'));
  const beforeBlockedPublication=trace.length;await click(old.page,'Review next suggestion');
  await publications(old.page).getByText('Wait for current tasks, study actions and suggestion answers before reviewing publication.',{exact:true}).waitFor();
  assert.ok(trace.slice(beforeBlockedPublication).every(r=>r.path!=='/rpc/ga_roadmap_publication_write'));
  kept.push({client:old,queue:{[oldKey]:oldRaw}});cases.originalRoadmapPayloadPreservedAndPublicationHeld=true;

  // Reuse the retained source37 legacy receipt and exact event. The predecessor
  // timeout has already run in the unmodified PR106 suite on this same stack.
  const legacy=JSON.parse(op('select jsonb_build_object(\'requestId\',r.request_id,\'payload\',r.payload,\'seq\',r.seq) from ga_private.roadmap_answer_receipts r join ga_private.roadmap_consumer_received c on c.auth_user_id=r.auth_user_id and c.seq=r.seq where r.auth_user_id='+lit(a)+' and c.normalized is null order by r.seq limit 1;'));
  assert.ok(legacy&&legacy.seq);
  const legacyIntent={version:1,owner:a,requestId:legacy.requestId,payload:legacy.payload},legacyKey=answerPrefix+legacy.requestId,
   legacyRaw=JSON.stringify(legacyIntent,null,2)+'\n',gate='auth_user_id='+lit(a)+" and from_app='wf' and kind='suggestion.answered'";
  assert.equal(op('select enabled from ga_private.roadmap_consumer_access where '+gate+';'),'f');
  op('update ga_private.roadmap_consumer_access set enabled=true where '+gate+' and not enabled;');
  try{
   const legacyClient=await context({saved:[[legacyKey,legacyRaw]]}),before=witness(),beforeClock=clock(),at=trace.length;
   await recovery(legacyClient.page).getByRole('button',{name:'Retry suggestion answer',exact:true}).click();
   await recovery(legacyClient.page).getByText('Existing answer needs reconciliation. The answer stays saved.',{exact:true}).waitFor({timeout:10000});await quiet(legacyClient.page);
   assert.deepEqual(await queue(legacyClient.page),{[legacyKey]:legacyRaw});assert.deepEqual(witness(),before);assert.deepEqual(clock(),beforeClock);
   const attempts=trace.slice(at).filter(r=>r.path==='/rpc/ga_roadmap_receive_suggestion_event');assert.equal(attempts.length,1);
   assert.equal(attempts[0].status,409);assert.equal(attempts[0].error.code,'PT409');
   assert.equal(attempts[0].error.message,'legacy normalized answer requires reconciliation');
   kept.push({client:legacyClient,queue:{[legacyKey]:legacyRaw}});cases.legacyReconciliationReturns409WithoutQueueAdoption=true;
  }finally{op('update ga_private.roadmap_consumer_access set enabled=false where '+gate+' and enabled;')}

  for(const {client,queue:saved} of kept){assert.deepEqual(await queue(client.page),saved);await client.keep()}
  assert.deepEqual(Object.fromEntries(frozenTables.map(t=>[t,rows(t)])),frozen);
  assert.ok(trace.length>0);assert.ok(trace.every(r=>r.path!=='/rpc/akatsuki_publish'&&r.path!=='/rpc/ga_roadmap_ack_consumer_event'));
  assert.ok(trace.filter(r=>r.method!=='GET').every(r=>r.path.startsWith('/rpc/')));
  assert.deepEqual(failures,[]);cases.originalUiNoUncheckedPublishOrDirectMutation=true;
  console.log(JSON.stringify({status:'PASS_ORIGINAL_SUGGESTION_UI',cases,publicationControls:controls.counts,
   signedBrowserRequests:trace.length,retainedBrowserQueues:kept.length,
   realSignedPostgREST:true,originalApp:true,originalNowStrip:true,originalBanner:true,realSdkAuthLifecycle:true,
   providerRepliesSimulated:true,readResponsesSimulated:false,responseLossSimulated:true,
   sourcePublication:publication.provenance,legacyReconciliationCandidate:publication.legacyReconciliationCandidate,
   readDependencies:reads.provenance,actualAuthRowLockAuthorityQualified:false,privateSemanticWriterClosureVerified:false,
   ordinarySuggestionUiQualified:false,productionQualified:false,installationAuthorized:false,activationAuthorized:false}));
  return {cases};
 }catch(error){
  const bodies=await Promise.all(pages.filter(p=>!p.isClosed()).map(p=>p.locator('body').innerText({timeout:1000}).catch(()=>null)));
  throw Error(String(error.stack??error)+'\n'+JSON.stringify({cases,failures,trace:trace.slice(-45),bodies}),{cause:error});
 }finally{
  for(const hold of holds)hold.release();
  try{for(const bc of contexts)await bc.close().catch(()=>{});await browser?.close()}
  finally{try{if(server)await new Promise((resolve,reject)=>server.httpServer.close(error=>error?reject(error):resolve()))}finally{if(workspace)await rm(workspace,{recursive:true,force:true})}}
 }
}
