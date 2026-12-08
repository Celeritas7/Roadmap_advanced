// Exact published history function on deliberately synthetic dependencies.
// No hosted catalog binding, history-policy change, or production installer.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {join,resolve} from 'node:path';
import {wfRevision} from '../server-journal/source.mjs';

export const historyProvenance=Object.freeze({
 repository:'Weekly_focus',referenceRevision:'ff49e530615c8c614002a6f820f326d6cfd4ab58',
 path:'migrations/20261015_01_wf_keep_history_records_always.sql',
 blob:'95e7d4b1b7924a3d74f811d804e6fd97a76c67ac',
 bodySha256:'7194daefa9abf0dff8faec331724cf2e35a470312985c4d6caa51e366d9fe319',
 checkoutRevision:wfRevision,syntheticTableAndTrigger:true,actualTriggerBinding:false,
 actualOwnerGuardBinding:false,actualDependencyClosure:false,installationAuthorized:false
});
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const sha=s=>createHash('sha256').update(s).digest('hex');
const copy=v=>JSON.parse(JSON.stringify(v));

export async function historySetup({op,admin,lit,json,a,b}){
 const root=resolve(process.env.RM_A5C_WEEKLY_FOCUS_PHASE3B_ROOT??'missing');
 assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),wfRevision);
 const source=await readFile(join(root,historyProvenance.path),'utf8');
 assert.equal(blob(source),historyProvenance.blob);
 const declarations=[...source.matchAll(/create or replace function public\.wf_keep_history\(\)[\s\S]*?as \$function\$([\s\S]*?)\$function\$;/g)];
 assert.equal(declarations.length,1);
 assert.equal(sha(declarations[0][1].replaceAll('\r','')),historyProvenance.bodySha256);
 // This preceding published migration documents the unchanged trigger name,
 // event and timing. It does not provide an actual captured trigger definition.
 const earlier=await readFile(join(root,'migrations/20261013_01_wf_keep_history_merged.sql'),'utf8');
 assert.equal(blob(earlier),'a8191da43b1b006082cf39ed34ee14999a4d973c');
 assert.ok(earlier.includes('triggers wf_hist_entries / wf_hist_inv (BEFORE UPDATE OR'));
 assert.ok(earlier.includes('DELETE; wf_hist_entries fires after akatsuki_wf_owner_guard)'));
 op(`begin;
do $fixture$ begin
 if current_database()<>'rm_min_fixture' or current_user<>'postgres' or session_user<>'postgres'
 or current_setting('server_version_num')::int<>170006
 or to_regclass('ga_private.rm_wf_server_receipts') is null
 or to_regclass('public.weekly_focus_history') is not null
 or to_regprocedure('public.wf_keep_history()') is not null
 or exists(select from pg_trigger where tgrelid='public.weekly_focus_entries'::regclass and tgname='wf_hist_entries')
 then raise exception 'RM_CALLER_HISTORY_DISPOSABLE_ONLY';end if;
end $fixture$;
create table public.weekly_focus_history(
 id bigint generated always as identity primary key,tbl text not null,user_id uuid not null,
 board_id text not null,item_key text not null,old_payload jsonb not null,saved_at timestamptz not null default now());
alter table public.weekly_focus_history enable row level security;
revoke all on public.weekly_focus_history from public,anon,authenticated,service_role;
revoke all on sequence public.weekly_focus_history_id_seq from public,anon,authenticated,service_role;
grant select on public.weekly_focus_history to authenticated;
create policy rm_fixture_history_owner_read on public.weekly_focus_history for select to authenticated using(user_id=auth.uid());
${declarations[0][0]}
revoke all on function public.wf_keep_history() from public,anon,authenticated,service_role;
create trigger wf_hist_entries before update or delete on public.weekly_focus_entries
 for each row execute function public.wf_keep_history();
commit;`);
 let serial=0;
 const allowedOwner=owner=>assert.ok(owner===a||owner===b,'Synthetic history owner required');
 const where=scope=>Object.entries(scope).map(([key,value])=>{
  assert.ok(['owner','board','item'].includes(key));
  return ({owner:'user_id',board:'board_id',item:'item_key'})[key]+'='+lit(value);
 }).join(' and ')||'true';
 const witness=(scope={})=>({scope:copy(scope),...JSON.parse(op(`select jsonb_build_object(
 'rows',(select coalesce(jsonb_agg(to_jsonb(h) order by id),'[]') from public.weekly_focus_history h where ${where(scope)}),
 'sequence',(select jsonb_build_array(last_value,is_called) from public.weekly_focus_history_id_seq),
 'function',(select jsonb_build_array(pg_get_userbyid(proowner),prosecdef,proconfig,proacl,
 encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')) from pg_proc where oid='public.wf_keep_history()'::regprocedure),
 'trigger',(select jsonb_build_array(pg_get_triggerdef(oid),tgenabled) from pg_trigger
 where tgrelid='public.weekly_focus_entries'::regclass and tgname='wf_hist_entries'));`))});
 function insert(owner,board,item,payload,age){
  allowedOwner(owner);
  return JSON.parse(op('insert into public.weekly_focus_history(tbl,user_id,board_id,item_key,old_payload,saved_at) values('+[
   lit('weekly_focus_entries'),lit(owner),lit(board),lit(item),json(payload),"now()-interval '"+age+"'"
  ].join(',')+') returning to_jsonb(weekly_focus_history);'));
 }
 function seedCase({owner,board,item,payload}){
  allowedOwner(owner);assert.equal(witness({owner,board,item}).rows.length,0);
  const tag=++serial,foreign=owner===a?b:a;
  op('insert into public.weekly_focus_history(tbl,user_id,board_id,item_key,old_payload,saved_at) select '+[
   lit('weekly_focus_entries'),lit(owner)+'::uuid',lit(board),lit(item),
   "jsonb_build_object('synthetic_history_case',"+tag+",'older_snapshot',n)","now()-interval '11 minutes'"
  ].join(',')+' from generate_series(1,20) n order by n;');
  const kept=insert(owner,board,'__fixture_kept:'+tag,{sentinel:'within existing retention'},'1 day');
  const expired=insert(owner,board,'__fixture_expired:'+tag,{sentinel:'existing policy must prune'},'31 days');
  const foreignKept=insert(foreign,board,'__fixture_foreign:'+tag,{sentinel:'foreign owner even when aged'},'31 days');
  return {owner,board,item,payload:copy(payload),kept,expired,foreignKept,before:witness()};
 }
 function assertFirstChange(test,previousPayload=test.payload){
  const after=witness(),same=row=>row.user_id===test.owner&&row.board_id===test.board&&row.item_key===test.item;
  const prior=test.before.rows.filter(same),current=after.rows.filter(same);
  assert.equal(prior.length,20);assert.equal(current.length,20,'Existing per-key cap must still apply');
  assert.deepEqual(current.slice(0,-1),prior.slice(1),'Only the oldest scoped snapshot may be evicted');
  assert.deepEqual(current.at(-1).old_payload,previousPayload,'The actual previous row must be snapshotted');
  assert.equal(current.at(-1).tbl,'weekly_focus_entries');
  assert.ok(current.at(-1).id>prior.at(-1).id);
  assert.ok(!after.rows.some(row=>row.id===test.expired.id),'Existing per-user age policy must still apply');
  for(const expected of [test.kept,test.foreignKept])assert.deepEqual(after.rows.find(row=>row.id===expected.id),expected);
  assert.deepEqual(after.rows.filter(row=>row.user_id!==test.owner),test.before.rows.filter(row=>row.user_id!==test.owner));
  assert.deepEqual(after.function,test.before.function);assert.deepEqual(after.trigger,test.before.trigger);
  return after;
 }
 function seedReplaySentinel({owner,board,item}){
  return insert(owner,board,'__fixture_replay:'+ ++serial,{sentinel:'an extra trigger invocation would prune this',item},'31 days');
 }
 const assertReplayUnchanged=before=>assert.deepEqual(witness(before.scope),before,
  'Replay must not snapshot, prune history, advance its sequence, or alter the history function/trigger');
 function qualifyOrdinary(){
  const owner=a,board='synthetic-history-policy',item='app:history-policy-control';
  const payload={notes:'before ordinary CAS',subtasks:[{id:'history-control',t:'History control',done:false,lat:false,u:1}]};
  op('insert into public.weekly_focus_entries(user_id,board_id,item_key,payload) values('+[
   lit(owner),lit(board),lit(item),json(payload)].join(',')+');');
  const test=seedCase({owner,board,item,payload}),next={...payload,notes:'after an ordinary CAS'};
  const cas=(before,value)=>admin('begin;set local role authenticated;set local request.jwt.claims='+
   lit(JSON.stringify({sub:owner,role:'authenticated',is_anonymous:false}))+';update public.weekly_focus_entries set payload='+json(value)+
   ',updated_at=now() where '+where({owner,board,item})+' and payload='+json(before)+' returning item_key;commit;');
  assert.equal(cas(payload,next),item);assertFirstChange(test);
  // A real extra UPDATE, even with unchanged payload, invokes the existing
  // unconditional age prune. This is the positive control for checked retries.
  const sentinel=seedReplaySentinel({owner,board,item}),before=witness();
  assert.equal(cas(next,next),item);
  const after=witness();
  assert.deepEqual(after.rows,before.rows.filter(row=>row.id!==sentinel.id));
  assert.deepEqual(after.sequence,before.sequence);assert.deepEqual(after.function,before.function);assert.deepEqual(after.trigger,before.trigger);
  return {ordinaryCasSnapshotAndCap:true,existingOwnerAgePrune:true,foreignOwnerHistoryRetained:true,
   noOpUpdatePruneControl:true,actualTriggerBinding:false,actualDependencyClosure:false};
 }
 assert.equal(witness().function[4],historyProvenance.bodySha256);
 return {seedCase,witness,assertFirstChange,seedReplaySentinel,assertReplayUnchanged,qualifyOrdinary,provenance:historyProvenance};
}
