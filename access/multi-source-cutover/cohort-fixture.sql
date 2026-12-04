-- Synthetic-only successor to the fully qualified A5B stream. No installer.
begin;
set local search_path='';
set local timezone='UTC';
do $fixture$
begin
 if current_user<>'postgres' or session_user<>'postgres'
 or current_setting('server_version_num')::int/10000<>17
 or current_setting('rm_a5c_cohort.fixture',true) is distinct from 'synthetic-only'
 or to_regclass('ga_private.rm_a5c_fresh_cohorts') is not null
 or to_regprocedure('public.ga_roadmap_stream_next()') is null
 then raise exception 'RM_COHORT_DISPOSABLE_ONLY';end if;
end $fixture$;
alter table ga_private.rm_a5b_event_permits drop constraint rm_a5b_event_permits_pkey;
alter table ga_private.rm_a5b_event_permits add primary key(owner_id,event_seq);
create unique index rm_a5c_permit_address on ga_private.rm_a5b_event_permits(owner_id,md5(source_address::text));
alter table ga_private.rm_a5b_stream_reviews drop constraint rm_a5b_stream_reviews_pkey;
alter table ga_private.rm_a5b_stream_reviews add primary key(owner_id,anchor_seq);
create unique index rm_a5c_review_address on ga_private.rm_a5b_stream_reviews(owner_id,md5(source_address::text));

-- Fixed fresh-only membership. No open owner-wide approval, no adoption of
-- legacy links and no extension of a cohort after its first declaration.
create table ga_private.rm_a5c_fresh_cohorts(
 owner_id uuid primary key,
 sources jsonb not null check(jsonb_typeof(sources)='array'),
 review_ref text not null check(length(btrim(review_ref)) between 1 and 512)
);
alter table ga_private.rm_a5c_fresh_cohorts enable row level security;
revoke all on ga_private.rm_a5c_fresh_cohorts from public,anon,authenticated,service_role;
create function ga_private.rm_a5c_cohort_guard() returns trigger
language plpgsql set search_path='' as $cohort$
begin
 if tg_op<>'INSERT' or current_user<>'postgres' or session_user<>'postgres'
 then raise exception 'RM_COHORT_IMMUTABLE' using errcode='42501';end if;
 perform ga_private.rm_hold_lock(new.owner_id);
 if jsonb_typeof(new.sources) is distinct from 'array'
 then raise exception 'RM_COHORT_INVALID_SOURCES' using errcode='22023';end if;
 if jsonb_array_length(new.sources) not between 2 and 8
 or octet_length(new.sources::text)>32768
 or exists(select from jsonb_array_elements(new.sources) as s(addr)
  where jsonb_typeof(s.addr) is distinct from 'object' or octet_length(s.addr::text)>4096
   or s.addr->>'board_id'='rm'
   or exists(select from unnest(array['board_id','item_key','sub_id']) k
     where jsonb_typeof(s.addr->k) is distinct from 'string' or btrim(s.addr->>k)=''))
 or (select count(distinct jsonb_build_array(s.addr->'board_id',s.addr->'item_key',s.addr->'sub_id'))
  from jsonb_array_elements(new.sources) s(addr))<>jsonb_array_length(new.sources)
 then raise exception 'RM_COHORT_INVALID_SOURCES' using errcode='22023';end if;
 if exists(select from ga_private.rm_a5b_event_permits p where p.owner_id=new.owner_id)
 or exists(select from jsonb_array_elements(new.sources) s(addr)
  join public.akatsuki_links l on l.user_id=new.owner_id and l.a_app='wf' and l.b_app='rm'
   and jsonb_build_array(l.a_addr->'board_id',l.a_addr->'item_key',l.a_addr->'sub_id')=
    jsonb_build_array(s.addr->'board_id',s.addr->'item_key',s.addr->'sub_id'))
 or exists(select from jsonb_array_elements(new.sources) s(addr)
  join ga_private.roadmap_mirror_pairs p on p.auth_user_id=new.owner_id
   and jsonb_build_array(p.address->'board_id',p.address->'item_key',p.address->'sub_id')=
    jsonb_build_array(s.addr->'board_id',s.addr->'item_key',s.addr->'sub_id'))
 then raise exception 'RM_COHORT_FRESH_ONLY' using errcode='40001';end if;
 return new;
end $cohort$;
create trigger rm_a5c_cohort_guard before insert or update or delete on ga_private.rm_a5c_fresh_cohorts
 for each row execute function ga_private.rm_a5c_cohort_guard();
create trigger rm_a5c_cohort_truncate before truncate on ga_private.rm_a5c_fresh_cohorts
 for each statement execute function ga_private.rm_a5c_cohort_guard();

create function ga_private.rm_a5c_permit_guard() returns trigger
language plpgsql set search_path='' as $permit$
declare c ga_private.rm_a5c_fresh_cohorts;
begin
 if current_user<>'postgres' or session_user<>'postgres'
 then raise exception 'RM_COHORT_OPERATOR_ONLY' using errcode='42501';end if;
 perform ga_private.rm_hold_lock(new.owner_id);
 select * into c from ga_private.rm_a5c_fresh_cohorts where owner_id=new.owner_id for share;
 if not found then
  if exists(select from ga_private.rm_a5b_event_permits p where p.owner_id=new.owner_id)
  then raise exception 'RM_COHORT_REQUIRED' using errcode='40001';end if;
 elsif new.mode<>'fresh' or not exists(select from jsonb_array_elements(c.sources) s(addr) where s.addr=new.source_address)
 or exists(select from ga_private.rm_a5b_event_permits p where p.owner_id=new.owner_id
   and (p.source_address=new.source_address or p.preserved_digest<>new.preserved_digest))
 or ga_private.rm_a5b_preserved_digest(new.owner_id,new.source_address,null) is distinct from new.preserved_digest
 then raise exception 'RM_COHORT_EXACT_PERMIT_REQUIRED' using errcode='40001';end if;
 return new;
end $permit$;
create trigger rm_a5c_permit_guard before insert on ga_private.rm_a5b_event_permits
 for each row execute function ga_private.rm_a5c_permit_guard();

-- Every declared source needs its own exact event permit before any can run.
-- This check grants no new identity or sender authority.
create function ga_private.rm_a5c_require_cohort(p_owner uuid) returns void
language plpgsql set search_path='' as $required$
declare c ga_private.rm_a5c_fresh_cohorts;
begin
 select * into c from ga_private.rm_a5c_fresh_cohorts where owner_id=p_owner for share;
 if not found then return;end if;
 if (select count(*) from ga_private.rm_a5b_event_permits p where p.owner_id=p_owner)<>jsonb_array_length(c.sources)
 or (select count(distinct p.preserved_digest) from ga_private.rm_a5b_event_permits p where p.owner_id=p_owner)<>1
 or exists(select from jsonb_array_elements(c.sources) s(addr)
  where not exists(select from ga_private.rm_a5b_event_permits p where p.owner_id=p_owner
   and p.source_address=s.addr and p.mode='fresh'))
 then raise exception 'RM_COHORT_INCOMPLETE' using errcode='40001';end if;
end $required$;
create function ga_private.rm_a5c_review_insert_guard() returns trigger
language plpgsql set search_path='' as $review$
begin
 if current_user<>'postgres' or session_user<>'postgres'
 then raise exception 'RM_COHORT_OPERATOR_ONLY' using errcode='42501';end if;
 perform ga_private.rm_hold_lock(new.owner_id);
 perform ga_private.rm_a5c_require_cohort(new.owner_id);
 if not exists(select from ga_private.rm_a5b_event_permits v
  join ga_private.roadmap_mirror_pairs p on p.auth_user_id=v.owner_id and p.address=v.source_address
  join public.akatsuki_links l on l.user_id=v.owner_id and l.a_app='wf' and l.b_app='rm'
   and l.a_addr=v.source_address and l.b_addr=jsonb_build_object('id',p.task_id)
  join ga_private.roadmap_hub_acknowledged a on a.auth_user_id=v.owner_id and a.seq=v.event_seq
  where v.owner_id=new.owner_id and v.source_address=new.source_address and v.event_seq=new.anchor_seq
   and p.task_id=new.task_id and l.id=new.link_id and a.result->'address'=v.source_address
   and a.result->>'outcome'='paired' and a.result->>'status'='delivered')
 then raise exception 'RM_COHORT_GENUINE_ANCHOR_REQUIRED' using errcode='40001';end if;
 return new;
end $review$;
create trigger rm_a5c_review_insert_guard before insert on ga_private.rm_a5b_stream_reviews
 for each row execute function ga_private.rm_a5c_review_insert_guard();
revoke all on function ga_private.rm_a5c_cohort_guard(),ga_private.rm_a5c_permit_guard(),
 ga_private.rm_a5c_require_cohort(uuid),ga_private.rm_a5c_review_insert_guard() from public,anon,authenticated,service_role;
-- The renderer appends four source-checked body-only changes and commit.
