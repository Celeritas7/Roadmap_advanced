// Current pinned WF handler on real signed PostgREST. Derived from the
// unchanged historical signed-cross-app adapter b1537fdb; only test host
// bindings and the exact merged server handler renderer are substituted.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {loadSources,wfRevision} from '../server-journal/source.mjs';
import {renderServerHandler} from '../server-journal/prepare-client.mjs';
export {wfRevision};
import {createHash,webcrypto} from 'node:crypto';
import {join,resolve} from 'node:path';
import vm from 'node:vm';
import {createClient} from '@supabase/supabase-js';
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const copy=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x));
export async function loadWeeklyFocus(){
 const root=resolve(process.env.RM_A5C_WEEKLY_FOCUS_PHASE3B_ROOT??'missing');
 const files=await loadSources(),rendered=await renderServerHandler();
 const transport=await readFile(join(root,'js','akatsuki-client.js'),'utf8');
 assert.equal(blob(transport),'65d346581addc4b5f3a345fdb2365e88fdb51199');
 const source=rendered.source;
 const between=(a,b)=>{const start=source.indexOf(a),end=source.indexOf(b,start+a.length);assert.ok(start>=0&&end>start,a);return source.slice(start,end)};
 const slices=[source.match(/^  function akStorageKey\(.*$/m)[0],between('  var RM_SKIP =','  /* C6:'),
  between('  var RM_JOURNAL =','  function pendingCount('),between('  var OB_ERR =','  var HELD ='),
  between('  function ctxRow(id) {','  function mergeSubs('),transport];
 return function mount({origin,owner,token,board,item,entry,storage,trace,fault}){
  assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
  const sb=createClient(origin,'synthetic-loopback-only',{
   accessToken:async()=>token,auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
   global:{headers:{'x-akatsuki-app':'wf'},fetch:async(input,init)=>{
    const req=new Request(input,init),u=new URL(req.url);
    assert.equal(u.origin,origin);assert.ok(u.pathname.startsWith('/rest/v1/'));
    assert.equal(req.headers.get('authorization'),'Bearer '+token);
    const path=u.pathname.slice('/rest/v1'.length),method=req.method;
    assert.ok(path==='/weekly_focus_entries'||['/rpc/akatsuki_publish','/rpc/akatsuki_consume','/rpc/akatsuki_ack','/rpc/akatsuki_defer','/rpc/ga_weekly_focus_apply_roadmap_command'].includes(path),path);
    const body=['GET','HEAD'].includes(method)?undefined:await req.text();
    if(path==='/rpc/akatsuki_ack'){
     const checkpoint=JSON.parse(storage.get('wf_task_confirmed:'+JSON.stringify([owner,board]))??'null');
     const request=JSON.parse(body);assert.ok(checkpoint&&checkpoint.owner===owner&&checkpoint.board===board&&checkpoint.rows[item],'ACK before durable task checkpoint');
     assert.equal(request.p_reply.status,'applied');fault.checkpointBeforeAck=true;
    }
    const res=await fetch(origin+path+u.search,{method,headers:req.headers,body,redirect:'error',signal:AbortSignal.timeout(15000)});
    trace.push({actor:'wf',method,path,status:res.status});
    if(fault.loseApply&&path==='/rpc/ga_weekly_focus_apply_roadmap_command'){
     assert.ok(res.ok);const committed=await res.json();
     assert.equal(committed.protocol,'rm-wf-server-receipt-v1');assert.equal(committed.owner_id,owner);
     assert.equal(committed.reply.status,'applied');
     fault.loseApply=false;fault.lostApply=true;
     return new Response(JSON.stringify({code:'FIXTURE_LOST_COMMIT',message:'Response lost after actual database commit'}),{status:502,headers:{'content-type':'application/json'}});
    }
    return res;
   }}
  });
  const c={crypto:webcrypto,TextEncoder,Date,console,CTX:[],REVISION_MOUNT_ENABLED:false,
   session:{user:{id:owner},access_token:token},sb,cloud:{board},boardScope:0,entries:{[item]:copy(entry)},
   outbox:{},STALE:false,previewSync:null,flushing:false,boardPulled:true,invPulled:true,TASK_LOCKS:{},
   entryReadApplied:0,entryReadStarted:0,BOARD_ITEM:'__board',TL_ITEM:'__timeline',IB_ITEM:'__inbox',AK_KEY:'app:cost-requests',
   deep:copy,signedIn:()=>!!c.session,akNotReady:()=>'',taskWriteIssue:(k,p)=>c.TaskData.writeIssue(c.entries[k])||c.TaskData.writeIssue(p),
   nowISO:()=>new Date().toISOString(),saveCache(){},akRender(){},akLog(){},renderCols(){},renderPulse(){},renderFive(){},
   patch(){throw Error('Unexpected blank-task cleanup in signed fixture')},
   navigator:{onLine:true},window:{addEventListener(){},removeEventListener(){}},document:{addEventListener(){},removeEventListener(){}},
   setTimeout:()=>1,clearTimeout(){},setInterval:()=>1,clearInterval(){},
   localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>{if(fault.failCheckpoint&&k.startsWith('wf_task_confirmed:')){fault.failCheckpoint=false;fault.failedCheckpoint=true;throw Error('Synthetic quota failure')}storage.set(k,String(v))},removeItem:k=>storage.delete(k)}};
  vm.createContext(c);
  // Execute the exact UMD browser builds in their own realm. Loading via
  // require() can select an empty ESM namespace under the nested checkout.
  vm.runInContext(files['wf-task-data.js'],c,{filename:'wf-task-data.js'});
  vm.runInContext(files['wf-task-engine.js'],c,{filename:'wf-task-engine.js'});
  c.TaskData=c.WFTaskData;c.TaskEngine=c.WFTaskEngine;
  for(const method of ['normalize','canonical','writeIssue','legacyId','inspect'])assert.equal(typeof c.TaskData?.[method],'function','TaskData.'+method);
  for(const method of ['analyze','transition'])assert.equal(typeof c.TaskEngine?.[method],'function','TaskEngine.'+method);
  assert.equal(c.TaskData.writeIssue(entry),'','Fixture task must pass the original writer gate');
  for(const slice of slices)vm.runInContext(slice,c);
  // Preserve the exact pre-3B2 browser implementation as a negative test
  // without changing either actual checkout or the staged positive handler.
  vm.runInContext(rendered.original.replace('async function rmApply(', 'async function rmApplyLegacy('),c);

  const initial=c.rmScope();
  c.akHub=c.window.Akatsuki(sb,'wf',{consumeContext:c.rmScope,consumeCurrent:c.rmCurrent,deferUnknown:true,
   outboundContext:()=>c.rmCurrent(initial)?c.rmScope():null,outboundCurrent:c.rmCurrent,
   outboundValidate:c.rmValidatePublication,outboundAccepted:c.rmAcceptPublication});
  return {publish:()=>c.rmSync(),apply:(r,field)=>c.rmApply(r,field),legacy:(r,field)=>c.rmApplyLegacy(r,field),
   consume:()=>c.akHub.consume({'task.done':r=>c.rmApply(r,'done'),'task.skipped':r=>c.rmApply(r,'lat')}),
   entry:()=>copy(c.entries[item])};
 };
}
