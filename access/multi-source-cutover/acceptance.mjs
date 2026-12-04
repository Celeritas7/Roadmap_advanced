// Run only after the unchanged one-event and continuous-source acceptance.
import assert from 'node:assert/strict';
import {renderCohortPrototype} from './prepare.mjs';
import {streamAcceptance} from '../stream-compatibility/acceptance.mjs';
import {pilotTableInventory} from '../acceptance/rm-a4d2e-server-witness.mjs';
const lit=v=>"'"+String(v).replaceAll("'","''")+"'";
const json=v=>lit(JSON.stringify(v))+'::jsonb';
const route='ga_roadmap_receive_task_event',ack='ga_roadmap_ack_task_event';
const permits='ga_private.rm_a5b_event_permits',reviews='ga_private.rm_a5b_stream_reviews',cohorts='ga_private.rm_a5c_fresh_cohorts';
export async function cohortAcceptance(args){
 const {t,sql,client,ok,denied,sourceEvent,legacy,fresh,unapproved:x,snapshot,catalog,predecessor,row}=args;
 await streamAcceptance(args);
 const oldTables=await pilotTableInventory(sql),before=await snapshot(oldTables),oldCatalog=JSON.parse(await catalog());
 await sql("set rm_a5c_cohort.fixture='synthetic-only';\n"+await renderCohortPrototype());
 assert.equal(await snapshot(oldTables),before,'Cohort installation modified existing rows');
 const tables=await pilotTableInventory(sql);assert.deepEqual(tables,[...oldTables,cohorts].sort());
 const afterCatalog=JSON.parse(await catalog());
 const changed=Object.keys(oldCatalog).filter(k=>JSON.stringify(oldCatalog[k])!==JSON.stringify(afterCatalog[k]));
 assert.equal(changed.length,4);
 for(const k of changed){const {prosrc:a,...am}=oldCatalog[k],{prosrc:b,...bm}=afterCatalog[k];assert.notEqual(a,b);assert.deepEqual(am,bm)}
 assert.equal(await sql('select ga_private.rm_hold_c3b3_catalog()::text;'),predecessor);
 const current=()=>snapshot(tables),reject=async(owner,name,seq,code)=>{
  const before=await current();await denied(owner,name,seq,code);assert.equal(await current(),before);
 };
 const next=async(owner,code=null)=>{
  const before=await current(),r=await client(owner).rpc('ga_roadmap_stream_next',{});
  assert.equal(r.error?.code??null,code,JSON.stringify(r));assert.equal(await current(),before);
  return r.data;
 };
 // Existing single-source owner remains usable; previously revoked owner
 // remains closed, even with the new multi-source schema.
 assert.equal((await next(legacy.owner)).event_text,null);
 await next(fresh.owner,'42501');await next(null,'42501');
 const owner=lit(x.owner),a=x.address,b={...a,sub_id:a.sub_id+'-second'};
 const seqA=x.seq,seqB=x.seq+1;
 await sourceEvent(x.owner,seqB,b,{title:'Same title',done:true});
 const retained=async()=>JSON.stringify({
  roots:await sql('select jsonb_agg(to_jsonb(t) order by id)::text from public.roadmap_tasks t where id in ('+x.roots.map(lit).join(',')+');'),
  candidates:[await row('public.roadmap_tasks',x.canonical),await row('public.roadmap_tasks',x.candidate),await row('public.roadmap_tasks',x.other)],
  links:[await row('public.akatsuki_links',x.linkId),await row('public.akatsuki_links',x.otherLink)],
  history:await sql('select jsonb_agg(to_jsonb(e) order by seq)::text from public.akatsuki_requests e where seq in ('+x.oldSeq+','+x.otherSeq+');')
 });
 // The SQL bridge shares one connection: never parallelize its calls.
 const preserve=await retained();
 const counts=()=>sql('select count(*) from public.roadmap_tasks where user_id='+owner+';');
 const originalCount=Number(await counts());
 const insertCohort=addresses=>'insert into '+cohorts+' values('+owner+','+json(addresses)+",'Synthetic sealed fresh-source review');";
 await assert.rejects(()=>sql(insertCohort([a,{...a,opaque:{alias:1}}])),e=>e.code==='22023');
 await assert.rejects(()=>sql(insertCohort([a,x.oldAddress])),e=>e.code==='40001');
 await sql(insertCohort([a,b]));
 const insertPermit=(address,seq)=>'insert into '+permits+
  '(owner_id,mode,event_seq,cutoff_seq,source_address,event_before,root_id,root_before,preserved_digest,review_ref,source_creation_ref) select '+
  [owner,"'fresh'",seq,seq-1,json(address),
   '(select to_jsonb(e) from public.akatsuki_requests e where seq='+seq+')',lit(x.roots[1]),
   '(select to_jsonb(t) from public.roadmap_tasks t where id='+lit(x.roots[1])+')',
   'ga_private.rm_a5b_preserved_digest('+owner+','+json(address)+',null)',
   "'Synthetic exact future event review'","'Synthetic separate creation evidence'"].join(',')+';';
 await sql(insertPermit(a,seqA));
 await reject(x.owner,route,seqA,'40001');await next(x.owner,'40001');
 await sql(insertPermit(b,seqB));
 const c={...a,sub_id:a.sub_id+'-unapproved'};
 await sourceEvent(x.owner,x.seq+2,c,{title:'Same title',done:false});
 await assert.rejects(()=>sql(insertPermit(c,x.seq+2)),e=>e.code==='40001');
 await assert.rejects(()=>sql('update '+cohorts+' set sources='+json([a,b,c])+' where owner_id='+owner+';'),e=>e.code==='42501');
 await reject(x.owner,route,x.seq+2,'40001');
 await reject(legacy.owner,route,seqB,'42501');
 const target=new Map(),linkId=new Map();
 const receiveAck=async(address,seq,expected=null)=>{
  const first=await ok(x.owner,route,seq);
  if(expected)assert.equal(first.task_id,expected);else assert.equal(first.replayed,false);
  assert.equal(first.tasks.find(t=>t.id===first.task_id).parent_id,x.roots[1]);
  const receiveState=await current(),retry=await ok(x.owner,route,seq);
  assert.equal(retry.replayed,true);assert.equal(retry.task_id,first.task_id);assert.equal(await current(),receiveState);
  const r=await ok(x.owner,ack,seq);assert.ok(['paired','orphaned'].includes(r.outcome));
  const ackState=await current();assert.equal((await ok(x.owner,ack,seq)).replayed,true);assert.equal(await current(),ackState);
  const link=JSON.parse(await sql('select to_jsonb(l)::text from public.akatsuki_links l where user_id='+owner+" and a_app='wf' and b_app='rm' and a_addr="+json(address)+';'));
  assert.equal(link.b_addr.id,first.task_id);
  if(expected)assert.equal(link.id,linkId.get(address));else{target.set(address,first.task_id);linkId.set(address,link.id)}
 };
 for(const [address,seq] of [[a,seqA],[b,seqB]]){
  const q=await next(x.owner);assert.equal(q.scope,'prospective-event');assert.equal(JSON.parse(q.event_text).seq,seq);
  await receiveAck(address,seq);
  await sql('insert into '+reviews+'(owner_id,anchor_seq,source_address,task_id,link_id,review_ref,enabled) values('+
   [owner,seq,json(address),lit(target.get(address)),lit(linkId.get(address)),"'Synthetic genuine anchor'",'true'].join(',')+');');
 }
 assert.notEqual(target.get(a),target.get(b));
 assert.equal(Number(await counts()),originalCount+2);assert.equal(await retained(),preserve);
 const a2=x.seq+3,b2=x.seq+4,a3=x.seq+5,b3=x.seq+6;
 for(const [address,seq,payload] of [[a,a2,{title:'Update A',done:false}],[b,b2,{del:true}],[a,a3,{title:'Update A again',done:true}],[b,b3,{title:'Update B again',done:false}]])
  await sourceEvent(x.owner,seq,address,payload);
 await reject(x.owner,route,b3,'40001');await reject(x.owner,ack,a2,'40001');
 for(const [address,seq] of [[a,a2],[b,b2],[a,a3],[b,b3]]){
  const q=await next(x.owner);assert.equal(q.scope,'established-source');assert.equal(JSON.parse(q.event_text).seq,seq);assert.equal(q.task_id,target.get(address));
  await receiveAck(address,seq,target.get(address));
 }
 assert.equal((await next(x.owner)).event_text,null);
 assert.equal(Number(await counts()),originalCount+2);assert.equal(await retained(),preserve);
 assert.equal(await sql('select count(*) from ga_private.roadmap_hub_acknowledged where auth_user_id='+owner+';'),'6');
 assert.equal(await sql('select count(*) from ga_private.roadmap_mirror_receipts where auth_user_id='+owner+' and seq not in ('+[seqA,seqB,a2,b2,a3,b3].join(',')+');'),'0');
 // Revocation is per source; pending work is retained and cannot silently
 // fall back to the earlier permit. Another reviewed source still advances.
 await sql('update '+reviews+' set enabled=false where owner_id='+owner+' and source_address='+json(a)+';');
 await reject(x.owner,route,seqA,'42501');
 await sourceEvent(x.owner,x.seq+7,a,{title:'Revoked pending'});
 await sourceEvent(x.owner,x.seq+8,b,{title:'Still allowed'});
 await reject(x.owner,route,x.seq+7,'42501');
 assert.equal(JSON.parse((await next(x.owner)).event_text).seq,x.seq+8);
 await receiveAck(b,x.seq+8,target.get(b));
 assert.equal(await sql('select status from public.akatsuki_requests where seq='+(x.seq+7)+';'),'pending');
 assert.equal(await retained(),preserve);assert.equal(Number(await counts()),originalCount+2);
 assert.equal(await sql('select ga_private.rm_hold_c3b3_catalog()::text;'),predecessor);
 t.diagnostic(JSON.stringify({sameOwnerSources:2,newTasks:2,continuationEvents:5,duplicateTasks:0,historicalReceiptsFabricated:0,revokedSourcePending:true,productionQualified:false}));
}
