// Signed legacy route coverage against the unchanged minimum fixture fence.
// This is a comparison of known callers, not closure over an unknown catalog.
import assert from 'node:assert/strict';

export async function writerAcceptance(c){
 const {origin,sql,owner,other,signed,secret,id,address,lit,json,t,protectedState}=c;
 assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
 const preserved=protectedState(),passed=[];
 const http=async(path,method='GET',body,token=signed(owner),prefer='return=representation')=>{
  const response=await fetch(origin+'/'+path,{method,headers:{Authorization:'Bearer '+token,
   Accept:'application/json','Content-Type':'application/json',Prefer:prefer},
   ...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.timeout(20000)});
  const text=await response.text();let result=null;
  try{result=text?JSON.parse(text):null;}catch{throw Error('Legacy caller returned invalid JSON: '+path);}
  return {status:response.status,body:result};
 };
 const rpc=(name,args={},token=signed(owner))=>http('rpc/'+name,'POST',args,token);
 const success=(r,status=200)=>{assert.equal(r.status,status,JSON.stringify(r));return r.body;};
 const held=r=>{assert.equal(r.status,403,JSON.stringify(r));assert.equal(r.body?.code,'42501',JSON.stringify(r));
  assert.equal(r.body?.message,'RM_MIN_CHECKED_WRITER_REQUIRED',JSON.stringify(r));};
 const tasks=()=>sql("select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from public.roadmap_tasks t;");
 const links=()=>sql("select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from public.akatsuki_links t;");
 const requests=()=>sql("select coalesce(jsonb_agg(to_jsonb(t) order by seq),'[]') from public.akatsuki_requests t;");
 const state=()=>[tasks(),links(),requests(),
  sql("select coalesce(jsonb_agg(to_jsonb(t) order by user_id,app),'[]') from public.akatsuki_cursors t;"),
  sql("select coalesce(jsonb_agg(to_jsonb(t) order by source_id),'[]') from ga_private.rm_min_pairs t;"),
  sql("select coalesce(jsonb_agg(to_jsonb(t) order by owner_id,seq),'[]') from ga_private.rm_min_receipts t;")];
 async function rejected(name,action){
  const before=state();held(await action());assert.deepEqual(state(),before,name+' changed rows');
  assert.equal(protectedState(),preserved,name+' changed protected history');passed.push(name);
 }
 // No source marker is attached to this ordinary task. It remains an ordinary
 // task even when its title equals a legacy mirror's title.
 const ordinary={id:id(400),parent_id:null,title:'Synthetic retained 11',kind:'task',position:400,tags:[]};
 success(await http('roadmap_tasks','POST',ordinary),201);
 await rejected('old tagged mirror insert',()=>http('roadmap_tasks','POST',
  {id:id(410),title:'Legacy duplicate attempt',kind:'task',tags:['wf']}));
 await rejected('old mirror metadata update',()=>http('roadmap_tasks?id=eq.'+id(10),'PATCH',{title:'Legacy update'}));
 await rejected('untagged link-identified task update',()=>http('roadmap_tasks?id=eq.'+id(11),'PATCH',{done:true}));
 await rejected('protected tag removal',()=>http('roadmap_tasks?id=eq.'+id(10),'PATCH',{tags:[]}));
 await rejected('protected identity replacement',()=>http('roadmap_tasks?id=eq.'+id(11),'PATCH',{id:id(414)}));
 await rejected('ordinary task cannot gain mirror tags',()=>http('roadmap_tasks?id=eq.'+id(400),'PATCH',{tags:['wf']}));
 await rejected('protected row upsert',()=>http('roadmap_tasks?on_conflict=id','POST',
  {id:id(11),title:'Legacy upsert',kind:'task',tags:[]},signed(owner),'resolution=merge-duplicates,return=representation'));
 await rejected('mixed bulk insert is one transaction',()=>http('roadmap_tasks','POST',[
  {id:id(411),title:'Must roll back',kind:'task',tags:[]},
  {id:id(412),title:'Held mirror',kind:'task',tags:['wf']}]));
 await rejected('mixed bulk upsert is one transaction',()=>http('roadmap_tasks?on_conflict=id','POST',[
  {id:id(400),title:'Must roll back',kind:'task',tags:[]},
  {id:id(11),title:'Held link target',kind:'task',tags:[]}],signed(owner),'resolution=merge-duplicates,return=representation'));
 await rejected('mixed statement update is one transaction',()=>http(
  'roadmap_tasks?id=in.('+id(400)+','+id(11)+')','PATCH',{title:'Must roll back'}));
 await rejected('mixed statement delete is one transaction',()=>http(
  'roadmap_tasks?id=in.('+id(400)+','+id(11)+')','DELETE'));
 await rejected('reviewed root expansion remains held',()=>http('roadmap_tasks?id=eq.'+id(1),'PATCH',{expanded:false}));
 await rejected('reviewed root delete remains held',()=>http('roadmap_tasks?id=eq.'+id(1),'DELETE'));
 await rejected('ordinary parent cascade cannot delete mirror child',()=>http('roadmap_tasks?id=eq.'+id(5),'DELETE'));
 await rejected('postgres-owned definer cannot change mirror',()=>rpc('rm_min_fixture_definer',{p_id:id(10)}));

 const forward={id:id(420),a_app:'wf',a_addr:address(140),b_app:'rm',b_addr:{id:id(400)},kind:'task.upsert',seq:140};
 const reverse={id:id(421),a_app:'rm',a_addr:{id:id(400)},b_app:'wf',b_addr:address(141),kind:'task.upsert',seq:141};
 await rejected('direct forward link insertion',()=>http('akatsuki_links','POST',forward));
 await rejected('direct reverse link insertion',()=>http('akatsuki_links','POST',reverse));
 await rejected('direct link laundering',()=>http('akatsuki_links?id=eq.'+id(30),'PATCH',{a_app:'study'}));
 await rejected('direct link deletion',()=>http('akatsuki_links?id=eq.'+id(30),'DELETE'));
 await rejected('mixed link insert rolls back ordinary first row',()=>http('akatsuki_links','POST',[
  {id:id(422),a_app:'study',a_addr:address(142),b_app:'notes',b_addr:{id:id(400)},kind:'note',seq:142},
  {...reverse,id:id(423)}]));
 await rejected('direct event status update',()=>http('akatsuki_requests?seq=eq.103','PATCH',{status:'delivered'}));
 await rejected('legacy ACK cannot fabricate delivery',()=>rpc('akatsuki_ack',{p_app:'rm',p_seq:103,p_b_addr:{id:id(400)}}));
 await rejected('legacy defer retains exact pending beforeimage',()=>rpc('akatsuki_defer',{p_app:'rm',p_seq:103,p_reason:'Legacy retry'}));
 await rejected('legacy orphan cannot alter original link',()=>rpc('akatsuki_orphan',{p_a_app:'wf',p_a_addr:address(100)}));
 await rejected('legacy reply cannot alter held event',()=>rpc('akatsuki_reply',
  {p_app:'rm',p_from_app:'wf',p_kind:'task.upsert',p_src_addr:address(3),p_reply:{status:'applied'}}));
 for(const kind of ['task.done','task.skipped'])await rejected('legacy '+kind+' publication reaches fence',()=>rpc('akatsuki_publish',{p:{
  from_app:'rm',to_app:'wf',kind,src_addr:address(100),idempotency_key:'synthetic-writer:'+kind,
  payload:{...address(100),at:'2026-12-05T00:00:00Z',suggestion_id:null}}}));
 await rejected('mixed event insert rolls back ordinary first row',()=>http('akatsuki_requests','POST',[
  {seq:144,from_app:'study',to_app:'notes',kind:'note',src_addr:address(144),payload:{title:'Must roll back'},idempotency_key:'synthetic-writer:144'},
  {seq:145,from_app:'rm',to_app:'wf',kind:'task.done',src_addr:address(145),payload:{},idempotency_key:'synthetic-writer:145'}]));

 // Foreign owner RLS produces no row, not a successful update of our target.
 const beforeForeign=state();assert.deepEqual(success(await http('roadmap_tasks?id=eq.'+id(400),'PATCH',
  {title:'Foreign write'},signed(other))),[]);assert.deepEqual(state(),beforeForeign);
 passed.push('foreign owner task update affects zero rows');
 const beforeRead=state();const pending=success(await rpc('akatsuki_consume',{p_app:'rm',p_limit:100}));
 assert.ok(pending.some(row=>row.seq===103&&row.status==='pending'));assert.deepEqual(state(),beforeRead);
 passed.push('legacy consume reads held event without mutation');

 // Two pre-existing compatibility gaps are measured, not fixed or concealed.
 // The native table policy is owner-only and does not test this signed claim.
 const anonymous=signed(owner,secret,true),nativeId=id(405);
 const beforeAnonymous=state();success(await http('roadmap_tasks','POST',
  {id:nativeId,title:'Synthetic anonymous-claim native row',kind:'task',tags:[]},anonymous),201);
 const actorDenied=await rpc('ga_roadmap_stream_next',{},anonymous);
 assert.equal(actorDenied.status,403);assert.equal(actorDenied.body?.code,'42501');
 assert.equal(actorDenied.body?.message,'RM_MIN_ACTOR_DENIED');
 success(await http('roadmap_tasks?id=eq.'+nativeId,'DELETE',undefined,anonymous));
 assert.deepEqual(state(),beforeAnonymous);

 // Exact legacy start-session lacks the task-owner check used by complete.
 // Remove only the newly created synthetic session after recording the result.
 const day='2099-12-04',sessionsBefore=sql("select coalesce(jsonb_agg(to_jsonb(s) order by id),'[]') from public.roadmap_study_sessions s;");
 const foreignSession=success(await rpc('roadmap_start_session',{p_task_id:id(20),p_day_key:day,p_source:'synthetic-writer'}));
 assert.match(foreignSession,/^[0-9a-f-]{36}$/);
 assert.deepEqual(JSON.parse(sql('select jsonb_build_object(\'owner\',user_id,\'task\',task_id) from public.roadmap_study_sessions where id='+lit(foreignSession)+';')),
  {owner,task:id(20)});
 const completionDenied=await rpc('roadmap_complete_session',{p_task_id:id(20),p_source:'synthetic-writer',p_day_key:day});
 assert.equal(completionDenied.status,403);assert.equal(completionDenied.body?.code,'42501');
 assert.equal(completionDenied.body?.message,'roadmap_complete_session: not your task');
 success(await http('roadmap_study_sessions?id=eq.'+foreignSession,'DELETE'));
 assert.equal(sql("select coalesce(jsonb_agg(to_jsonb(s) order by id),'[]') from public.roadmap_study_sessions s;"),sessionsBefore);
 assert.equal(protectedState(),preserved);
 const blockers=[
  {id:'native-anonymous-claim',observed:'Owner-only native task RLS accepted a signed anonymous claim while the checked receiver rejected it.'},
  {id:'legacy-session-start-owner',observed:'Legacy start-session associated a caller-owned session with another owner task; complete-session refused that target.'},
 ];
 const report={signedWriterCases:passed.length,passed,blockers,protectedHistoryUnchanged:true,
  sequenceRollbackClaimed:false,unknownPrivilegedWriterClosure:false,fullApplicationQualified:false,productionQualified:false};
 t?.diagnostic(JSON.stringify({minimumCallerWriters:report}));
 return report;
}
