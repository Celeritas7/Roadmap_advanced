// Disposable metadata postconditions for the observed operator profile.
// No hosted SQL, no exact Supabase event-trigger bodies, no production installer.
import assert from 'node:assert/strict';
const lit=s=>"'"+String(s).replaceAll("'","''")+"'";
const actors=['anon','authenticated','service_role','authenticator','cp_excel_owner','rm_min_writer'];
const functions=[
 ['ga_private.rm_min_request_actor()',true,'postgres',['rm_min_writer']],
 ['ga_private.rm_min_actor()',false,'rm_min_writer',[]],
 ['ga_private.rm_min_review_guard()',false,'postgres',[]],
 ['ga_private.rm_min_protected(uuid)',true,'postgres',['anon','authenticated','service_role','rm_min_writer']],
 ['ga_private.rm_min_fence()',false,'postgres',[]],
 ['ga_private.rm_min_validate(uuid,bigint)',false,'rm_min_writer',[]],
 ['ga_private.rm_native_actor_ok()',true,'postgres',['authenticated']],
 ['ga_private.rm_native_session_owner()',true,'postgres',[]],
 ['public.ga_roadmap_receive_task_event(bigint)',true,'rm_min_writer',['authenticated']],
 ['public.ga_roadmap_ack_task_event(bigint)',true,'rm_min_writer',['authenticated']],
 ['public.ga_roadmap_stream_next()',true,'rm_min_writer',['authenticated']],
 ['public.ga_roadmap_native_patch(jsonb)',false,'postgres',['authenticated']],
];
const legacy=['public.roadmap_start_session(uuid,text,text)','public.roadmap_complete_session(uuid,text,text,integer,jsonb,text)','public.akatsuki_consume(text,integer)','public.akatsuki_replies(text,text,bigint,integer)'];
const tables=['rm_min_roots','rm_min_sources','rm_min_permits','rm_min_pairs','rm_min_receipts'];
const list=a=>a.map(lit).join(',');
const oidList=a=>a.map(s=>'to_regprocedure('+lit(s)+')').join(',');
// Explicit scope: unchanged routine attributes and ACLs (including the four
// rewritten bodies' metadata), defaults, event-trigger identities/definitions,
// existing schemas, role attributes and memberships. New candidate objects
// are independently checked below. Do not hash application/Auth rows.
// Parse-tree source offsets in proargdefaults can change on CREATE OR
// REPLACE even when the callable default expressions are identical. For the
// four intentionally rewritten routines only, compare the deparsed complete
// arguments instead of raw parser bookkeeping. All other routines retain
// their full pg_proc metadata and body. Use the same empty search_path in
// every baseline and postcondition comparison.
const legacyOids=oidList(legacy);
const newPublicOids=oidList(functions.filter(x=>x[0].startsWith('public.')).map(x=>x[0]));
const routineMeta="case when p.oid in ("+legacyOids+") then (to_jsonb(p)-'prosrc'-'prosqlbody'-'proargdefaults')||jsonb_build_object('arguments',pg_get_function_arguments(p.oid),'result',pg_get_function_result(p.oid)) else to_jsonb(p) end";
// The receiver intentionally grants exactly one public-schema USAGE cell
// to the new writer. Remove only that cell from the preservation comparison;
// installedGuard must separately prove its exact grantor, scope and options.
// The fixture's public owner is pg_database_owner, not the operator name.
// Canonical ACL cell ordering is semantic, not storage order. Other schemas
// retain their complete original metadata.
const intendedPublicUsage="exists(select from pg_roles w where w.rolname='rm_min_writer' and w.oid=a.grantee) and a.grantor=n.nspowner and a.privilege_type='USAGE' and not a.is_grantable";
const schemaMeta="case when n.nspname='public' then (to_jsonb(n)-'nspacl')||jsonb_build_object('acl_cells',(select coalesce(jsonb_agg(jsonb_build_array(a.grantee,a.grantor,a.privilege_type,a.is_grantable) order by a.grantee,a.grantor,a.privilege_type,a.is_grantable),'[]') from aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a where not ("+intendedPublicUsage+"))) else to_jsonb(n) end";
const sectionSql={
 routines:"(select coalesce(jsonb_object_agg(n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')',encode(sha256(convert_to(("+routineMeta+")::text,'UTF8')),'hex')),'{}') from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname not in ('pg_catalog','information_schema','ga_private') and n.nspname not like 'pg_toast%' and n.nspname not like 'pg_temp%' and not exists(select from unnest(array["+newPublicOids+"]) x where x=p.oid))",
 defaults:"(select coalesce(jsonb_agg(to_jsonb(d) order by d.oid),'[]') from pg_default_acl d)",
 events:"(select coalesce(jsonb_agg(to_jsonb(e) order by e.oid),'[]') from pg_event_trigger e)",
 schemas:"(select coalesce(jsonb_object_agg(n.nspname,encode(sha256(convert_to(("+schemaMeta+")::text,'UTF8')),'hex')),'{}') from pg_namespace n where n.nspname not in ('ga_private','pg_catalog','information_schema') and n.nspname not like 'pg_temp%' and n.nspname not like 'pg_toast%')",
 roles:"(select jsonb_agg(to_jsonb(r)-'rolpassword' order by r.oid) from pg_roles r where r.rolname<>'rm_min_writer')",
 members:"(select coalesce(jsonb_agg(to_jsonb(m) order by m.roleid,m.member,m.grantor),'[]') from pg_auth_members m where not exists(select from pg_roles r where r.rolname='rm_min_writer' and r.oid in (m.roleid,m.member,m.grantor)))",
};
const shaExpr=expr=>"encode(sha256(convert_to(("+expr+")::text,'UTF8')),'hex')";
const keyedSections=['routines','schemas'];
const witness="jsonb_build_object("+Object.entries(sectionSql).map(([name,expr])=>lit(name)+','+(keyedSections.includes(name)?expr:shaExpr(expr))).join(',')+")";
export const preservationDigest="set search_path='';select "+witness;
const guardPrefix="do $profile$ begin if current_database()<>'rm_min_fixture' or current_user<>'postgres' or session_user<>'postgres' or current_setting('rm_min.fixture',true) is distinct from 'synthetic-only' then raise exception 'RM_PROFILE_DISPOSABLE_ONLY';end if;\n";
export function preservationGuard(serialized){
 const expected=JSON.parse(serialized);
 assert.deepEqual(Object.keys(expected).sort(),Object.keys(sectionSql).sort());
 assert.ok(Object.keys(expected.routines).length>0);
 assert.ok(Object.hasOwn(expected.schemas,'public'));
 for(const [key,value] of Object.entries(expected)){
  if(keyedSections.includes(key)){for(const digest of Object.values(value))assert.match(digest,/^[0-9a-f]{64}$/);}
  else assert.match(value,/^[0-9a-f]{64}$/);
 }
 // Diagnostics contain fixture-only routine identities and section labels,
 // not stored bodies or application rows. Each section is still mandatory.
 const guard="do $preserve$ declare wanted jsonb:="+lit(serialized)+"::jsonb; actual jsonb; changes text; section text; begin\n"+
 "if current_database()<>'rm_min_fixture' or current_user<>'postgres' or session_user<>'postgres' or current_setting('rm_min.fixture',true) is distinct from 'synthetic-only' then raise exception 'RM_PROFILE_DISPOSABLE_ONLY';end if;\n"+
 "actual:="+witness+";\n"+
 "for section in select jsonb_object_keys(wanted) loop\n"+
 " if actual->section is distinct from wanted->section then\n"+
 "  if section in ('routines','schemas') then select string_agg(k,', ' order by k) into changes from (select jsonb_object_keys(wanted->section) k union select jsonb_object_keys(actual->section) k) u where wanted->section->k is distinct from actual->section->k; end if;\n"+
 "  raise exception 'RM_PROFILE_UNRELATED_METADATA_DRIFT: % %',section,coalesce(changes,'');\n"+
 " end if;\nend loop;\nend $preserve$;";
 return "set local search_path='';\n"+guard;
}
export function installedGuard(){
 const checks=[];
 let subject='catalog';
 const require=(expr,code)=>checks.push("if not coalesce(("+expr+"),false) then raise exception '%',"+lit(code+': '+subject)+";end if;");
 require("(select count(*)=8 from pg_proc where pronamespace='ga_private'::regnamespace)","RM_PROFILE_PRIVATE_ROUTINE_COUNT");
 require("(select count(*)=5 from pg_class where relnamespace='ga_private'::regnamespace and relkind='r')","RM_PROFILE_PRIVATE_TABLE_COUNT");
 for(const [sig,definer,owner,extra] of functions){
  subject=sig;
  const o=lit(sig)+'::regprocedure',allowed=[owner,...extra];
  require("exists(select from pg_proc where oid="+o+" and proowner="+lit(owner)+"::regrole and prosecdef="+definer+")","RM_PROFILE_NEW_ROUTINE_SHAPE");
  require("not exists(select from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where p.oid="+o+" and (a.grantee=0 or pg_get_userbyid(a.grantee) not in ("+list(allowed)+") or a.privilege_type<>'EXECUTE' or (a.grantee<>p.proowner and a.is_grantable)))","RM_PROFILE_NEW_ROUTINE_ACL");
  for(const actor of actors){
   const should=allowed.includes(actor);
   require((should?'':'not ')+"has_function_privilege("+lit(actor)+","+o+",'EXECUTE')","RM_PROFILE_NEW_ROUTINE_EFFECTIVE");
   if(actor!==owner)require("not has_function_privilege("+lit(actor)+","+o+",'EXECUTE WITH GRANT OPTION')","RM_PROFILE_NEW_ROUTINE_GRANT_OPTION");
  }
 }
 for(const t of tables){
  subject='ga_private.'+t;
  const o=lit('ga_private.'+t)+'::regclass',write=['rm_min_pairs','rm_min_receipts'].includes(t);
  require("exists(select from pg_class where oid="+o+" and relowner='postgres'::regrole and relrowsecurity)","RM_PROFILE_PRIVATE_TABLE_SHAPE");
  require("not exists(select from pg_class c cross join lateral aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a where c.oid="+o+" and (a.grantee=0 or pg_get_userbyid(a.grantee) not in ('postgres','rm_min_writer') or (a.grantee='rm_min_writer'::regrole and (a.is_grantable or a.privilege_type not in ("+list(write?['SELECT','INSERT','UPDATE']:['SELECT'])+")))))","RM_PROFILE_PRIVATE_TABLE_ACL");
  require("not exists(select from pg_attribute a where a.attrelid="+o+" and a.attnum>0 and not a.attisdropped and a.attacl is not null)","RM_PROFILE_PRIVATE_COLUMN_ACL");
  for(const actor of actors){
   for(const privilege of ['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']){
    const should=actor==='rm_min_writer'&&(privilege==='SELECT'||(write&&['INSERT','UPDATE'].includes(privilege)));
    require((should?'':'not ')+"has_table_privilege("+lit(actor)+","+o+","+lit(privilege)+")","RM_PROFILE_PRIVATE_TABLE_EFFECTIVE");
   }
   if(actor!=='rm_min_writer')require("not has_any_column_privilege("+lit(actor)+","+o+",'SELECT,INSERT,UPDATE,REFERENCES')","RM_PROFILE_PRIVATE_COLUMN_EFFECTIVE");
  }
 }
 subject='ga_private';
 for(const actor of actors){
  require("not has_schema_privilege("+lit(actor)+",'ga_private','CREATE')","RM_PROFILE_SCHEMA_CREATE");
  const use=['anon','authenticated','service_role','rm_min_writer'].includes(actor);
  require((use?'':'not ')+"has_schema_privilege("+lit(actor)+",'ga_private','USAGE')","RM_PROFILE_SCHEMA_USAGE");
 }
 require("not exists(select from pg_namespace n cross join lateral aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a where n.nspname='ga_private' and (a.grantee=0 or pg_get_userbyid(a.grantee) not in ('postgres','rm_min_writer','anon','authenticated','service_role') or (a.grantee<>n.nspowner and (a.privilege_type<>'USAGE' or a.is_grantable))))","RM_PROFILE_SCHEMA_ACL");
 subject='public';
 require("(select count(*)=1 from pg_namespace n cross join lateral aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a where n.nspname='public' and "+intendedPublicUsage+")","RM_PROFILE_PUBLIC_WRITER_USAGE_CELL");
 require("has_schema_privilege('rm_min_writer','public','USAGE') and not has_schema_privilege('rm_min_writer','public','USAGE WITH GRANT OPTION') and not has_schema_privilege('rm_min_writer','public','CREATE')","RM_PROFILE_PUBLIC_WRITER_EFFECTIVE");
 subject='rm_min_writer';
 require("(select count(*)=1 from pg_auth_members where roleid='rm_min_writer'::regrole or member='rm_min_writer'::regrole) and exists(select from pg_auth_members where roleid='rm_min_writer'::regrole and member='postgres'::regrole and grantor='rm_fixture_admin'::regrole and admin_option and not set_option and not inherit_option)","RM_PROFILE_CREATOR_CUSTODY");
 require("not pg_has_role('postgres','rm_min_writer','SET') and not pg_has_role('postgres','rm_min_writer','USAGE')","RM_PROFILE_OPERATOR_ROLE");
 for(const actor of actors.filter(x=>x!=='rm_min_writer')){
  require("not pg_has_role("+lit(actor)+",'rm_min_writer','MEMBER') and not pg_has_role("+lit(actor)+",'postgres','MEMBER')","RM_PROFILE_ACTOR_MEMBERSHIP");
 }
 return guardPrefix+checks.join('\n')+'\nend $profile$;';
}
export function guardedForward(sql,digest){
 assert.equal(sql.split('\ncommit;').length,2);
 return sql.replace('\ncommit;','\n'+preservationGuard(digest)+'\n'+installedGuard()+'\ncommit;');
}
// Two synthetic event hooks: a benign drop hook, and a DDL-end hook that
// optionally simulates an unapproved grant. Their bodies are NOT Supabase's
// event triggers; these deliberately test only the postcondition mechanism.
export const simulatedEvents=String.raw`create schema rm_fixture_events;
revoke all on schema rm_fixture_events from public;
create function rm_fixture_events.on_ddl() returns event_trigger
language plpgsql security definer set search_path='' as $event$
begin
 if current_database()<>'rm_min_fixture' then raise exception 'RM_PROFILE_DISPOSABLE_ONLY';end if;
 if to_regprocedure('public.ga_roadmap_native_patch(jsonb)') is not null then
  if current_setting('rm_fixture.ddl_mode',true)='new_acl' then
   grant execute on function public.ga_roadmap_native_patch(jsonb) to cp_excel_owner;
  elsif current_setting('rm_fixture.ddl_mode',true)='old_acl' then
   grant execute on function public.rm_fixture_excel_entry() to authenticated;
  elsif current_setting('rm_fixture.ddl_mode',true)='schema_acl' then
   grant create on schema public to cp_excel_owner;
  end if;
 end if;
end $event$;
create function rm_fixture_events.on_drop() returns event_trigger
language plpgsql set search_path='' as $event$ begin
 if current_database()<>'rm_min_fixture' then raise exception 'RM_PROFILE_DISPOSABLE_ONLY';end if;
end $event$;
create event trigger rm_fixture_ddl_watch on ddl_command_end when tag in ('CREATE FUNCTION') execute function rm_fixture_events.on_ddl();
create event trigger rm_fixture_drop_watch on sql_drop execute function rm_fixture_events.on_drop();
`;
