// Run the same exact C6/R2C source slices as the companion's existing tests,
// but use a real locked SDK and real signed PostgREST instead of a fake table.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash,webcrypto} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {join,resolve} from 'node:path';
import vm from 'node:vm';
import {createClient} from '@supabase/supabase-js';
export const wfRevision='0968f656a465af74ed2e6ae68062aa65407f4417';
const pins={'weekly-focus-app.js':'b32671455bd52f004e65f08751b30a937e15c2f5',
 'akatsuki-client.js':'65d346581addc4b5f3a345fdb2365e88fdb51199',
 'wf-task-data.js':'e523f431594539983b93c7aea4a14946c3f96fab','wf-task-engine.js':'ca9088fb048d378ec49a53491b3b2c8741d270ea'};
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const copy=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x));
export async function loadWeeklyFocus(){
 const root=resolve(process.env.RM_A5C_WEEKLY_FOCUS_ROOT??'missing');
 assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),wfRevision);
 const files={};
 for(const [name,sha] of Object.entries(pins)){
  const source=await readFile(join(root,'js',name),'utf8');assert.equal(blob(source),sha,name);files[name]=source;
 }
 const source=files['weekly-focus-app.js'];
 const between=(a,b)=>{const start=source.indexOf(a),end=source.indexOf(b,start+a.length);assert.ok(start>=0&&end>start,a);return source.slice(start,end)};
 const slices=[source.match(/^  function akStorageKey\(.*$/m)[0],between('  var RM_SKIP =','  /* C6:'),
  between('  var RM_JOURNAL =','  function pendingCount('),between('  var OB_ERR =','  var HELD ='),files['akatsuki-client.js']];
 return function mount({origin,owner,token,board,item,entry,storage,trace,fault}){
  assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
  const sb=createClient(origin,'synthetic-loopback-only',{
   accessToken:async()=>token,auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
   global:{headers:{'x-akatsuki-app':'wf'},fetch:async(input,init)=>{
    const req=new Request(input,init),u=new URL(req.url);
    assert.equal(u.origin,origin);assert.ok(u.pathname.startsWith('/rest/v1/'));
    assert.equal(req.headers.get('authorization'),'Bearer '+token);
    const path=u.pathname.slice('/rest/v1'.length),method=req.method;
    assert.ok(path==='/weekly_focus_entries'||['/rpc/akatsuki_publish','/rpc/akatsuki_consume','/rpc/akatsuki_ack','/rpc/akatsuki_defer'].includes(path),path);
    const body=['GET','HEAD'].includes(method)?undefined:await req.text();
    const res=await fetch(origin+path+u.search,{method,headers:req.headers,body,redirect:'error',signal:AbortSignal.timeout(15000)});
    trace.push({actor:'wf',method,path,status:res.status});
    if(fault.losePatch&&method==='PATCH'&&path==='/weekly_focus_entries'){
     assert.ok(res.ok);
     // PostgREST returns an array for the SDK's maybeSingle request on
     // versions that normalize cardinality client-side. Require exactly one
     // committed row in either wire representation, never fake a success.
     const body=await res.json(),committed=Array.isArray(body)&&body.length===1?body[0]:body;
     assert.ok(committed&&!Array.isArray(committed)&&committed.payload?.wfRoadmapCommits,'Conditional write response must contain the durable commit marker');
     fault.losePatch=false;fault.lostPatch=true;
     return new Response(JSON.stringify({code:'FIXTURE_LOST_COMMIT',message:'Response lost after actual database commit'}),{status:502,headers:{'content-type':'application/json'}});
    }
    return res;
   }}
  });
  const c={crypto:webcrypto,TextEncoder,Date,console,
   session:{user:{id:owner},access_token:token},sb,cloud:{board},boardScope:0,entries:{[item]:copy(entry)},
   outbox:{},STALE:false,previewSync:null,flushing:false,boardPulled:true,invPulled:true,TASK_LOCKS:{},
   entryReadApplied:0,entryReadStarted:0,BOARD_ITEM:'__board',TL_ITEM:'__timeline',IB_ITEM:'__inbox',AK_KEY:'app:cost-requests',
   deep:copy,normSubs:items=>c.TaskData.normalize(items),signedIn:()=>!!c.session,akNotReady:()=>'',taskWriteIssue:(k,p)=>c.TaskData.writeIssue(c.entries[k])||c.TaskData.writeIssue(p),
   nowISO:()=>new Date().toISOString(),saveCache(){},akRender(){},akLog(){},renderCols(){},renderPulse(){},renderFive(){},
   patch(){throw Error('Unexpected blank-task cleanup in signed fixture')},
   navigator:{onLine:true},window:{addEventListener(){},removeEventListener(){}},document:{addEventListener(){},removeEventListener(){}},
   setTimeout:()=>1,clearTimeout(){},setInterval:()=>1,clearInterval(){},
   localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)}};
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

  const initial=c.rmScope();
  c.akHub=c.window.Akatsuki(sb,'wf',{consumeContext:c.rmScope,consumeCurrent:c.rmCurrent,deferUnknown:true,
   outboundContext:()=>c.rmCurrent(initial)?c.rmScope():null,outboundCurrent:c.rmCurrent,
   outboundValidate:c.rmValidatePublication,outboundAccepted:c.rmAcceptPublication});
  return {publish:()=>c.rmSync(),apply:(r,field)=>c.rmApply(r,field),
   consume:()=>c.akHub.consume({'task.done':r=>c.rmApply(r,'done'),'task.skipped':r=>c.rmApply(r,'lat')}),
   entry:()=>copy(c.entries[item])};
 };
}
