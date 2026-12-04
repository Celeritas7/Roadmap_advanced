-- RM-A5B mirror visibility: DISPOSABLE PROTOTYPE, NOT an installer.
-- Independent of pair admission or mutation. Requires the reviewed 21B fence.
begin;
set local search_path='';
do $fixture$
begin
 if current_user<>'postgres' or session_user<>'postgres'
 or current_setting('server_version_num')::int/10000<>17
 or current_setting('rm_a5b_mirror.fixture',true) is distinct from 'synthetic-only'
 or to_regprocedure('ga_private.rm_a3b_legacy_fence()') is null
 or to_regprocedure('public.ga_roadmap_mirror_visibility()') is not null
 then raise exception 'RM_MIRROR_VISIBILITY_DISPOSABLE_ONLY';end if;
end $fixture$;

-- One STABLE statement snapshot. The owner comes only from verified Auth.
-- No caller-supplied owner, source identity, mutable operation or private
-- receipt read. Return display fields, not source payloads or raw addresses.
create function public.ga_roadmap_mirror_visibility() returns jsonb
language plpgsql stable security definer set search_path='' set timezone='UTC' as $visibility$
declare actor uuid:=auth.uid();result jsonb;
begin
 if actor is null or coalesce(auth.jwt()->>'is_anonymous','false')<>'false'
 or not exists(select from auth.users u where u.id=actor and u.email_confirmed_at is not null and u.is_anonymous is false)
 then raise exception 'RM_MIRROR_VISIBILITY_ACCESS_DENIED' using errcode='42501';end if;

 with
 tasks as materialized (
  select t.id,t.title,t.done,t.kind,t.tags,t.updated_at
  from public.roadmap_tasks t where t.user_id=actor order by t.id limit 5001
 ),
 links as materialized (
  select l.* from public.akatsuki_links l where l.user_id=actor and l.a_app='wf' and l.b_app='rm'
  order by l.id limit 5001
 ),
 events as materialized (
  select e.seq,e.src_addr,e.src_clock,e.payload,e.status,e.error,e.delivered_at
  from public.akatsuki_requests e where e.user_id=actor and e.from_app='wf' and e.to_app='rm' and e.kind='task.upsert'
  order by e.seq limit 20001
 ),
 matches as materialized (
  select t.*, x.n, x.link_id
  from tasks t cross join lateral (
   select count(*)::int n,(array_agg(l.id order by l.id))[1] link_id
   from links l where lower(l.b_addr->>'id')=t.id::text
  ) x
 ),
 assessed as (
  select t.id,t.title,t.done,t.updated_at,t.n,
   case when t.n=0 then 'unlinked-review'
    when t.n=1 and t.kind='task' and t.done is not null and t.updated_at is not null
     and coalesce(t.tags,'{}')@>array['wf'] and not(coalesce(t.tags,'{}')&&array['orphaned','wf-orphan'])
     and l.b_addr=jsonb_build_object('id',t.id) and l.kind='task.upsert' and l.source='wf'
     and l.orphaned_at is null and l.seq>0
     and jsonb_typeof(l.a_addr)='object'
     and jsonb_typeof(l.a_addr->'board_id')='string' and l.a_addr->>'board_id'~'[^[:space:]]'
     and jsonb_typeof(l.a_addr->'item_key')='string' and l.a_addr->>'item_key'~'[^[:space:]]'
     and jsonb_typeof(l.a_addr->'sub_id')='string' and l.a_addr->>'sub_id'~'[^[:space:]]'
     and octet_length(l.a_addr::text)<=4096
     and (select count(*) from links q where q.a_addr=l.a_addr)=1
     and e.seq=l.seq and e.src_addr=l.a_addr and e.src_clock is not distinct from l.a_clock
     and e.status='delivered' and e.error is null and e.delivered_at is not null
     and jsonb_typeof(e.payload)='object' and not(e.payload?'deleted')
     and (not(e.payload?'del') or e.payload->'del'='false'::jsonb)
     and jsonb_typeof(coalesce(e.payload->'title',e.payload->'t'))='string'
     and coalesce(e.payload->>'title',e.payload->>'t')~'[^[:space:]]'
     and (not(e.payload?'done') or jsonb_typeof(e.payload->'done')='boolean')
     and not exists(select from events q where q.src_addr=l.a_addr and q.seq>l.seq)
    then 'linked'
    else 'link-review' end state,
   case when t.n=1 then l.id else null end link_id,
   case when t.n=1 and l.seq>0 then l.seq::text else null end source_seq
  from matches t left join links l on t.n=1 and l.id=t.link_id
  left join events e on e.seq=l.seq
  where t.n>0 or (t.kind='task' and coalesce(t.tags,'{}')&&array['wf','orphaned','wf-orphan'])
 ),
 coverage as (
  select (select count(*) from tasks) task_count,(select count(*) from links) link_count,
   (select count(*) from events) event_count,
   (select count(*) from links l where not exists(select from tasks t where lower(l.b_addr->>'id')=t.id::text)) missing_links
 )
 select case when c.task_count>5000 or c.link_count>5000 or c.event_count>20000
  or exists(select from assessed a where a.title is null or octet_length(a.title)>4096
   or a.updated_at is null or not isfinite(a.updated_at) or a.done is null)
 then null else jsonb_build_object(
  'protocol','rm-a5b-mirror-visibility-v1','owner_id',actor,'complete',true,
  'scope','legacy-link-display-only','task_count',c.task_count,'link_count',c.link_count,
  'unmatched_link_count',c.missing_links,
  'records',(select coalesce(jsonb_agg(jsonb_build_object('task_id',a.id,'title',a.title,
    'done',a.done,'updated_at',a.updated_at,'state',a.state,'link_count',a.n,
    'link_id',a.link_id,'source_seq',a.source_seq) order by a.id),'[]') from assessed a),
  'productionQualified',false,'admissionEnabled',false,'mutationAllowed',false)
 end into result from coverage c;
 if result is null or octet_length(result::text)>2097152 then
  raise exception 'RM_MIRROR_VISIBILITY_INCOMPLETE' using errcode='54000';
 end if;
 return result;
end $visibility$;
revoke all on function public.ga_roadmap_mirror_visibility() from public,anon,authenticated,service_role;
grant execute on function public.ga_roadmap_mirror_visibility() to authenticated;
commit;
