// Exact source26 rejection sites on fresh disposable owners. No historical
// owner, banner, task, admission or receipt is adopted by this fixture.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

const target=Object.freeze({kind:'document',doc:'roadmap_now',path:'suggestion',key:''});
const guard=`if current_database()<>'rm_min_fixture' or current_user<>'postgres' or session_user<>'postgres'
 or current_setting('server_version_num')::integer<>170006
 or exists(select from pg_roles where rolname='postgres' and rolsuper)
 or to_regprocedure('public.ga_roadmap_publication_write(text,jsonb,uuid)') is null
 then raise exception 'RM_PUBLICATION_REJECTION_DISPOSABLE_ONLY';end if;`;
const tables=admin=>JSON.parse(admin("select coalesce(jsonb_agg(quote_ident(n.nspname)||'.'||quote_ident(c.relname) order by c.oid),'[]') from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','auth','ga_private') and c.relkind='r';"));
const rowExpr=table=>"(select coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text),'[]') from "+table+' r)';
const sequenceExpr=table=>'(select jsonb_build_array(last_value,is_called) from '+table+')';
function rowWitness({admin,lit},names=tables(admin)){
 return JSON.parse(admin('select jsonb_build_object('+names.map(t=>lit(t)+','+rowExpr(t)).join(',')+');'));
}
function assertPriorRows(before,after){
 for(const [table,rows] of Object.entries(before)){
  const retained=new Map();for(const row of after[table]??[]){const k=JSON.stringify(row);retained.set(k,(retained.get(k)??0)+1)}
  for(const row of rows){const k=JSON.stringify(row),n=retained.get(k)??0;assert.ok(n>0,'Existing row changed: '+table);retained.set(k,n-1)}
 }
}
function checkedFixture(ctx){
 for(const name of ['op','admin','lit','json'])assert.equal(typeof ctx[name],'function',name);
 ctx.op('do $fixture$ begin '+guard+' end $fixture$;');
}

// The caller owns the real disposable signer and any synthetic Auth row-lock
// lease. This helper neither widens Auth permissions nor creates a session.
export function makePublicationOwner(ctx,label){
 checkedFixture(ctx);
 assert.equal(typeof label,'string');assert.ok(label.length>0&&label.length<=160);
 const {op,admin,lit}=ctx,owner=randomUUID(),taskId=randomUUID();
 const address=Object.freeze({board_id:'rm',item_key:'dx:root',sub_id:taskId});
 const review='Synthetic publication recovery: '+label;
 const names=tables(admin),before=rowWitness(ctx,names);
 admin('begin;set local role rm_fixture_auth;insert into auth.users(id,email_confirmed_at,is_anonymous) values('+
  lit(owner)+',clock_timestamp(),false);commit;');
 op(`begin;do $fixture$ begin ${guard} end $fixture$;
insert into public.roadmap_tasks(id,user_id,title,kind,tags,done) values
 (${lit(taskId)},${lit(owner)},${lit(label)},'task',array['dx','high','short-burst','low-ok'],false);
insert into ga_private.roadmap_publication_access(auth_user_id,enabled,review_ref) values(${lit(owner)},true,${lit(review)});
insert into ga_private.roadmap_shared_access(auth_user_id,kind,doc,path,enabled,review_ref)
 values(${lit(owner)},'document','roadmap_now','suggestion',true,${lit(review)});
insert into ga_private.roadmap_mirror_access(auth_user_id,enabled,review_ref) values(${lit(owner)},true,${lit(review)});
commit;`);
 assertPriorRows(before,rowWitness(ctx,names));
 let closed=false;
 function close(){
  if(closed)return;
  const beforeClose=rowWitness(ctx,names);
  op(`begin;do $fixture$ begin ${guard}
 if not exists(select from ga_private.roadmap_publication_access where auth_user_id=${lit(owner)} and review_ref=${lit(review)})
 or not exists(select from ga_private.roadmap_shared_access where auth_user_id=${lit(owner)} and kind='document' and doc='roadmap_now' and path='suggestion' and review_ref=${lit(review)})
 or not exists(select from ga_private.roadmap_mirror_access where auth_user_id=${lit(owner)} and review_ref=${lit(review)})
 then raise exception 'RM_PUBLICATION_REJECTION_OWNER_GATE_DRIFT';end if;
end $fixture$;
update ga_private.roadmap_publication_access set enabled=false where auth_user_id=${lit(owner)} and review_ref=${lit(review)};
update ga_private.roadmap_shared_access set enabled=false where auth_user_id=${lit(owner)} and kind='document' and doc='roadmap_now' and path='suggestion' and review_ref=${lit(review)};
update ga_private.roadmap_mirror_access set enabled=false where auth_user_id=${lit(owner)} and review_ref=${lit(review)};
commit;`);
  const expected=structuredClone(beforeClose);
  for(const table of ['ga_private.roadmap_publication_access','ga_private.roadmap_shared_access','ga_private.roadmap_mirror_access'])
   for(const row of expected[table])if(row.auth_user_id===owner&&row.review_ref===review)row.enabled=false;
  // Stable sort again because a boolean change can alter the textual order.
  const normalized=x=>Object.fromEntries(Object.entries(x).map(([k,v])=>[k,v.map(r=>JSON.stringify(r)).sort()]));
  assert.deepEqual(normalized(rowWitness(ctx,names)),normalized(expected),'Closing one fixture owner changed other records');
  closed=true;
 }
 return Object.freeze({owner,taskId,address,close});
}

export async function publicationRejectionCases(ctx){
 checkedFixture(ctx);
 const {op,admin,lit,json,origin,tokenFor,candidate}=ctx;
 assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
 assert.equal(typeof tokenFor,'function');for(const name of ['apply','restore','witness'])assert.equal(typeof candidate?.[name],'function');
 assert.equal(op("select has_column_privilege('postgres','auth.users','id','UPDATE') and not has_table_privilege('postgres','auth.users','UPDATE');"),'t',
  'Exact source publication requires the explicit synthetic Auth row-lock lease');
 const names=tables(admin),priorRows=rowWitness(ctx,names),owners=[],minimumSources=[],requests=[],cases={};
 const seqNames=JSON.parse(admin("select coalesce(jsonb_agg(quote_ident(n.nspname)||'.'||quote_ident(c.relname) order by c.oid),'[]') from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','auth','ga_private') and c.relkind='S';"));
 const sequences=()=>JSON.parse(admin('select jsonb_build_object('+seqNames.map(t=>lit(t)+','+sequenceExpr(t)).join(',')+');'));
 const witness=()=>({rows:rowWitness(ctx,names),sequences:sequences()});
 const routines=()=>admin("select jsonb_build_array((select jsonb_agg(to_jsonb(p) order by p.oid) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','auth','ga_private')),(select jsonb_agg(to_jsonb(t) order by t.oid) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','auth','ga_private')));");
 const newOwner=label=>{const value=makePublicationOwner(ctx,label);owners.push(value);return value};
 async function send(owner,name,args,{deadline=15000}={}){
  const body=JSON.stringify(args),signal=AbortSignal.timeout(deadline),entry={owner,name,body};requests.push(entry);
  try{
   const response=await fetch(origin+'/rpc/'+name,{method:'POST',headers:{authorization:'Bearer '+tokenFor(owner),
    'content-type':'application/json'},body,redirect:'error',signal});
   const data=await response.json();entry.status=response.status;entry.code=data?.code??null;
   return {status:response.status,data,body};
  }catch(error){
   entry.timeout=signal.aborted&&signal.reason?.name==='TimeoutError'&&error?.name==='TimeoutError';
   if(!entry.timeout)throw error;
   return {status:null,data:null,body,timeout:true};
  }
 }
 const good=result=>{assert.equal(result.status,200,JSON.stringify(result.data));return result.data};
 const read=async owner=>good(await send(owner,'ga_roadmap_publication_read',{}));
 const task=id=>JSON.parse(op('select to_jsonb(t) from public.roadmap_tasks t where id='+lit(id)+';'));
 const proposal=(who,extra={})=>{
  const t=task(who.taskId);
  return {id:'sg-recovery-'+randomUUID(),task:who.address,rm_task_id:t.id,task_updated_at:t.updated_at,
   title:t.title,level:null,ctx:{syntheticRecovery:true},tone_step:0,say:'Synthetic publication recovery',
   until:new Date(Date.now()+30*60*1000).toISOString(),...extra};
 };
 const request=async(owner,change)=>({p_expected_revision:(await read(owner)).revision,p_change:change,p_request_id:randomUUID()});
 async function refused(site,owner,args,message){
  const before=witness(),result=await send(owner,'ga_roadmap_publication_write',args);
  assert.equal(result.status,409,site+': '+JSON.stringify(result.data));
  assert.equal(result.data.code,'PT409',site);assert.equal(result.data.message,message,site);
  assert.deepEqual(witness(),before,site+' changed rows, receipts or sequences');
  cases[site]=true;return result;
 }
 function sqlRefusal(owner,args,code,message,setup=''){
  const before=witness(),metadata=routines();
  admin(`begin;set local role postgres;set local request.jwt.claims=${lit(JSON.stringify({sub:owner,role:'authenticated',is_anonymous:false}))};
${setup}
set local role authenticated;
do $case$ declare refused boolean:=false;begin
 begin perform public.ga_roadmap_publication_write(${lit(args.p_expected_revision)},${json(args.p_change)},${lit(args.p_request_id)});
 exception when sqlstate ${lit(code)} then
  if sqlerrm<>${lit(message)} then raise;end if;refused:=true;
 end;
 if not refused then raise exception 'RM_PUBLICATION_EXPECTED_EXACT_REFUSAL';end if;
end $case$;rollback;`);
  assert.deepEqual(witness(),before,'Rollback-only exact refusal changed rows or sequences');
  assert.equal(routines(),metadata,'Rollback-only fault changed routine or trigger metadata');
 }
 function seedSuggestion(who,{terminal=false}={}){
  const id='sg-recovery-seed-'+randomUUID(),t=task(who.taskId);
  op('insert into public.roadmap_suggestions(id,user_id,task,rm_task_id,title,say,made_at,until,answer,answered_at,answer_app,reason,missed) values('+[
   lit(id),lit(who.owner),json(who.address),lit(who.taskId),lit(t.title),lit('Synthetic retained recovery suggestion'),
   'clock_timestamp()',"clock_timestamp()+interval '30 minutes'",terminal?"'skip'":'null',terminal?'clock_timestamp()':'null',
   terminal?"'rm'":'null',terminal?lit('Synthetic earlier answer'):'null',terminal?'false':'null',
  ].join(',')+');');return id;
 }
 try{
  const main=newOwner('Publication rejection native task');
  const original=await request(main.owner,{op:'sync'}),originalBytes=JSON.stringify(original);
  sqlRefusal(main.owner,original,'40001','no live suggestion to synchronize');
  const beforeTimeout=witness(),timed=await send(main.owner,'ga_roadmap_publication_write',original);
  assert.equal(timed.timeout,true,'The retained source26 permanent40001 must reach the owned transport deadline');
  assert.equal(timed.body,originalBytes);assert.deepEqual(witness(),beforeTimeout);
  // Stop only this fresh owner's retrying old request before replacing the
  // routine. Reopen the same explicit synthetic admission after replacement.
  op('update ga_private.roadmap_publication_access set enabled=false where auth_user_id='+lit(main.owner)+';');
  const held=await send(main.owner,'ga_roadmap_publication_write',original);
  assert.equal(held.status,403);assert.equal(held.data.code,'42501');assert.equal(held.data.message,'publication review required');
  candidate.apply();
  op('update ga_private.roadmap_publication_access set enabled=true where auth_user_id='+lit(main.owner)+';');
  assert.deepEqual(witness(),beforeTimeout,'Stopping predecessor retry changed evidence');
  await refused('publicationNoLiveRefusal',main.owner,original,'no live suggestion to synchronize');
  assert.equal(JSON.stringify(original),originalBytes);
  cases.publicationPredecessorTimeoutThenSameRequest409=true;

  await refused('publicationTaskChangedRefusal',main.owner,await request(main.owner,
   {op:'publish',replace_reason:null,suggestion:proposal(main,{title:'Changed review title'})}),'publication task changed');
  await refused('publicationNativeAddressChangedRefusal',main.owner,await request(main.owner,
   {op:'publish',replace_reason:null,suggestion:proposal(main,{task:{...main.address,sub_id:randomUUID()}})}),'publication native address changed');
  await refused('publicationMirrorTagChangedRefusal',main.owner,await request(main.owner,
   {op:'publish',replace_reason:null,suggestion:proposal(main,{task:{board_id:'synthetic-mirror',item_key:'app:recovery',sub_id:'1'}})}),'publication mirror changed');

  // Produce the WF-tagged task through the unchanged checked receiver. An
  // operator-created synthetic event/permit is explicit fixture evidence;
  // no source18 pair, historical payload or suppression state is fabricated.
  const mirror=newOwner('Publication rejection mirror owner'),root=randomUUID(),sourceId=randomUUID();
  const address={board_id:'recovery-'+randomUUID(),item_key:'app:recovery',sub_id:'1'};
  op('insert into public.roadmap_tasks(id,user_id,title,kind,tags) values('+lit(root)+','+lit(mirror.owner)+",'Synthetic recovery root','group',array['dx']);");
  const seq=Number(op('insert into public.akatsuki_requests(user_id,from_app,to_app,kind,src_addr,payload,idempotency_key) values('+
   [lit(mirror.owner),"'wf'","'rm'","'task.upsert'",json(address),json({title:'Synthetic recovery mirror',done:false,lat:false}),lit('recovery:'+randomUUID())].join(',')+') returning seq;'));
  assert.ok(Number.isSafeInteger(seq)&&seq>0);
  op(`begin;
insert into ga_private.rm_min_roots(owner_id,root_id,before_image) select user_id,id,to_jsonb(t) from public.roadmap_tasks t where id=${lit(root)};
insert into ga_private.rm_min_sources(id,owner_id,address,root_id,first_seq,creation_review,enabled)
 values(${lit(sourceId)},${lit(mirror.owner)},${json(address)},${lit(root)},${seq},'Synthetic exact recovery fixture source',true);
insert into ga_private.rm_min_permits(owner_id,seq,source_id,before_image,review_ref)
 select user_id,seq,${lit(sourceId)},to_jsonb(q),'Synthetic exact recovery fixture event' from public.akatsuki_requests q where user_id=${lit(mirror.owner)} and seq=${seq};
commit;`);
  minimumSources.push({owner:mirror.owner,sourceId});
  const received=good(await send(mirror.owner,'ga_roadmap_receive_task_event',{p_seq:seq}));
  assert.equal(good(await send(mirror.owner,'ga_roadmap_ack_task_event',{p_seq:seq})).status,'delivered');
  const mirrorTask=task(received.task_id);assert.ok(mirrorTask.tags.includes('wf'));
  assert.equal(op('select count(*) from ga_private.roadmap_mirror_pairs where auth_user_id='+lit(mirror.owner)+';'),'0');
  await refused('publicationMirrorPairChangedRefusal',mirror.owner,await request(mirror.owner,
   {op:'publish',replace_reason:null,suggestion:proposal({...mirror,taskId:mirrorTask.id,address})}),'publication mirror changed');

  const used=seedSuggestion(main,{terminal:true});
  await refused('publicationSuggestionIdentityUsedRefusal',main.owner,await request(main.owner,
   {op:'publish',replace_reason:null,suggestion:proposal(main,{id:used})}),'suggestion identity already used');
  await refused('publicationOriginalCannotBeReplacedRefusal',main.owner,await request(main.owner,
   {op:'clear',replace_reason:'not doable here'}),'original suggestion cannot be replaced');
  seedSuggestion(main);
  await refused('publicationLiveMustBeRetainedRefusal',main.owner,await request(main.owner,
   {op:'publish',replace_reason:null,suggestion:proposal(main)}),'live suggestion must be retained or explicitly replaced');

  const banner=newOwner('Publication unknown banner owner');
  op('insert into public.akatsuki_state(user_id,doc,path,item_key,owner_app,updated_by,value) values('+
   [lit(banner.owner),"'roadmap_now'","'suggestion'","''","'rm'","'rm'",json({id:'unknown-'+randomUUID(),synthetic:true})].join(',')+');');
  await refused('publicationUnknownBannerRefusal',banner.owner,await request(banner.owner,{op:'sync'}),'existing banner requires reconciliation');

  // An orphan shared receipt is uncertainty about an earlier write. It is
  // deliberately outside the permanent pre-mutation rejection allowlist.
  seedSuggestion(main,{terminal:true});
  const orphan=await request(main.owner,{op:'clear',replace_reason:null});
  sqlRefusal(main.owner,orphan,'40001','publication request requires receipt reconciliation',
   'insert into ga_private.roadmap_shared_receipts(auth_user_id,request_id,target,expected_revision,change,applied_revision) values('+
   [lit(main.owner),lit(orphan.p_request_id),json(target),'null',json({op:'remove'}),lit('0'.repeat(32))].join(',')+');');
  cases.publicationOrphanSharedReceiptRemains40001=true;

  // Disposable rollback-only fault triggers exercise actual postwrite checks.
  // Returning NULL before the original state guard also avoids allocating a
  // nontransactional sequence in this deliberately failed setup.
  const fault=(table,name)=>`create function public.${name}() returns trigger language plpgsql set search_path='' as $fault$
begin if new.user_id=${lit(main.owner)}::uuid then return null;end if;return new;end $fault$;
create trigger ${name} before insert on public.${table} for each row execute function public.${name}();`;
  const invariant=await request(main.owner,{op:'publish',replace_reason:null,suggestion:proposal(main)});
  sqlRefusal(main.owner,invariant,'40001','new suggestion was not saved',fault('roadmap_suggestions','aa_rm108_reject_suggestion_insert'));
  cases.publicationPostwriteInvariantRemains40001=true;
  const shared=await request(main.owner,{op:'clear',replace_reason:null});
  sqlRefusal(main.owner,shared,'40001','shared change was not saved',fault('akatsuki_state','aa_rm108_reject_state_insert'));
  cases.publicationSource23InvariantRemains40001=true;

  const candidateBefore=candidate.witness();
  candidate.restore();candidate.apply();
  assert.deepEqual(candidate.witness(),candidateBefore,'Exact source candidate restoration changed metadata or evidence');
  cases.publicationRejectionCandidateExactInverse=true;
  assertPriorRows(priorRows,rowWitness(ctx,names));
  return {cases,requests,counts:{permanentMessages:8,permanentSites:9,signedPT409Refusals:9,
   predecessorTimeouts:1,predecessorExactSql40001:1,unchangedSql40001Controls:3},
   actualPrivateCatalogMatched:false,privateSemanticWriterClosureVerified:false,
   productionQualified:false,installationAuthorized:false,activationAuthorized:false};
 }finally{
  for(const source of minimumSources)
   op('update ga_private.rm_min_sources set enabled=false where enabled and id='+lit(source.sourceId)+' and owner_id='+lit(source.owner)+';');
  for(const owner of owners.reverse())owner.close();
  assertPriorRows(priorRows,rowWitness(ctx,names));
 }
}
