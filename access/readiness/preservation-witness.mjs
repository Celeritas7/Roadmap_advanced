// RM-A5 preservation rehearsal: SELECT-only witness, never an installer.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {parseReconciliationJson} from '../acceptance/reconciliation-json.mjs';

const protocol='rm-a5-preservation-witness-v1';
const limits=Object.freeze({links:241,candidates:69,folders:4,maxTasks:20000,maxEvents:20000});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const digest=/^[0-9a-f]{64}$/;
const sha=value=>createHash('sha256').update(value).digest('hex');
const fail=()=>{throw new Error('RM_A5_PRESERVATION_WITNESS_REFUSED')};
const exact=(value,keys)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const isId=value=>typeof value==='string'&&uuid.test(value);
const isDigest=value=>typeof value==='string'&&digest.test(value);
const authority=Object.freeze({productionQualified:false,installationAuthorized:false,pairAdmissionAuthorized:false,
  receiptCreationAuthorized:false,cleanupAuthorized:false,activationAuthorized:false});
export function validatePreservationScope(value){
  if(!exact(value,['mode','owner_id','link_ids','candidate_ids','folder_ids'])||value.mode!=='legacy'||!isId(value.owner_id))fail();
  const result={mode:'legacy',owner_id:value.owner_id};
  for(const [key,count] of [['link_ids',limits.links],['candidate_ids',limits.candidates],['folder_ids',limits.folders]]){
    const ids=value[key];
    if(!Array.isArray(ids)||ids.length!==count||!ids.every(isId)||new Set(ids).size!==count)fail();
    result[key]=[...ids].sort();
  }
  if(result.candidate_ids.some(id=>result.folder_ids.includes(id)))fail();
  return result;
}
export const preservationScopeDigest=value=>sha(JSON.stringify(validatePreservationScope(value)));
const lit=value=>"'"+String(value).replaceAll("'","''")+"'";
const hash=value=>"encode(sha256(convert_to(("+value+")::text,'UTF8')),'hex')";
const rows=(table,order)=>"(select coalesce(jsonb_agg(to_jsonb(r) order by "+order+"),'[]'::jsonb) from "+table+" r)";
const marker='RM_A5_PRESERVATION:';
const flags="'productionQualified',false,'installationAuthorized',false,'pairAdmissionAuthorized',false,'receiptCreationAuthorized',false,'cleanupAuthorized',false,'activationAuthorized',false";

// Pure rendering. The input scope is private. Never publish rendered real scope,
// run against a hosted database, or interpret a digest as an authorization.
export function renderPreservationWitness(value){
  const scope=validatePreservationScope(value),scopeDigest=preservationScopeDigest(scope);
  return `begin isolation level repeatable read read only;
set local search_path=pg_catalog;
set local timezone='UTC';
set local datestyle='ISO,YMD';
set local standard_conforming_strings=on;
set local statement_timeout='30s';
set local lock_timeout='2s';
with input as (select ${lit(JSON.stringify(scope))}::jsonb value),
owner_scope as (
 select i.value,u.id owner_id from input i join auth.users u on u.id=(i.value->>'owner_id')::uuid
 where current_user='postgres' and session_user='postgres'
 and current_setting('server_version_num')::int/10000=17
 and current_setting('transaction_read_only')='on' and current_setting('transaction_isolation')='repeatable read'
 and u.email_confirmed_at is not null and u.is_anonymous is false
),
tasks as materialized (select t.* from public.roadmap_tasks t join owner_scope s on t.user_id=s.owner_id order by t.id limit 20001),
links as materialized (select l.* from public.akatsuki_links l join owner_scope s on l.user_id=s.owner_id
 where l.a_app='wf' and l.b_app='rm' order by l.id limit 242),
events as materialized (select e.* from public.akatsuki_requests e join owner_scope s on e.user_id=s.owner_id
 where (e.from_app='wf' and e.to_app='rm' and e.kind='task.upsert') or
 (e.from_app='rm' and e.to_app='wf' and e.kind='task.done') order by e.seq limit 20001),
candidates as materialized (select t.* from tasks t where coalesce(t.tags,'{}')&&array['wf','orphaned','wf-orphan']
 and not exists(select 1 from links l where l.b_addr=jsonb_build_object('id',t.id))),
roots as materialized (select t.* from tasks t join owner_scope s on true
 where s.value->'folder_ids' ? t.id::text and t.kind='group' and t.parent_id is null),
targets as materialized (select t.* from tasks t join links l on l.b_addr=jsonb_build_object('id',t.id)
 where t.kind='task' and 'wf'=any(coalesce(t.tags,'{}'))),
coverage as (
 select s.* from owner_scope s
 where (select count(*) from tasks)<=20000 and (select count(*) from events)<=20000
 and (select count(*) from links)=241 and (select count(*) from candidates)=69 and (select count(*) from roots)=4
 and (select count(*) from targets)=241 and (select count(distinct id) from targets)=241
 and not exists(select 1 from links l where not(s.value->'link_ids' ? l.id::text))
 and not exists(select 1 from candidates c where not(s.value->'candidate_ids' ? c.id::text))
 and not exists(select 1 from links l where not exists(select 1 from events e where e.seq=l.seq and e.from_app='wf' and e.to_app='rm' and e.kind='task.upsert'))
)
select '${marker}'||(case when exists(select 1 from coverage) then jsonb_build_object(
 'protocol','${protocol}','status','HOLD_PRESERVATION_WITNESS_ONLY','scopeDigest','${scopeDigest}',
 'counts',jsonb_build_object('tasks',(select count(*) from tasks),'links',241,'candidates',69,'folders',4,'events',(select count(*) from events)),
 'fingerprints',jsonb_build_object(
 'tasks',${hash(rows('tasks','r.id'))},'links',${hash(rows('links','r.id'))},
 'candidates',${hash(rows('candidates','r.id'))},'folders',${hash(rows('roots','r.id'))},
 'events',${hash(rows('events','r.seq'))}),${flags})
 else jsonb_build_object('protocol','${protocol}','status','HOLD_SCOPE_OR_COVERAGE','scopeDigest','${scopeDigest}',${flags}) end)::text;
rollback;
`;
}

export function parsePreservationWitness(output,scope){
  if(typeof output!=='string'||Buffer.byteLength(output)>65536)fail();
  const lines=output.trim().split(/\r?\n/);
  const single=lines.length===1;
  // Accept only the row-only adapter or exact psql command framing.
  if(!single&&(lines.length!==9||lines[0]!=='BEGIN'||lines.slice(1,7).some(x=>x!=='SET')||lines[8]!=='ROLLBACK'))fail();
  const line=lines[single?0:7];
  if(!line.startsWith(marker))fail();
  const raw=line.slice(marker.length);
  parseReconciliationJson(raw); // rejects duplicate keys, excessive depth and malformed JSON
  const report=JSON.parse(raw);
  const keys=['protocol','status','scopeDigest',...Object.keys(authority)];
  if(report?.protocol!==protocol||report.scopeDigest!==preservationScopeDigest(scope)||
    Object.keys(authority).some(k=>report[k]!==false))fail();
  if(report.status==='HOLD_SCOPE_OR_COVERAGE'){
    if(!exact(report,keys))fail();
    return report;
  }
  if(report.status!=='HOLD_PRESERVATION_WITNESS_ONLY'||!exact(report,[...keys,'counts','fingerprints']))fail();
  const groups=['tasks','links','candidates','folders','events'];
  if(!exact(report.counts,groups)||!exact(report.fingerprints,groups)||groups.some(k=>!isDigest(report.fingerprints[k])))fail();
  const c=report.counts;
  if(c.links!==limits.links||c.candidates!==limits.candidates||c.folders!==limits.folders||
    !Number.isSafeInteger(c.tasks)||c.tasks<314||c.tasks>limits.maxTasks||
    !Number.isSafeInteger(c.events)||c.events<241||c.events>limits.maxEvents)fail();
  return report;
}
export function comparePreservationWitnesses(beforeOutput,afterOutput,scope){
  const before=parsePreservationWitness(beforeOutput,scope),after=parsePreservationWitness(afterOutput,scope);
  const complete=before.status==='HOLD_PRESERVATION_WITNESS_ONLY'&&after.status==='HOLD_PRESERVATION_WITNESS_ONLY';
  const changed=complete?Object.keys(before.counts).filter(k=>before.counts[k]!==after.counts[k]||before.fingerprints[k]!==after.fingerprints[k]):[];
  const unchanged=complete&&changed.length===0&&isDeepStrictEqual(before,after);
  return Object.freeze({protocol,status:unchanged?'PRESERVATION_OBSERVATION_MATCH':'HOLD_PRESERVATION_DRIFT_OR_COVERAGE',
    complete,unchanged,changedGroups:changed,scopeDigest:preservationScopeDigest(scope),...authority});
}
