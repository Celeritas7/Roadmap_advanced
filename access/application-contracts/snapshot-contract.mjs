// A single read-only application snapshot route, mechanically derived from
// the qualified disposable projection. This renderer cannot install anything.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {minimumProjectionSql} from '../minimum-enabled/projection-fixture.mjs';
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const sha=s=>createHash('sha256').update(s).digest('hex');
const exact=(s,a,b)=>{assert.equal(s.split(a).length,2,'Projection source anchor drift');return s.replace(a,()=>b)};
const pins={
 'minimum-enabled/projection-fixture.mjs':'8c1dbe12f5ea21655b47500e5fcd77e1f676c811',
 'mirror-visibility/projection-fixture.sql':'8d183800b85d23f906be334af05eafb15db2e58c',
 'minimum-closure/managed-authority.mjs':'2c0e85129c8a0c72bc6edc12ad779fb3b12a9746',
};
export const signature='public.ga_roadmap_minimum_snapshot()';
export async function snapshotBody(){
 for(const [path,pin] of Object.entries(pins))assert.equal(blob(await readFile(new URL('../'+path,import.meta.url),'utf8')),pin,path);
 const source=await minimumProjectionSql();
 const start=' with\n tasks as materialized (',end=' return result;\nend $visibility$;';
 assert.equal(source.split(start).length,2);assert.equal(source.split(end).length,2);
 let assessment=source.slice(source.indexOf(start),source.indexOf(end));
 assessment=exact(assessment,'end into result from coverage c;','end into review from coverage c;');
 assessment=exact(assessment,'if result is null or octet_length(result::text)>2097152 then','if review is null or octet_length(review::text)>2097152 then');
 const tailStart=" select coalesce(jsonb_agg(to_jsonb(t) order by t.id),'[]') into tasks",tailEnd='end $snapshot$;';
 assert.equal(source.split(tailStart).length,2);assert.equal(source.split(tailEnd).length,2);
 let tail=source.slice(source.indexOf(tailStart),source.indexOf(tailEnd)+tailEnd.length);
 tail=exact(tail,' into tasks\n',' into task_rows\n');
 tail=exact(tail,'jsonb_array_length(tasks)>5000 or jsonb_array_length(tasks)','jsonb_array_length(task_rows)>5000 or jsonb_array_length(task_rows)');
 tail=exact(tail,"'complete',true,'tasks',tasks,","'complete',true,'tasks',task_rows,");
 // Same statement snapshot and identical visibility tests; no second exposed
 // visibility route. Actor and role-scoped RLS use the existing verified bridge.
 const sql=`create function ${signature} returns jsonb
language plpgsql stable security definer set search_path='' set timezone='UTC' as $snapshot$
declare actor uuid:=ga_private.rm_min_actor();review jsonb;task_rows jsonb;result jsonb;
begin
${assessment}${tail}
revoke all on function ${signature} from public,anon,authenticated,service_role,authenticator,cp_excel_owner;
grant execute on function ${signature} to authenticated;
grant rm_min_writer to postgres with set true, inherit false granted by postgres;
grant create on schema public to rm_min_writer;
alter function ${signature} owner to rm_min_writer;
revoke create on schema public from rm_min_writer;
revoke rm_min_writer from postgres granted by postgres;
`;
 assert.doesNotMatch(sql,/auth\.(?:uid|jwt|users)/);
 assert.doesNotMatch(sql,/ga_roadmap_mirror_visibility\(/);
 return {sql,sha256:sha(sql),routes:[signature],sourcePins:pins};
}
const fixtureGuard=`do $fixture$ begin
 if current_database()<>'rm_min_fixture' or current_user<>'postgres' or session_user<>'postgres'
 or current_setting('server_version_num')::int<>170006
 or current_setting('rm_app_contract.fixture',true) is distinct from 'synthetic-only'
 or to_regprocedure('ga_private.rm_min_actor()') is null
 or to_regprocedure('public.ga_roadmap_receive_task_event(bigint)') is null
 or to_regprocedure('public.ga_roadmap_minimum_snapshot()') is not null
 or to_regprocedure('public.ga_roadmap_mirror_visibility()') is not null
 or not exists(select from pg_auth_members where roleid='rm_min_writer'::regrole and member='postgres'::regrole
  and grantor='rm_fixture_admin'::regrole and admin_option and not set_option and not inherit_option)
 or (select count(*) from pg_auth_members where roleid='rm_min_writer'::regrole or member='rm_min_writer'::regrole)<>1
 or pg_has_role('postgres','rm_min_writer','SET') or pg_has_role('postgres','rm_min_writer','USAGE')
 or has_schema_privilege('rm_min_writer','public','CREATE')
 or has_schema_privilege('rm_min_writer','auth','USAGE')
 then raise exception 'RM_APP_CONTRACT_DISPOSABLE_ONLY';end if;
end $fixture$;`;
export const snapshotPostcondition=`do $post$ begin
 if not exists(select from pg_proc where oid='${signature}'::regprocedure and proowner='rm_min_writer'::regrole
  and prosecdef and provolatile='s' and pronargs=0 and proconfig=array['search_path=""','TimeZone=UTC'])
 or not has_function_privilege('authenticated','${signature}','EXECUTE')
 or exists(select from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
  where p.oid='${signature}'::regprocedure and (a.grantee not in ('authenticated'::regrole::oid,'rm_min_writer'::regrole::oid)
   or a.grantor<>p.proowner or a.privilege_type<>'EXECUTE' or a.grantee='authenticated'::regrole and a.is_grantable))
 or (select count(*) from pg_auth_members where roleid='rm_min_writer'::regrole or member='rm_min_writer'::regrole)<>1
 or not exists(select from pg_auth_members where roleid='rm_min_writer'::regrole and member='postgres'::regrole
  and grantor='rm_fixture_admin'::regrole and admin_option and not set_option and not inherit_option)
 or pg_has_role('postgres','rm_min_writer','SET') or pg_has_role('postgres','rm_min_writer','USAGE')
 or has_schema_privilege('rm_min_writer','public','CREATE') or has_schema_privilege('rm_min_writer','ga_private','CREATE')
 or has_schema_privilege('rm_min_writer','auth','USAGE') or has_function_privilege('rm_min_writer','auth.uid()','EXECUTE')
 or has_any_column_privilege('rm_min_writer','auth.users','SELECT')
 then raise exception 'RM_APP_CONTRACT_AUTHORITY_DRIFT';end if;
end $post$;`;
export async function disposableSnapshotSql(){
 const {sql}=await snapshotBody();
 return 'begin;\nset local search_path=\'\';\nset local lock_timeout=\'3s\';\nset local statement_timeout=\'30s\';\n'+fixtureGuard+'\n'+sql+snapshotPostcondition+'\ncommit;\n';
}
export const disposableSnapshotInverse=`begin;
set local search_path='';
set local lock_timeout='3s';
do $fixture$ begin
 if current_database()<>'rm_min_fixture' or current_user<>'postgres' or session_user<>'postgres'
 or current_setting('server_version_num')::int<>170006
 or current_setting('rm_app_contract.fixture',true) is distinct from 'synthetic-only'
 then raise exception 'RM_APP_CONTRACT_DISPOSABLE_ONLY';end if;
end $fixture$;
${snapshotPostcondition}
grant rm_min_writer to postgres with set true, inherit false granted by postgres;
set local role rm_min_writer;
drop function ${signature} restrict;
reset role;
revoke rm_min_writer from postgres granted by postgres;
commit;`;
