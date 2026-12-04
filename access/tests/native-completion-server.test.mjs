// Actual client adapter against the exact qualified disposable PostgreSQL 17
// server. Not signed PostgREST or physical-device acceptance.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createCandidateAccountLifecycle} from '../client/account-lifecycle.ts';
import {createNativeCompletion,companionRevision,readRoute,writeRoute} from '../native-completion/controller.mjs';

const required=process.env.RM_A5B_CLIENT_SERVER_REQUIRED==='1';
const root=process.env.RM_A5B_CLIENT_COMMONPLACE_ROOT;
if(required)assert.ok(root,'Exact qualified A5B1 checkout is required');
const quote=v=>"'"+String(v).replaceAll("'","''")+"'";
test('client completion and lost-response retry use the pinned actual PostgreSQL contract', {timeout:300000,skip:!required},async t=>{
 const repository=resolve(root),platform=join(repository,'platform');
 assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:repository,encoding:'utf8'}).trim(),companionRevision);
 const load=p=>import(pathToFileURL(join(platform,p)).href);
 const {createAcceptanceDatabase,users}=await load('tests/acceptance-fixture.mjs');
 const {rmA5b1NativeCompletionAcceptance}=await load('acceptance/rm-a5b1-native-server.mjs');
 const {verifyNativeCompletionSources}=await load('acceptance/rm-a5b1-native-sources.mjs');
 const before=await verifyNativeCompletionSources(),db=await createAcceptanceDatabase();
 const format=v=>v===null?'':typeof v==='boolean'?(v?'t':'f'):typeof v==='object'?JSON.stringify(v):String(v);
 const reset=()=>db.exec('rollback;reset role;reset all;set search_path=public;');
 const sql=async query=>{await reset();try{return (await db.exec(query)).flatMap(r=>r.rows).map(r=>Object.values(r).map(format).join('|')).join('\n')}catch(e){await reset();throw Object.assign(Error(e.message),{code:e.code})}};
 const client=owner=>({async rpc(name,args={}){
  assert.match(name,/^[a-z][a-z0-9_]+$/);await reset();
  await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",[owner||'',JSON.stringify({sub:owner,role:owner?'authenticated':'anon',is_anonymous:false})]);
  await db.exec('set role '+(owner?'authenticated':'anon'));
  const entries=Object.entries(args);
  const query='select public.'+name+'('+entries.map(([key],i)=>{assert.match(key,/^[a-z_]+$/);return key+'=> $'+(i+1)}).join(',')+') data';
  try{return {data:(await db.query(query,entries.map(([,v])=>v&&typeof v==='object'?JSON.stringify(v):v))).rows[0]?.data,error:null}}catch(e){return {data:null,error:{code:e.code,message:e.message}}}
 }});
 try{
  const check=async(name,run)=>{await run();t.diagnostic(name)};
  const server=await rmA5b1NativeCompletionAcceptance({mode:'sql-only',sql,client,check,pause:async()=>{},
   actors:[{id:users.a,client:client(users.a)},{id:users.b,client:client(users.b)}],
   revocationActor:{id:users.fresh,client:client(users.fresh)},data:(v,label)=>{assert.equal(v.error,null,label+' '+JSON.stringify(v.error));return v.data}});
  assert.equal(server.completion.status,'passed');assert.equal(server.productionQualified,false);
  const id=randomUUID(),suggestion='a5b-client-'+randomUUID();
  await sql('insert into public.roadmap_tasks(id,user_id,parent_id,title,tags,done,kind,streak,updated_at) values('+[quote(id),quote(users.a),'null',"'Synthetic A5B client task'","array[]::text[]",'false',"'task'",'0',"clock_timestamp()-interval '2 days'"].join(',')+');');
  await sql('insert into public.roadmap_suggestions(id,user_id,rm_task_id,task,title,ctx,tone_step,say,made_at,until,answer,missed) values('+[quote(suggestion),quote(users.a),quote(id),quote(JSON.stringify({board_id:'rm',item_key:'rm:root',sub_id:id}))+"::jsonb","'Synthetic A5B client suggestion'","'{\"opaque\":9007199254740993}'::jsonb",'2',"'Review exact suggestion'","clock_timestamp()-interval '1 minute'","clock_timestamp()+interval '7 days'",'null','null'].join(',')+');');
  const storageMap=new Map(),storage={getItem:k=>storageMap.get(k)??null,setItem:(k,v)=>storageMap.set(k,v),removeItem:k=>storageMap.delete(k)};
  const account=createCandidateAccountLifecycle();
  account.observeSession({user:{id:users.a},access_token:'fixture-only'});
  const ready=()=>{const lease=account.beginRead();account.markReady(lease)};ready();
  const sent=[],applied=[];let lose=true,busy=false;
  const transport={rpc(name,args){
   assert.ok([readRoute,writeRoute].includes(name));let bearer,signal;
   const builder={setHeader(k,v){assert.equal(k,'Authorization');bearer=v;return builder},abortSignal(s){signal=s;return builder},
    then(resolve,reject){return Promise.resolve().then(async()=>{
     assert.equal(bearer,'Bearer fixture-only');assert.ok(signal&&!signal.aborted);
     if(name===writeRoute){assert.equal(storageMap.size,1);sent.push(structuredClone(args))}
     const response=await client(users.a).rpc(name,args);
     if(name===writeRoute&&lose){assert.equal(response.error,null);lose=false;throw Error('synthetic lost response')}
     return response;
    }).then(resolve,reject)}};
   return builder;
  }};
  const make=()=>createNativeCompletion({account,client:transport,storage,requestId:randomUUID,
   exclusive:async(owner,work)=>{assert.equal(owner,users.a);assert.equal(busy,false);busy=true;try{return await work()}finally{busy=false}},
   assertTarget:({owner,taskId})=>{assert.equal(owner,users.a);assert.equal(taskId,id)},acceptCurrent:r=>{applied.push(r);return true}});
  const c=make(),review=await c.review(id,{mode:'exact',id:suggestion});
  assert.match(review.suggestion.before_image,/9007199254740993/);
  const p=await c.prepare(review,true),raw=[...storageMap.values()][0];
  await assert.rejects(()=>c.send(p.requestId),/synthetic lost response/);
  assert.equal([...storageMap.values()][0],raw);assert.equal(applied.length,0);
  const receipt=()=>sql('select to_jsonb(r)::text from ga_private.roadmap_native_completion_receipts r where request_id='+quote(p.requestId)+';');
  const original=await receipt();assert.ok(original.includes('9007199254740993'));
  // An independent later checked task-only action changes the current row,
  // without reopening the suggestion or changing the first receipt.
  const state=await client(users.a).rpc(readRoute,{p_task_id:id,p_suggestion_id:null});
  assert.equal(state.error,null);assert.equal(state.data.task.done,true);
  const later=await client(users.a).rpc(writeRoute,{p_task_id:id,p_expected_updated_at:state.data.task.updated_at,p_done:false,p_suggestion:{mode:'none'},p_request_id:randomUUID()});
  assert.equal(later.error,null);
  ready();const reopened=make();assert.equal(reopened.pending().requestId,p.requestId);
  const result=await reopened.send(p.requestId);
  assert.equal(result.replayed,true);assert.equal(result.task.done,false);assert.ok(result.suggestion.doneAt);
  assert.deepEqual(sent[0],sent[1]);assert.equal(await receipt(),original);assert.equal(storageMap.size,0);assert.equal(applied.length,1);
  assert.equal(await sql('select count(*) from ga_private.roadmap_native_completion_receipts where task_id='+quote(id)+';'),'2');
  const foreign=await client(users.b).rpc(readRoute,{p_task_id:id,p_suggestion_id:suggestion});assert.equal(foreign.error?.code,'42501');
  assert.deepEqual(await verifyNativeCompletionSources(),before);
  t.diagnostic('A5B client SQL bridge: exact suggestion, original request retained, newer current-state replay, immutable receipt, foreign denial. Production NO-GO.');
 }finally{await db.close()}
});
