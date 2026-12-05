-- RM-A5B METADATA-ONLY REVIEW. Preparation is not permission to run hosted SQL.
-- No application/Auth rows, function bodies, credentials or application routine
-- calls are returned. Fingerprints and effective catalog privileges are evidence
-- to review, never proof of caller closure, current recovery, or deployment GO.
-- Every collection uses cap+1. Over-bound collections are null, never truncated
-- into a complete report. Limits/timeout also apply in a separately approved run.
begin transaction isolation level repeatable read read only;
set local search_path='';
set local timezone='UTC';
set local statement_timeout='15s';
set local lock_timeout='3s';
with
primary_relations as materialized (
 select c.oid from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
 where (n.nspname='ga_private' or (n.nspname='public' and
  (c.relname like 'roadmap\_%' escape '\' or c.relname like 'akatsuki\_%' escape '\')))
 and c.relkind in ('r','p','v','m','f','S')
),
relation_scope as materialized (
 select oid from primary_relations
 union select conrelid from pg_catalog.pg_constraint where contype='f' and confrelid in(select oid from primary_relations)
 union select confrelid from pg_catalog.pg_constraint where contype='f' and conrelid in(select oid from primary_relations)
),
-- Include ALL public routines, including unprefixed functions/procedures that
-- could otherwise be missed by a Roadmap-name allowlist. Dynamic routine-body
-- dependencies are not proven by pg_depend; source/caller review stays required.
routine_scope as materialized (
 select p.oid from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
 where n.nspname in ('public','ga_private')
),
browser_roles as materialized (
 select oid,rolname from pg_catalog.pg_roles where rolname in('anon','authenticated','service_role')
),
schemas as materialized (
 select n.nspname name,pg_catalog.pg_get_userbyid(n.nspowner) owner,n.nspacl::text acl
 from pg_catalog.pg_namespace n where n.nspname in('public','ga_private','auth') order by n.nspname limit 17
),
roles as materialized (
 select oid::bigint oid,rolname name,rolsuper superuser,rolinherit inherit,rolcreaterole create_role,
  rolcreatedb create_database,rolcanlogin login,rolreplication replication,rolbypassrls bypass_rls,
  coalesce(pg_catalog.array_length(rolconfig,1),0) config_count,
  case when rolconfig is not null then pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.to_jsonb(rolconfig)::text,'UTF8')),'hex') end config_sha256,
  rolconnlimit connection_limit
 from pg_catalog.pg_roles order by rolname limit 257
),
memberships as materialized (
 select pg_catalog.pg_get_userbyid(roleid) role,pg_catalog.pg_get_userbyid(member) member,
  pg_catalog.pg_get_userbyid(grantor) grantor,admin_option,inherit_option,set_option
 from pg_catalog.pg_auth_members order by roleid,member,grantor limit 2049
),
default_acls as materialized (
 select pg_catalog.pg_get_userbyid(d.defaclrole) owner,coalesce(n.nspname,'*') schema,d.defaclobjtype kind,d.defaclacl::text acl
 from pg_catalog.pg_default_acl d left join pg_catalog.pg_namespace n on n.oid=d.defaclnamespace
 where d.defaclnamespace=0 or n.nspname in('public','ga_private','auth') order by d.oid limit 1025
),
relations as materialized (
 select c.oid::bigint oid,n.nspname schema,c.relname name,c.relkind kind,pg_catalog.pg_get_userbyid(c.relowner) owner,
  c.relrowsecurity rls,c.relforcerowsecurity force_rls,c.relacl::text acl,c.reloptions options,
  c.relpersistence persistence,c.relreplident replica_identity,c.relispartition partition,
  c.oid in(select oid from primary_relations) primary_scope,
  case when c.relkind in('v','m') then pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_viewdef(c.oid,true),'UTF8')),'hex') end view_sha256,
  case when c.relispartition then pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_expr(c.relpartbound,c.oid),'UTF8')),'hex') end partition_sha256
 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
 where c.oid in(select oid from relation_scope) order by n.nspname,c.relname limit 513
),
columns as materialized (
 select n.nspname schema,c.relname relation,a.attnum number,a.attname name,
  pg_catalog.format_type(a.atttypid,a.atttypmod) type,a.attnotnull not_null,a.attidentity identity,
  a.attgenerated generated,a.attisdropped dropped,a.attacl::text acl,a.attcollation::bigint collation_oid,
  case when d.oid is not null then pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_expr(d.adbin,d.adrelid),'UTF8')),'hex') end default_sha256
 from pg_catalog.pg_attribute a join pg_catalog.pg_class c on c.oid=a.attrelid
 join pg_catalog.pg_namespace n on n.oid=c.relnamespace left join pg_catalog.pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
 where a.attrelid in(select oid from relation_scope) and a.attnum>0 order by n.nspname,c.relname,a.attnum limit 4097
),
routines as materialized (
 select p.oid::bigint oid,n.nspname schema,p.proname name,p.prokind kind,
  pg_catalog.oidvectortypes(p.proargtypes) types,p.proargnames arguments,p.proargmodes argument_modes,
  pg_catalog.pg_get_function_result(p.oid) result,p.pronargdefaults default_count,
  case when p.proargdefaults is not null then pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_expr(p.proargdefaults,0),'UTF8')),'hex') end defaults_sha256,
  pg_catalog.pg_get_userbyid(p.proowner) owner,l.lanname language,p.prosecdef security_definer,
  p.provolatile volatility,p.proparallel parallel,p.proisstrict strict,p.proleakproof leakproof,p.proretset returns_set,
  case when p.proconfig is not null then array(select case when setting in('search_path=""','TimeZone=UTC') then setting
   else '[unreviewed-setting]' end from pg_catalog.unnest(p.proconfig) with ordinality as settings(setting,position) order by position) end config,
  case when p.proconfig is not null then pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.to_jsonb(p.proconfig)::text,'UTF8')),'hex') end config_sha256,
  p.proacl::text acl,p.prosupport::oid::bigint support_oid,
  pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.replace(p.prosrc,pg_catalog.chr(13),''),'UTF8')),'hex') body_sha256,
  case when p.prokind<>'a' then pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef(p.oid),'UTF8')),'hex') end definition_sha256,
  case when a.aggfnoid is not null then pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.to_jsonb(a)::text,'UTF8')),'hex') end aggregate_sha256
 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
 join pg_catalog.pg_language l on l.oid=p.prolang left join pg_catalog.pg_aggregate a on a.aggfnoid=p.oid
 where p.oid in(select oid from routine_scope) order by n.nspname,p.proname,p.proargtypes limit 1025
),
policies as materialized (
 select n.nspname schema,c.relname relation,p.polname name,p.polcmd command,p.polpermissive permissive,
  (select pg_catalog.jsonb_agg(case when role_oid=0 then 'PUBLIC' else pg_catalog.pg_get_userbyid(role_oid)::text end order by role_oid) from pg_catalog.unnest(p.polroles) role_oid) roles,
  case when p.polqual is not null then pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_expr(p.polqual,p.polrelid),'UTF8')),'hex') end using_sha256,
  case when p.polwithcheck is not null then pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_expr(p.polwithcheck,p.polrelid),'UTF8')),'hex') end check_sha256
 from pg_catalog.pg_policy p join pg_catalog.pg_class c on c.oid=p.polrelid join pg_catalog.pg_namespace n on n.oid=c.relnamespace
 where p.polrelid in(select oid from relation_scope) order by n.nspname,c.relname,p.polname limit 2049
),
triggers as materialized (
 select n.nspname schema,c.relname relation,t.tgname name,t.tgenabled enabled,t.tgisinternal internal,
  t.tgtype type,t.tgdeferrable deferrable,t.tginitdeferred initially_deferred,
  pn.nspname function_schema,p.proname function_name,pg_catalog.oidvectortypes(p.proargtypes) function_types,
  pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_triggerdef(t.oid,true),'UTF8')),'hex') definition_sha256,
  pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.replace(p.prosrc,pg_catalog.chr(13),''),'UTF8')),'hex') function_body_sha256
 from pg_catalog.pg_trigger t join pg_catalog.pg_class c on c.oid=t.tgrelid join pg_catalog.pg_namespace n on n.oid=c.relnamespace
 join pg_catalog.pg_proc p on p.oid=t.tgfoid join pg_catalog.pg_namespace pn on pn.oid=p.pronamespace
 where t.tgrelid in(select oid from relation_scope) order by n.nspname,c.relname,t.tgname limit 8193
),
constraints as materialized (
 select n.nspname schema,c.relname relation,k.conname name,k.contype type,
  rn.nspname target_schema,rc.relname target_relation,k.conkey columns,k.confkey target_columns,
  k.confupdtype update_action,k.confdeltype delete_action,k.confmatchtype match_type,
  k.convalidated validated,k.condeferrable deferrable,k.condeferred initially_deferred,
  pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_constraintdef(k.oid,true),'UTF8')),'hex') definition_sha256
 from pg_catalog.pg_constraint k join pg_catalog.pg_class c on c.oid=k.conrelid join pg_catalog.pg_namespace n on n.oid=c.relnamespace
 left join pg_catalog.pg_class rc on rc.oid=k.confrelid left join pg_catalog.pg_namespace rn on rn.oid=rc.relnamespace
 where k.conrelid in(select oid from relation_scope) or k.confrelid in(select oid from primary_relations)
 order by n.nspname,c.relname,k.conname limit 8193
),
indexes as materialized (
 select n.nspname schema,c.relname relation,ic.relname name,i.indisunique unique,i.indisprimary primary,
  i.indisvalid valid,i.indisready ready,i.indislive live,i.indisreplident replica_identity,
  pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_indexdef(i.indexrelid),'UTF8')),'hex') definition_sha256
 from pg_catalog.pg_index i join pg_catalog.pg_class c on c.oid=i.indrelid join pg_catalog.pg_namespace n on n.oid=c.relnamespace
 join pg_catalog.pg_class ic on ic.oid=i.indexrelid where i.indrelid in(select oid from relation_scope)
 order by n.nspname,c.relname,ic.relname limit 4097
),
rules as materialized (
 select n.nspname schema,c.relname relation,r.rulename name,r.ev_enabled enabled,r.ev_type event_type,r.is_instead instead,
  pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_ruledef(r.oid,true),'UTF8')),'hex') definition_sha256
 from pg_catalog.pg_rewrite r join pg_catalog.pg_class c on c.oid=r.ev_class join pg_catalog.pg_namespace n on n.oid=c.relnamespace
 where r.ev_class in(select oid from relation_scope) order by n.nspname,c.relname,r.rulename limit 2049
),
dependencies as materialized (
 select class_namespace.nspname||'.'||class_relation.relname class,d.objid::bigint object_oid,d.objsubid subobject,
  reference_namespace.nspname||'.'||reference_relation.relname referenced_class,d.refobjid::bigint referenced_oid,d.refobjsubid referenced_subobject,d.deptype type,
  owner_relation.oid::bigint dependent_relation_oid,owner_namespace.nspname dependent_schema,owner_relation.relname dependent_relation
 from pg_catalog.pg_depend d
 join pg_catalog.pg_class class_relation on class_relation.oid=d.classid
 join pg_catalog.pg_namespace class_namespace on class_namespace.oid=class_relation.relnamespace
 join pg_catalog.pg_class reference_relation on reference_relation.oid=d.refclassid
 join pg_catalog.pg_namespace reference_namespace on reference_namespace.oid=reference_relation.relnamespace
 left join pg_catalog.pg_class object_relation on d.classid='pg_catalog.pg_class'::regclass and object_relation.oid=d.objid
 left join pg_catalog.pg_index object_index on object_index.indexrelid=object_relation.oid
 left join pg_catalog.pg_rewrite object_rule on d.classid='pg_catalog.pg_rewrite'::regclass and object_rule.oid=d.objid
 left join pg_catalog.pg_trigger object_trigger on d.classid='pg_catalog.pg_trigger'::regclass and object_trigger.oid=d.objid
 left join pg_catalog.pg_constraint object_constraint on d.classid='pg_catalog.pg_constraint'::regclass and object_constraint.oid=d.objid
 left join pg_catalog.pg_attrdef object_default on d.classid='pg_catalog.pg_attrdef'::regclass and object_default.oid=d.objid
 left join pg_catalog.pg_policy object_policy on d.classid='pg_catalog.pg_policy'::regclass and object_policy.oid=d.objid
 left join pg_catalog.pg_class owner_relation on owner_relation.oid=coalesce(object_rule.ev_class,object_trigger.tgrelid,
  nullif(object_constraint.conrelid,0),object_default.adrelid,object_policy.polrelid,object_index.indrelid,object_relation.oid)
 left join pg_catalog.pg_namespace owner_namespace on owner_namespace.oid=owner_relation.relnamespace
 where
  (d.classid='pg_catalog.pg_class'::regclass and d.objid in(select oid from relation_scope)) or
  (d.refclassid='pg_catalog.pg_class'::regclass and d.refobjid in(select oid from relation_scope)) or
  (d.classid='pg_catalog.pg_proc'::regclass and d.objid in(select oid from routine_scope)) or
  (d.refclassid='pg_catalog.pg_proc'::regclass and d.refobjid in(select oid from routine_scope))
 order by d.classid,d.objid,d.objsubid,d.refclassid,d.refobjid,d.refobjsubid,d.deptype limit 20001
),
table_privileges as materialized (
 select r.rolname role,n.nspname schema,c.relname relation,
  pg_catalog.has_table_privilege(r.oid,c.oid,'SELECT') select_allowed,
  pg_catalog.has_table_privilege(r.oid,c.oid,'INSERT') insert_allowed,
  pg_catalog.has_table_privilege(r.oid,c.oid,'UPDATE') update_allowed,
  pg_catalog.has_table_privilege(r.oid,c.oid,'DELETE') delete_allowed,
  pg_catalog.has_table_privilege(r.oid,c.oid,'TRUNCATE') truncate_allowed,
  pg_catalog.has_table_privilege(r.oid,c.oid,'REFERENCES') references_allowed,
  pg_catalog.has_table_privilege(r.oid,c.oid,'TRIGGER') trigger_allowed,
  pg_catalog.has_table_privilege(r.oid,c.oid,'MAINTAIN') maintain_allowed,
  (pg_catalog.has_table_privilege(r.oid,c.oid,'SELECT WITH GRANT OPTION') or pg_catalog.has_table_privilege(r.oid,c.oid,'INSERT WITH GRANT OPTION') or
   pg_catalog.has_table_privilege(r.oid,c.oid,'UPDATE WITH GRANT OPTION') or pg_catalog.has_table_privilege(r.oid,c.oid,'DELETE WITH GRANT OPTION') or
   pg_catalog.has_table_privilege(r.oid,c.oid,'TRUNCATE WITH GRANT OPTION') or pg_catalog.has_table_privilege(r.oid,c.oid,'REFERENCES WITH GRANT OPTION') or
   pg_catalog.has_table_privilege(r.oid,c.oid,'TRIGGER WITH GRANT OPTION') or pg_catalog.has_table_privilege(r.oid,c.oid,'MAINTAIN WITH GRANT OPTION')) grant_option,
  pg_catalog.pg_has_role(r.oid,c.relowner,'USAGE') inherits_owner
 from browser_roles r cross join pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
 where c.oid in(select oid from relation_scope) and c.relkind<>'S' order by r.rolname,n.nspname,c.relname limit 4097
),
column_privileges as materialized (
 select r.rolname role,n.nspname schema,c.relname relation,a.attname column,
  pg_catalog.has_column_privilege(r.oid,c.oid,a.attnum,'SELECT') select_allowed,
  pg_catalog.has_column_privilege(r.oid,c.oid,a.attnum,'INSERT') insert_allowed,
  pg_catalog.has_column_privilege(r.oid,c.oid,a.attnum,'UPDATE') update_allowed,
  pg_catalog.has_column_privilege(r.oid,c.oid,a.attnum,'REFERENCES') references_allowed,
  (pg_catalog.has_column_privilege(r.oid,c.oid,a.attnum,'SELECT WITH GRANT OPTION') or pg_catalog.has_column_privilege(r.oid,c.oid,a.attnum,'INSERT WITH GRANT OPTION') or
   pg_catalog.has_column_privilege(r.oid,c.oid,a.attnum,'UPDATE WITH GRANT OPTION') or pg_catalog.has_column_privilege(r.oid,c.oid,a.attnum,'REFERENCES WITH GRANT OPTION')) grant_option
 from browser_roles r cross join pg_catalog.pg_attribute a join pg_catalog.pg_class c on c.oid=a.attrelid join pg_catalog.pg_namespace n on n.oid=c.relnamespace
 where c.oid in(select oid from relation_scope) and c.relkind<>'S' and a.attnum>0 and not a.attisdropped
 order by r.rolname,n.nspname,c.relname,a.attnum limit 20001
),
routine_privileges as materialized (
 select r.rolname role,n.nspname schema,p.proname name,pg_catalog.oidvectortypes(p.proargtypes) types,
  pg_catalog.has_function_privilege(r.oid,p.oid,'EXECUTE') execute_allowed,
  pg_catalog.has_function_privilege(r.oid,p.oid,'EXECUTE WITH GRANT OPTION') grant_option,
  pg_catalog.pg_has_role(r.oid,p.proowner,'USAGE') inherits_owner
 from browser_roles r cross join pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
 where p.oid in(select oid from routine_scope) order by r.rolname,n.nspname,p.proname,p.proargtypes limit 4097
),
schema_privileges as materialized (
 select r.rolname role,n.nspname schema,pg_catalog.has_schema_privilege(r.oid,n.oid,'USAGE') usage_allowed,
  pg_catalog.has_schema_privilege(r.oid,n.oid,'CREATE') create_allowed,
  (pg_catalog.has_schema_privilege(r.oid,n.oid,'USAGE WITH GRANT OPTION') or pg_catalog.has_schema_privilege(r.oid,n.oid,'CREATE WITH GRANT OPTION')) grant_option
 from browser_roles r cross join pg_catalog.pg_namespace n where n.nspname in('public','ga_private','auth') order by r.rolname,n.nspname limit 65
),
sequence_privileges as materialized (
 select r.rolname role,n.nspname schema,c.relname sequence,pg_catalog.has_sequence_privilege(r.oid,c.oid,'USAGE') usage_allowed,
  pg_catalog.has_sequence_privilege(r.oid,c.oid,'SELECT') select_allowed,pg_catalog.has_sequence_privilege(r.oid,c.oid,'UPDATE') update_allowed,
  (pg_catalog.has_sequence_privilege(r.oid,c.oid,'USAGE WITH GRANT OPTION') or pg_catalog.has_sequence_privilege(r.oid,c.oid,'SELECT WITH GRANT OPTION') or
   pg_catalog.has_sequence_privilege(r.oid,c.oid,'UPDATE WITH GRANT OPTION')) grant_option
 from browser_roles r cross join pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
 where c.oid in(select oid from relation_scope) and c.relkind='S' order by r.rolname,n.nspname,c.relname limit 2049
),
collections(name,maximum,entries) as (
 select 'schemas',16,coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r) order by pg_catalog.to_jsonb(r)::text),'[]'::jsonb) from schemas r union all
 select 'roles',256,coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r) order by pg_catalog.to_jsonb(r)::text),'[]'::jsonb) from roles r union all
 select 'memberships',2048,coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r) order by pg_catalog.to_jsonb(r)::text),'[]'::jsonb) from memberships r union all
 select 'default_acls',1024,coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r) order by pg_catalog.to_jsonb(r)::text),'[]'::jsonb) from default_acls r union all
 select 'relations',512,coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r) order by pg_catalog.to_jsonb(r)::text),'[]'::jsonb) from relations r union all
 select 'columns',4096,coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r) order by pg_catalog.to_jsonb(r)::text),'[]'::jsonb) from columns r union all
 select 'routines',1024,coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r) order by pg_catalog.to_jsonb(r)::text),'[]'::jsonb) from routines r union all
 select 'policies',2048,coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r) order by pg_catalog.to_jsonb(r)::text),'[]'::jsonb) from policies r union all
 select 'triggers',8192,coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r) order by pg_catalog.to_jsonb(r)::text),'[]'::jsonb) from triggers r union all
 select 'constraints',8192,coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r) order by pg_catalog.to_jsonb(r)::text),'[]'::jsonb) from constraints r union all
 select 'indexes',4096,coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r) order by pg_catalog.to_jsonb(r)::text),'[]'::jsonb) from indexes r union all
 select 'rules',2048,coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r) order by pg_catalog.to_jsonb(r)::text),'[]'::jsonb) from rules r union all
 select 'dependencies',20000,coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r) order by pg_catalog.to_jsonb(r)::text),'[]'::jsonb) from dependencies r union all
 select 'table_privileges',4096,coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r) order by pg_catalog.to_jsonb(r)::text),'[]'::jsonb) from table_privileges r union all
 select 'column_privileges',20000,coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r) order by pg_catalog.to_jsonb(r)::text),'[]'::jsonb) from column_privileges r union all
 select 'routine_privileges',4096,coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r) order by pg_catalog.to_jsonb(r)::text),'[]'::jsonb) from routine_privileges r union all
 select 'schema_privileges',64,coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r) order by pg_catalog.to_jsonb(r)::text),'[]'::jsonb) from schema_privileges r union all
 select 'sequence_privileges',2048,coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r) order by pg_catalog.to_jsonb(r)::text),'[]'::jsonb) from sequence_privileges r
),
bounded as (
 select pg_catalog.bool_and(pg_catalog.jsonb_array_length(entries)<=maximum) complete,
  pg_catalog.jsonb_object_agg(name,pg_catalog.jsonb_array_length(entries)) counts,
  pg_catalog.jsonb_object_agg(name,maximum) limits,
  pg_catalog.jsonb_object_agg(name,case when pg_catalog.jsonb_array_length(entries)<=maximum then entries else 'null'::jsonb end) catalog
 from collections
)
select 'RM_A5B_CATALOG:'||pg_catalog.jsonb_build_object(
 'schemaVersion',1,'protocol','rm.a5b.catalog.v1','capturedAt',pg_catalog.statement_timestamp(),
 'serverVersion',pg_catalog.current_setting('server_version_num')::int,
 'readOnly',pg_catalog.current_setting('transaction_read_only')='on',
 'isolation',pg_catalog.current_setting('transaction_isolation'),
 'complete',complete and pg_catalog.octet_length(catalog::text)<=6291456,
 'counts',counts,'limits',limits,
 'catalogText',case when pg_catalog.octet_length(catalog::text)<=6291456 then catalog::text else null end,
 'catalogDigest',case when pg_catalog.octet_length(catalog::text)<=6291456 then pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(catalog::text,'UTF8')),'hex') else null end,
 'authority',pg_catalog.jsonb_build_object('installedClosureVerified',false,'productionQualified',false,
  'hostedExecutionAllowed',false,'deploymentAllowed',false,'activationAllowed',false,
  'pairAdoptionAllowed',false,'receiptSynthesisAllowed',false,'admissionEnabled',false)
)::text as report from bounded;

-- RM-A5C focused supplement. Same read-only repeatable-read transaction.
-- Only pg_catalog metadata and privilege predicates. No application/Auth
-- records, role passwords, source bodies, current sequence values, or settings
-- containing credentials are returned. Names and catalog hashes stay private.
with
scope_names(schema_name,relation_name) as (
 values ('public','roadmap_tasks'),('public','roadmap_study_sessions'),
 ('public','akatsuki_links'),('public','akatsuki_requests'),('public','akatsuki_cursors'),
 ('public','akatsuki_seq'),('public','weekly_focus_entries'),('auth','users')
),
rel as materialized (
 select c.oid,n.nspname::text schema_name,c.relname::text relation_name,c.relkind::text kind,
  c.relowner,pg_catalog.pg_get_userbyid(c.relowner) owner,
  c.relrowsecurity rls,c.relforcerowsecurity force_rls,c.relispartition is_partition,
  c.relpersistence::text persistence,c.relreplident::text replica_identity,
  c.relacl::text acl,c.reloptions options
 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
 join scope_names s on s.schema_name=n.nspname and s.relation_name=c.relname
),
proc as materialized (
 select p.oid,n.nspname::text schema_name,p.proname::text routine_name,
  pg_catalog.oidvectortypes(p.proargtypes) types,p.proowner,
  pg_catalog.pg_get_userbyid(p.proowner) owner,l.lanname::text language,p.prokind::text kind,
  p.prosecdef definer,p.provolatile::text volatility,p.proparallel::text parallel,
  p.proisstrict strict,p.proleakproof leakproof,p.proretset returns_set,
  p.procost cost,p.prorows rows,p.prosupport::oid::bigint support_oid,
  p.pronargdefaults default_count,p.proacl::text acl,
  pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_function_arguments(p.oid),'UTF8')),'hex') arguments_sha256,
  pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(coalesce(pg_catalog.pg_get_function_result(p.oid),''),'UTF8')),'hex') result_sha256,
  case when p.proconfig is not null then pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.to_jsonb(p.proconfig)::text,'UTF8')),'hex') end config_sha256,
  pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.replace(p.prosrc,pg_catalog.chr(13),''),'UTF8')),'hex') body_sha256,
  case when p.prokind<>'a' then pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef(p.oid),'UTF8')),'hex') end definition_sha256
 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
 join pg_catalog.pg_language l on l.oid=p.prolang
 where (n.nspname='auth' and p.proname in ('uid','jwt'))
 or (n.nspname='public' and p.proname in
  ('roadmap_start_session','roadmap_complete_session','roadmap_set_updated_at',
   'akatsuki_consume','akatsuki_replies','akatsuki_publish','akatsuki_ack','akatsuki_reply',
   'akatsuki_defer','akatsuki_orphan','ga_roadmap_receive_task_event','ga_roadmap_ack_task_event',
   'ga_roadmap_stream_next','ga_roadmap_minimum_snapshot','ga_roadmap_mirror_visibility','ga_roadmap_native_patch'))
 or p.oid in (select t.tgfoid from pg_catalog.pg_trigger t where t.tgrelid in (select oid from rel) and not t.tgisinternal)
 or (n.nspname='ga_private' and (p.proname like 'rm\_min\_%' escape '\' or p.proname like 'rm\_native\_%' escape '\'))
),
role_scope as materialized (
 select r.oid,r.rolname::text name,r.rolsuper superuser,r.rolcreaterole create_role,
  r.rolcanlogin login,r.rolbypassrls bypass_rls,r.rolinherit inherit
 from pg_catalog.pg_roles r order by r.rolname limit 257
),
schema_scope as materialized (
 select n.oid,n.nspname::text name,n.nspowner,pg_catalog.pg_get_userbyid(n.nspowner) owner,n.nspacl::text acl
 from pg_catalog.pg_namespace n where n.nspname in ('public','auth','ga_private')
),
relations as (
 select schema_name,relation_name,kind,owner,rls,force_rls,is_partition,persistence,replica_identity,acl,options
 from rel order by schema_name,relation_name limit 33
),
routines as (
 select schema_name,routine_name,types,owner,language,kind,definer,volatility,parallel,strict,leakproof,returns_set,
 cost,rows,support_oid,default_count,acl,arguments_sha256,result_sha256,config_sha256,body_sha256,definition_sha256
 from proc order by schema_name,routine_name,types limit 257
),
columns as (
 select r.schema_name,r.relation_name,a.attnum number,a.attname::text name,pg_catalog.format_type(a.atttypid,a.atttypmod) type,
  a.attnotnull not_null,a.attidentity::text identity,a.attgenerated::text generated,a.attisdropped dropped,a.attacl::text acl,
  case when d.oid is not null then pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_expr(d.adbin,d.adrelid),'UTF8')),'hex') end default_sha256
 from rel r join pg_catalog.pg_attribute a on a.attrelid=r.oid
 left join pg_catalog.pg_attrdef d on d.adrelid=r.oid and d.adnum=a.attnum
 where a.attnum>0 order by r.schema_name,r.relation_name,a.attnum limit 2049
),
foreign_edges as (
 select n.nspname::text schema_name,c.relname::text relation_name,k.conname::text name,
  tn.nspname::text target_schema,tc.relname::text target_relation,k.convalidated validated,
  k.confupdtype::text update_action,k.confdeltype::text delete_action,
  pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_constraintdef(k.oid,true),'UTF8')),'hex') definition_sha256
 from pg_catalog.pg_constraint k join pg_catalog.pg_class c on c.oid=k.conrelid
 join pg_catalog.pg_namespace n on n.oid=c.relnamespace join pg_catalog.pg_class tc on tc.oid=k.confrelid
 join pg_catalog.pg_namespace tn on tn.oid=tc.relnamespace
 where k.contype='f' and (k.conrelid in(select oid from rel) or k.confrelid in(select oid from rel))
 order by n.nspname,c.relname,k.conname limit 2049
),
inheritance as (
 select n.nspname::text schema_name,c.relname::text relation_name,
  pn.nspname::text parent_schema,pc.relname::text parent_relation,i.inhseqno position
 from pg_catalog.pg_inherits i join pg_catalog.pg_class c on c.oid=i.inhrelid
 join pg_catalog.pg_namespace n on n.oid=c.relnamespace join pg_catalog.pg_class pc on pc.oid=i.inhparent
 join pg_catalog.pg_namespace pn on pn.oid=pc.relnamespace
 where i.inhrelid in(select oid from rel) or i.inhparent in(select oid from rel)
 order by n.nspname,c.relname,pn.nspname,pc.relname,i.inhseqno limit 1025
),
table_roles as (
 select x.name role,r.schema_name,r.relation_name,
  pg_catalog.has_table_privilege(x.oid,r.oid,'SELECT') select_allowed,
  pg_catalog.has_table_privilege(x.oid,r.oid,'INSERT') insert_allowed,
  pg_catalog.has_table_privilege(x.oid,r.oid,'UPDATE') update_allowed,
  pg_catalog.has_table_privilege(x.oid,r.oid,'DELETE') delete_allowed,
  pg_catalog.has_table_privilege(x.oid,r.oid,'TRUNCATE') truncate_allowed,
  pg_catalog.has_table_privilege(x.oid,r.oid,'TRIGGER') trigger_allowed,
  pg_catalog.has_table_privilege(x.oid,r.oid,'MAINTAIN') maintain_allowed,
  pg_catalog.has_table_privilege(x.oid,r.oid,'REFERENCES') references_allowed,
  pg_catalog.has_any_column_privilege(x.oid,r.oid,'SELECT') any_select,
  pg_catalog.has_any_column_privilege(x.oid,r.oid,'INSERT') any_insert,
  pg_catalog.has_any_column_privilege(x.oid,r.oid,'UPDATE') any_update,
  pg_catalog.has_any_column_privilege(x.oid,r.oid,'REFERENCES') any_references,
  pg_catalog.has_table_privilege(x.oid,r.oid,'SELECT WITH GRANT OPTION,INSERT WITH GRANT OPTION,UPDATE WITH GRANT OPTION,DELETE WITH GRANT OPTION,TRUNCATE WITH GRANT OPTION,REFERENCES WITH GRANT OPTION,TRIGGER WITH GRANT OPTION,MAINTAIN WITH GRANT OPTION') grant_option,
  pg_catalog.has_any_column_privilege(x.oid,r.oid,'SELECT WITH GRANT OPTION,INSERT WITH GRANT OPTION,UPDATE WITH GRANT OPTION,REFERENCES WITH GRANT OPTION') column_grant_option,
  pg_catalog.pg_has_role(x.oid,r.relowner,'USAGE') inherits_owner,
  pg_catalog.pg_has_role(x.oid,r.relowner,'SET') can_set_owner
 from role_scope x cross join rel r where r.kind in ('r','p','v','m','f')
 order by x.name,r.schema_name,r.relation_name limit 4097
),
routine_roles as (
 select x.name role,p.schema_name,p.routine_name,p.types,
  pg_catalog.has_function_privilege(x.oid,p.oid,'EXECUTE') execute_allowed,
  pg_catalog.has_function_privilege(x.oid,p.oid,'EXECUTE WITH GRANT OPTION') grant_option,
  pg_catalog.pg_has_role(x.oid,p.proowner,'USAGE') inherits_owner,
  pg_catalog.pg_has_role(x.oid,p.proowner,'SET') can_set_owner
 from role_scope x cross join proc p order by x.name,p.schema_name,p.routine_name,p.types limit 16385
),
schema_roles as (
 select x.name role,n.name schema_name,pg_catalog.has_schema_privilege(x.oid,n.oid,'USAGE') usage_allowed,
  pg_catalog.has_schema_privilege(x.oid,n.oid,'CREATE') create_allowed,
  pg_catalog.has_schema_privilege(x.oid,n.oid,'USAGE WITH GRANT OPTION,CREATE WITH GRANT OPTION') grant_option,
  pg_catalog.pg_has_role(x.oid,n.nspowner,'SET') can_set_owner
 from role_scope x cross join schema_scope n order by x.name,n.name limit 1025
),
sequence_roles as (
 select x.name role,r.schema_name,r.relation_name,
  pg_catalog.has_sequence_privilege(x.oid,r.oid,'USAGE') usage_allowed,
  pg_catalog.has_sequence_privilege(x.oid,r.oid,'SELECT') select_allowed,
  pg_catalog.has_sequence_privilege(x.oid,r.oid,'UPDATE') update_allowed,
  pg_catalog.has_sequence_privilege(x.oid,r.oid,'USAGE WITH GRANT OPTION,SELECT WITH GRANT OPTION,UPDATE WITH GRANT OPTION') grant_option,
  pg_catalog.pg_has_role(x.oid,r.relowner,'SET') can_set_owner
 from role_scope x cross join rel r where r.kind='S' order by x.name,r.schema_name,r.relation_name limit 1025
),
collections(name,maximum,entries) as (
 select 'roles',256,coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(x)-'oid' order by x.name),'[]'::jsonb) from role_scope x union all
 select 'schemas',16,coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(x)-array['oid','nspowner'] order by x.name),'[]'::jsonb) from schema_scope x union all
 select 'relations',32,coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(x) order by pg_catalog.to_jsonb(x)::text),'[]'::jsonb) from relations x union all
 select 'columns',2048,coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(x) order by pg_catalog.to_jsonb(x)::text),'[]'::jsonb) from columns x union all
 select 'routines',256,coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(x) order by pg_catalog.to_jsonb(x)::text),'[]'::jsonb) from routines x union all
 select 'foreign_edges',2048,coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(x) order by pg_catalog.to_jsonb(x)::text),'[]'::jsonb) from foreign_edges x union all
 select 'inheritance',1024,coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(x) order by pg_catalog.to_jsonb(x)::text),'[]'::jsonb) from inheritance x union all
 select 'table_roles',4096,coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(x) order by pg_catalog.to_jsonb(x)::text),'[]'::jsonb) from table_roles x union all
 select 'routine_roles',16384,coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(x) order by pg_catalog.to_jsonb(x)::text),'[]'::jsonb) from routine_roles x union all
 select 'schema_roles',1024,coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(x) order by pg_catalog.to_jsonb(x)::text),'[]'::jsonb) from schema_roles x union all
 select 'sequence_roles',1024,coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(x) order by pg_catalog.to_jsonb(x)::text),'[]'::jsonb) from sequence_roles x
),
bounded as (
 select pg_catalog.bool_and(pg_catalog.jsonb_array_length(entries)<=maximum) complete,
  pg_catalog.jsonb_object_agg(name,pg_catalog.jsonb_array_length(entries)) counts,
  pg_catalog.jsonb_object_agg(name,maximum) limits,
  pg_catalog.jsonb_object_agg(name,case when pg_catalog.jsonb_array_length(entries)<=maximum then entries else 'null'::jsonb end) catalog
 from collections
)
select 'RM_A5C_INSTALL_CATALOG:'||pg_catalog.jsonb_build_object(
 'protocol','rm.a5c.install-catalog.v1','capturedAt',pg_catalog.statement_timestamp(),
 'transactionAt',pg_catalog.transaction_timestamp(),'serverVersion',pg_catalog.current_setting('server_version_num')::int,
 'database',pg_catalog.current_database(),'currentUser',current_user,'sessionUser',session_user,
 'readOnly',pg_catalog.current_setting('transaction_read_only')='on',
 'isolation',pg_catalog.current_setting('transaction_isolation'),
 'complete',complete and pg_catalog.octet_length(catalog::text)<=6291456,
 'counts',counts,'limits',limits,
 'catalogText',case when pg_catalog.octet_length(catalog::text)<=6291456 then catalog::text end,
 'catalogDigest',case when pg_catalog.octet_length(catalog::text)<=6291456 then pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(catalog::text,'UTF8')),'hex') end,
 'productionQualified',false,'installationAuthorized',false
)::text from bounded;

rollback;
