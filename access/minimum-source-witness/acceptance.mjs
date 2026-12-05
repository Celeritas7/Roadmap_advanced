// Only the owned disposable stack. Operator witnesses are never fabricated
// from browser state, titles, or missing link alone. Do not expose this path.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {loadWeeklyPublisher,revision} from './weekly-projection.mjs';
export async function sourceWitnessAcceptance(context){
 const {sql,t,owner,other,id,lit,json,origin,signed,publicState,protectedState}=context;
 assert.match(context.names,/^rm-min-[0-9a-f]{12}$/);assert.equal(context.db,context.names+'-db');
 assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
 assert.equal(sql("select current_database()='rm_min_fixture' and current_user='postgres' and session_user='postgres' and current_setting('server_version_num')::int=170006;"),'t');
 const publisher=await loadWeeklyPublisher();
 const preserved=protectedState(),publicBefore=publicState();
 sql("set rm_fresh.fixture='synthetic-only';\n"+await readFile(new URL('./witness-fixture.sql',import.meta.url),'utf8'));
 assert.equal(publicState(),publicBefore);
 const scopes=[{owner_id:owner,board_id:'synthetic-witness',item_key:'app:source-witness',root_id:id(1)},
  {owner_id:other,board_id:'synthetic-witness',item_key:'app:source-witness',root_id:id(1)}];
 const scope=scopes[0],witness=id(490),source=id(53),seq=126;
 const q=x=>lit(x),entryWhere=s=>'user_id='+q(s.owner_id)+'::uuid and board_id='+q(s.board_id)+' and item_key='+q(s.item_key);
 const sameItem=(field,s)=>field+"->>'board_id'="+q(s.board_id)+' and '+field+"->>'item_key'="+q(s.item_key);
 // Complete bounded board/item reference inventory, including reverse links,
 // numeric/string aliases, completion events and existing private reviews.
 const observation=s=>"(select jsonb_build_object('entry',(select to_jsonb(e) from public.weekly_focus_entries e where "+entryWhere(s)+"),"+
  "'events',(select coalesce(jsonb_agg(to_jsonb(e) order by e.seq),'[]'::jsonb) from public.akatsuki_requests e where e.user_id="+q(s.owner_id)+" and (e.from_app='wf' or e.to_app='wf') and "+sameItem('e.src_addr',s)+"),"+
  "'links',(select coalesce(jsonb_agg(to_jsonb(l) order by l.id),'[]'::jsonb) from public.akatsuki_links l where l.user_id="+q(s.owner_id)+" and ((l.a_app='wf' and "+sameItem('l.a_addr',s)+") or (l.b_app='wf' and "+sameItem('l.b_addr',s)+"))),"+
  "'sources',(select coalesce(jsonb_agg(to_jsonb(s) order by s.id),'[]'::jsonb) from ga_private.rm_min_sources s where s.owner_id="+q(s.owner_id)+" and "+sameItem('s.address',s)+"),"+
  "'root',(select to_jsonb(r) from public.roadmap_tasks r where r.id="+q(s.root_id)+"),"+
  "'reviewed_root',(select r.before_image from ga_private.rm_min_roots r where r.root_id="+q(s.root_id)+" and r.owner_id="+q(s.owner_id)+")))";
 // Only a controlled operator window, not a production concurrency claim.
 // Lock the exact owner first, then the source/reference relations; bounded
 // timeouts fail closed rather than wait forever or use a stale read.
 const transaction=(s,body)=>sql("begin;set local timezone='UTC';set local lock_timeout='3s';set local statement_timeout='10s';"+
  "do $$begin if current_database()<>'rm_min_fixture' or current_user<>'postgres' or session_user<>'postgres' then raise exception 'RM_FRESH_DISPOSABLE_ONLY';end if;"+
  "perform pg_advisory_xact_lock(hashtextextended("+q(s.owner_id)+"::text,15015));end$$;"+
  "lock table public.weekly_focus_entries,public.akatsuki_requests,public.akatsuki_links,public.roadmap_tasks,ga_private.rm_min_sources,ga_private.rm_min_permits,ga_private.rm_min_roots in share row exclusive mode;"+
  body+";commit;");
 const read=s=>JSON.parse(sql("set timezone='UTC';select "+observation(s)+";"));
 const insertEntry=(s,payload)=>sql("insert into public.weekly_focus_entries(user_id,board_id,item_key,payload,updated_at) values("+
  [q(s.owner_id),q(s.board_id),q(s.item_key),json(payload),"'2000-01-01T00:00:00Z'"].join(',')+");");
 const prior={taskSchemaVersion:1,subtasks:[],objective:'Synthetic retained checklist'};
 insertEntry(scope,prior);
 insertEntry(scopes[1],{...prior,objective:'Other owner retained checklist'});
 const otherBefore=read(scopes[1]).entry;
 transaction(scope,"insert into ga_private.rm_min_source_witnesses(id,owner_id,board_id,item_key,root_id,before_image,source_revision,review_ref) select "+
  [q(witness),q(owner),q(scope.board_id),q(scope.item_key),q(scope.root_id),observation(scope),q(revision),"'Synthetic supervised before observation'"].join(','));
 const armed=JSON.parse(sql("set timezone='UTC';select to_jsonb(w) from ga_private.rm_min_source_witnesses w where id="+q(witness)+";"));
 assert.deepEqual(armed.before_image.entry.payload,prior);
 const task={id:'synthetic-explicit-new-id',t:'Synthetic confirmed source',done:false,u:Date.now()};
 // Controlled source change stands in for one new ordinary v196 addSub
 // commit; not a claim of a real signed WF writer or publisher attestation.
 sql("update public.weekly_focus_entries set payload="+json({...prior,subtasks:[task]})+",updated_at=clock_timestamp() where "+entryWhere(scope)+";");
 const created=read(scope).entry,payload=publisher.projection(created,task.id);
 assert.deepEqual(payload,{id:task.id,title:task.t,done:false,ctx:[],urg:false,dl:false,lat:false,latAt:0,when:'',del:false,u:task.u});
 const addr={board_id:scope.board_id,item_key:scope.item_key,sub_id:task.id};
 sql("insert into public.akatsuki_requests(seq,user_id,from_app,to_app,kind,src_addr,src_clock,payload,idempotency_key) values("+
  [seq,q(owner),"'wf'","'rm'","'task.upsert'",json(addr),q(String(task.u)),json(payload),"'synthetic-source-witness:126'"].join(',')+");");
 const after=read(scope),input={scope,before:armed.before_image,after,armedAt:armed.observed_at,seq,reviewRef:'Synthetic supervised creation and exact event review'};
 const reviewed=publisher.fresh(input);
 assert.deepEqual(reviewed.address,addr);assert.deepEqual(reviewed.projection,payload);
 let denied=0;
 function negative(label,change){
  const value=structuredClone(input);change(value);
  assert.throws(()=>publisher.fresh(value),/Fresh source held:/,label);denied++;
 }
 negative('matching title is not evidence of a new ID',x=>x.before.entry.payload.subtasks=[task]);
 negative('two appended tasks',x=>x.after.entry.payload.subtasks.push({...task,id:'another'}));
 negative('unrelated entry edit',x=>x.after.entry.payload.objective='changed');
 negative('wrong owner',x=>x.after.entry.user_id=other);
 negative('wrong root',x=>x.scope.root_id=id(2));
 negative('malformed/unsupported source',x=>x.after.entry.payload.taskSchemaVersion=9);
 negative('legacy inferred ID',x=>delete x.after.entry.payload.subtasks[0].id);
 negative('old tombstone',x=>x.after.entry.payload.subtasks[0].del=true);
 negative('imported identity',x=>x.after.entry.payload.subtasks[0].src={app:'restore'});
 negative('nonempty context cannot be normalized without current vocab',x=>x.after.entry.payload.subtasks[0].ctx=['office']);
 negative('prior same tuple history',x=>x.before.events.push({...x.after.events[0],seq:99}));
 negative('previous event through reverse direction',x=>x.before.events.push({...x.after.events[0],from_app:'rm',to_app:'wf',kind:'task.done',seq:99}));
 negative('alias address',x=>x.after.events[0].src_addr.extra='alias');
 negative('existing link reverse endpoint',x=>x.after.links.push({a_app:'rm',a_addr:{id:id(10)},b_app:'wf',b_addr:addr}));
 negative('previous admission',x=>x.after.sources.push({address:addr}));
 negative('payload tampered',x=>x.after.events[0].payload.title='forged');
 negative('clock mismatch',x=>x.after.events[0].src_clock='wrong');
 negative('not pending',x=>x.after.events[0].status='delivered');
 negative('duplicate event',x=>x.after.events.push({...x.after.events[0],seq:127}));
 negative('event precedes the source observation',x=>x.after.events[0].created_at='2000-01-01T00:00:00Z');
 negative('no prior observed creation window',x=>x.armedAt='2099-01-01T00:00:00Z');
 negative('no explicit review ref',x=>x.reviewRef='');
 const privateCounts=()=>sql("select jsonb_build_array((select count(*) from ga_private.rm_min_source_admissions),(select count(*) from ga_private.rm_min_sources),(select count(*) from ga_private.rm_min_permits))::text;");
 const counts=privateCounts(),state=publicState();
 const admit=(expected,proof)=>transaction(scope,
  "do $$begin if "+observation(scope)+" is distinct from "+json(expected)+
  " then raise exception 'RM_FRESH_OBSERVATION_DRIFT';end if;"+
  "if not exists(select from ga_private.rm_min_source_witnesses w where w.id="+q(witness)+" and w.owner_id="+q(owner)+" and w.before_image="+json(armed.before_image)+" and w.source_revision="+q(revision)+
  ") or exists(select from ga_private.rm_min_source_admissions where witness_id="+q(witness)+") then raise exception 'RM_FRESH_WITNESS_HELD';end if;end$$;"+
  "insert into ga_private.rm_min_sources(id,owner_id,address,root_id,first_seq,creation_review,enabled) values("+
  [q(source),q(owner),json(proof.address),q(scope.root_id),seq,q(input.reviewRef),'true'].join(',')+");"+
  "insert into ga_private.rm_min_permits(owner_id,seq,source_id,before_image,review_ref) values("+
  [q(owner),seq,q(source),json(proof.event),q(input.reviewRef)].join(',')+");"+
  "insert into ga_private.rm_min_source_admissions(witness_id,source_id,owner_id,seq,after_image,projection,review_ref) values("+
  [q(witness),q(source),q(owner),seq,json(expected),json(proof.projection),q(input.reviewRef)].join(',')+")");
 // The current row changes after review: the locked compare must stop the
 // exact insertion transaction; even the private permit stays absent.
 const stale=structuredClone(after);stale.entry.payload.objective='not the captured current source';
 assert.throws(()=>admit(stale,reviewed),/RM_FRESH_OBSERVATION_DRIFT/);
 assert.equal(privateCounts(),counts);assert.equal(publicState(),state);
 // No direct private write grant and no fabricated receive or ACK receipt.
 for(const role of ['anon','authenticated','service_role','rm_min_writer']){
  for(const table of ['rm_min_source_witnesses','rm_min_source_admissions']){
   assert.equal(sql("select has_table_privilege("+q(role)+",'ga_private."+table+"','SELECT,INSERT,UPDATE,DELETE,TRUNCATE');"),'f');
  }
 }
 const rpc=async(name,args={},actor=owner)=>{
  const response=await fetch(origin+'/rpc/'+name,{method:'POST',headers:{Authorization:'Bearer '+signed(actor),'Content-Type':'application/json'},
   body:JSON.stringify(args),redirect:'error',signal:AbortSignal.timeout(15000)});
  return {status:response.status,body:await response.json()};
 };
 assert.equal((await rpc('ga_roadmap_receive_task_event',{p_seq:seq})).status,403,'Unreviewed source was delivered');
 admit(after,reviewed);
 assert.equal(publicState(),state,'Admission changed public rows before receive');
 assert.equal(sql('select count(*) from ga_private.rm_min_receipts where seq='+seq+';'),'0');
 assert.throws(()=>admit(after,reviewed),/RM_FRESH_OBSERVATION_DRIFT|RM_FRESH_WITNESS_HELD/);
 const received=await rpc('ga_roadmap_receive_task_event',{p_seq:seq});assert.equal(received.status,200,JSON.stringify(received.body));
 const target=received.body.task_id;assert.match(target,/^[0-9a-f-]{36}$/);
 const replay=await rpc('ga_roadmap_receive_task_event',{p_seq:seq});
 assert.equal(replay.status,200);assert.equal(replay.body.task_id,target);assert.equal(replay.body.replayed,true);
 assert.equal((await rpc('ga_roadmap_receive_task_event',{p_seq:seq},other)).status,403);
 const ack=await rpc('ga_roadmap_ack_task_event',{p_seq:seq});assert.equal(ack.status,200,JSON.stringify(ack.body));
 assert.equal(ack.body.status,'delivered');
 assert.equal(sql("select count(*) from ga_private.rm_min_pairs where source_id="+q(source)+" and task_id="+q(target)+";"),'1');
 assert.equal(sql('select count(*) from ga_private.rm_min_receipts where seq='+seq+' and ack_result is not null;'),'1');
 assert.equal(sql("select count(*) from public.akatsuki_links where user_id="+q(owner)+" and a_app='wf' and b_app='rm' and a_addr="+json(addr)+";"),'1');
 assert.throws(()=>sql("update ga_private.rm_min_source_witnesses set review_ref='rewritten' where id="+q(witness)+";"),/RM_MIN_REVIEW_IMMUTABLE/);
 assert.throws(()=>sql("delete from ga_private.rm_min_source_admissions where witness_id="+q(witness)+";"),/RM_MIN_REVIEW_IMMUTABLE/);
 assert.deepEqual(read(scopes[1]).entry,otherBefore);
 assert.equal(protectedState(),preserved);
 assert.equal(sql('select status from public.akatsuki_requests where seq=103;'),'pending');
 // All genuine witness/source/permit/receive/ACK rows are retained in the
 // subsequent fresh-cluster recovery; never prune historical data.
 t.diagnostic(JSON.stringify({sourceWitness:{weeklyRevision:revision,exactPublisherProjection:true,
  supervisedBeforeAfter:true,negativeCases:denied,lockedObservationDriftRefused:true,privateEvidenceImmutable:true,
  newTargets:1,replayedSameIdentity:true,actualSignedReceiveAck:true,otherOwnerPreserved:true,
  productionQualified:false,senderAttestation:false}}));
}
