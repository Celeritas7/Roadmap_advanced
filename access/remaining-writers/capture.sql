-- Metadata-only, repeatable-read capture. No application rows or calls.
-- Both parameters are generated from the already pinned local catalog.
begin transaction isolation level repeatable read read only;
set local search_path='';
set local timezone='UTC';
set local standard_conforming_strings=on;
set local statement_timeout='45s';
set local lock_timeout='3s';
with
connection as materialized (
 select current_database()='postgres' database_matches,
 current_user='postgres' current_user_matches,session_user='postgres' session_user_matches,
 current_setting('server_version_num') server_version,
 current_setting('transaction_read_only') transaction_read_only,
 current_setting('transaction_isolation') transaction_isolation,
 coalesce((select ssl from pg_stat_ssl where pid=pg_backend_pid()),false) tls
),
guard as materialized (
 select * from connection where database_matches and current_user_matches and session_user_matches
 and server_version='170006' and transaction_read_only='on'
 and transaction_isolation='repeatable read' and (tls or /*__VERIFIED_POOLER_TLS_ALLOWED__*/)
),
wanted as materialized (
 select * from jsonb_to_recordset(/*__WANTED__*/::jsonb)
 as x(schema text,name text,types text,need_body boolean)
),
targets as materialized (
 select jsonb_array_elements_text(/*__TARGETS__*/::jsonb) name
),
actors as materialized (
 select oid,rolname from pg_roles where rolname in ('anon','authenticated','authenticator','service_role','cp_excel_owner')
),
proc_scope as materialized (
 select p.*,n.nspname schema,l.lanname language,
 oidvectortypes(p.proargtypes) types,
 (select e.extname from pg_depend d join pg_extension e on e.oid=d.refobjid
  where d.classid='pg_proc'::regclass and d.objid=p.oid and d.refclassid='pg_extension'::regclass and d.deptype='e' limit 1) extension
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace join pg_language l on l.oid=p.prolang
 where exists(select from guard) and (
 n.nspname in ('public','ga_private','cp_excel_private','cp_excel_rpc_private')
 or exists(select from wanted w where (w.schema,w.name,w.types)=(n.nspname,p.proname,oidvectortypes(p.proargtypes)))
 or (p.prosecdef and n.nspname not in ('pg_catalog','information_schema')
     and n.nspname not like 'pg_temp_%' and n.nspname not like 'pg_toast%'
     and exists(select from actors a where a.rolname in ('anon','authenticated')
       and has_schema_privilege(a.oid,n.oid,'USAGE') and has_function_privilege(a.oid,p.oid,'EXECUTE')))
 or p.oid in (select t.tgfoid from pg_trigger t join pg_class c on c.oid=t.tgrelid
               join pg_namespace z on z.oid=c.relnamespace
               where not t.tgisinternal and z.nspname='public' and c.relname in (select name from targets))
 )
),
routine_rows as materialized (
 select p.schema,p.proname name,p.types,p.prokind kind,p.language,pg_get_userbyid(p.proowner) owner,
 p.prosecdef definer,p.provolatile volatility,p.pronargdefaults default_count,p.proacl::text[] acl,
 encode(sha256(convert_to(replace(p.prosrc,chr(13),''),'UTF8')),'hex') body_sha256,
 case when p.prokind<>'a' then encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex') end definition_sha256,
 array(select a.rolname from actors a where has_function_privilege(a.oid,p.oid,'EXECUTE') order by a.rolname) execute_roles,
 p.extension,
 case when w.need_body and p.prokind in ('f','p','w') and p.language in ('sql','plpgsql') and p.extension is null
 then pg_get_functiondef(p.oid) end exact_definition
 from proc_scope p left join wanted w on (p.schema,p.proname,p.types)=(w.schema,w.name,w.types)
),
rel_scope as materialized (
 select c.* from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where exists(select from guard) and n.nspname='public' and c.relname in(select name from targets)
),
relations as (
 select 'public' schema,c.relname name,c.relkind kind,c.relispartition partition,c.relrowsecurity rls,
 c.relforcerowsecurity force_rls,pg_get_userbyid(c.relowner) owner,c.relacl::text[] acl,c.reloptions
 from rel_scope c
),
columns as (
 select 'public' schema,c.relname relation,a.attname name,a.attnum number,format_type(a.atttypid,a.atttypmod) type,
 a.attnotnull not_null,a.attidentity identity,a.attgenerated generated,a.attisdropped dropped,a.attacl::text[] acl,
 case when d.oid is not null then encode(sha256(convert_to(pg_get_expr(d.adbin,d.adrelid),'UTF8')),'hex') end default_sha256
 from pg_attribute a join rel_scope c on c.oid=a.attrelid left join pg_attrdef d on d.adrelid=c.oid and d.adnum=a.attnum where a.attnum>0
),
policies as (
 select 'public' schema,c.relname relation,p.polname name,p.polcmd command,p.polpermissive permissive,
 array(select case when x=0 then 'PUBLIC' else pg_get_userbyid(x)::text end from unnest(p.polroles) x order by x) roles,
 case when p.polqual is not null then encode(sha256(convert_to(pg_get_expr(p.polqual,p.polrelid),'UTF8')),'hex') end using_sha256,
 case when p.polwithcheck is not null then encode(sha256(convert_to(pg_get_expr(p.polwithcheck,p.polrelid),'UTF8')),'hex') end check_sha256,
 pg_get_expr(p.polqual,p.polrelid) using_expression,pg_get_expr(p.polwithcheck,p.polrelid) check_expression
 from pg_policy p join rel_scope c on c.oid=p.polrelid
),
triggers as (
 select 'public' schema,c.relname relation,t.tgname name,t.tgenabled enabled,t.tgtype type,t.tgisinternal internal,
 t.tgdeferrable deferrable,t.tginitdeferred initially_deferred,pn.nspname function_schema,p.proname function_name,
 oidvectortypes(p.proargtypes) function_types,encode(sha256(convert_to(pg_get_triggerdef(t.oid,true),'UTF8')),'hex') definition_sha256,
 encode(sha256(convert_to(replace(p.prosrc,chr(13),''),'UTF8')),'hex') function_body_sha256
 from pg_trigger t join rel_scope c on c.oid=t.tgrelid join pg_proc p on p.oid=t.tgfoid join pg_namespace pn on pn.oid=p.pronamespace
 where not t.tgisinternal
),
rules as (
 select 'public' schema,c.relname relation,r.rulename name,r.ev_enabled enabled,
 encode(sha256(convert_to(pg_get_ruledef(r.oid,true),'UTF8')),'hex') definition_sha256
 from pg_rewrite r join rel_scope c on c.oid=r.ev_class
),
foreign_keys as (
 select n.nspname schema,c.relname relation,k.conname name,rn.nspname target_schema,rc.relname target_relation,
 k.confdeltype delete_action,k.confupdtype update_action,k.conkey columns,k.confkey target_columns,
 k.convalidated validated,k.condeferrable deferrable,k.condeferred initially_deferred
 from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace
 join pg_class rc on rc.oid=k.confrelid join pg_namespace rn on rn.oid=rc.relnamespace
 where k.contype='f' and (k.conrelid in(select oid from rel_scope) or k.confrelid in(select oid from rel_scope))
),
acl_cells as (
 select a.rolname role,c.relname name,c.relkind kind,pg_get_userbyid(c.relowner) owner,
 array(select v from unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) v
  where case when c.relkind='S' then false else has_table_privilege(a.oid,c.oid,v) end order by v) table_privileges,
 array(select v from unnest(array['USAGE','SELECT','UPDATE']) v where case when c.relkind='S' then has_sequence_privilege(a.oid,c.oid,v) else false end order by v) sequence_privileges,
 pg_has_role(a.oid,c.relowner,'SET') can_set_owner,pg_has_role(a.oid,c.relowner,'USAGE') inherits_owner,
 pg_has_role(a.oid,c.relowner,'MEMBER') member_of_owner,has_schema_privilege(a.oid,c.relnamespace,'CREATE') schema_create
 from actors a cross join rel_scope c
),
column_cells as (
 select a.rolname role,c.relname relation,k.attname name,
 array(select v from unnest(array['SELECT','INSERT','UPDATE','REFERENCES']) v
  where has_column_privilege(a.oid,c.oid,k.attnum,v) order by v) privileges
 from actors a cross join rel_scope c join pg_attribute k on k.attrelid=c.oid
 where c.relkind in ('r','p','v','m','f') and k.attnum>0 and not k.attisdropped
),
roles as (
 select rolname name,rolsuper superuser,rolcreaterole create_role,rolcreatedb create_database,rolcanlogin login,
 rolinherit inherit,rolreplication replication,rolbypassrls bypass_rls from pg_roles
),
memberships as (
 select pg_get_userbyid(roleid) role,pg_get_userbyid(member) member,pg_get_userbyid(grantor) grantor,
 admin_option,inherit_option,set_option from pg_auth_members
),
default_acls as (
 select pg_get_userbyid(d.defaclrole) owner,coalesce(n.nspname,'*') schema,d.defaclobjtype kind,d.defaclacl::text[] acl
 from pg_default_acl d left join pg_namespace n on n.oid=d.defaclnamespace
 where d.defaclnamespace=0 or n.nspname in ('public','ga_private','auth','cp_excel_private','cp_excel_rpc_private')
),
event_triggers as (
 select e.evtname name,e.evtevent event,e.evtenabled enabled,pg_get_userbyid(e.evtowner) owner,p.proname routine,n.nspname routine_schema,
 encode(sha256(convert_to(replace(p.prosrc,chr(13),''),'UTF8')),'hex') routine_body_sha256
 from pg_event_trigger e join pg_proc p on p.oid=e.evtfoid join pg_namespace n on n.oid=p.pronamespace
),
view_relations as (
 select distinct n.nspname schema,c.relname relation,c.relkind kind,c.relrowsecurity rls
 from pg_rewrite w join pg_depend d on d.classid='pg_rewrite'::regclass and d.objid=w.oid and d.refclassid='pg_class'::regclass
 join pg_class c on c.oid=d.refobjid join pg_namespace n on n.oid=c.relnamespace
 where w.ev_class=to_regclass('public.akatsuki_task_status') and c.oid<>w.ev_class
),
view_routines as (
 select distinct n.nspname schema,p.proname name,oidvectortypes(p.proargtypes) types
 from pg_rewrite w join pg_depend d on d.classid='pg_rewrite'::regclass and d.objid=w.oid and d.refclassid='pg_proc'::regclass
 join pg_proc p on p.oid=d.refobjid join pg_namespace n on n.oid=p.pronamespace
 where w.ev_class=to_regclass('public.akatsuki_task_status')
),
sequence_links as (
 select c.relname sequence,n.nspname target_schema,r.relname target_relation,a.attname target_column,d.deptype
 from rel_scope c join pg_depend d on d.classid='pg_class'::regclass and d.objid=c.oid and d.refclassid='pg_class'::regclass
 join pg_class r on r.oid=d.refobjid join pg_namespace n on n.oid=r.relnamespace
 left join pg_attribute a on a.attrelid=r.oid and a.attnum=d.refobjsubid
 where c.relkind='S' and d.deptype in ('a','i')
)
select case when not exists(select from guard) then jsonb_build_object('connection',(select to_jsonb(x) from connection x))
 else jsonb_build_object('connection',(select to_jsonb(x) from connection x),
 'routines',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from routine_rows x),
 'relations',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from relations x),
 'columns',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from columns x),
 'policies',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from policies x),
 'triggers',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from triggers x),
 'rules',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from rules x),
 'foreign_keys',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from foreign_keys x),
 'acl_cells',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from acl_cells x),
 'column_cells',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from column_cells x),
 'roles',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from roles x),
 'memberships',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from memberships x),
 'default_acls',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from default_acls x),
 'event_triggers',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from event_triggers x),
 'view_relations',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from view_relations x),
 'view_routines',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from view_routines x),
 'sequence_links',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from sequence_links x))
 end;
rollback;
