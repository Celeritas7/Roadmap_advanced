// Render only an owned disposable delta; never a hosted installer.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
export async function serverJournalDelta(){
 const old=await readFile(new URL('../../checked-actions/component.sql',import.meta.url),'utf8');
 assert.equal(blob(old),'2d568b450312753b208ec0b241146dcb31a85766');
 const match=[...old.matchAll(/create function ga_private\.rm_min_command_journal\(p_actor uuid,q public\.akatsuki_requests\) returns boolean\nlanguage plpgsql security definer set search_path='' set timezone='UTC' as \$journal\$([\s\S]*?)\$journal\$;/g)];
 assert.equal(match.length,1);
 const component=await readFile(new URL('./component.sql',import.meta.url),'utf8');
 return "begin;\nset local search_path='';\nset local timezone='UTC';\nset local lock_timeout='3s';\nset local statement_timeout='30s';\n"+
 "do $guard$ begin\n"+
 " if current_database()<>'rm_min_fixture' or current_user<>'postgres' or session_user<>'postgres'\n"+
 " or current_setting('server_version_num')::int<>170006 or current_setting('rm_wf_server_journal.fixture',true) is distinct from 'synthetic-only'\n"+
 " or to_regclass('ga_private.rm_min_commands') is null or to_regclass('public.weekly_focus_entries') is null\n"+
 " or to_regclass('ga_private.rm_wf_server_receipts') is not null or to_regprocedure('public.ga_weekly_focus_apply_roadmap_command(bigint,text)') is not null\n"+
 " or exists(select from pg_roles where rolname='rm_wf_command_writer')\n"+
 " or exists(select from ga_private.rm_min_commands)\n"+
 " then raise exception 'RM_WF_SERVER_JOURNAL_DISPOSABLE_ONLY';end if;\n"+
 " if not exists(select from pg_proc where oid='ga_private.rm_min_command_journal(uuid,public.akatsuki_requests)'::regprocedure and proowner='postgres'::regrole and prosecdef and proconfig=array['search_path=\"\"','TimeZone=UTC']::text[] and prosrc=$prior_body$"+match[0][1]+"$prior_body$)\n"+
 " then raise exception 'RM_WF_JOURNAL_SOURCE_DRIFT';end if;\n"+
 "end $guard$;\n"+component+"\n"+
 "do $post$ begin\n"+
 " if not exists(select from pg_roles where rolname='rm_wf_command_writer' and not rolcanlogin and not rolinherit and not rolsuper and not rolbypassrls and not rolcreaterole and not rolcreatedb and not rolreplication)\n"+
 " or (select count(*) from pg_auth_members where roleid='rm_wf_command_writer'::regrole or member='rm_wf_command_writer'::regrole)<>1\n"+
 " or not exists(select from pg_auth_members where roleid='rm_wf_command_writer'::regrole and member='postgres'::regrole and grantor='rm_fixture_admin'::regrole and admin_option and not set_option and not inherit_option)\n"+
 " or pg_has_role('postgres','rm_wf_command_writer','SET') or pg_has_role('postgres','rm_wf_command_writer','USAGE')\n"+
 " or has_schema_privilege('rm_wf_command_writer','public','CREATE') or has_schema_privilege('rm_wf_command_writer','ga_private','CREATE') or has_schema_privilege('rm_wf_command_writer','auth','USAGE')\n"+
 " or has_any_column_privilege('rm_min_writer','public.weekly_focus_entries','SELECT,INSERT,UPDATE,REFERENCES')\n"+
 " or has_table_privilege('rm_wf_command_writer','public.weekly_focus_entries','INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES,MAINTAIN')\n"+
 " or not has_column_privilege('rm_wf_command_writer','public.weekly_focus_entries','payload','UPDATE') or not has_column_privilege('rm_wf_command_writer','public.weekly_focus_entries','updated_at','UPDATE')\n"+
 " or has_column_privilege('rm_wf_command_writer','public.weekly_focus_entries','item_key','UPDATE') or has_column_privilege('rm_wf_command_writer','public.weekly_focus_entries','board_id','UPDATE') or has_column_privilege('rm_wf_command_writer','public.weekly_focus_entries','user_id','UPDATE')\n"+
 " or has_table_privilege('rm_wf_command_writer','public.akatsuki_requests','INSERT,UPDATE,DELETE,TRUNCATE') or has_sequence_privilege('rm_wf_command_writer','public.akatsuki_seq','USAGE,UPDATE')\n"+
 " or has_table_privilege('authenticated','ga_private.rm_wf_server_receipts','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')\n"+
 " or not has_function_privilege('authenticated','public.ga_weekly_focus_apply_roadmap_command(bigint,text)','EXECUTE') or has_function_privilege('anon','public.ga_weekly_focus_apply_roadmap_command(bigint,text)','EXECUTE')\n"+
 " then raise exception 'RM_WF_JOURNAL_AUTHORITY_DRIFT';end if;\nend $post$;\ncommit;\n";
}
