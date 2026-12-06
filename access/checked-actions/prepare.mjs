// Exact-source disposable delta. Never connects to a database or rewrites a
// production installer. The original managed fixture remains the baseline.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {render} from '../minimum-closure/managed-authority.mjs';
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const exact=(s,a,b)=>{assert.equal(s.split(a).length,2,'Checked action anchor changed');return s.replace(a,()=>b)};
export async function actionDelta(){
 const original=await readFile(new URL('../minimum-enabled/enabled-fixture.sql',import.meta.url),'utf8');
 assert.equal(blob(original),'996aacf70e165325fd3414a4262d8c409837ed72');
 const managed=await readFile(new URL('../minimum-closure/managed-authority.mjs',import.meta.url),'utf8');
 assert.equal(blob(managed),'2c0e85129c8a0c72bc6edc12ad779fb3b12a9746');
 const baseline=render(original);
 function extract(name,tag){
  const start=baseline.indexOf('create function ga_private.'+name+'('),end=baseline.indexOf('end $'+tag+'$;',start);
  assert.ok(start>=0&&end>start);
  return baseline.slice(start,end+('end $'+tag+'$;').length);
 }
 const oldFence=extract('rm_min_fence','fence'),oldValidate=extract('rm_min_validate','validate');
 let fence=exact(oldFence,'declare blocked boolean:=false;','declare blocked boolean:=false;decision integer:=0;');
 fence=exact(fence," elsif tg_relid='public.akatsuki_requests'::regclass then",` elsif tg_relid='public.akatsuki_requests'::regclass then
  if (tg_op<>'INSERT' and old.from_app='rm' and old.to_app='wf' and old.kind in ('task.done','task.skipped'))
   or (tg_op<>'DELETE' and new.from_app='rm' and new.to_app='wf' and new.kind in ('task.done','task.skipped')) then
   if current_user='authenticated' and tg_op<>'DELETE' then
    if tg_op='INSERT' then
     decision:=ga_private.rm_min_command_guard(tg_op,null::public.akatsuki_requests,new);
    else
     decision:=ga_private.rm_min_command_guard(tg_op,old,new);
    end if;
    if decision=1 then return new;elsif decision=2 then return old;end if;
   end if;
   raise exception 'RM_MIN_CHECKED_WRITER_REQUIRED' using errcode='42501';
  end if;`);
 let validate=exact(oldValidate,
  "and (q.src_addr<>s.address or q.seq<s.first_seq or q.from_app<>'wf' or q.to_app<>'rm' or q.kind<>'task.upsert'))",
  `and (q.src_addr<>s.address or q.seq<s.first_seq or
   ((q.from_app<>'wf' or q.to_app<>'rm' or q.kind<>'task.upsert')
    and not ga_private.rm_min_command_matches(p_actor,q,s.id))))`);
 const component=await readFile(new URL('./component.sql',import.meta.url),'utf8');
 const guard=`do $guard$ begin
 if current_database()<>'rm_min_fixture' or current_user<>'postgres' or session_user<>'postgres'
 or current_setting('server_version_num')::int<>170006
 or current_setting('rm_checked_actions.fixture',true) is distinct from 'synthetic-only'
 or to_regclass('ga_private.rm_min_commands') is not null
 or to_regclass('public.weekly_focus_entries') is null
 or to_regclass('public.roadmap_suggestions') is null
 or to_regprocedure('public.ga_roadmap_minimum_snapshot()') is null
 or not exists(select from pg_auth_members where roleid='rm_min_writer'::regrole and member='postgres'::regrole
 and grantor='rm_fixture_admin'::regrole and admin_option and not set_option and not inherit_option)
 or pg_has_role('postgres','rm_min_writer','SET') or pg_has_role('postgres','rm_min_writer','USAGE')
 then raise exception 'RM_CHECKED_ACTIONS_DISPOSABLE_ONLY';end if;
 if (select prosrc from pg_proc where oid='ga_private.rm_min_fence()'::regprocedure)
  is distinct from $old_fence$${oldFence.split('as $fence$')[1].split('$fence$;')[0]}$old_fence$
 or (select prosrc from pg_proc where oid='ga_private.rm_min_validate(uuid,bigint)'::regprocedure)
  is distinct from $old_validate$${oldValidate.split('as $validate$')[1].split('$validate$;')[0]}$old_validate$
 then raise exception 'RM_CHECKED_ACTIONS_SOURCE_DRIFT';end if;
end $guard$;`;
 return `begin;
set local search_path='';
set local lock_timeout='3s';
set local statement_timeout='30s';
${guard}
${component}
${fence.replace('create function','create or replace function')}
grant rm_min_writer to postgres with set true, inherit false granted by postgres;
grant create on schema ga_private to rm_min_writer;
set local role rm_min_writer;
${validate.replace('create function','create or replace function')}
reset role;
revoke create on schema ga_private from rm_min_writer;
revoke rm_min_writer from postgres granted by postgres;
do $post$ begin
 if (select count(*) from pg_auth_members where roleid='rm_min_writer'::regrole or member='rm_min_writer'::regrole)<>1
 or pg_has_role('postgres','rm_min_writer','SET') or pg_has_role('postgres','rm_min_writer','USAGE')
 or has_schema_privilege('rm_min_writer','public','CREATE') or has_schema_privilege('rm_min_writer','ga_private','CREATE')
 or has_schema_privilege('rm_min_writer','auth','USAGE')
 or has_any_column_privilege('rm_min_writer','public.weekly_focus_entries','SELECT,INSERT,UPDATE,REFERENCES')
 or has_table_privilege('authenticated','ga_private.rm_min_commands','SELECT,INSERT,UPDATE,DELETE')
 or not has_function_privilege('authenticated','public.ga_roadmap_prepare_action(uuid,uuid,bigint,text,text,text)','EXECUTE')
 or has_function_privilege('anon','public.ga_roadmap_prepare_action(uuid,uuid,bigint,text,text,text)','EXECUTE')
 then raise exception 'RM_CHECKED_ACTIONS_AUTHORITY_DRIFT';end if;
end $post$;
commit;`;
}
