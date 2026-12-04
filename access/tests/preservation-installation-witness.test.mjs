// Disposable PostgreSQL 17 only. The companion is an exact clean checkout.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,realpath} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {validatePreservationScope,preservationScopeDigest,renderPreservationWitness,parsePreservationWitness,
 comparePreservationWitnesses} from '../readiness/preservation-witness.mjs';
import {pilotTableInventory,pilotRowsExpression,pilotClockExpression} from '../acceptance/rm-a4d2e-server-witness.mjs';

const pin='1f3c52ce6ee6c1fb175bc1ca316402794cfc2b00';
const root=process.env.RM_A5_PRESERVATION_COMMONPLACE_ROOT;
if(process.env.RM_A5_PRESERVATION_SERVER_REQUIRED==='1')assert.ok(root,'A5 preservation requires the pinned companion checkout');
const id=n=>'a5000000-0000-4000-8000-'+String(n).padStart(12,'0');
const ids=(n,off)=>Array.from({length:n},(_,i)=>id(off+i));
const owner='10000000-0000-4000-8000-000000000005';
const scope={mode:'legacy',owner_id:owner,link_ids:ids(241,4001),candidate_ids:ids(69,2001),folder_ids:ids(4,10)};
const seq=n=>String(8_500_000_000n+BigInt(n));
const marker='RM_A5_PRESERVATION:';
const flags={productionQualified:false,installationAuthorized:false,pairAdmissionAuthorized:false,receiptCreationAuthorized:false,cleanupAuthorized:false,activationAuthorized:false};
const fakeReport=()=>({protocol:'rm-a5-preservation-witness-v1',status:'HOLD_PRESERVATION_WITNESS_ONLY',
 scopeDigest:preservationScopeDigest(scope),counts:{tasks:612,links:241,candidates:69,folders:4,events:293},
 fingerprints:Object.fromEntries(['tasks','links','candidates','folders','events'].map(k=>[k,'a'.repeat(64)])),...flags});
const raw=x=>marker+JSON.stringify(x);
const lit=value=>"'"+String(value).replaceAll("'","''")+"'";
const json=value=>lit(JSON.stringify(value))+'::jsonb';

test('A5 exact scope validation and witness comparison never grant authority',()=>{
 assert.equal(validatePreservationScope(scope).link_ids.length,241);
 for(const patch of [{mode:'checked'},{owner_id:"bad'--"},{link_ids:scope.link_ids.slice(1)},
  {candidate_ids:[scope.candidate_ids[0],...scope.candidate_ids.slice(0,-1)]},
  {folder_ids:[scope.candidate_ids[0],...scope.folder_ids.slice(1)]},{extra:true}])
  assert.throws(()=>renderPreservationWitness({...scope,...patch}),/REFUSED/);
 const a=fakeReport(),b=structuredClone(a),match=comparePreservationWitnesses(raw(a),raw(b),scope);
 assert.equal(match.unchanged,true);for(const k of Object.keys(flags))assert.equal(match[k],false);
 b.fingerprints.candidates='b'.repeat(64);
 assert.deepEqual(comparePreservationWitnesses(raw(a),raw(b),scope).changedGroups,['candidates']);
 assert.equal(comparePreservationWitnesses(raw(a),raw(b),scope).unchanged,false);
 for(const change of [{...a,productionQualified:true},{...a,scopeDigest:'b'.repeat(64)},
  {...a,counts:{...a.counts,links:240}},{...a,fingerprints:{...a.fingerprints,folders:null}}])
  assert.throws(()=>parsePreservationWitness(raw(change),scope));
 const valid=raw(a);
 for(const invalid of [valid+'\n'+valid,valid+'\nERROR: unexpected',valid.slice(0,-1),valid.replace('"links":241','"links":241,"links":241')])
  assert.throws(()=>parsePreservationWitness(invalid,scope));
 assert.deepEqual(parsePreservationWitness('BEGIN\n'+('SET\n'.repeat(6))+valid+'\nROLLBACK\n',scope),a);
 const stop=raw({protocol:a.protocol,status:'HOLD_SCOPE_OR_COVERAGE',scopeDigest:a.scopeDigest,...flags});
 assert.equal(comparePreservationWitnesses(valid,stop,scope).unchanged,false);
});

async function seed(sql){
 assert.equal(await sql('select count(*) from public.roadmap_tasks where user_id='+lit(owner)+';'),'0');
 const rows=[];
 for(let i=0;i<4;i++)rows.push([scope.folder_ids[i],null,'Synthetic root '+i,'group',i,[]]);
 for(let i=0;i<241;i++)rows.push([id(1001+i),scope.folder_ids[i%4],'Synthetic linked '+i,'task',i,['wf']]);
 for(let i=0;i<69;i++)rows.push([scope.candidate_ids[i],scope.folder_ids[i%4],'Synthetic unresolved '+i,'task',i+300,['wf']]);
 for(let i=0;i<298;i++)rows.push([id(3001+i),scope.folder_ids[i%4],'Synthetic personal '+i,'task',i+400,['personal']]);
 const tasks=rows.map(([key,parent,title,kind,position,tags])=>'('+[lit(key),lit(owner),parent?lit(parent):'null',lit(title),lit(kind),position,
  'array['+tags.map(lit).join(',')+']::text[]',"'2026-01-02T00:00:00Z'","'2026-01-02T00:00:00Z'"].join(',')+')');
 const insertTasks='insert into public.roadmap_tasks(id,user_id,parent_id,title,kind,position,tags,created_at,updated_at) values ';
 await sql(insertTasks+tasks.slice(0,4).join(',')+';');await sql(insertTasks+tasks.slice(4).join(',')+';');
 const address=i=>({board_id:'a5-synthetic',item_key:'fixture:a5:'+i,sub_id:String(i),opaque:{keep:true}});
 const events=[],links=[];
 const upsert=(s,i,clock,payload,key)=>events.push('('+[s,lit(owner),"'wf'","'rm'","'task.upsert'",json(address(i)),lit(clock),
  json(payload),lit(key),"'delivered'","'2026-01-01T23:59:59Z'","'2026-01-02T00:00:01Z'"].join(',')+')');
 for(let i=0;i<241;i++){
  upsert(seq(i+1),i,'clock-'+i,{title:'Synthetic linked '+i,done:false,...(i<54?{del:true}:{})},'a5-original-'+i);
  links.push('('+[lit(scope.link_ids[i]),lit(owner),"'wf'",json(address(i)),lit('clock-'+i),"'rm'",json({id:id(1001+i)}),
   "'task.upsert'",seq(i+1),"'wf'","'2026-01-02T00:00:01Z'"].join(',')+')');
 }
 let later=0;
 for(let i=54;i<98;i++)for(let j=0;j<(i===54?8:1);j++)upsert(seq(500+(later++)),i,'later-'+j,{title:'Synthetic deleted '+i,del:true},'a5-later-'+later);
 assert.equal(later,51);
 await sql('insert into public.akatsuki_requests(seq,user_id,from_app,to_app,kind,src_addr,src_clock,payload,idempotency_key,status,created_at,delivered_at) values '+events.join(',')+';');
 await sql('insert into public.akatsuki_links(id,user_id,a_app,a_addr,a_clock,b_app,b_addr,kind,seq,source,last_synced_at) values '+links.join(',')+';');
 await sql('insert into public.akatsuki_requests(seq,user_id,from_app,to_app,kind,src_addr,payload,idempotency_key,status,reply,reply_seq,created_at,delivered_at) values ('+
  [seq(-2),lit(owner),"'rm'","'wf'","'task.done'",json(address(98)),json(address(98)),"'a5-old-completion'","'delivered'",
  json({status:'applied'}),seq(-1),"'2026-01-01T23:59:59Z'","'2026-01-02T00:00:01Z'"].join(',')+');');
}

test('A5 full original C3C then exact A5B1 disposable installation preserves 241/69/four with deletion and completion history',{skip:!root,timeout:600000},async t=>{
 const checkout=await realpath(resolve(root)),exec=promisify(execFile);
 assert.equal((await exec('git',['rev-parse','HEAD'],{cwd:checkout})).stdout.trim(),pin);
 const pristine=()=>exec('git',['diff','--exit-code',pin,'--','platform'],{cwd:checkout});
 await pristine();
 const platform=join(checkout,'platform'),load=path=>import(pathToFileURL(join(platform,path)).href);
 const {createAcceptanceDatabase,users}=await load('tests/acceptance-fixture.mjs');
 const {verifyNativeCompletionSources}=await load('acceptance/rm-a5b1-native-sources.mjs');
 const {rmA4d2c3cAcceptance}=await load('acceptance/rm-a4d2c3c-integrated-local.mjs');
 const {captureNativeCompletionBaseline,nativeCompletionCatalogAcceptance}=await load('acceptance/rm-a5b1-native-catalog.mjs');
 const {renderD3Report,parseD3Output}=await load('acceptance/render-rm-a4d3-reconciliation.mjs');
 const sources=await verifyNativeCompletionSources(),db=await createAcceptanceDatabase();
 let groups=0;
 const reset=()=>db.exec('rollback;reset role;reset all;set search_path=public;');
 const format=value=>value===null?'':typeof value==='boolean'?(value?'t':'f'):typeof value==='object'?JSON.stringify(value):String(value);
 const sql=async query=>{
  await reset();
  try{return (await db.exec(query)).flatMap(r=>r.rows).map(row=>Object.values(row).map(format).join('|')).join('\n')}
  catch(e){await reset();throw Object.assign(new Error(e.message),{code:e.code})}
 };
 const client=(who=null)=>({async rpc(name,args={}){
  assert.match(name,/^[a-z][a-z0-9_]+$/);await reset();
  await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
   [who||'',JSON.stringify({sub:who,role:who?'authenticated':'anon',is_anonymous:false})]);
  await db.exec('set role '+(who?'authenticated':'anon'));
  const entries=Object.entries(args),params=entries.map(([,v])=>v&&typeof v==='object'?JSON.stringify(v):v);
  const query='select public.'+name+'('+entries.map(([key],i)=>{assert.match(key,/^[a-z_]+$/);return key+'=> $'+(i+1)}).join(',')+') data';
  try{return {data:(await db.query(query,params)).rows[0]?.data,error:null}}
  catch(e){return {data:null,error:{code:e.code,message:e.message}}}
 }});
 const check=async(name,run)=>{try{await run();groups++;t.diagnostic(name)}catch(e){e.message=name+': '+e.message;throw e}};
 try{
  await db.query('insert into auth.users(id,email_confirmed_at,email) values($1,now(),$2)',[owner,'a5-preservation@example.invalid']);
  const result=await rmA4d2c3cAcceptance({mode:'sql-only',sql,client,check,pause:async()=>{},
   actors:[{id:users.a,client:client(users.a)},{id:users.b,client:client(users.b)}],
   revocationActor:{id:users.fresh,client:client(users.fresh)},
   data:(value,label)=>{assert.equal(value.error,null,label+' '+JSON.stringify(value.error));return value.data}});
  assert.equal(result.phase,'RM-A4D2C3C');assert.equal(result.productionQualified,false);
  await seed(sql);
  const tables=await pilotTableInventory(sql);
  const snapshot=()=>sql("select encode(sha256(convert_to(jsonb_build_object('rows',"+pilotRowsExpression(tables)+
    ",'clock',"+pilotClockExpression+",'auth',(select jsonb_agg(to_jsonb(u) order by id) from auth.users u))::text,'UTF8')),'hex');");
  const before=await sql(renderPreservationWitness(scope)),report=parsePreservationWitness(before,scope);
  assert.deepEqual(report.counts,{tasks:612,links:241,candidates:69,folders:4,events:293});
  // The original companion report proves the exact same synthetic classification.
  const d3=()=>sql(renderD3Report({...scope,mode:'checked'}));
  const reviewBefore=parseD3Output(await d3());
  assert.equal(reviewBefore.status,'HOLD_REVIEW_ONLY');
  assert.equal(reviewBefore.links.filter(x=>!x.exact_event).length,54);
  assert.equal(reviewBefore.links.filter(x=>x.newer_events>0).length,44);
  assert.equal(reviewBefore.links.reduce((n,x)=>n+x.newer_events,0),51);
  assert.equal(reviewBefore.links.filter(x=>x.completion_events>0).length,1);
  assert.ok(reviewBefore.links.every(x=>x.pair_count===0&&x.effect_seq===null));
  const allBefore=await snapshot();
  const baseline=await captureNativeCompletionBaseline({sql,predecessor:result});
  const fixture="set rm_a4d2c.fixture='synthetic-only';set rm_a5b1.fixture='synthetic-only';\n";
  for(const name of ['rm-a5b1-native-completion-prototype.sql','rm-a5b1-native-protection-prototype.sql']){
   await sql(fixture+await readFile(join(platform,'acceptance',name),'utf8'));
   assert.equal(await snapshot(),allBefore,'An additive prototype changed predecessor rows, Auth or clock');
   assert.equal(comparePreservationWitnesses(before,await sql(renderPreservationWitness(scope)),scope).unchanged,true);
  }
  const receipt='ga_private.roadmap_native_completion_receipts';
  assert.deepEqual(await pilotTableInventory(sql),[...tables,receipt].sort());
  assert.equal(await sql('select count(*) from '+receipt+';'),'0');
  const evidence=async()=>JSON.stringify({original:await snapshot(),receipt:await sql('select count(*) from '+receipt+';')});
  const catalog=await nativeCompletionCatalogAcceptance({sql,check,evidence,baseline});
  await catalog.assertCurrent();assert.equal(catalog.productionQualified,false);
  assert.deepEqual(parseD3Output(await d3()),reviewBefore,'Installed native protection changed D3 legacy facts');
  for(const change of [{link_ids:[id(9999),...scope.link_ids.slice(1)]},{candidate_ids:[id(9998),...scope.candidate_ids.slice(1)]},
   {folder_ids:[id(9997),...scope.folder_ids.slice(1)]}]){
   const changed={...scope,...change};
   assert.equal(parsePreservationWitness(await sql(renderPreservationWitness(changed)),changed).status,'HOLD_SCOPE_OR_COVERAGE');
  }
  assert.equal(await snapshot(),allBefore);
  assert.equal(await sql('select count(*) from '+receipt+';'),'0');
  assert.equal(comparePreservationWitnesses(before,await sql(renderPreservationWitness(scope)),scope).unchanged,true);
  await pristine();assert.deepEqual(await verifyNativeCompletionSources(),sources);
  t.diagnostic(JSON.stringify({groups,syntheticScope:report.counts,preservationObservationMatches:true,
   originalRowsAndClockUnchanged:true,newNativeReceipts:0,productionQualified:false,installationAuthorized:false}));
 }finally{await db.close()}
});
