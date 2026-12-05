-- Disposable-only native safety delta; no change to the original mirror fence.
begin;
set local search_path='';
set local timezone='UTC';
do $guard$ begin
 if current_database()<>'rm_min_fixture' or current_user<>'postgres' or session_user<>'postgres'
 or current_setting('server_version_num')::int<>170006
 or current_setting('rm_native_safety.fixture',true) is distinct from 'synthetic-only'
 or to_regprocedure('ga_private.rm_min_fence()') is null
 or to_regprocedure('public.roadmap_start_session(uuid,text,text)') is null
 or to_regprocedure('public.roadmap_complete_session(uuid,text,text,integer,jsonb,text)') is null
 or to_regprocedure('public.ga_roadmap_native_patch(jsonb)') is not null
 then raise exception 'RM_NATIVE_DISPOSABLE_ONLY';end if;
end $guard$;

-- Only the current signed identity's confirmation state is returned.
create function ga_private.rm_native_actor_ok() returns boolean
language sql stable security definer set search_path='' as $actor$
 select coalesce((nullif(current_setting('request.jwt.claims',true),'')::jsonb)->>'is_anonymous','false')='false'
 and auth.uid() is not null and exists(
  select from auth.users u where u.id=auth.uid() and u.email_confirmed_at is not null and u.is_anonymous=false)
$actor$;
revoke all on function ga_private.rm_native_actor_ok() from public,anon,authenticated,service_role;
grant execute on function ga_private.rm_native_actor_ok() to authenticated;

create policy rm_native_confirmed_actor on public.roadmap_tasks
 as restrictive for all to authenticated
 using ((select ga_private.rm_native_actor_ok())) with check ((select ga_private.rm_native_actor_ok()));
create policy rm_native_confirmed_actor on public.roadmap_study_sessions
 as restrictive for all to authenticated
 using ((select ga_private.rm_native_actor_ok())) with check ((select ga_private.rm_native_actor_ok()));

-- Definer calls also reach this guard. Existing ledger rows are untouched.
create function ga_private.rm_native_session_owner() returns trigger
language plpgsql security definer set search_path='' as $session$
declare actor uuid:=auth.uid();
begin
 if actor is not null and (not ga_private.rm_native_actor_ok() or new.user_id is distinct from actor)
 then raise exception 'RM_NATIVE_SESSION_OWNER_REQUIRED' using errcode='42501';end if;
 if tg_op='UPDATE' and (new.id is distinct from old.id or new.user_id is distinct from old.user_id)
 then raise exception 'RM_NATIVE_SESSION_IDENTITY_IMMUTABLE' using errcode='42501';end if;
 if new.task_id is not null then
  perform 1 from public.roadmap_tasks t where t.id=new.task_id and t.user_id=new.user_id for share;
  if not found then raise exception 'RM_NATIVE_SESSION_TASK_REQUIRED' using errcode='42501';end if;
 end if;
 return new;
end $session$;
revoke all on function ga_private.rm_native_session_owner() from public,anon,authenticated,service_role;
create trigger rm_native_session_owner before insert or update on public.roadmap_study_sessions
 for each row execute function ga_private.rm_native_session_owner();
alter table public.roadmap_study_sessions enable always trigger rm_native_session_owner;

-- One ordinary task batch = one transaction. Invoker only: no fence bypass.
create function public.ga_roadmap_native_patch(p_changes jsonb) returns jsonb
language plpgsql security invoker set search_path='' set timezone='UTC' as $patch$
declare actor uuid:=auth.uid();e jsonb;p jsonb;v record;
 before_row public.roadmap_tasks;after_row public.roadmap_tasks;
 results jsonb:='[]'::jsonb;target uuid;requested integer;
begin
 if not ga_private.rm_native_actor_ok() then raise exception 'RM_NATIVE_ACTOR_DENIED' using errcode='42501';end if;
 if jsonb_typeof(p_changes) is distinct from 'array' then raise exception 'RM_NATIVE_BATCH_INVALID' using errcode='22023';end if;
 requested:=jsonb_array_length(p_changes);
 if requested not between 1 and 500 or octet_length(p_changes::text)>262144
 then raise exception 'RM_NATIVE_BATCH_INVALID' using errcode='22023';end if;
 for e in select value from jsonb_array_elements(p_changes) loop
  if jsonb_typeof(e) is distinct from 'object' then raise exception 'RM_NATIVE_BATCH_INVALID' using errcode='22023';end if;
  if (select count(*) from jsonb_object_keys(e))<>3 or not(e?&array['id','expected_updated_at','patch'])
   or jsonb_typeof(e->'id') is distinct from 'string' or not coalesce(pg_input_is_valid(e->>'id','uuid'),false)
   or jsonb_typeof(e->'expected_updated_at') not in ('string','null')
   or (e->>'expected_updated_at' is not null and not pg_input_is_valid(e->>'expected_updated_at','timestamp with time zone'))
   or jsonb_typeof(e->'patch') is distinct from 'object'
  then raise exception 'RM_NATIVE_BATCH_INVALID' using errcode='22023';end if;
  p:=e->'patch';
  if p='{}'::jsonb or exists(select from jsonb_object_keys(p) k where k not in ('parent_id','title','done','position','expanded','tags','streak','streak_day'))
  then raise exception 'RM_NATIVE_PATCH_INVALID' using errcode='22023';end if;
  for v in select key,value from jsonb_each(p) loop
   if v.key in ('done','expanded') and jsonb_typeof(v.value)<>'boolean'
   or v.key in ('position','streak') and (jsonb_typeof(v.value)<>'number' or not coalesce(pg_input_is_valid(v.value#>>'{}','integer'),false))
   or v.key='title' and (jsonb_typeof(v.value)<>'string' or btrim(v.value#>>'{}')='' or octet_length(v.value#>>'{}')>8192)
   or v.key='parent_id' and (jsonb_typeof(v.value) not in ('string','null') or (jsonb_typeof(v.value)='string' and not pg_input_is_valid(v.value#>>'{}','uuid')))
   or v.key='streak_day' and (jsonb_typeof(v.value) not in ('string','null') or (jsonb_typeof(v.value)='string' and not pg_input_is_valid(v.value#>>'{}','date')))
   or v.key='tags' and jsonb_typeof(v.value)<>'array'
   then raise exception 'RM_NATIVE_PATCH_INVALID' using errcode='22023';end if;
   if v.key='tags' then
    if jsonb_array_length(v.value)>256 or exists(select from jsonb_array_elements(v.value) x where jsonb_typeof(x)<>'string' or octet_length(x#>>'{}')>512)
    then raise exception 'RM_NATIVE_PATCH_INVALID' using errcode='22023';end if;
   end if;
  end loop;
 end loop;
 if (select count(distinct (value->>'id')::uuid) from jsonb_array_elements(p_changes))<>requested
 then raise exception 'RM_NATIVE_DUPLICATE_ID' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text,15015));
 for e in select value from jsonb_array_elements(p_changes) order by (value->>'id')::uuid loop
  select * into before_row from public.roadmap_tasks where id=(e->>'id')::uuid and user_id=actor for update;
  if not found or before_row.updated_at is distinct from (e->>'expected_updated_at')::timestamptz
  then raise exception 'RM_NATIVE_ROW_STALE_OR_UNAVAILABLE' using errcode='PT409';end if;
  p:=e->'patch';
  if p?'parent_id' and p->>'parent_id' is not null then
   target:=(p->>'parent_id')::uuid;
   if target=before_row.id then raise exception 'RM_NATIVE_PARENT_REQUIRED' using errcode='PT409';end if;
   perform 1 from public.roadmap_tasks t where t.id=target and t.user_id=actor and t.kind='group' for share;
   if not found then raise exception 'RM_NATIVE_PARENT_REQUIRED' using errcode='PT409';end if;
  end if;
 end loop;
 for e in select value from jsonb_array_elements(p_changes) order by (value->>'id')::uuid loop
  select * into before_row from public.roadmap_tasks where id=(e->>'id')::uuid and user_id=actor;
  p:=e->'patch';
  after_row:=jsonb_populate_record(before_row,p);
  update public.roadmap_tasks set parent_id=after_row.parent_id,title=after_row.title,done=after_row.done,
   position=after_row.position,expanded=after_row.expanded,tags=after_row.tags,
   streak=after_row.streak,streak_day=after_row.streak_day
   where id=before_row.id and user_id=actor returning * into after_row;
  if not found then raise exception 'RM_NATIVE_ROW_NOT_SAVED' using errcode='PT409';end if;
  results:=results||jsonb_build_array(to_jsonb(after_row)-'user_id');
 end loop;
 for e in select value from jsonb_array_elements(p_changes) where (value->'patch')?'parent_id' loop
  if exists(with recursive ancestry(id,parent_id,path,cycle) as (
    select t.id,t.parent_id,array[t.id],false from public.roadmap_tasks t where t.id=(e->>'id')::uuid and t.user_id=actor
    union all
    select t.id,t.parent_id,a.path||t.id,t.id=any(a.path)
    from ancestry a join public.roadmap_tasks t on t.id=a.parent_id and t.user_id=actor where not a.cycle)
   select from ancestry where cycle)
  then raise exception 'RM_NATIVE_PARENT_CYCLE' using errcode='PT409';end if;
 end loop;
 return results;
end $patch$;
revoke all on function public.ga_roadmap_native_patch(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.ga_roadmap_native_patch(jsonb) to authenticated;
-- The pinned session renderer appends the routine delta and commit.
