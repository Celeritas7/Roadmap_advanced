// Real locked SDK, original Google button and actual Roadmap App. Auth and
// provider HTTP responses are simulated on the owned loopback origin only.
// No injected Auth session, synthetic Auth callbacks or hosted provider calls.
import assert from 'node:assert/strict';
import {rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {build,preview} from 'vite';
import {chromium} from 'playwright';
import {prepareAkatsukiCompatibility} from './prepare-client.mjs';
assert.deepEqual(process.argv.slice(2),['--fixture']);
const id=n=>'a5c60000-0000-4000-8000-'+String(n).padStart(12,'0');
const a=id(100),b=id(101),stamp='2026-12-06T15:00:00.000Z';
const task=(n,title,tags,owner=a,parent_id=id(1),kind='task')=>({id:id(n),user_id:owner,parent_id,title,done:false,kind,position:n,expanded:true,tags,streak:0,streak_day:null,created_at:stamp,updated_at:stamp});
const rows=[task(1,'Fixture root',['dx'],a,null,'group'),task(2,'Account-bound mirror',['wf','dx']),task(3,'Ordinary task',['dx'])];
const otherRows=[task(9,'Other account task',['dx'],b,null)];
const strip=({user_id,...t})=>t;
const snapshot=actor=>{
 const tasks=actor===a?rows:otherRows;
 return {protocol:'rm-a5c-minimum-snapshot-v1',owner_id:actor,complete:true,tasks:structuredClone(tasks),visibility:{protocol:'rm-a5b-mirror-visibility-v1',owner_id:actor,complete:true,scope:'legacy-link-display-only',task_count:tasks.length,link_count:actor===a?1:0,unmatched_link_count:0,records:actor===a?[{task_id:id(2),title:rows[1].title,done:rows[1].done,updated_at:stamp,state:'linked',link_count:1,link_id:id(42),source_seq:'202'}]:[],productionQualified:false,admissionEnabled:false,mutationAllowed:false},productionQualified:false};
};
const authKey='rm_sb_auth',key='rm-checked-action-v1:'+a+':'+id(2),foreign='rm-checked-action-v1:'+b+':'+id(9),otherAppAuth='wf_sb_auth',old='rm-ak-reply-seq';
const addr={board_id:'fixture',item_key:'app:fixture',sub_id:'leaf'};
const cases={},requests=[],failures=[],tokens=new Map(),refreshes=new Map(),revoked=new Set();
let nextOwner=a,serial=0,journal=null,holdUser=null,holdStatus=null,ui,historyCount=0,loseHistory=false;
const sid='sg-exact-fixture',until='2099-01-01T00:00:00Z';
const user=owner=>({id:owner,aud:'authenticated',role:'authenticated',email:(owner===a?'owner-a':'owner-b')+'@example.invalid',app_metadata:{provider:'google',providers:['google']},user_metadata:{},created_at:stamp,updated_at:stamp,is_anonymous:false});
const enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
function issue(owner){
 const version=++serial,now=Math.floor(Date.now()/1000),expires_at=now+3600,refresh_token='fixture-refresh-'+version;
 const access_token=enc({alg:'HS256',typ:'JWT'})+'.'+enc({iss:ui+'/auth/v1',sub:owner,aud:'authenticated',role:'authenticated',iat:now,exp:expires_at,session_id:id(version+300),email:user(owner).email,app_metadata:user(owner).app_metadata,user_metadata:{},is_anonymous:false})+'.'+Buffer.from('fixture-signature-'+version).toString('base64url');
 const session={access_token,refresh_token,expires_at,expires_in:3600,token_type:'bearer',user:user(owner)};
 tokens.set(access_token,{owner,version});refreshes.set(refresh_token,{owner,version});return session;
}
function deferred(){let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}}
function pause(){const hit=deferred(),release=deferred();return {hit:hit.promise,release:release.resolve,wait:release.promise,arrive:hit.resolve}}
const {workspace,root}=await prepareAkatsukiCompatibility();
let browser,server,page,driver,accountPage;
try{
 // A separate fixture-only page drives the real SDK refresh endpoint. The
 // application entry and login screen have no test session setter.
 await writeFile(join(root,'auth-driver.html'),'<!doctype html><meta charset="utf-8"><button id="refresh">Refresh SDK session</button><p role="status">Ready</p><script type="module" src="/auth-driver.ts"></script>');
 await writeFile(join(root,'auth-driver.ts'),"import {authClient} from './src/lib/auth-client.ts'\ndocument.querySelector('#refresh')!.addEventListener('click',async()=>{const {error}=await authClient.auth.refreshSession();document.querySelector('[role=status]')!.textContent=error?'Refresh failed':'Refresh confirmed'})\n");
 await build({root,configFile:join(root,'vite.config.ts'),logLevel:'error',build:{rollupOptions:{input:{app:join(root,'index.html'),driver:join(root,'auth-driver.html')}}}});
 server=await preview({root,configFile:join(root,'vite.config.ts'),logLevel:'error',preview:{host:'127.0.0.1',port:0}});
 ui='http://127.0.0.1:'+server.httpServer.address().port;
 browser=await chromium.launch({headless:true});
 const bc=await browser.newContext({timezoneId:'UTC',viewport:{width:390,height:844}});
 await bc.addInitScript(({old,otherAppAuth,foreign})=>{
  for(const [k,v] of [[old,'119'],[otherAppAuth,'unrelated app storage'],[foreign,'opaque foreign queue']])if(localStorage.getItem(k)===null)localStorage.setItem(k,v);
 },{old,otherAppAuth,foreign});
 await bc.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url()),method=req.method();
  if(url.origin!==ui){failures.push('External origin '+url.origin);return route.abort()}
  const path=url.pathname;
  if(!path.startsWith('/auth/v1/')&&!path.startsWith('/rest/v1/'))return route.continue();
  const reply=(json,status=200)=>route.fulfill({status,json});
  const token=req.headers().authorization?.replace(/^Bearer /,'')??'';
  const credential=tokens.get(token);
  const actor=credential?.owner??null,version=credential?.version??null;
  const name=path.replace(/^\/(auth|rest)\/v1\//,'').replace(/^rpc\//,'');
  requests.push({path,name,method,actor,version});
  try{
   if(path==='/auth/v1/authorize'){
    assert.equal(method,'GET');assert.equal(url.searchParams.get('provider'),'google');assert.equal(url.searchParams.get('prompt'),'select_account');
    const redirect=new URL(url.searchParams.get('redirect_to'));assert.equal(redirect.origin,ui);assert.equal(redirect.searchParams.has('login'),false);
    const s=issue(nextOwner);
    redirect.hash=new URLSearchParams({access_token:s.access_token,refresh_token:s.refresh_token,expires_at:String(s.expires_at),expires_in:String(s.expires_in),token_type:'bearer',type:'signup'}).toString();
    return route.fulfill({status:302,headers:{location:redirect.toString()}});
   }
   if(path==='/auth/v1/user'){
    assert.equal(method,'GET');assert.ok(actor,'Unknown verification token');
    if(holdUser){const h=holdUser;holdUser=null;h.arrive();await h.wait}
    if(revoked.has(version))return reply({message:'Session revoked'},401);
    return reply(user(actor));
   }
   if(path==='/auth/v1/token'){
    assert.equal(method,'POST');assert.equal(url.searchParams.get('grant_type'),'refresh_token');
    const input=req.postDataJSON(),original=refreshes.get(input.refresh_token);assert.ok(original,'Unknown refresh token');
    assert.equal(revoked.has(original.version),false);
    return reply(issue(original.owner));
   }
   if(path==='/auth/v1/logout'){
    assert.equal(method,'POST');assert.ok(actor);assert.equal(url.searchParams.get('scope'),'local');
    revoked.add(version);return route.fulfill({status:204});
   }
   assert.ok(path.startsWith('/rest/v1/'),path);
   assert.ok(actor,'Anonymous data request');assert.equal(revoked.has(version),false,'Revoked credential used for data');
   assert.equal(req.headers().apikey,'synthetic-loopback-only');
   if(method==='GET'){
    if(name==='roadmap_tasks')return reply((actor===a?rows:otherRows).map(strip));
    if(name==='akatsuki_task_status'){
     assert.equal(url.searchParams.get('user_id'),'eq.'+actor);
     const app=url.searchParams.get('source_app'),key=url.searchParams.get('source_task_id');
     assert.equal(actor,a);
     const exact=JSON.stringify([addr.board_id,addr.item_key,addr.sub_id]);
     assert.ok(app==='eq.wf'&&key==='eq.'+exact||app==='eq.rm'&&key==='eq.task:'+id(3));
     return reply(app==='eq.wf'?[{id:id(80),user_id:a,source_app:'wf',source_task_id:exact,status:'done',last_result:'done',next_show_at:null}]:[]);
    }
    assert.ok(['roadmap_daily_logs','roadmap_user_settings','roadmap_task_resources','roadmap_study_sessions','roadmap_comparisons','roadmap_comparison_items','roadmap_role_locations'].includes(name),name);
    return reply([]);
   }
   assert.equal(method,'POST');
   if(name==='ga_roadmap_minimum_snapshot')return reply(snapshot(actor));
   assert.equal(actor,a,'Foreign action');
   const args=req.postDataJSON();
   if(name==='ga_roadmap_action_context'){
    const t=rows.find(x=>x.id===args.p_task_id);assert.ok(t);
    const mirror=t.id===id(2);
    return reply({protocol:'rm-a5c-action-context-v1',owner_id:a,task:strip(t),base_seq:mirror?202:null,address:mirror?addr:null,suggestions:mirror&&!t.done?[{id:sid,title:t.title,say:'Fixture suggestion',until,answer:'start'}]:[]});
   }
   if(name==='ga_roadmap_prepare_action'){
    assert.equal(args.p_task_id,id(2));assert.equal(args.p_base_seq,202);assert.equal(args.p_kind,'task.done');assert.equal(args.p_reason,null);assert.equal(args.p_suggestion_id,sid);
    if(!journal)journal={args,requestId:args.p_request_id,state:'prepared'};
    assert.deepEqual(args,journal.args);
    return reply({protocol:'rm-a5c-action-v1',owner_id:a,requested_id:journal.requestId,request_id:journal.requestId,task_id:id(2),base_seq:202,effect:{from_app:'rm',to_app:'wf',kind:'task.done',src_addr:addr,src_clock:null,idempotency_key:'rm:checked:'+journal.requestId,payload:{...addr,at:stamp,suggestion_id:sid}}});
   }
   assert.ok(journal,'Unknown journal');
   if(name==='akatsuki_publish'){
    assert.equal(journal.state,'prepared');assert.equal(args.p.idempotency_key,'rm:checked:'+journal.requestId);
    journal.state='pending';return reply([{seq:302,status:'pending',code:null}]);
   }
   if(name==='ga_roadmap_confirm_action_suggestion'){
    assert.equal(journal.state,'confirmed');assert.equal(args.p_request_id,journal.requestId);assert.deepEqual(args.p_task,strip(rows[1]));
    if(!historyCount)historyCount++;
    if(loseHistory){loseHistory=false;return reply({code:'LOST_HISTORY_RECEIPT'},502)}
    return reply({protocol:'rm-a5c-suggestion-receipt-v1',owner_id:a,request_id:journal.requestId,task_id:id(2),suggestion_id:sid,kind:'task.done',seq:302,outcome:'recorded'});
   }
   assert.equal(name,'ga_roadmap_action_status');assert.equal(args.p_request_id,journal.requestId);
   const value={protocol:'rm-a5c-action-v1',owner_id:a,request_id:journal.requestId,task_id:id(2),base_seq:202,kind:'task.done',seq:journal.state==='prepared'?null:302,reply:journal.state==='confirmed'?{status:'applied',at:stamp}:null,state:journal.state,task:strip(rows[1])};
   if(holdStatus){const h=holdStatus;holdStatus=null;h.arrive();await h.wait}
   return reply(value);
  }catch(e){failures.push(String(e));return reply({message:'Fixture assertion'},500).catch(()=>{})}
 });
 page=await bc.newPage();page.on('pageerror',e=>failures.push(e.message));page.setDefaultTimeout(20000);
 const app=ui+'/?plan=dx';
 const heading=(p,name)=>p.getByRole('heading',{name,exact:true}).waitFor();
 const click=(p,name)=>p.getByRole('button',{name,exact:true}).click();
 const box=n=>page.locator('[data-task="'+id(n)+'"] button.jck');
 const login=async p=>{await heading(p,'Connect Weekly Focus');await click(p,'Continue with Google')};
 const msg=async s=>{await page.getByTestId('checked-action-message').filter({hasText:s}).waitFor();await page.getByRole('button',{name:'Refresh task evidence',exact:true}).waitFor();await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent==='Refresh task evidence'&&!b.disabled))};
 const refresh=async()=>{await click(page,'Refresh task evidence');await page.getByTestId('action-evidence').waitFor();await msg('Current mirror evidence loaded.')};
 const saved=()=>page.evaluate(k=>localStorage.getItem(k),key);
 const retained=()=>page.evaluate(keys=>keys.map(k=>localStorage.getItem(k)),[old,otherAppAuth,foreign]);
 const rest=()=>requests.filter(r=>r.path.startsWith('/rest/v1/'));
 const pub=()=>requests.filter(r=>r.name==='akatsuki_publish').length;
 await page.goto(app);
 await heading(page,'Connect Weekly Focus');assert.equal(rest().length,0);assert.equal(await page.evaluate(k=>localStorage.getItem(k),authKey),null);
 const initialHold=pause();holdUser=initialHold;
 await login(page);await initialHold.hit;
 assert.equal(rest().length,0,'Data before provider/user verification');
 initialHold.release();await box(2).waitFor();
 assert.ok(requests.filter(r=>r.name==='user').length>=2,'Explicit verification in addition to SDK OAuth callback');
 assert.ok(rest().every(r=>r.actor===a));assert.equal(await page.evaluate(()=>typeof window.documentFixture),'undefined');
 assert.deepEqual(await retained(),['119','unrelated app storage','opaque foreign queue']);
 cases.actualSdkOAuthAndVerifiedBoot=true;
 // Existing task reminder status uses the same source identity and does not
 // tick the task, publish or clear completed reminder history.
 await page.getByRole('button',{name:'Reminder schedule and status for Account-bound mirror',exact:true}).click();
 await page.getByTestId('source-reminder-status').filter({hasText:'Last reminder result: done'}).waitFor();
 assert.equal(await box(2).getAttribute('aria-pressed'),'false');assert.equal(pub(),0);
 await click(page,'Close reminder');
 await page.getByRole('button',{name:'Reminder schedule and status for Ordinary task',exact:true}).click();
 await page.getByTestId('source-reminder-status').filter({hasText:'not scheduled'}).waitFor();
 assert.equal(await box(3).getAttribute('aria-pressed'),'false');await click(page,'Close reminder');
 cases.exactReminderStatusSeparate=true;
 await box(2).click();await refresh();await page.getByLabel('Current suggestion',{exact:true}).selectOption(sid);await click(page,'Send completion');await msg('Sent. Waiting for Weekly Focus.');
 const raw=await saved();assert.ok(raw);assert.equal(JSON.parse(raw).suggestionId,sid);assert.equal(pub(),1);assert.equal(await box(2).getAttribute('aria-pressed'),'false');
 const firstVersion=rest()[0].version;
 driver=await bc.newPage();await driver.goto(ui+'/auth-driver.html');await click(driver,'Refresh SDK session');
 await driver.getByRole('status').filter({hasText:'Refresh confirmed'}).waitFor();
 await heading(page,'Reload required');assert.equal(await saved(),raw);assert.equal(await box(2).count(),0);
 const reloadStart=requests.length;await click(page,'Reload Roadmap');await box(2).waitFor();
 const newReads=requests.slice(reloadStart).filter(r=>r.path.startsWith('/rest/v1/'));
 assert.ok(newReads.length>0);assert.ok(newReads.every(r=>r.actor===a&&r.version!==firstVersion));
 assert.equal(await saved(),raw);assert.equal(pub(),1);
 cases.realSdkRefreshAndReload=true;
 // Real account UI in a second tab signs out while a status is outstanding.
 accountPage=await bc.newPage();await accountPage.goto(app+'&login=1');await heading(accountPage,'Already signed in');
 await click(page,'Check Account-bound mirror');await refresh();
 const h=pause();holdStatus=h;await click(page,'Check saved request');await h.hit;
 await click(accountPage,'Sign out');await heading(accountPage,'Reload required');await heading(page,'Reload required');
 h.release();assert.equal(await saved(),raw);assert.equal(await box(2).count(),0);assert.equal(pub(),1);
 const signOutRest=rest().length;
 await click(page,'Reload Roadmap');await heading(page,'Connect Weekly Focus');assert.equal(rest().length,signOutRest);
 assert.deepEqual(await retained(),['119','unrelated app storage','opaque foreign queue']);
 cases.realSignOutRetiresDelayedCheckedAction=true;
 nextOwner=b;const switchAt=requests.length;await login(page);
 await page.getByText('Other account task',{exact:true}).waitFor();
 assert.equal(await box(2).count(),0);assert.equal(await page.getByRole('button',{name:'Check Account-bound mirror'}).count(),0);
 assert.ok(requests.slice(switchAt).filter(r=>r.path.startsWith('/rest/v1/')).every(r=>r.actor===b));
 assert.equal(await saved(),raw);
 cases.otherVerifiedAccountCannotBorrowQueue=true;
 // Sign out using the account screen in the actual Plan, then re-enter A.
 await click(page,'Account');await heading(page,'Already signed in');await click(page,'Sign out');await heading(page,'Reload required');
 await click(page,'Reload Roadmap');await heading(page,'Connect Weekly Focus');
 nextOwner=a;await login(page);
 // On explicit account screen the OAuth redirect removes login and returns
 // to the original Plan. Original bytes survive; only explicit status reads.
 await box(2).waitFor();assert.equal(await saved(),raw);assert.equal(pub(),1);
 await click(page,'Check Account-bound mirror');await refresh();await click(page,'Check saved request');await msg('Sent. Waiting for Weekly Focus.');
 assert.equal(await saved(),raw);assert.equal(pub(),1);assert.deepEqual(await retained(),['119','unrelated app storage','opaque foreign queue']);
 assert.equal(JSON.parse(raw).requestId,journal.requestId);
 cases.originalRequestRecoveredWithoutReplay=true;
 journal.state='confirmed';
 // The status says confirmed but the independent task view is still open.
 // An old reply must not mutate history or remove the original intent.
 rows[1].done=true;
 await click(page,'Check saved request');await msg('saved request retained');
 assert.equal(historyCount,0);assert.equal(await saved(),raw);assert.equal(await box(2).getAttribute('aria-pressed'),'false');
 await page.reload();await box(2).waitFor();await click(page,'Check Account-bound mirror');await click(page,'Refresh task evidence');
 await page.getByTestId('action-evidence').waitFor();loseHistory=true;
 await click(page,'Check saved request');await msg('Action not confirmed.');
 assert.equal(historyCount,1);assert.equal(await saved(),raw);
 await click(page,'Refresh task evidence');await page.getByTestId('action-evidence').waitFor();
 await click(page,'Check saved request');await msg('Suggestion history confirmed.');
 assert.equal(await saved(),null);assert.equal(historyCount,1);assert.equal(pub(),1);assert.equal(await box(2).getAttribute('aria-pressed'),'true');
 assert.ok(!requests.some(r=>r.name.startsWith('akatsuki_broadcast_')||r.name==='akatsuki_app_task_save'||r.name==='akatsuki_push_subscribe'));
 cases.confirmedSuggestionReceiptRecovery=true;
 assert.deepEqual(failures,[]);
 console.log(JSON.stringify({status:'PASS_AKATSUKI_COMPATIBILITY_BROWSER',cases,actualApp:true,realSdkAuth:true,providerSimulated:true,hostedGoogleAccepted:false,productionQualified:false}));
}catch(e){
 throw Error(String(e.stack??e)+'\n'+JSON.stringify({cases,failures,requests:requests.slice(-40),body:page?await page.locator('body').innerText({timeout:1000}).catch(()=>null):null}),{cause:e});
}finally{await browser?.close();await server?.close();await rm(workspace,{recursive:true,force:true})}
