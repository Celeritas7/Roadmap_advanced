// Narrow disposable successor: do not dispatch protected mirror work to an old
// callback that can consume local intent before a subsequently refused ACK.
// The original Akatsuki/Roadmap files and the original minimum fixture remain
// unchanged. No helper RPC, definer privilege or native writer migration is added.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';

const revision='902a6670676db8ae1cad282cb81f1ad83373038c';
const sourcePath='sql/akatsuki_hub_hardening_R017.sql';
const sourceBlob='f4d5ea846b64b7fbd097cd4e1eeda0e29c0cff7b';
const hash=s=>createHash('sha256').update(s).digest('hex');
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const lit=s=>"'"+String(s).replaceAll("'","''")+"'";
const resultType='TABLE(seq bigint, kind text, from_app text, to_app text, src_addr jsonb, src_clock text, payload jsonb, reply jsonb, reply_seq bigint, status text, attempts integer, created_at timestamp with time zone)';
const definitions=[
 {name:'akatsuki_consume',signature:'public.akatsuki_consume(text,integer)',marker:'create function akatsuki_consume(',
  excerptHash:'e9f4b7270f1cd8f59ae4b0220d97340b9deab4a149deedf1e3dcbc4c57897c5e',
  args:'p_app text, p_limit integer DEFAULT 100',defaults:1,
  anchor:'   order by r.seq\n',predicate:"     and not (r.from_app = 'wf' and r.to_app = 'rm' and r.kind = 'task.upsert')\n"},
 {name:'akatsuki_replies',signature:'public.akatsuki_replies(text,text,bigint,integer)',marker:'create or replace function akatsuki_replies(',
  excerptHash:'82cfb9b9f9db835b7c25841eec20233c2f7294f02e831ae53e4ed35beb6b11d3',
  args:'p_app text, p_kind text DEFAULT NULL::text, p_since bigint DEFAULT 0, p_limit integer DEFAULT 200',defaults:3,
  anchor:'   order by r.reply_seq\n',predicate:"     and not (r.from_app = 'rm' and r.to_app = 'wf' and r.kind in ('task.done','task.skipped'))\n"},
];

export async function legacyDispatchSql(context){
 const root=resolve(context.akatsukiRoot??process.env.RM_A5C_AKATSUKI_ROOT??'missing');
 assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),revision);
 const source=await readFile(join(root,sourcePath),'utf8');assert.equal(blob(source),sourceBlob);
 const plans=definitions.map(definition=>{
  const start=source.indexOf(definition.marker);assert.ok(start>=0&&source.indexOf(definition.marker,start+1)===-1);
  const open=source.indexOf('as $$',start),end=source.indexOf('$$;',open+5);assert.ok(open>start&&end>open);
  const original=source.slice(start,end+3),body=source.slice(open+5,end);
  assert.equal(hash(original),definition.excerptHash);
  assert.equal(body.split(definition.anchor).length,2,'Dispatch insertion anchor changed');
  const afterBody=body.replace(definition.anchor,definition.predicate+definition.anchor);
  const candidate=original.replace(/^create function /,'create or replace function ').replace(body,afterBody);
  assert.equal(candidate.includes(definition.predicate+definition.anchor),true);
  return {...definition,original,candidate,beforeBodyHash:hash(body),afterBodyHash:hash(afterBody),candidateHash:hash(candidate)};
 });
 // Guard the exact callable shape, SQL body and execution properties. PUBLIC
 // and role grants are retained by CREATE OR REPLACE and checked again below.
 const guard=plans.map(plan=>`if not exists(select from pg_proc p join pg_language l on l.oid=p.prolang
 where p.oid=to_regprocedure(${lit(plan.signature)}) and pg_get_userbyid(p.proowner)='postgres'
 and l.lanname='sql' and not p.prosecdef and p.provolatile='s' and p.proparallel='u'
 and p.procost=100 and p.prorows=1000 and p.prosupport=0
 and not p.proisstrict and not p.proleakproof and p.proconfig is null and p.proretset
 and p.pronargdefaults=${plan.defaults} and pg_get_function_arguments(p.oid)=${lit(plan.args)}
 and pg_get_function_result(p.oid)=${lit(resultType)}
 and encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')=${lit(plan.beforeBodyHash)})
 then raise exception 'RM_MIN_LEGACY_DISPATCH_SOURCE_CHANGED: ${plan.name}';end if;`).join('\n');
 const sql=`begin;
set local search_path=public,pg_catalog;
do $guard$ begin
 if current_database()<>'rm_min_fixture' or current_user<>'postgres' or session_user<>'postgres'
 or current_setting('server_version_num')::int<>170006
 or not exists(select from pg_roles where rolname='rm_min_writer' and not rolcanlogin and not rolsuper and not rolbypassrls)
 or to_regclass('ga_private.rm_min_pairs') is null
 or (select count(*) from pg_proc where pronamespace='public'::regnamespace and proname in ('akatsuki_consume','akatsuki_replies'))<>2
 then raise exception 'RM_MIN_LEGACY_DISPATCH_DISPOSABLE_ONLY';end if;
 ${guard}
end $guard$;
${plans.map(plan=>plan.candidate).join('\n')}
commit;`;
 return {sql,plans,revision,sourcePath,sourceBlob};
}

const metadataSql=`select coalesce(jsonb_agg(jsonb_build_object(
 'oid',p.oid,'name',p.proname,'owner',pg_get_userbyid(p.proowner),'language',l.lanname,
 'arguments',pg_get_function_arguments(p.oid),'result',pg_get_function_result(p.oid),
 'definer',p.prosecdef,'volatility',p.provolatile,'parallel',p.proparallel,'strict',p.proisstrict,
 'cost',p.procost,'rows',p.prorows,'support',p.prosupport::regproc::text,
 'leakproof',p.proleakproof,'config',p.proconfig,'acl',p.proacl::text,
 'bodyHash',encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')) order by p.proname),'[]')
 from pg_proc p join pg_language l on l.oid=p.prolang
 where p.pronamespace='public'::regnamespace and p.proname in ('akatsuki_consume','akatsuki_replies');`;

export async function installLegacyDispatchHold(context){
 const {sql,t,protectedState}=context;
 assert.match(context.names,/^rm-min-[0-9a-f]{12}$/);assert.equal(context.db,context.names+'-db');
 assert.match(context.origin,/^http:\/\/127\.0\.0\.1:\d+$/);
 const {sql:installation,plans,...source}=await legacyDispatchSql(context);
 const before=JSON.parse(sql(metadataSql)),protectedBefore=protectedState();
 sql(installation);
 const after=JSON.parse(sql(metadataSql));
 assert.equal(before.length,2);assert.equal(after.length,2);
 const withoutBody=rows=>rows.map(({bodyHash,...entry})=>entry);
 assert.deepEqual(withoutBody(after),withoutBody(before),'Legacy dispatch metadata or ACL changed');
 for(const plan of plans){
  assert.equal(before.find(row=>row.name===plan.name).bodyHash,plan.beforeBodyHash);
  assert.equal(after.find(row=>row.name===plan.name).bodyHash,plan.afterBodyHash);
 }
 assert.equal(protectedState(),protectedBefore);
 // Signatures did not change, but wait for an actual signed result confirming
 // the new body before a browser is allowed to resume legacy callbacks.
 for(const [name,args,protectedRow] of [
  ['akatsuki_consume',{p_app:'rm',p_limit:500},row=>row.from_app==='wf'&&row.to_app==='rm'&&row.kind==='task.upsert'],
  ['akatsuki_replies',{p_app:'rm',p_limit:1000},row=>row.from_app==='rm'&&row.to_app==='wf'&&['task.done','task.skipped'].includes(row.kind)],
 ]){
  const response=await fetch(context.origin+'/rpc/'+name,{method:'POST',headers:{Authorization:'Bearer '+context.signed(context.owner),'Content-Type':'application/json'},
   body:JSON.stringify(args),redirect:'error',signal:AbortSignal.timeout(20000)});
  assert.equal(response.status,200);const rows=await response.json();assert.ok(Array.isArray(rows));assert.equal(rows.some(protectedRow),false,name+' still dispatched held work');
 }
 const report={...source,routines:plans.map(({name,signature,excerptHash,candidateHash,beforeBodyHash,afterBodyHash,predicate})=>
  ({name,signature,excerptHash,candidateHash,beforeBodyHash,afterBodyHash,predicate:predicate.trim()})),
  filteredBeforeLimit:true,metadataAndAclUnchanged:true,newRpcEndpoints:0,protectedHistoryUnchanged:true,
  quiescenceRequired:true,productionQualified:false};
 t?.diagnostic(JSON.stringify({minimumLegacyDispatchInstallation:report}));return report;
}

export async function legacyDispatchAcceptance(context){
 const {sql,owner,other,signed,origin,address,json,lit,t,protectedState}=context;
 const protectedBefore=protectedState();
 const requests=()=>sql("select coalesce(jsonb_agg(to_jsonb(r) order by seq),'[]') from public.akatsuki_requests r;");
 const before=requests(),seq=900000,replySeq=900002;
 assert.equal(sql('select count(*) from public.akatsuki_requests where seq in (900000,900001);'),'0');
 const rpc=async(name,args,actor=owner)=>{
  const response=await fetch(origin+'/rpc/'+name,{method:'POST',headers:{Authorization:'Bearer '+signed(actor),'Content-Type':'application/json'},
   body:JSON.stringify(args),redirect:'error',signal:AbortSignal.timeout(20000)});
  assert.equal(response.status,200);return response.json();
 };
 try{
  // Nonprotected test traffic is later than all held rows. LIMIT 1 would
  // otherwise starve it, so this proves filtering happens before pagination.
  sql(`insert into public.akatsuki_requests(seq,user_id,from_app,to_app,kind,src_addr,payload,idempotency_key,status,reply,reply_seq,delivered_at) values
   (${seq},${lit(owner)},'study','rm','session.completed',${json(address(seq))},'{}','synthetic-dispatch:pending','pending',null,null,null),
   (${seq+1},${lit(owner)},'rm','study','note',${json(address(seq+1))},'{}','synthetic-dispatch:reply','delivered','{"status":"applied"}',${replySeq},now());`);
  for(const args of [{p_app:'rm',p_limit:1},{p_app:'rm'}]){
   const rows=await rpc('akatsuki_consume',args);assert.deepEqual(rows.map(row=>row.seq),[seq]);
   assert.equal(rows[0].kind,'session.completed');assert.equal(rows[0].status,'pending');
  }
  for(const args of [{p_app:'rm',p_limit:1,p_since:0},{p_app:'rm',p_since:0}]){
   const rows=await rpc('akatsuki_replies',args);assert.deepEqual(rows.map(row=>row.seq),[seq+1]);
   assert.equal(rows[0].kind,'note');assert.equal(rows[0].reply_seq,replySeq);
  }
  assert.deepEqual(await rpc('akatsuki_replies',{p_app:'rm',p_kind:'task.done',p_since:0}),[]);
  assert.deepEqual(await rpc('akatsuki_replies',{p_app:'rm',p_kind:'note',p_since:replySeq}),[]);
  assert.deepEqual(await rpc('akatsuki_consume',{p_app:'rm'},other),[]);
  assert.deepEqual(await rpc('akatsuki_replies',{p_app:'rm'},other),[]);
  assert.equal(protectedState(),protectedBefore);
 }finally{
  // Remove only these synthetic probes before the old browser is reopened.
  sql("delete from public.akatsuki_requests where user_id="+lit(owner)+" and ((seq=900000 and idempotency_key='synthetic-dispatch:pending') or (seq=900001 and idempotency_key='synthetic-dispatch:reply'));");
 }
 assert.equal(requests(),before,'Dispatch reads changed retained request rows');
 const report={signedReadCases:8,filterBeforeLimitOne:true,defaultLimitsPreserved:true,
  unrelatedPendingAndReplyVisible:true,replyCursorSemanticsPreserved:true,ownerIsolation:true,
  allRequestRowsPreserved:true,productionQualified:false};
 t?.diagnostic(JSON.stringify({minimumLegacyDispatchOrdering:report}));return report;
}
