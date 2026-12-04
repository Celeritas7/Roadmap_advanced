// Continuation of the already qualified exact prospective event fixture.
// The existing full C3C and one-event assertions run before these checks.
import assert from 'node:assert/strict';
import {renderStreamPrototype,pinnedSource} from './prepare.mjs';
import {pilotTableInventory} from '../acceptance/rm-a4d2e-server-witness.mjs';
import {createReviewedStreamClient} from './client.ts';
import {createCandidateAccountLifecycle,bindCandidateRpc} from '../client/account-lifecycle.ts';

const lit=v=>"'"+String(v).replaceAll("'","''")+"'";
const json=v=>lit(JSON.stringify(v))+'::jsonb';
const route='ga_roadmap_receive_task_event',ackRoute='ga_roadmap_ack_task_event',nextRoute='ga_roadmap_stream_next';
const reviewTable='ga_private.rm_a5b_stream_reviews';
function storageFixture(){
 const data=new Map();
 return {get length(){return data.size},key:i=>[...data.keys()][i]??null,getItem:k=>data.get(k)??null,
  setItem:(k,v)=>data.set(k,String(v)),removeItem:k=>data.delete(k),clear:()=>data.clear(),data};
}
export async function streamAcceptance({t,repo,sql,client,ok,denied,sourceEvent,legacy,fresh,unapproved,priorTables,snapshot,catalog,predecessor,row}){
 await Promise.all(['staging/mirror-contract.ts','client/account-lifecycle.ts'].map(pinnedSource));
 const original=await snapshot(priorTables),beforeCatalog=JSON.parse(await catalog());
 await sql("set rm_a5b_stream.fixture='synthetic-only';\n"+await renderStreamPrototype(repo));
 assert.equal(await snapshot(priorTables),original,'Continuation install altered predecessor records');
 assert.equal(await sql('select count(*) from '+reviewTable+';'),'0');
 assert.equal(await sql('select ga_private.rm_hold_c3b3_catalog()::text;'),predecessor);
 const afterCatalog=JSON.parse(await catalog());
 const changed=Object.keys(beforeCatalog).filter(k=>JSON.stringify(beforeCatalog[k])!==JSON.stringify(afterCatalog[k]));
 assert.deepEqual(changed,[await sql("select 'ga_private.rm_a5b_reviewed_event(uuid,bigint,jsonb,jsonb)'::regprocedure::oid;")]);
 const {prosrc:a,...beforeMeta}=beforeCatalog[changed[0]],{prosrc:b,...afterMeta}=afterCatalog[changed[0]];
 assert.notEqual(a,b);assert.deepEqual(afterMeta,beforeMeta);
 assert.equal(Object.keys(afterCatalog).length,Object.keys(beforeCatalog).length+3);
 const allTables=await pilotTableInventory(sql);
 assert.deepEqual(allTables,[...priorTables,reviewTable].sort());
 const current=()=>snapshot(allTables);
 const reject=async(owner,name,seq,code)=>{
  const before=await current();await denied(owner,name,seq,code);assert.equal(await current(),before);
 };
 const next=async owner=>{
  const result=await client(owner).rpc(nextRoute,{});
  assert.equal(result.error,null,JSON.stringify(result.error));assert.equal(result.data.owner_id,owner);
  assert.equal(result.data.protocol,'rm-a5b-stream-v1');assert.equal(result.data.productionQualified,false);
  return result.data;
 };
 const denyNext=async(owner,code)=>{
  const before=await current(),r=await client(owner).rpc(nextRoute,{});
  assert.equal(r.error?.code,code,JSON.stringify(r));assert.equal(r.data,null);assert.equal(await current(),before);
 };
 await denyNext(null,'42501');await denyNext(unapproved.owner,'42501');
 for(const x of [legacy,fresh]){
  const initial=await next(x.owner);assert.equal(initial.scope,'prospective-event');assert.equal(initial.event_text,null);
  await sourceEvent(x.owner,x.seq+1,x.address,{title:'Reviewed update',done:false});
  await reject(x.owner,route,x.seq+1,'40001'); // one-event review is not stream permission
  assert.equal((await next(x.owner)).event_text,null);
  const unchanged=await snapshot(priorTables);
  await sql('insert into '+reviewTable+'(owner_id,anchor_seq,source_address,task_id,link_id,review_ref,enabled) '+
   'select '+[lit(x.owner),x.seq,json(x.address),'p.task_id','l.id',"'Synthetic continuation of genuine ACK'",'true'].join(',')+
   ' from ga_private.roadmap_mirror_pairs p join public.akatsuki_links l on l.user_id=p.auth_user_id and l.a_addr=p.address'+
   " and l.a_app='wf' and l.b_app='rm' where p.auth_user_id="+lit(x.owner)+' and p.address='+json(x.address)+';');
  assert.equal(await snapshot(priorTables),unchanged);
 }
 assert.equal(await sql('select count(*) from '+reviewTable+';'),'2');
 t.diagnostic('Continuation remains separate from the immutable one-event review; original rows and 24 C3C gates unchanged.');

 for(const x of [legacy,fresh]){
  const pair=JSON.parse(await sql('select to_jsonb(p)::text from ga_private.roadmap_mirror_pairs p where auth_user_id='+lit(x.owner)+';'));
  const taskId=pair.task_id;
  const linkId=await sql('select id from public.akatsuki_links where user_id='+lit(x.owner)+" and a_app='wf' and b_app='rm' and a_addr="+json(x.address)+';');
  const counts=()=>sql('select count(*) from public.roadmap_tasks where user_id='+lit(x.owner)+';');
  const retained=async()=>JSON.stringify({
   scope:await sql('select ga_private.rm_a5b_preserved_digest('+lit(x.owner)+','+json(x.address)+','+(x.mode==='legacy'?lit(x.canonical):'null')+');'),
   candidate:await row('public.roadmap_tasks',x.candidate),other:await row('public.roadmap_tasks',x.other),
   otherLink:await row('public.akatsuki_links',x.otherLink),
   oldEvent:await sql('select to_jsonb(e)::text from public.akatsuki_requests e where seq='+x.oldSeq+';'),
   otherEvent:await sql('select to_jsonb(e)::text from public.akatsuki_requests e where seq='+x.otherSeq+';')
  });
  const originalCount=await counts(),preserved=await retained();
  await sourceEvent(x.owner,x.seq+2,x.address,{del:true});
  await sourceEvent(x.owner,x.seq+3,x.address,{title:'Reviewed reactivation',done:true});
  await reject(x.owner,route,x.seq+2,'40001');
  await reject(x.owner,ackRoute,x.seq+1,'40001');
  const beforeRead=await current(),q=await next(x.owner);
  assert.equal(q.scope,'established-source');assert.equal(q.task_id,taskId);
  assert.equal(JSON.parse(q.event_text).seq,x.seq+1);assert.equal(await current(),beforeRead);

  const account=createCandidateAccountLifecycle(),storage=storageFixture();
  account.observeSession({user:{id:x.owner},access_token:'synthetic-stream-fixture'});
  const readReady=()=>{const lease=account.beginRead();account.markReady(lease)};
  let currentRows=[],loseAck=false,locked=false;
  const loadRows=async()=>{
   currentRows=JSON.parse(await sql("select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]')::text from public.roadmap_tasks t where user_id="+lit(x.owner)+';'));
   readReady();
  };
  const transport={rpc(name,args){
   assert.ok([nextRoute,route,ackRoute].includes(name));let bearer,signal;
   const builder={setHeader(k,v){assert.equal(k,'Authorization');bearer=v;return builder},abortSignal(s){signal=s;return builder},
    then(resolve,reject){return Promise.resolve().then(async()=>{
     assert.equal(bearer,'Bearer synthetic-stream-fixture');assert.ok(signal&&!signal.aborted);
     if(name===route||name===ackRoute)assert.equal(storage.length,1,'Original exact attempt not durable before write');
     const reply=await client(x.owner).rpc(name,args);
     if(name===ackRoute&&loseAck){assert.equal(reply.error,null);loseAck=false;throw Error('synthetic ACK response lost')}
     return reply;
    }).then(resolve,reject)}};
   return builder;
  }};
  const rpc=bindCandidateRpc(transport,account);
  const make=()=>createReviewedStreamClient({account,rpc,storage,currentRows:()=>currentRows,
   exclusive:async(owner,work)=>{assert.equal(owner,x.owner);assert.equal(locked,false);locked=true;try{return await work()}finally{locked=false}}});
  const one=make();await loadRows();
  let result=await one.step();
  assert.deepEqual(result,{status:'refresh',seq:x.seq+1,taskId});
  assert.equal(storage.length,1);assert.equal(account.snapshot().canWrite,false);
  const saved=[...storage.data.values()][0];
  await reject(x.owner,route,x.seq+2,'40001');
  assert.equal(await sql('select count(*) from ga_private.roadmap_hub_acknowledged where auth_user_id='+lit(x.owner)+';'),'1');
  // Recreate the controller, as on reload. Confirm only after full readback.
  await loadRows();const reopened=make();loseAck=true;
  await assert.rejects(()=>reopened.step(),/synthetic ACK response lost/);
  assert.equal([...storage.data.values()][0],saved);assert.equal(storage.length,1);
  await loadRows();result=await make().step();
  assert.deepEqual(result,{status:'confirmed',seq:x.seq+1,taskId});assert.equal(storage.length,0);

  // Deletion flags never delete a local row. Later live updates retain its ID.
  for(const [offset,orphan] of [[2,true],[3,false]]){
   await loadRows();const c=make();
   result=await c.step();assert.deepEqual(result,{status:'refresh',seq:x.seq+offset,taskId});
   assert.equal(storage.length,1);
   await loadRows();const task=currentRows.find(r=>r.id===taskId);
   assert.ok(task);assert.equal(task.tags.includes('orphaned'),orphan);
   assert.deepEqual(await make().step(),{status:'confirmed',seq:x.seq+offset,taskId});
   assert.equal(storage.length,0);
   assert.equal(await sql('select (orphaned_at is not null) from public.akatsuki_links where id='+lit(linkId)+';'),orphan?'t':'f');
  }
  await loadRows();assert.deepEqual(await make().step(),{status:'idle'});
  const settled=await current();
  for(const seq of [x.seq,x.seq+1,x.seq+2,x.seq+3]){
   const r=await ok(x.owner,route,seq);assert.equal(r.replayed,true);assert.equal(r.task_id,taskId);
   assert.equal(r.last_seq,x.seq+3);assert.equal(r.tasks.find(t=>t.id===taskId).title,'Reviewed reactivation');
   assert.equal((await ok(x.owner,ackRoute,seq)).replayed,true);
   assert.equal(await current(),settled);
  }
  assert.equal(await counts(),originalCount);assert.equal(await retained(),preserved);
  assert.equal(await sql('select count(*) from ga_private.roadmap_mirror_receipts where auth_user_id='+lit(x.owner)+';'),'4');
  assert.equal(await sql('select count(*) from ga_private.roadmap_hub_acknowledged where auth_user_id='+lit(x.owner)+';'),'4');
  await reject(x.owner,route,x.oldSeq,'40001');await reject(x.owner,route,x.otherSeq,'40001');
  // Corrupt one real receipt within a rolled-back synthetic transaction. The
  // old event replay may not rely on the link alone to bypass the full chain.
  const evidence=await current();
  await sql('begin;update ga_private.roadmap_mirror_receipts set payload='+json({title:'Tampered receipt'})+
   ' where auth_user_id='+lit(x.owner)+' and seq='+(x.seq+1)+';set local request.jwt.claim.sub='+lit(x.owner)+
   ';set local request.jwt.claims='+lit(JSON.stringify({sub:x.owner,role:'authenticated',is_anonymous:false}))+
   ";set local role authenticated;do $probe$ begin perform public."+route+'('+x.seq+
   ");raise exception 'unexpected acceptance';exception when sqlstate '40001' then null;end $probe$;rollback;");
  assert.equal(await current(),evidence);
  t.diagnostic(x.mode+' stream: three later exact events, same task/link, old ACK retry, lost ACK recovery, orphan/reactivation, zero new task rows');
 }
 await reject(unapproved.owner,route,unapproved.seq,'40001');
 await reject(fresh.owner,route,legacy.seq+1,'42501');
 // A revocation must not fall back to the previous one-event authorization.
 await sql('update '+reviewTable+' set enabled=false where owner_id='+lit(fresh.owner)+';');
 await reject(fresh.owner,route,fresh.seq,'42501');await denyNext(fresh.owner,'42501');
 const revoked=await current();
 await assert.rejects(()=>sql('update '+reviewTable+' set enabled=true where owner_id='+lit(fresh.owner)+';'),/RM_STREAM_REVIEW_IMMUTABLE/);
 await assert.rejects(()=>sql('delete from '+reviewTable+';'),/RM_STREAM_REVIEW_IMMUTABLE/);
 assert.equal(await current(),revoked);
 assert.equal(await sql('select ga_private.rm_hold_c3b3_catalog()::text;'),predecessor);
 t.diagnostic(JSON.stringify({reviewedSources:2,laterEvents:6,additionalTasks:0,oldReceiptsFabricated:0,
  clientReadback:true,deliberateRetry:true,scope:'disposable SQL bridge only',productionQualified:false,admissionAuthorized:false}));
}
