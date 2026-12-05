// Additive caller qualification on the minimum runner's owned disposable stack.
// No target URL, private archive, caller token or installation mode is accepted.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {installCallerCatalog} from './catalog-fixture.mjs';
import {nativeCallerAcceptance} from './native-callers.mjs';
import {writerAcceptance} from './writer-acceptance.mjs';
import {legacyBrowserAcceptance} from './legacy-browser-acceptance.mjs';
import {installLegacyDispatchHold,legacyDispatchAcceptance} from './legacy-dispatch-fixture.mjs';

// A synthetic historical done reply is created before the fence, solely to
// test the unchanged old reply consumer. It is never new receive/ACK evidence.
export function seedCallerBeforeFence({sql,owner,address,lit,json}){
 sql("insert into public.akatsuki_requests(seq,user_id,from_app,to_app,kind,src_addr,payload,idempotency_key,status,delivered_at,reply,reply_seq) values("+
  [119,lit(owner),"'rm'","'wf'","'task.done'",json(address(100)),json({suggestion_id:null}),"'legacy-caller:119'","'delivered'","'2026-12-01T00:00:00Z'",json({status:'applied'}),119].join(',')+");");
}

export async function callerCompatibilityAcceptance(context){
 const {t,names,db,api,origin,sql,signed,owner,lit,publicState,protectedState}=context;
 assert.match(names,/^rm-min-[0-9a-f]{12}$/);
 assert.equal(db,names+'-db');assert.equal(api,names+'-api');
 const url=new URL(origin);
 assert.equal(url.protocol,'http:');assert.equal(url.hostname,'127.0.0.1');
 assert.ok(url.port&&!url.username&&!url.password&&!url.search&&!url.hash&&url.pathname==='/');
 assert.equal(sql("select current_database()='rm_min_fixture' and current_user='postgres' and session_user='postgres' and current_setting('server_version_num')::int=170006 and to_regprocedure('ga_private.rm_min_fence()') is not null;"),'t');
 const before=publicState(),preserved=protectedState();
 const oldReply=()=>sql('select to_jsonb(e)::text from public.akatsuki_requests e where seq=119 and user_id='+lit(owner)+';');
 const replyBefore=oldReply();assert.ok(replyBefore);
 const runContext={...context,akatsukiRoot:resolve(process.env.RM_A5C_AKATSUKI_ROOT??'missing')};
 runContext.installLegacyDispatchHold=async()=>{
  const installation=await installLegacyDispatchHold(runContext);
  const ordering=await legacyDispatchAcceptance(runContext);
  return {installation,ordering};
 };
 const catalog=await installCallerCatalog(runContext);
 assert.equal(publicState(),before,'Caller catalog installation changed the existing fixture rows');
 if(context.installReviewBefore)context.installReviewBefore();
 sql("notify pgrst, 'reload schema';");
 let ready=false;
 for(let attempt=0;attempt<120;attempt++){
  const response=await fetch(origin+'/roadmap_daily_logs?select=id&limit=1',{headers:{Authorization:'Bearer '+signed(owner)},redirect:'error',signal:AbortSignal.timeout(5000)});
  const body=await response.json();
  if(response.status===200){assert.ok(Array.isArray(body));ready=true;break;}
  assert.ok(['PGRST205','PGRST002'].includes(body?.code),JSON.stringify({status:response.status,body}));
  await delay(250);
 }
 assert.ok(ready,'Additional caller collections did not enter the signed schema cache');
 const native=await nativeCallerAcceptance(runContext);
 assert.equal(protectedState(),preserved,'Native caller qualification changed protected records');
 const writers=await writerAcceptance(runContext);
 assert.equal(protectedState(),preserved,'Legacy writer qualification changed protected records');
 const browser=await legacyBrowserAcceptance(runContext);
 assert.equal(protectedState(),preserved,'Old browser caller changed protected records');
 assert.equal(oldReply(),replyBefore,'Old reply consumer changed the synthetic retained reply');
 assert.equal(sql('select status from public.akatsuki_requests where seq=103;'),'pending');
 assert.equal(sql("select count(*) from pg_auth_members where roleid=(select oid from pg_roles where rolname='rm_min_writer');"),'0');
 assert.equal(sql("select has_schema_privilege('rm_min_writer','public','CREATE');"),'f');
 const catalogSummary={sourceCount:catalog.provenance.length,excerptCount:catalog.excerpts.length,
  syntheticDependencies:catalog.syntheticDependencies,policyAdaptation:catalog.policyAdaptation};
 t.diagnostic(JSON.stringify({minimumCallerCompatibility:{catalog:catalogSummary,native,writers,browser,
  legacyPreserved:true,unreviewedEventPending:true,fullApplicationQualified:false,productionQualified:false}}));
}
