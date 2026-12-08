// Combined #100/#101 candidate: actual staged Roadmap App, current WF
// rendered handler and real signed Akatsuki/PostgREST on one isolated stack.
// Derived from the retained signed acceptance blob 76385772. Google provider,
// initial synthetic enrollment and local storage failures are simulated.
import assert from 'node:assert/strict';
import {createHash,createHmac,randomBytes,randomUUID} from 'node:crypto';
import {readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {build,preview} from 'vite';
import {chromium} from 'playwright';
import {prepareAkatsukiCompatibility} from '../../akatsuki-compatibility/prepare-client.mjs';
import {loadWeeklyFocus,wfRevision} from './weekly-focus.mjs';
const enc=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
export async function combinedSignedAcceptance({op,admin,lit,json,id,a,b,db,docker,network}){
 assert.match(db,/^rm-app-contract-[a-f0-9]{16}$/);assert.equal(network,db+'-net');
 assert.equal(docker(['inspect','--format','{{.Config.Image}}',db]),'postgres:17.6');
 assert.equal(op('select current_database();'),'rm_min_fixture');
 assert.equal(op("select count(*) from ga_private.rm_min_suggestion_receipts;"),'3');
 assert.equal(op("select count(*) from ga_private.rm_wf_server_receipts;"),'3');
 assert.equal(op("select count(*) from ga_private.rm_min_sources where enabled;"),'0');
 const prepare=await readFile(new URL('../../akatsuki-compatibility/prepare-client.mjs',import.meta.url),'utf8');
 assert.equal(blob(prepare),'0788e40486f48e2b7554d115119f32da693379c4');
 const mount=await loadWeeklyFocus(),secret=randomBytes(32).toString('hex'),password=randomBytes(24).toString('hex'),api=db+'-api';
 const stamp=new Date().toISOString(),trace=[],failures=[],cases={};
 let apiCreated=false,browser,server,page,workspace,origin,ui,losePublish=false,loseHistory=false,nextOwner=a;
 const signed=(owner,signingKey=secret,anon=false)=>{
  const now=Math.floor(Date.now()/1000),h=enc({alg:'HS256',typ:'JWT'}),p=enc({sub:owner,role:'authenticated',aud:'authenticated',
   iat:now,exp:now+3600,is_anonymous:anon,session_id:randomUUID(),email:owner+'@example.invalid',
   app_metadata:{provider:'google',providers:['google']},user_metadata:{}});
  return h+'.'+p+'.'+createHmac('sha256',signingKey).update(h+'.'+p).digest('base64url');
 };
 const user=owner=>({id:owner,aud:'authenticated',role:'authenticated',email:owner+'@example.invalid',
  app_metadata:{provider:'google',providers:['google']},user_metadata:{},created_at:stamp,updated_at:stamp,is_anonymous:false});
 const tokens=new Map();
 const issue=owner=>{const token=signed(owner);tokens.set(token,owner);return token};
 const wfToken=signed(a),otherToken=signed(b);
 const rows=(table,where='true')=>JSON.parse(op("select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb) from "+table+" t where "+where+";"));
 const tables=['public.roadmap_tasks','public.roadmap_suggestions','public.roadmap_suggestion_answers',
  'public.weekly_focus_entries','public.akatsuki_requests','public.akatsuki_links','ga_private.rm_min_suggestion_receipts',
  'ga_private.rm_wf_server_receipts','ga_private.rm_min_commands','ga_private.rm_min_sources','ga_private.rm_min_pairs','ga_private.rm_min_permits','ga_private.rm_min_receipts'];
 const preserved=Object.fromEntries(tables.map(t=>[t,rows(t)]));
 const sameOldRows=()=>{for(const table of tables){const current=new Set(rows(table).map(r=>JSON.stringify(r)));for(const prior of preserved[table])assert.ok(current.has(JSON.stringify(prior)),'Changed pre-existing fixture row: '+table)}};
 const rpc=async(name,args,token)=>{
  const res=await fetch(origin+'/rpc/'+name,{method:'POST',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},
   body:JSON.stringify(args),redirect:'error',signal:AbortSignal.timeout(15000)});
  return {status:res.status,body:await res.json().catch(()=>null)};
 };
 const rest=async(path,method,body,token=wfToken)=>{
  const res=await fetch(origin+path,{method,headers:{authorization:'Bearer '+token,'content-type':'application/json',prefer:'return=representation'},
   ...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.timeout(15000)});
  return {status:res.status,body:await res.json().catch(()=>null)};
 };
 const good=result=>{assert.equal(result.status,200,JSON.stringify(result.body));return result.body};
 const rejected=result=>assert.ok(result.status>=400,JSON.stringify(result));
 const click=name=>page.getByRole('button',{name,exact:true}).click();
 const actionMsg=async(text)=>page.getByTestId('checked-action-message').filter({hasText:text}).waitFor({timeout:20000});
 const mirrorMsg=async(text)=>page.getByTestId('mirror-message').filter({hasText:text}).waitFor({timeout:20000});
 const refreshMirror=async()=>{await click('Refresh mirror view');await mirrorMsg('Current complete task view loaded.')};
 const synchronize=async(text)=>{await click('Synchronize / confirm');await mirrorMsg(text)};
 const review=async()=>{await click('Review Weekly Focus mirrors');await refreshMirror()};
 const refreshAction=async()=>{await click('Refresh task evidence');await page.getByTestId('action-evidence').waitFor({timeout:20000})};
 const box=taskId=>page.locator('[data-task="'+taskId+'"] button.jck');
 const queued=taskId=>page.evaluate(k=>localStorage.getItem(k),'rm-checked-action-v1:'+a+':'+taskId);
 const mirrorQueue=()=>page.evaluate(prefix=>Object.keys(localStorage).filter(k=>k.startsWith(prefix)),'rm-a5b-reviewed-stream:rm-mirror-v1:'+a+':');
 const retainedKey='rm-checked-action-v1:'+b+':'+id(998);
 const retained=()=>page.evaluate(k=>localStorage.getItem(k),retainedKey);
 try{
  // Only the fixture administrator can assign this random password. No
  // hosted service role or actual provider credentials are read or used.
  admin('alter role authenticator password '+lit(password)+';');
  docker(['run','-d','--name',api,'--network',network,'-p','127.0.0.1::3000',
   '-e','PGRST_DB_URI=postgres://authenticator:'+password+'@db:5432/rm_min_fixture',
   '-e','PGRST_DB_SCHEMAS=public','-e','PGRST_DB_ANON_ROLE=anon','-e','PGRST_JWT_SECRET='+secret,
   '-e','PGRST_DB_POOL=10','postgrest/postgrest:v12.2.3']);apiCreated=true;
  const port=docker(['port',api,'3000/tcp']);assert.match(port,/^127\.0\.0\.1:\d+$/);origin='http://'+port;
  let ready=false;
  for(let n=0;n<120;n++){try{ready=(await rpc('ga_roadmap_minimum_snapshot',{},wfToken)).status===200;if(ready)break}catch{}await delay(250)}
  assert.ok(ready,'Signed PostgREST did not become ready');
  const ownerSnapshot=good(await rpc('ga_roadmap_minimum_snapshot',{},wfToken));
  assert.equal(ownerSnapshot.owner_id,a);
  rejected(await rpc('ga_roadmap_minimum_snapshot',{},null));
  rejected(await rpc('ga_roadmap_minimum_snapshot',{},signed(a,'invalid-fixture-key')));
  rejected(await rpc('ga_roadmap_minimum_snapshot',{},signed(a,secret,true)));
  assert.equal(good(await rpc('ga_roadmap_minimum_snapshot',{},otherToken)).owner_id,b);
  cases.signedOwnerBoundary=true;
  const prepared=await prepareAkatsukiCompatibility();workspace=prepared.workspace;
  await build({root:prepared.root,configFile:join(prepared.root,'vite.config.ts'),logLevel:'error'});
  server=await preview({root:prepared.root,configFile:join(prepared.root,'vite.config.ts'),logLevel:'error',preview:{host:'127.0.0.1',port:0}});
  ui='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({headless:true});
  const bc=await browser.newContext({timezoneId:'UTC',viewport:{width:390,height:844}});
  await bc.addInitScript(k=>{if(localStorage.getItem(k)===null)localStorage.setItem(k,'opaque foreign queue')},retainedKey);
  await bc.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url()),method=req.method();
   if(url.origin!==ui){failures.push('Unexpected external request');return route.abort()}
   const path=url.pathname;
   try{
    if(path==='/auth/v1/authorize'){
     assert.equal(url.searchParams.get('provider'),'google');assert.equal(url.searchParams.get('prompt'),'select_account');
     const redirect=new URL(url.searchParams.get('redirect_to'));assert.equal(redirect.origin,ui);
     redirect.hash=new URLSearchParams({access_token:issue(nextOwner),refresh_token:'fixture-'+randomUUID(),
      expires_at:String(Math.floor(Date.now()/1000)+3600),expires_in:'3600',token_type:'bearer',type:'signup'}).toString();
     return route.fulfill({status:302,headers:{location:redirect.toString()}});
    }
    const header=req.headers().authorization,actor=tokens.get((header??'').replace(/^Bearer /,''));
    if(path==='/auth/v1/user'){assert.ok(actor);return route.fulfill({status:200,json:user(actor)})}
    if(path==='/auth/v1/logout'){assert.ok(actor);return route.fulfill({status:204})}
    assert.ok(!path.startsWith('/auth/v1/'),'Unexpected Auth operation');
    if(!path.startsWith('/rest/v1/'))return route.continue();
    assert.ok(actor,'Unsigned Roadmap request');
    const dest=path.slice('/rest/v1'.length);const headers={...req.headers()};delete headers.host;
    // Preserve the browser's original Authorization and method/body. Never
    // synthesize a successful REST result or substitute an operator JWT.
    const response=await route.fetch({url:origin+dest+url.search,headers,maxRedirects:0,timeout:20000});
    trace.push({actor:'rm',owner:actor,method,path:dest,status:response.status()});
    if((losePublish&&dest==='/rpc/akatsuki_publish')||(loseHistory&&dest==='/rpc/ga_roadmap_confirm_action_suggestion')){
     assert.equal(response.status(),200);if(losePublish)losePublish=false;else loseHistory=false;
     return route.fulfill({status:502,json:{code:'FIXTURE_LOST_RESPONSE',message:'Response lost after actual database commit'}});
    }
    return route.fulfill({response});
   }catch(e){failures.push(String(e));return route.fulfill({status:500,json:{message:'Fixture boundary failed'}}).catch(()=>{})}
  });
  page=await bc.newPage();page.on('pageerror',e=>failures.push(e.message));page.setDefaultTimeout(20000);
  await page.goto(ui+'/?plan=dx');await click('Continue with Google');
  await page.getByRole('button',{name:'Review Weekly Focus mirrors',exact:true}).waitFor();
  for(const [i,kind] of ['task.done','task.skipped'].entries()){
   const field=kind==='task.done'?'done':'lat',board='signed-board-'+i,item='app:signed-roundtrip',sub='signed-leaf',
    addr={board_id:board,item_key:item,sub_id:sub},source=id(910+i),title='Signed source '+i,sid='signed-suggestion-'+i;
   const entry={notes:'preserve source notes',other:{keep:[1,2]},subtasks:[{id:sub,t:title,done:false,lat:false,u:1,extension:{keep:true}}]};
   op('insert into public.weekly_focus_entries(user_id,board_id,item_key,payload) values('+[lit(a),lit(board),lit(item),json(entry)].join(',')+');');
   const entryRows=()=>rows('public.weekly_focus_entries','user_id='+lit(a)+' and board_id='+lit(board)+' and item_key='+lit(item));
   const journalRows=()=>rows('public.weekly_focus_entries','user_id='+lit(a)+' and board_id='+lit(board)+' and item_key like '+lit('__rm_request:%'));
   const sourceEvents=()=>rows('public.akatsuki_requests','user_id='+lit(a)+' and from_app=\'wf\' and to_app=\'rm\' and src_addr='+json(addr)).sort((x,y)=>Number(x.seq)-Number(y.seq));
   const commands=()=>rows('public.akatsuki_requests','user_id='+lit(a)+' and from_app=\'rm\' and to_app=\'wf\' and src_addr='+json(addr));
   const pair=()=>rows('ga_private.rm_min_pairs','source_id='+lit(source));
   const serverReceipts=()=>rows('ga_private.rm_wf_server_receipts','source_id='+lit(source));
   const storage=new Map([['akatsuki_outbox_wf','[{"legacy":"retain"}]'],['wf_outbox:'+b+':'+board,'{"foreign":"retain"}']]);
   const fault={loseApply:false,lostApply:false,failCheckpoint:false,failedCheckpoint:false,checkpointBeforeAck:false};
   const create=payload=>mount({origin,owner:a,token:wfToken,board,item,entry:payload,storage,trace,fault});
   let wf=create(entry);
   await wf.publish();
   assert.equal(sourceEvents().length,1,'Real WF publisher must create exactly one original event');
   const first=sourceEvents()[0];assert.equal(first.payload.done,false);assert.equal(first.payload.lat,false);assert.equal(first.status,'pending');
   // Separate explicit operator review of the exact real fixture event.
   op('insert into ga_private.rm_min_sources(id,owner_id,address,root_id,first_seq,creation_review,enabled) values('+
    [lit(source),lit(a),json(addr),lit(id(1)),Number(first.seq),lit('Reviewed signed synthetic source '+i),'true'].join(',')+');');
   const permit=e=>op('insert into ga_private.rm_min_permits(owner_id,seq,source_id,before_image,review_ref) select user_id,seq,'+
    lit(source)+',to_jsonb(q),'+lit('Reviewed actual signed event '+e.seq)+' from public.akatsuki_requests q where seq='+Number(e.seq)+' and user_id='+lit(a)+';');
   permit(first);
   await review();await synchronize('Receive saved.');assert.equal(pair().length,1);const task=pair()[0].task_id;
   assert.equal(await box(task).count(),0);
   await refreshMirror();await box(task).waitFor();await synchronize('Delivery confirmed.');assert.equal((await mirrorQueue()).length,0);
   assert.equal(Number(pair()[0].ack_seq),Number(first.seq));
   op('insert into public.roadmap_suggestions(id,user_id,task,rm_task_id,title,say,until) values('+
    [lit(sid),lit(a),json(addr),lit(task),lit(title),lit('Signed fixture suggestion'),"now()+interval '1 day'"].join(',')+');');
   await page.reload();await box(task).waitFor();assert.equal(await box(task).getAttribute('aria-pressed'),'false');
   rejected(await rpc('ga_roadmap_action_context',{p_task_id:task},otherToken));
   const otherRows=good(await rpc('ga_roadmap_minimum_snapshot',{},otherToken));assert.ok(!otherRows.tasks.some(t=>t.id===task));
   const foreign=await fetch(origin+'/weekly_focus_entries?user_id=eq.'+a+'&board_id=eq.'+board,{headers:{authorization:'Bearer '+otherToken},redirect:'error'});
   assert.equal(foreign.status,200);assert.deepEqual(await foreign.json(),[]);
   await box(task).click();await refreshAction();await actionMsg('Current mirror evidence loaded.');
   await page.getByLabel('Current suggestion',{exact:true}).selectOption(sid);
   if(kind==='task.skipped')await page.getByLabel('Skip reason',{exact:true}).fill('Signed skip reason');
   losePublish=i===0;await click(kind==='task.done'?'Send completion':'Send skip');
   await actionMsg(i===0?'Action not confirmed.':'Sent. Waiting for Weekly Focus.');
   const saved=await queued(task);assert.ok(saved);assert.equal(JSON.parse(saved).suggestionId,sid);
   assert.equal(commands().length,1);const command=commands()[0];assert.equal(command.status,'pending');assert.equal(command.kind,kind);
   assert.equal(entryRows()[0].payload.subtasks[0][field],false);assert.equal(await box(task).getAttribute('aria-pressed'),'false');
   rejected(await rpc('ga_roadmap_action_status',{p_request_id:JSON.parse(saved).requestId},otherToken));
   const commandArgs={p_seq:command.seq,p_board:board};
   rejected(await rpc('ga_weekly_focus_apply_roadmap_command',commandArgs,otherToken));
   rejected(await rpc('ga_weekly_focus_apply_roadmap_command',commandArgs,signed(a,secret,true)));
   rejected(await rpc('ga_weekly_focus_apply_roadmap_command',commandArgs,signed(a,'invalid-fixture-key')));
   rejected(await rpc('ga_weekly_focus_apply_roadmap_command',{...commandArgs,p_board:'not-the-board'},wfToken));
   const taskPath='/weekly_focus_entries?user_id=eq.'+a+'&board_id=eq.'+board+'&item_key=eq.'+encodeURIComponent(item);
   const suggestionPath='/roadmap_suggestions?user_id=eq.'+a+'&id=eq.'+sid;
   const beforeLegacy=entryRows()[0];
   const beforeTrace=trace.length;assert.ok((await wf.legacy(command,field)).defer);
   assert.ok(trace.slice(beforeTrace).some(r=>r.actor==='wf'&&r.path==='/weekly_focus_entries'&&r.method==='POST'&&r.status>=400), 'Exact old WF handler must reach and be refused by the journal fence');
   assert.deepEqual(entryRows()[0],beforeLegacy);assert.equal(journalRows().length,0);assert.equal(serverReceipts().length,0);
   rejected(await rest(taskPath,'PATCH',{payload:{...beforeLegacy.payload,wfRoadmapCommits:{[command.seq]:{fake:true}}}}));
   rejected(await rest(suggestionPath,'PATCH',{done_at:new Date().toISOString()}));
   rejected(await rest('/roadmap_suggestion_answers','POST',{seq:command.seq,suggestion_id:sid,from_app:'rm',action:'skip',reason:'Forged'}));
   assert.deepEqual(entryRows()[0],beforeLegacy);assert.equal(serverReceipts().length,0);assert.equal(commands()[0].status,'pending');
   const pendingKey='wf_outbox:'+a+':'+board;
   const pendingValue=JSON.stringify({['entry:'+item]:{table:'weekly_focus_entries',row:{user_id:a,board_id:board,item_key:item,payload:{...entry,notes:'local unsent note'}}}});
   storage.set(pendingKey,pendingValue);const pendingTrace=trace.length;
   assert.ok((await wf.apply(command,field)).defer);assert.equal(trace.length,pendingTrace);
   assert.equal(storage.get(pendingKey),pendingValue);assert.deepEqual(entryRows()[0],beforeLegacy);assert.equal(serverReceipts().length,0);
   // The test owns this synthetic local operation; explicit resolution is
   // simulated here, not a new queue-clearing behavior in the client.
   storage.delete(pendingKey);cases.legacyAndPendingHeld=true;
   if(i===0){
    await refreshAction();await click('Check saved request');await actionMsg('Sent. Waiting for Weekly Focus.');
    assert.equal(await queued(task),saved);assert.equal(commands().length,1);
    // Lose the real server RPC response only after commit. The private
    // receipt is already durable, but no ACK or local checkpoint yet.
    fault.loseApply=true;const result=await wf.apply(command,field);
    assert.ok(result.defer);assert.equal(fault.lostApply,true);assert.equal(commands()[0].status,'pending');
    assert.equal(entryRows()[0].payload.subtasks[0][field],true);assert.equal(journalRows().length,0);assert.equal(serverReceipts().length,1);
    assert.equal(storage.has('wf_task_confirmed:'+JSON.stringify([a,board])),false);
    const committed=entryRows()[0],receipt=serverReceipts()[0];wf=create(committed.payload);
    assert.equal(await wf.consume(),1);assert.deepEqual(entryRows()[0],committed);assert.deepEqual(serverReceipts(),[receipt]);
    cases.lostActualPublicationAndServerReceiptRecovered=true;
   }else{
    fault.failCheckpoint=true;const result=await wf.apply(command,field);
    assert.ok(result.defer);assert.equal(fault.failedCheckpoint,true);assert.equal(commands()[0].status,'pending');
    assert.equal(serverReceipts().length,1);assert.equal(journalRows().length,0);
    assert.equal(storage.has('wf_task_confirmed:'+JSON.stringify([a,board])),false);
    const committed=entryRows()[0],receipt=serverReceipts()[0];wf=create(committed.payload);
    assert.equal(await wf.consume(),1);assert.deepEqual(entryRows()[0],committed);assert.deepEqual(serverReceipts(),[receipt]);
    cases.checkpointFailureRecoveredBeforeAck=true;
   }
   assert.equal(fault.checkpointBeforeAck,true);
   const checkpoint=JSON.parse(storage.get('wf_task_confirmed:'+JSON.stringify([a,board])));
   assert.deepEqual(checkpoint.rows[item].payload,entryRows()[0].payload);
   const after=entryRows()[0].payload;
   assert.equal(after.subtasks[0][field],true);assert.equal(after.subtasks[0][field==='done'?'lat':'done'],false);
   assert.equal(after.notes,entry.notes);assert.deepEqual(after.other,entry.other);assert.deepEqual(after.subtasks[0].extension,entry.subtasks[0].extension);
   assert.ok(!JSON.stringify(after).includes('Signed skip reason'));
   assert.equal(journalRows().length,0);assert.equal(serverReceipts().length,1);const receipt=serverReceipts()[0];
   assert.equal(Number(receipt.seq),Number(command.seq));assert.equal(receipt.owner_id,a);
   const acknowledged=commands()[0];assert.equal(acknowledged.status,'delivered');assert.deepEqual(acknowledged.reply,receipt.reply);
   assert.equal(receipt.reply.status,'applied');
   await click('Check saved request');await actionMsg('Weekly Focus replied.');assert.equal(await queued(task),saved);
   await wf.publish();assert.equal(sourceEvents().length,2);
   const latest=sourceEvents().at(-1);assert.equal(latest.payload[field],true);assert.equal(latest.status,'pending');
   assert.equal(Number(pair()[0].ack_seq),Number(first.seq));
   permit(latest);
   await review();await synchronize('Receive saved.');assert.equal(pair()[0].task_id,task);await refreshMirror();
   await synchronize('Delivery confirmed.');assert.equal((await mirrorQueue()).length,0);
   assert.equal(Number(pair()[0].ack_seq),Number(latest.seq));
   await page.reload();await box(task).waitFor();await click('Check '+title);await refreshAction();
   if(i===0){
    loseHistory=true;await click('Check saved request');await actionMsg('Action not confirmed.');
    assert.equal(await queued(task),saved);
    assert.equal(rows('ga_private.rm_min_suggestion_receipts','suggestion_id='+lit(sid)).length,1);
    await refreshAction();
   }
   await click('Check saved request');await actionMsg('Suggestion history confirmed.');
   assert.equal(await queued(task),null);assert.equal(await retained(),'opaque foreign queue');
   assert.equal(pair().length,1);assert.equal(pair()[0].task_id,task);
   assert.equal(rows('public.akatsuki_links','user_id='+lit(a)+' and a_app=\'wf\' and b_app=\'rm\' and a_addr='+json(addr)).length,1);
   const rm=rows('public.roadmap_tasks','id='+lit(task))[0],suggestion=rows('public.roadmap_suggestions','id='+lit(sid))[0];
   assert.equal(rm.done,kind==='task.done');assert.equal(rm.tags.includes('parked'),kind==='task.skipped');
   assert.equal(await box(task).getAttribute('aria-pressed'),String(kind==='task.done'));
   if(kind==='task.done')assert.ok(suggestion.done_at);
   else{assert.equal(suggestion.answer,'skip');assert.equal(suggestion.reason,'Signed skip reason');assert.equal(suggestion.done_at,null);
    assert.equal(rows('public.roadmap_suggestion_answers','suggestion_id='+lit(sid)+' and seq='+Number(command.seq)).length,1)}
   assert.equal(rows('ga_private.rm_min_suggestion_receipts','suggestion_id='+lit(sid)).length,1);
   assert.equal(commands().length,1);assert.equal(sourceEvents().length,2);assert.equal(journalRows().length,0);
   assert.equal(serverReceipts().length,1);assert.deepEqual(serverReceipts()[0],receipt);
   rejected(await rest(suggestionPath,'DELETE',undefined));
   rejected(await rest('/roadmap_suggestion_answers?user_id=eq.'+a+'&seq=eq.'+command.seq,'POST',
    {seq:command.seq,suggestion_id:sid,from_app:'rm',action:'skip',reason:'Forged replay'}));
   const afterReplay=good(await rpc('ga_weekly_focus_apply_roadmap_command',commandArgs,wfToken));
   assert.deepEqual(afterReplay.reply,receipt.reply);assert.deepEqual(entryRows()[0].payload,after);
   assert.deepEqual(serverReceipts()[0],receipt);
   // Synthetic admission is revoked after the exact roundtrip; prior bytes
   // remain, and no live database or deployment is connected.
   op('update ga_private.rm_min_sources set enabled=false where id='+lit(source)+';');
   assert.equal(storage.get('akatsuki_outbox_wf'),'[{"legacy":"retain"}]');assert.equal(storage.get('wf_outbox:'+b+':'+board),'{"foreign":"retain"}');
   cases[kind==='task.done'?'actualSignedCompletion':'actualSignedSkip']=true;
  }
  assert.equal(losePublish,false);assert.equal(loseHistory,false);
  assert.deepEqual(failures,[]);sameOldRows();
  assert.ok(trace.some(r=>r.actor==='wf'&&r.path==='/rpc/ga_weekly_focus_apply_roadmap_command'&&r.method==='POST'&&r.status===200));
  assert.ok(trace.every(r=>r.actor!=='wf'||r.path!=='/weekly_focus_entries'||r.method!=='PATCH'||r.status>=400));
  assert.equal(op("select count(*) from ga_private.rm_min_sources where enabled;"),'0');
  assert.equal(op("select count(*) from ga_private.rm_wf_server_receipts;"),'5');
  assert.equal(op("select count(*) from ga_private.rm_min_suggestion_receipts;"),'5');
  assert.ok(trace.some(r=>r.actor==='rm'&&r.path==='/rpc/ga_roadmap_confirm_action_suggestion'&&r.status===200));
  assert.ok(trace.every(r=>!r.path.includes('push')&&!r.path.includes('broadcast')));
  console.log(JSON.stringify({status:'PASS_COMBINED_SIGNED_CROSS_APP',cases,actualRoadmapApp:true,actualStagedWeeklyFocusHandlers:true,
   weeklyFocusRevision:wfRevision,actualAkatsukiSql:true,realPostgREST:true,providerSimulated:true,priorRowsPreserved:true,
   reminderSchedulingTested:false,productionQualified:false,installationAuthorized:false,deploymentAllowed:false}));
 }catch(e){
  throw Error(String(e.stack??e)+'\n'+JSON.stringify({cases,failures,trace:trace.slice(-50),body:page?await page.locator('body').innerText({timeout:1000}).catch(()=>null):null}),{cause:e});
 }finally{
  try{await browser?.close();await server?.close();if(workspace)await rm(workspace,{recursive:true,force:true})}
  finally{if(apiCreated)docker(['rm','-f',api]);}
 }
}
