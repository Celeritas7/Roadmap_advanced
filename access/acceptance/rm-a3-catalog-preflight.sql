-- RM-A3: CATALOG-ONLY PREFLIGHT. Review and approve separately before executing.
-- This file is not a migration and is not a production installation candidate.
-- PostgreSQL 17. No application/auth/ledger rows, RPC calls, credentials or writes.
-- Missing objects are reported explicitly; no outcome is an activation approval.
begin transaction read only;
set local search_path = pg_catalog, public;
set local statement_timeout = '20s';
set local lock_timeout = '2s';

with wanted(schema_name, relation_name) as (
  values
    ('public','roadmap_tasks'), ('public','roadmap_daily_logs'),
    ('public','roadmap_study_sessions'), ('public','roadmap_task_resources'),
    ('public','roadmap_suggestions'), ('public','roadmap_comparisons'),
    ('public','roadmap_comparison_items'),
    ('public','akatsuki_requests'), ('public','akatsuki_links'),
    ('public','akatsuki_cursors'), ('public','akatsuki_vocab'),
    ('public','akatsuki_routes'), ('public','akatsuki_apps'),
    ('ga_private','owner_links'), ('ga_private','client_cutovers'),
    ('ga_private','roadmap_control'), ('ga_private','roadmap_creation_receipts'),
    ('ga_private','roadmap_creation_ids'), ('ga_private','roadmap_mirror_access'),
    ('ga_private','roadmap_mirror_pairs'), ('ga_private','roadmap_mirror_receipts'),
    ('ga_private','roadmap_completion_access'), ('ga_private','roadmap_done_requests'),
    ('ga_private','roadmap_done_aliases'), ('ga_private','roadmap_done_receipts'),
    ('ga_private','roadmap_hub_access'), ('ga_private','roadmap_hub_received'),
    ('ga_private','roadmap_hub_acknowledged')
), browser_roles as (
  select oid,rolname from pg_roles where rolname in ('anon','authenticated','service_role')
), relations as (
  select w.schema_name,w.relation_name,c.*
  from wanted w
  left join pg_namespace n on n.nspname=w.schema_name
  left join pg_class c on c.relnamespace=n.oid and c.relname=w.relation_name
), relation_report as (
  select r.schema_name,r.relation_name,
    jsonb_build_object(
      'present',r.oid is not null,
      'kind',r.relkind,
      'owner',pg_get_userbyid(r.relowner),
      'rls',r.relrowsecurity,'force_rls',r.relforcerowsecurity,
      'acl',r.relacl::text,
      'columns_md5',(
        select md5(string_agg(a.attname||':'||format_type(a.atttypid,a.atttypmod)||':'||
            a.attnotnull::text||':'||coalesce(pg_get_expr(d.adbin,d.adrelid),''),
            '|' order by a.attnum))
        from pg_attribute a left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
        where a.attrelid=r.oid and a.attnum>0 and not a.attisdropped),
      'constraints_md5',(
        select md5(string_agg(conname||':'||pg_get_constraintdef(oid)||':'||convalidated,
            E'\n' order by conname))
        from pg_constraint where conrelid=r.oid),
      'columns',coalesce((
        select jsonb_agg(jsonb_build_object('name',a.attname,'type',format_type(a.atttypid,a.atttypmod),
          'not_null',a.attnotnull,'default',pg_get_expr(d.adbin,d.adrelid),
          'acl',a.attacl::text) order by a.attnum)
        from pg_attribute a left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
        where a.attrelid=r.oid and a.attnum>0 and not a.attisdropped),'[]'::jsonb),
      'constraints',coalesce((
        select jsonb_agg(jsonb_build_object('name',conname,'definition',pg_get_constraintdef(oid),
          'validated',convalidated) order by conname)
        from pg_constraint where conrelid=r.oid),'[]'::jsonb),
      'policies',coalesce((
        select jsonb_agg(jsonb_build_object('name',policyname,'command',cmd,'roles',roles,
          'mode',permissive,'using',qual,'check',with_check) order by policyname)
        from pg_policies p where p.schemaname=r.schema_name and p.tablename=r.relation_name),'[]'::jsonb),
      'triggers',coalesce((
        select jsonb_agg(jsonb_build_object('name',tgname,'enabled',tgenabled,
          'definition',pg_get_triggerdef(oid),'function',tgfoid::regprocedure::text) order by tgname)
        from pg_trigger where tgrelid=r.oid and not tgisinternal),'[]'::jsonb),
      'effective_privileges',coalesce((
        select jsonb_agg(jsonb_build_object('role',b.rolname,
          'select',has_table_privilege(b.oid,r.oid,'SELECT'),
          'insert',has_table_privilege(b.oid,r.oid,'INSERT'),
          'update',has_table_privilege(b.oid,r.oid,'UPDATE'),
          'delete',has_table_privilege(b.oid,r.oid,'DELETE'),
          'truncate',has_table_privilege(b.oid,r.oid,'TRUNCATE'),
          'column_insert',has_any_column_privilege(b.oid,r.oid,'INSERT'),
          'column_update',has_any_column_privilege(b.oid,r.oid,'UPDATE')) order by b.rolname)
        from browser_roles b where r.oid is not null and r.relkind in ('r','p','v','m','f')),'[]'::jsonb)
    ) as detail
  from relations r
), wanted_routines(schema_name,routine_name) as (
  values
    ('public','akatsuki_consume'), ('public','akatsuki_ack'), ('public','akatsuki_defer'),
    ('public','akatsuki_orphan'), ('public','akatsuki_publish'), ('public','akatsuki_reply'),
    ('public','akatsuki_replies'), ('public','akatsuki_fail'),
    ('public','roadmap_start_session'), ('public','roadmap_complete_session'),
    ('public','ga_roadmap_create_tasks'), ('public','ga_roadmap_receive_task'),
    ('public','ga_roadmap_prepare_done'), ('public','ga_roadmap_reconcile_done'),
    ('public','ga_roadmap_done_recovery'), ('public','ga_roadmap_receive_task_event'),
    ('public','ga_roadmap_ack_task_event'), ('ga_private','roadmap_hub_actor'),
    ('ga_private','roadmap_hub_event'), ('ga_private','roadmap_hub_evidence'),
    ('ga_private','roadmap_completion_actor'), ('ga_private','insert_roadmap_created_task')
), routines as (
  select w.schema_name,w.routine_name,p.oid,p.proowner,p.prosecdef,p.proconfig,
    p.prosrc,p.proacl,p.provolatile,p.prokind
  from wanted_routines w
  left join pg_namespace n on n.nspname=w.schema_name
  left join pg_proc p on p.pronamespace=n.oid and p.proname=w.routine_name
), routine_report as (
  select schema_name,routine_name,
    jsonb_build_object('present',oid is not null,
      'signature',case when oid is not null then format('%I.%I(%s)',schema_name,routine_name,
        pg_get_function_identity_arguments(oid)) end,
      'owner',pg_get_userbyid(proowner),'security_definer',prosecdef,'kind',prokind,
      'volatility',provolatile,'settings',proconfig,'acl',proacl::text,
      'body_md5',md5(replace(prosrc,chr(13),'')),
      'effective_execute',coalesce((
        select jsonb_agg(jsonb_build_object('role',b.rolname,
          'execute',has_function_privilege(b.oid,routines.oid,'EXECUTE')) order by b.rolname)
        from browser_roles b where routines.oid is not null),'[]'::jsonb)
    ) as detail
  from routines
)
select jsonb_build_object(
  'report','RM-A3-catalog-v1',
  'observed_at',statement_timestamp(),
  'server_version',current_setting('server_version'),
  'database',current_database(),
  'transaction_read_only',current_setting('transaction_read_only'),
  'browser_roles',(select coalesce(jsonb_agg(rolname order by rolname),'[]'::jsonb) from browser_roles),
  'relations',(select jsonb_object_agg(schema_name||'.'||relation_name,detail) from relation_report),
  'routines',(select jsonb_agg(jsonb_build_object('schema',schema_name,'name',routine_name,'detail',detail)
    order by schema_name,routine_name,detail->>'signature') from routine_report),
  'sequence',(
    select jsonb_build_object('present',c.oid is not null,'owner',pg_get_userbyid(c.relowner),
      'acl',c.relacl::text,'privileges',coalesce((
        select jsonb_agg(jsonb_build_object('role',b.rolname,
          'usage',has_sequence_privilege(b.oid,c.oid,'USAGE'),
          'select',has_sequence_privilege(b.oid,c.oid,'SELECT'),
          'update',has_sequence_privilege(b.oid,c.oid,'UPDATE')) order by b.rolname)
        from browser_roles b where c.oid is not null),'[]'::jsonb))
    from (select to_regclass('public.akatsuki_seq') as id) s
    left join pg_class c on c.oid=s.id and c.relkind='S')
) as rm_a3_catalog;
rollback;
