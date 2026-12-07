import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const before=await readFile(new URL('../checked-actions/component.sql',import.meta.url),'utf8');
assert.equal(blob(before),'2d568b450312753b208ec0b241146dcb31a85766');
const extract=(name,tag)=>{
 const start=before.indexOf('create function '+name+'('),end=before.indexOf('$'+tag+'$;',start);
 assert.ok(start>=0&&end>start);return before.slice(start,end+tag.length+3);
};
const old=extract('ga_private.rm_min_command_suggestion','suggestion');
const status=extract('public.ga_roadmap_action_status','status');
const oldBody=old.split('as $suggestion$')[1].split('$suggestion$;')[0];
const statusBody=status.split('as $status$')[1].split('$status$;')[0];
const anchor='where s.user_id=p_actor and s.id=p_suggestion and s.rm_task_id=p_task and s.task=p_address);';
assert.equal(old.split(anchor).length,2);
const live=old.replace('create function','create or replace function').replace(anchor,
 'where s.user_id=p_actor and s.id=p_suggestion and s.rm_task_id=p_task and s.task=p_address\n   and s.done_at is null and s.missed is distinct from true and (s.answer is null or s.answer=\'start\') and s.made_at<=now() and s.until>now());');
export async function suggestionDelta(){
 const component=await readFile(new URL('./component.sql',import.meta.url),'utf8');
 return `begin;
set local search_path='';
set local lock_timeout='3s';
set local statement_timeout='30s';
do $guard$ begin
 if current_database()<>'rm_min_fixture' or current_user<>'postgres' or session_user<>'postgres'
 or current_setting('server_version_num')::int<>170006
 or current_setting('rm_akatsuki_compat.fixture',true) is distinct from 'synthetic-only'
 or to_regclass('ga_private.rm_min_suggestion_receipts') is not null
 or to_regclass('ga_private.rm_min_commands') is null
 or pg_has_role('postgres','rm_min_writer','SET') or pg_has_role('postgres','rm_min_writer','USAGE')
 or (select prosrc from pg_proc where oid='ga_private.rm_min_command_suggestion(uuid,uuid,text,jsonb)'::regprocedure) is distinct from $old$${oldBody}$old$
 or (select prosrc from pg_proc where oid='public.ga_roadmap_action_status(uuid)'::regprocedure) is distinct from $old$${statusBody}$old$
 then raise exception 'RM_AKATSUKI_COMPAT_DISPOSABLE_ONLY';end if;
end $guard$;
${live}
${component}
do $post$ begin
 if pg_has_role('postgres','rm_min_writer','SET') or pg_has_role('postgres','rm_min_writer','USAGE')
 or has_schema_privilege('rm_min_writer','public','CREATE') or has_schema_privilege('rm_min_writer','auth','USAGE')
 or has_function_privilege('anon','public.ga_roadmap_confirm_action_suggestion(uuid,jsonb)','EXECUTE')
 or has_function_privilege('service_role','public.ga_roadmap_confirm_action_suggestion(uuid,jsonb)','EXECUTE')
 or has_table_privilege('authenticated','ga_private.rm_min_suggestion_receipts','SELECT,INSERT,UPDATE,DELETE')
 or has_table_privilege('rm_min_writer','public.roadmap_suggestions','INSERT,DELETE')
 or has_column_privilege('rm_min_writer','public.roadmap_suggestions','task','UPDATE')
 then raise exception 'RM_AKATSUKI_COMPAT_AUTHORITY_DRIFT';end if;
end $post$;
commit;`;
}
