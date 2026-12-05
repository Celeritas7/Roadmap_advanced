-- Synthetic supervised fresh-source witness. Never run against hosted data.
begin;
set local search_path='';
set local timezone='UTC';
do $guard$ begin
 if current_database()<>'rm_min_fixture' or current_user<>'postgres' or session_user<>'postgres'
 or current_setting('server_version_num')::int<>170006
 or current_setting('rm_fresh.fixture',true) is distinct from 'synthetic-only'
 or to_regclass('ga_private.rm_min_permits') is null
 or to_regclass('public.weekly_focus_entries') is null
 or to_regclass('ga_private.rm_min_source_witnesses') is not null
 then raise exception 'RM_FRESH_DISPOSABLE_ONLY';end if;
end $guard$;
create table ga_private.rm_min_source_witnesses(
 id uuid primary key,owner_id uuid not null,board_id text not null,item_key text not null,
 root_id uuid not null references ga_private.rm_min_roots(root_id),
 observed_at timestamptz not null default clock_timestamp(),
 before_image jsonb not null,source_revision text not null,
 review_ref text not null check(length(btrim(review_ref)) between 1 and 512)
);
create table ga_private.rm_min_source_admissions(
 witness_id uuid primary key references ga_private.rm_min_source_witnesses(id),
 source_id uuid not null unique references ga_private.rm_min_sources(id),
 owner_id uuid not null,seq bigint not null,
 reviewed_at timestamptz not null default clock_timestamp(),after_image jsonb not null,
 projection jsonb not null,review_ref text not null check(length(btrim(review_ref)) between 1 and 512),
 foreign key(owner_id,seq) references ga_private.rm_min_permits(owner_id,seq)
);
do $acl$ declare t text;begin
 foreach t in array array['rm_min_source_witnesses','rm_min_source_admissions'] loop
  execute format('alter table ga_private.%I enable row level security',t);
  execute format('revoke all on ga_private.%I from public,anon,authenticated,service_role,rm_min_writer',t);
  execute format('create trigger rm_min_fresh_immutable before update or delete on ga_private.%I for each row execute function ga_private.rm_min_review_guard()',t);
  execute format('create trigger rm_min_fresh_truncate before truncate on ga_private.%I for each statement execute function ga_private.rm_min_review_guard()',t);
 end loop;
end $acl$;
commit;
