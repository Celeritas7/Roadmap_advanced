// Real copied App and checked controller; simulated loopback HTTP contracts.
// Never a signed server or production acceptance. No hosted requests.
import assert from 'node:assert/strict';
import {rm} from 'node:fs/promises';
import {join} from 'node:path';
import {build,preview} from 'vite';
import {chromium} from 'playwright';
import {prepareCheckedActionsUi} from './prepare-client.mjs';
assert.deepEqual(process.argv.slice(2),['--fixture']);
const id=n=>'a5c50000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(100),other=id(101),stamp='2026-12-06T15:00:00.000Z';
const task=(n,title,tags,parent_id=id(1),kind='task')=>({id:id(n),user_id:owner,parent_id,title,done:false,kind,position:n,expanded:true,tags,streak:0,streak_day:null,created_at:stamp,updated_at:stamp});
const rows=[task(1,'Fixture root',['dx'],null,'group'),task(2,'Completion mirror',['wf','dx']),task(3,'Skip mirror',['wf','dx']),task(4,'Ordinary task',['dx']),task(5,'Unlinked mirror',['wf','dx'])];
const otherRows=[{...task(9,'Other account task',['dx'],null),user_id:other}];
const strip=({user_id,...t})=>t;
const snapshot=(actor)=>{const tasks=actor===owner?rows:otherRows;return {protocol:'rm-a5c-minimum-snapshot-v1',owner_id:actor,complete:true,tasks:structuredClone(tasks),visibility:{protocol:'rm-a5b-mirror-visibility-v1',owner_id:actor,complete:true,scope:'legacy-link-display-only',task_count:tasks.length,link_count:actor===owner?2:0,unmatched_link_count:0,records:actor===owner?[2,3,5].map(n=>{const t=rows.find(x=>x.id===id(n)),linked=n!==5;return {task_id:t.id,title:t.title,done:t.done,updated_at:t.updated_at,state:linked?'linked':'unlinked-review',link_count:linked?1:0,link_id:linked?id(n+40):null,source_seq:linked?String(n+200):null}}):[],productionQualified:false,admissionEnabled:false,mutationAllowed:false},productionQualified:false}};
const origin='http://127.0.0.1:43191',session='rm-a5c-native-document-session',prefix='rm-checked-action-v1:'+owner+':';
const authA={owner,token:'synthetic-ui-A'},authB={owner:other,token:'synthetic-ui-B'};
const old='rm-ak-pending-done',foreign='rm-checked-action-v1:'+other+':'+id(9);
const requests=[],failures=[],journal=new Map(),cases={};
const addr={board_id:'fixture',item_key:'app:fixture',sub_id:'leaf'};
let lost=false,hold=null;
function deferred(){let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}}
function pause(name){const hit=deferred(),release=deferred();hold={name,hit,release};return {hit:hit.promise,release:release.resolve}}
const publishCount=()=>requests.filter(r=>r.name==='akatsuki_publish').length;
const {workspace,root}=await prepareCheckedActionsUi();
let browser,server,page;
try{
 await build({root,configFile:join(root,'vite.config.ts'),logLevel:'error'});
 server=await preview({root,configFile:join(root,'vite.config.ts'),logLevel:'error',preview:{host:'127.0.0.1',port:0}});
 const ui='http://127.0.0.1:'+server.httpServer.address().port;
 browser=await chromium.launch({headless:true});
 const bc=await browser.newContext({timezoneId:'UTC',viewport:{width:390,height:844}});
 await bc.addInitScript(({session,config,foreign})=>{
  if(!sessionStorage.getItem(session))sessionStorage.setItem(session,JSON.stringify(config));
  if(localStorage.getItem(foreign)===null)localStorage.setItem(foreign,'opaque other-owner work');
 },{session,config:{origin,...authA},foreign});
 await bc.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url()),method=req.method();
  if(url.origin===ui)return route.continue();
  if(url.origin!==origin){failures.push('External request '+url.origin);return route.abort()}
  const cors={'access-control-allow-origin':ui,'access-control-allow-methods':'GET,HEAD,POST,OPTIONS','access-control-allow-headers':'authorization,apikey,x-client-info,content-type,x-akatsuki-app,accept-profile,content-profile,prefer,range','access-control-expose-headers':'content-range'};
  if(method==='OPTIONS')return route.fulfill({status:204,headers:cors});
  const reply=(json,status=200)=>route.fulfill({status,headers:cors,json});
  const actor=req.headers().authorization==='Bearer '+authA.token?owner:req.headers().authorization==='Bearer '+authB.token?other:null;
  const name=url.pathname.replace(/^\/rpc\//,'').replace(/^\//,'');
  let args=null;
  try{
   assert.ok(actor,'Unexpected credential');
   if(method==='POST')args=req.postDataJSON();
   requests.push({actor,name,method,args});
   if(method==='GET'){
    if(name==='roadmap_tasks')return reply((actor===owner?rows:otherRows).map(strip));
    assert.ok(['roadmap_daily_logs','roadmap_user_settings','roadmap_task_resources','roadmap_study_sessions','roadmap_comparisons','roadmap_comparison_items','roadmap_role_locations'].includes(name),name);
    return reply([]);
   }
   assert.equal(method,'POST');
   if(name==='ga_roadmap_minimum_snapshot'){
    const value=snapshot(actor);
    if(hold?.name===name){const h=hold;hold=null;h.hit.resolve();await h.release.promise}
    return reply(value);
   }
   assert.equal(actor,owner,'Foreign write');
   if(name==='ga_roadmap_native_patch'){
    const changes=args.p_changes;assert.equal(changes.length,1);
    const change=changes[0];assert.equal(change.id,id(4));
    const row=rows.find(t=>t.id===change.id);assert.equal(change.expected_updated_at,row.updated_at);
    Object.assign(row,change.patch);return reply([strip(row)]);
   }
   if(name==='ga_roadmap_prepare_action'){
    const n=args.p_task_id===id(2)?2:args.p_task_id===id(3)?3:0;
    assert.ok(n);assert.equal(args.p_base_seq,n+200);
    let j=journal.get(n);
    if(!j){j={args,requestId:args.p_request_id,n,state:'prepared',seq:n+300};journal.set(n,j)}
    assert.deepEqual(args,j.args,'Original saved request changed');
    return reply({protocol:'rm-a5c-action-v1',owner_id:owner,requested_id:j.requestId,request_id:j.requestId,task_id:id(n),base_seq:n+200,effect:{from_app:'rm',to_app:'wf',kind:args.p_kind,src_addr:addr,src_clock:null,idempotency_key:'rm:checked:'+j.requestId,payload:{...addr,at:stamp,suggestion_id:null,...(args.p_kind==='task.skipped'?{reason:args.p_reason}:{})}}});
   }
   const j=[...journal.values()].find(j=>j.requestId===(args.p_request_id??args.p?.idempotency_key?.slice('rm:checked:'.length)));
   assert.ok(j,'Unknown request');
   if(name==='akatsuki_publish'){
    assert.equal(j.state,'prepared','Duplicate publication');
    assert.equal(args.p.kind,j.args.p_kind);assert.equal(args.p.payload.reason,j.args.p_kind==='task.skipped'?j.args.p_reason:undefined);
    j.state='pending';if(lost){lost=false;return reply({code:'LOST_FIXTURE_RESPONSE'},502)}
    return reply([{seq:j.seq,status:'pending',code:null}]);
   }
   assert.equal(name,'ga_roadmap_action_status');
   const value={protocol:'rm-a5c-action-v1',owner_id:owner,request_id:j.requestId,task_id:id(j.n),base_seq:j.n+200,kind:j.args.p_kind,seq:j.state==='prepared'?null:j.seq,reply:['prepared','pending'].includes(j.state)?null:{status:'applied',at:stamp},state:j.state,task:strip(structuredClone(j.result??rows.find(t=>t.id===id(j.n))))};
   if(hold?.name===name){const h=hold;hold=null;h.hit.resolve();await h.release.promise}
   return reply(value);
  }catch(e){failures.push(String(e));return reply({code:'FIXTURE_ASSERTION'},500).catch(()=>{})}
 });
 page=await bc.newPage();page.on('pageerror',e=>failures.push(e.message));
 page.setDefaultTimeout(15000);
 const state=()=>page.evaluate(()=>window.documentFixture.state());
 const queue=n=>page.evaluate(k=>localStorage.getItem(k),prefix+id(n));
 const click=name=>page.getByRole('button',{name,exact:true}).click();
 const msg=async s=>{await page.getByTestId('checked-action-message').filter({hasText:s}).waitFor();await page.waitForFunction(()=>!document.querySelector('[aria-label="Weekly Focus task actions"] button:disabled')||[...document.querySelectorAll('[aria-label="Weekly Focus task actions"] button')].some(b=>b.textContent==='Refresh task evidence'&&!b.disabled))};
 const box=n=>page.locator('[data-task="'+id(n)+'"] button.jck');
 const ready=()=>page.waitForFunction(()=>window.documentFixture?.state().account.status==='ready');
 const open=async n=>{await box(n).click();await page.getByRole('heading',{name:'Weekly Focus task actions'}).waitFor()};
 const refresh=async()=>{await click('Refresh task evidence');await page.getByTestId('action-evidence').waitFor()};
 const reload=async()=>{await page.reload();await ready()};
 const setOld=v=>page.evaluate(({old,v})=>localStorage.setItem(old,v),{old,v});
 const oldValue=()=>page.evaluate(k=>localStorage.getItem(k),old);
 await page.goto(ui+'/?plan=dx');await ready();
 const before=JSON.stringify((await state()).tree);
 await open(2);
 assert.equal(await box(2).getAttribute('aria-pressed'),'false');assert.equal(await queue(2),null);
 assert.equal(JSON.stringify((await state()).tree),before);
 assert.equal(await page.getByRole('button',{name:'Send completion',exact:true}).isDisabled(),true);
 await refresh();await msg('Current mirror evidence loaded.');
 await setOld('{"retained":"legacy work"}');await click('Send completion');await msg('Older synchronization work needs review');
 assert.equal(await oldValue(),'{"retained":"legacy work"}');assert.equal(await queue(2),null);assert.equal(publishCount(),0);
 // The fixture itself, not the application, resets its synthetic old queue.
 await setOld('{}');await refresh();lost=true;await click('Send completion');await page.getByRole('alert').filter({hasText:'Action not confirmed. Any saved requests were retained.'}).waitFor();await msg('Action not confirmed. Any saved requests were retained.');
 const original=await queue(2);assert.ok(original);assert.equal(publishCount(),1);
 assert.equal(await box(2).getAttribute('aria-pressed'),'false');
 cases.durableLostResponse=true;
 const countBeforeReload=requests.length;
 await reload();assert.equal(await queue(2),original);
 await click('Check Completion mirror');await refresh();await click('Check saved request');await msg('Sent. Waiting for Weekly Focus.');
 assert.equal(publishCount(),1);assert.equal(await queue(2),original);
 assert.ok(!requests.slice(countBeforeReload).some(r=>r.name==='akatsuki_publish'));
 await click('Retry original send');await msg('Sent. Waiting for Weekly Focus.');assert.equal(publishCount(),1);
 const done=journal.get(2);done.state='confirmed';done.result={...rows[1],done:true};
 await click('Check saved request');await msg('saved request retained');assert.equal(await queue(2),original);assert.equal(await box(2).getAttribute('aria-pressed'),'false');
 rows[1].done=true;await reload();await click('Check Completion mirror');await refresh();await click('Check saved request');await msg('Current view confirmed.');
 assert.equal(await queue(2),null);assert.equal(await box(2).getAttribute('aria-pressed'),'true');
 cases.independentTerminalReadback=true;
 await open(3);await refresh();
 assert.equal(await page.getByRole('button',{name:'Send skip',exact:true}).isDisabled(),true);
 await page.getByRole('textbox',{name:'Skip reason'}).fill('  Study later  ');
 await click('Send skip');await msg('Sent. Waiting for Weekly Focus.');
 const skipRaw=await queue(3);assert.ok(skipRaw);assert.equal(JSON.parse(skipRaw).reason,'Study later');
 assert.equal(journal.get(3).args.p_kind,'task.skipped');assert.equal(publishCount(),2);
 assert.equal((await state()).tree.find(t=>t.id===id(3)).tags.includes('parked'),false);
 cases.explicitSkipWithoutLocalParking=true;
 // Retire the document while a delayed status is in flight. Original bytes
 // must survive; the next owner never receives the old owner's command.
 const delayed=pause('ga_roadmap_action_status');
 await click('Check saved request');await delayed.hit;
 await page.evaluate(s=>window.documentFixture.observe(s),authB);
 delayed.release();await page.getByRole('heading',{name:'Reload required'}).waitFor();
 assert.equal(await queue(3),skipRaw);assert.deepEqual((await state()).tree,[]);
 await page.evaluate(({session,config})=>sessionStorage.setItem(session,JSON.stringify(config)),{session,config:{origin,...authB}});
 const switchStart=requests.length;await reload();await page.getByText('Other account task',{exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Check Skip mirror'}).count(),0);
 assert.equal(await queue(3),skipRaw);assert.ok(requests.slice(switchStart).every(r=>r.actor===other&&r.method==='GET'));
 await page.evaluate(({session,config})=>sessionStorage.setItem(session,JSON.stringify(config)),{session,config:{origin,...authA}});
 const skipped=journal.get(3);skipped.state='confirmed';rows[2].tags.push('parked');skipped.result=structuredClone(rows[2]);
 await reload();await click('Check Skip mirror');await refresh();await click('Check saved request');await msg('Current view confirmed.');
 assert.equal(await queue(3),null);assert.equal(await page.evaluate(k=>localStorage.getItem(k),foreign),'opaque other-owner work');
 cases.accountRetirementAndSkipRecovery=true;
 // The native checkbox retains its original guarded edit path. A delayed
 // snapshot taken before that edit cannot authorize an action.
 await open(5);await refresh();assert.equal(await page.getByRole('button',{name:'Send completion',exact:true}).isDisabled(),true);
 const stale=pause('ga_roadmap_minimum_snapshot');await click('Refresh task evidence');await stale.hit;
 await box(4).click();await page.waitForFunction(id=>window.documentFixture.state().tree.find(t=>t.id===id)?.done===true,id(4));
 stale.release();await msg('Current tasks changed.');
 assert.equal(await page.getByRole('button',{name:'Send completion',exact:true}).isDisabled(),true);
 assert.equal(await queue(5),null);assert.equal(publishCount(),2);
 assert.equal(await box(4).getAttribute('aria-pressed'),'true');assert.equal(await oldValue(),'{}');
 cases.nativeAndStaleSnapshot=true;
 assert.deepEqual(failures,[]);
 console.log(JSON.stringify({status:'PASS_CHECKED_ACTIONS_UI_BROWSER',cases,actualApp:true,syntheticHttp:true,signedServer:false,productionQualified:false}));
} catch(e){throw Error(String(e.stack??e)+'\n'+JSON.stringify({cases,failures,requests:requests.slice(-30),panel:page?await page.locator('[aria-label="Weekly Focus task actions"]').innerText({timeout:1000}).catch(()=>null):null,state:page?await page.evaluate(()=>window.documentFixture?.state()).catch(()=>null):null}),{cause:e})}
finally{await browser?.close();await server?.close();await rm(workspace,{recursive:true,force:true})}
