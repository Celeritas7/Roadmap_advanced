// Execute the reviewed WF caller with its staged observed-queue guard against
// a disposable signed HTTP endpoint. This host supplies browser surfaces; the
// source owns rebase, CAS, checkpoint, publication, and acknowledgment logic.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash,webcrypto} from 'node:crypto';
import {join,resolve} from 'node:path';
import vm from 'node:vm';
import {createClient} from '@supabase/supabase-js';
import {loadSources,wfRevision} from '../server-journal/source.mjs';
import {renderCallerContinuation} from './prepare-client.mjs';

export {wfRevision};
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const copy=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value));
const has=(value,key)=>Object.prototype.hasOwnProperty.call(value,key);
const routes=new Set([
 '/weekly_focus_entries','/rpc/akatsuki_publish','/rpc/akatsuki_consume',
 '/rpc/akatsuki_ack','/rpc/akatsuki_defer','/rpc/ga_weekly_focus_apply_roadmap_command',
]);

export async function loadWeeklyFocusCaller(options={}){
 return loadCaller(options,false);
}
// A disposable negative control exposes the exact predecessor behavior. It
// is not used to build the guarded caller candidate or run positive acceptance.
export async function loadPredecessorWeeklyFocusCaller(options={}){
 return loadCaller(options,true);
}
async function loadCaller({fetch:send=globalThis.fetch}={},predecessor){
 assert.equal(typeof send,'function');
 const root=resolve(process.env.RM_A5C_WEEKLY_FOCUS_PHASE3B_ROOT??'missing');
 const files=await loadSources(),rendered=await renderCallerContinuation();
 const transport=await readFile(join(root,'js','akatsuki-client.js'),'utf8');
 assert.equal(blob(transport),'65d346581addc4b5f3a345fdb2365e88fdb51199');
 const source=predecessor?rendered.predecessorSource:rendered.source;
 const between=(start,end)=>{
  assert.equal(source.split(start).length,2,'WF source start drift: '+start);
  assert.equal(source.split(end).length,2,'WF source end drift: '+end);
  const a=source.indexOf(start),b=source.indexOf(end,a+start.length);
  assert.ok(b>a,start);return source.slice(a,b);
 };
 const oneLine=(expression,label)=>{
  const matches=[...source.matchAll(expression)];assert.equal(matches.length,1,label);
  return matches[0][0];
 };
 const slices=[
  between('  function cloudConfigured() {','  function looksSecret('),
  between('  function akNotReady() {','  function akSrcId('),
  oneLine(/^  function akStorageKey\(.*$/gm,'akStorageKey'),
  oneLine(/^  function taskWriteIssue\(.*$/gm,'taskWriteIssue'),
  between('  var RM_SKIP =','  /* C6:'),
  between('  var RM_JOURNAL =','  function pendingCount('),
  between('  var OB_ERR =','  var HELD ='),
  between('  function ctxRow(id) {','  function mergeSubs('),
  between(predecessor?'  async function flushOutbox() {':'  function rmTaskQueueChanged() {','  function boardSig('),
  transport,
 ];

 return function mount(options){
  const {origin,owner,token,board,item,entry,storage,trace=[],fault={},online=true}=options;
  assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
  assert.ok(storage&&typeof storage.get==='function'&&typeof storage.set==='function'&&typeof storage.delete==='function');
  assert.ok(typeof owner==='string'&&owner&&typeof token==='string'&&token&&typeof board==='string'&&board&&typeof item==='string'&&item);
  let retired=false,c;
  const sb=createClient(origin,'synthetic-loopback-only',{
   accessToken:async()=>token,
   auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
   global:{headers:{'x-akatsuki-app':'wf'},fetch:async(input,init)=>{
    const request=new Request(input,init),url=new URL(request.url);
    assert.equal(url.origin,origin);assert.ok(url.pathname.startsWith('/rest/v1/'));
    assert.equal(request.headers.get('authorization'),'Bearer '+token);
    const path=url.pathname.slice('/rest/v1'.length),method=request.method;
    assert.ok(routes.has(path),path);
    // An offline/retired browser cannot reach the loopback server. The exact
    // caller still receives the resulting uncertainty through its normal path.
    if(retired||c.navigator.onLine===false)throw new Error('Synthetic browser connection unavailable');
    const body=['GET','HEAD'].includes(method)?undefined:await request.text();
    if(path==='/rpc/akatsuki_ack'){
     const checkpoint=JSON.parse(storage.get('wf_task_confirmed:'+JSON.stringify([owner,board]))??'null');
     const ack=JSON.parse(body);
     assert.ok(checkpoint&&checkpoint.owner===owner&&checkpoint.board===board&&checkpoint.rows[item],
      'ACK before durable task checkpoint');
     assert.ok(['applied','already'].includes(ack.p_reply.status));
     fault.checkpointBeforeAck=true;
    }
    const response=await send(origin+path+url.search,{
     method,headers:request.headers,body,redirect:'error',signal:AbortSignal.timeout(15000),
    });
    trace.push({actor:'wf',method,path,status:response.status});
    if(path==='/weekly_focus_entries'&&method==='PATCH'&&response.ok&&fault.afterOrdinaryCommit){
     const raw=await response.clone().json(),row=Array.isArray(raw)?raw.length===1?raw[0]:null:raw;
     // A successful HTTP response with no matching CAS row is not a commit.
     if(row&&row.payload&&typeof row.updated_at==='string')await fault.afterOrdinaryCommit();
    }
    if(fault.loseOrdinaryWrite&&path==='/weekly_focus_entries'&&method==='PATCH'){
     assert.ok(response.ok,'Lost ordinary response requires a successful actual PATCH');
     const raw=await response.clone().json(),row=Array.isArray(raw)?raw.length===1?raw[0]:null:raw;
     assert.ok(row&&row.payload&&typeof row.updated_at==='string','Ordinary PATCH must return its committed row');
     fault.loseOrdinaryWrite=false;fault.ordinaryWriteLost=true;
     return new Response(JSON.stringify({code:'FIXTURE_LOST_ORDINARY_COMMIT',message:'Response lost after actual ordinary commit'}),
      {status:502,headers:{'content-type':'application/json'}});
    }
    if(fault.loseApply&&path==='/rpc/ga_weekly_focus_apply_roadmap_command'){
     assert.ok(response.ok);
     const receipt=await response.clone().json();
     assert.equal(receipt.protocol,'rm-wf-server-receipt-v1');assert.equal(receipt.owner_id,owner);
     assert.ok(['applied','already'].includes(receipt.reply.status));
     fault.loseApply=false;fault.lostApply=true;
     return new Response(JSON.stringify({code:'FIXTURE_LOST_COMMIT',message:'Response lost after actual database commit'}),
      {status:502,headers:{'content-type':'application/json'}});
    }
    return response;
   }},
  });
  const initialEntries=has(options,'entries')?copy(options.entries):entry==null?{}:{[item]:copy(entry)};
  assert.ok(initialEntries&&typeof initialEntries==='object'&&!Array.isArray(initialEntries));
  c={
   crypto:webcrypto,TextEncoder,Date,console,CTX:[],REVISION_MOUNT_ENABLED:false,
   session:{user:{id:owner},access_token:token},sb,
   cloud:{board,url:origin,key:'synthetic-loopback-only'},boardScope:0,
   entries:initialEntries,outbox:{},STALE:false,previewSync:null,flushing:false,
   state:{apps:[]},firstPull:false,boardPulled:true,invPulled:true,TASK_LOCKS:{},
   weekLegacyBlocked:false,recMigrating:false,CONF:{inv:null,tl:null,ib:null,meta:null,t:null},
   entryReadApplied:0,entryReadStarted:0,
   BOARD_ITEM:'__board',TL_ITEM:'__timeline',IB_ITEM:'__inbox',AK_KEY:'app:cost-requests',
   deep:copy,nowISO:()=>new Date().toISOString(),
   saveCache(){},updateCloudStatus(){},akRender(){},akLog(){},renderCols(){},renderPulse(){},renderFive(){},
   patch(){throw new Error('Unexpected blank-task cleanup in caller continuation');},
   navigator:{onLine:online},
   window:{addEventListener(){},removeEventListener(){}},
   document:{addEventListener(){},removeEventListener(){}},
   setTimeout:()=>1,clearTimeout(){},setInterval:()=>1,clearInterval(){},
   localStorage:{
    getItem:key=>storage.get(key)??null,
    setItem:(key,value)=>{
     if(fault.failCheckpoint&&key.startsWith('wf_task_confirmed:')){
      fault.failCheckpoint=false;fault.failedCheckpoint=true;throw new Error('Synthetic task checkpoint quota failure');
     }
     storage.set(key,String(value));
    },
    removeItem:key=>storage.delete(key),
   },
  };
  vm.createContext(c);
  vm.runInContext(files['wf-task-data.js'],c,{filename:'wf-task-data.js'});
  vm.runInContext(files['wf-task-engine.js'],c,{filename:'wf-task-engine.js'});
  c.TaskData=c.WFTaskData;c.TaskEngine=c.WFTaskEngine;
  for(const name of ['normalize','canonical','writeIssue','legacyId','inspect'])assert.equal(typeof c.TaskData?.[name],'function',name);
  for(const name of ['analyze','transition'])assert.equal(typeof c.TaskEngine?.[name],'function',name);
  for(const slice of slices)vm.runInContext(slice,c);
  vm.runInContext(rendered.original.replace('async function rmApply(', 'async function rmApplyLegacy('),c);
  for(const name of ['loadOutbox','flushOutbox','taskLocalWrite','taskLocalConfirmed','taskRestoreConfirmed'])
   assert.equal(typeof c[name],'function','Exact ordinary caller '+name);

  const initial=c.rmScope();
  c.akHub=c.window.Akatsuki(sb,'wf',{
   consumeContext:()=>c.rmCurrent(initial)?c.rmScope():null,consumeCurrent:c.rmCurrent,deferUnknown:true,
   outboundContext:()=>c.rmCurrent(initial)?c.rmScope():null,outboundCurrent:c.rmCurrent,
   outboundValidate:c.rmValidatePublication,outboundAccepted:c.rmAcceptPublication,
  });
  const snapshot=()=>copy({
   entries:c.entries,outbox:c.outbox,issue:c.OB_ERR,flushing:c.flushing,
   online:c.navigator.onLine,retired,
   scope:{owner:c.session?.user?.id??null,board:c.cloud.board,generation:c.boardScope},
  });
  const restore=()=>{
   // The actual cold-open path restores the outbox before its task checkpoint.
   c.loadOutbox();c.taskRestoreConfirmed();return snapshot();
  };
  const retireScope=()=>{if(!retired){retired=true;c.boardScope++;c.session=null;}};
  return Object.freeze({
   publish:()=>c.rmSync(),apply:(request,field)=>c.rmApply(request,field),
   legacy:(request,field)=>c.rmApplyLegacy(request,field),
   consume:()=>c.akHub.consume({'task.done':request=>c.rmApply(request,'done'),'task.skipped':request=>c.rmApply(request,'lat')}),
   entry:()=>copy(c.entries[item]),restore,
   flush:async()=>{await c.flushOutbox();return snapshot();},
   snapshot,setOnline:value=>{assert.equal(typeof value,'boolean');c.navigator.onLine=value;},retireScope,
   reload(next={}){
    const entries=has(next,'entries')?copy(next.entries):has(next,'entry')?
     next.entry==null?{}:{[item]:copy(next.entry)}:copy(c.entries);
    const connected=has(next,'online')?next.online:c.navigator.onLine;
    retireScope();
    const fresh=mount({...options,entries,online:connected});
    fresh.restore();return fresh;
   },
  });
 };
}
