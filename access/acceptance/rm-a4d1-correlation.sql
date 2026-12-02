-- RM-A4D1: exact-source historical correlation, review ONLY.
-- Complement Commonplace RM-A3D; not an identity receipt or recovery script.
-- Replace null inputs privately only under separate approved hosted read-only scope.
begin transaction isolation level repeatable read read only;
set local search_path=pg_catalog,public;
set local statement_timeout='30s';
set local lock_timeout='2s';
set local timezone='UTC';

with input(owner_id,linked_id,other_id,link_id,event_seq,address,expected_candidates,expected_links) as (
 values (null::uuid,null::uuid,null::uuid,null::uuid,null::bigint,null::jsonb,null::int,null::int) -- APPROVED_INPUTS
), anchor as materialized (
 select i.* from input i
 join auth.users u on u.id=i.owner_id and u.email_confirmed_at is not null and u.is_anonymous is false
 join public.roadmap_tasks t on t.id=i.linked_id and t.user_id=i.owner_id and t.kind='task'
 join public.roadmap_tasks d on d.id=i.other_id and d.user_id=i.owner_id and d.kind='task'
 join public.akatsuki_links l on l.id=i.link_id and l.user_id=i.owner_id
   and l.a_app='wf' and l.b_app='rm' and l.kind='task.upsert' and l.seq=i.event_seq
   and l.a_addr=i.address and l.b_addr=jsonb_build_object('id',i.linked_id) and l.orphaned_at is null
 join public.akatsuki_requests q on q.seq=i.event_seq and q.user_id=i.owner_id and q.src_addr=i.address
   and q.from_app='wf' and q.to_app='rm' and q.kind='task.upsert' and q.status='delivered'
   and q.src_clock is not distinct from l.a_clock and q.delivered_at is not null
   and q.reply is null and q.reply_seq is null and jsonb_typeof(q.payload)='object'
   and not(q.payload?'deleted') and coalesce(q.payload->'del','false'::jsonb)='false'::jsonb
 where i.linked_id<>i.other_id and i.event_seq between 1 and 9007199254740991
 and i.expected_candidates between 1 and 200 and i.expected_links between 1 and 5000
 and 'wf'=any(t.tags) and 'wf'=any(d.tags)
 and jsonb_typeof(i.address)='object' and octet_length(i.address::text)<=4096
 and i.address ?& array['board_id','item_key','sub_id']
 and not exists(select from jsonb_each(case when jsonb_typeof(i.address)='object' then i.address else '{}'::jsonb end) e
    where e.key in ('board_id','item_key','sub_id')
    and (jsonb_typeof(e.value)<>'string' or e.value#>>'{}'!~'[^[:space:]]'))
), route_links as materialized (
 select l.* from anchor a join public.akatsuki_links l on l.user_id=a.owner_id and l.a_app='wf' and l.b_app='rm' limit 5001
), route_events as materialized (
 select q.* from anchor a join public.akatsuki_requests q on q.user_id=a.owner_id
 and q.from_app='wf' and q.to_app='rm' and q.kind='task.upsert' limit 20001
), candidates as materialized (
 select t.* from anchor a join public.roadmap_tasks t on t.user_id=a.owner_id
 where coalesce(t.tags,'{}')&&array['wf','orphaned','wf-orphan']
 and not exists(select from route_links l where l.b_addr=jsonb_build_object('id',t.id))
 limit 201
), scope as materialized (
 select a.* from anchor a where (select count(*) from route_links)=a.expected_links
 and (select count(*) from route_events)<=20000
 and (select count(*) from candidates)=a.expected_candidates
 and exists(select from candidates c where c.id=a.other_id)
 and (select count(*) from route_links l where l.a_addr=a.address)=1
 and (select count(*) from route_links l where l.b_addr=jsonb_build_object('id',a.linked_id))=1
), valid_history as materialized (
 select q.seq,q.src_addr,q.created_at,q.delivered_at,
   case when jsonb_typeof(q.payload->'title')='string' then btrim(q.payload->>'title')
        when (not(q.payload?'title') or q.payload->'title'='null'::jsonb) and jsonb_typeof(q.payload->'t')='string' then btrim(q.payload->>'t') end historical_title
 from route_events q join scope s on q.user_id=s.owner_id
 where q.status='delivered' and q.reply is null and q.reply_seq is null and q.delivered_at>=q.created_at
 and q.seq between 1 and 9007199254740991 and jsonb_typeof(q.payload)='object'
 and not(q.payload?'deleted') and coalesce(q.payload->'del','false'::jsonb)='false'::jsonb
 and jsonb_typeof(q.src_addr)='object' and octet_length(q.src_addr::text)<=4096
 and q.src_addr ?& array['board_id','item_key','sub_id']
 and not exists(select from jsonb_each(case when jsonb_typeof(q.src_addr)='object' then q.src_addr else '{}'::jsonb end) e
   where e.key in ('board_id','item_key','sub_id')
   and (jsonb_typeof(e.value)<>'string' or e.value#>>'{}'!~'[^[:space:]]'))
), linked_targets as materialized (
 select l.id link_id,l.a_addr,l.seq,l.orphaned_at,t.id target_id,t.created_at,t.title,t.tags,t.parent_id,
   coalesce(l.kind='task.upsert' and l.orphaned_at is null and l.a_clock is not distinct from q.src_clock
     and h.seq is not null and h.src_addr=l.a_addr and t.kind='task' and 'wf'=any(t.tags)
     and (select count(*) from route_links other where other.a_addr=l.a_addr)=1
     and (select count(*) from route_links other where other.b_addr=l.b_addr)=1,false) coherent
 from scope s join route_links l on l.user_id=s.owner_id
 join public.roadmap_tasks t on t.user_id=s.owner_id and l.b_addr=jsonb_build_object('id',t.id)
 left join route_events q on q.seq=l.seq and q.src_addr=l.a_addr
 left join valid_history h on h.seq=l.seq and h.src_addr=l.a_addr
), historical_hits as materialized (
 -- An event window plus historical payload-title equality is correlation only.
 -- The one-second tolerance is deliberate; never infer a source from title alone.
 select c.id candidate_id,h.src_addr,h.seq
 from candidates c join scope s on c.user_id=s.owner_id
 join valid_history h on h.historical_title=c.title and h.historical_title<>''
 and c.created_at between h.created_at-interval '1 second' and h.delivered_at+interval '1 second'
), close_hits as materialized (
 -- Include time-near targets even when current title or tags differ.
 select c.id candidate_id,l.a_addr src_addr
 from candidates c join scope s on c.user_id=s.owner_id
 join linked_targets l on l.coherent and abs(extract(epoch from c.created_at-l.created_at))<=1
), addresses as materialized (
 select candidate_id,src_addr from historical_hits
 union select candidate_id,src_addr from close_hits
), bounds as (
 select (select count(*) from addresses) total_addresses,
  exists(select from addresses group by candidate_id having count(*)>20) too_many_addresses,
  exists(select from historical_hits group by candidate_id,src_addr having count(*)>20) too_many_events,
  exists(select from addresses a join route_links l on l.a_addr=a.src_addr group by a.candidate_id,a.src_addr having count(*)>20) too_many_links
), ready as (
 select s.* from scope s cross join bounds b
 where b.total_addresses<=400 and not b.too_many_addresses and not b.too_many_events and not b.too_many_links
), per_source as (
 select a.candidate_id,a.src_addr,
  (select coalesce(jsonb_agg(h.seq order by h.seq),'[]'::jsonb) from historical_hits h
    where h.candidate_id=a.candidate_id and h.src_addr=a.src_addr) historical_sequences,
  exists(select from close_hits h where h.candidate_id=a.candidate_id and h.src_addr=a.src_addr) near_target,
  (select count(*) from route_events q where q.src_addr=a.src_addr and q.status='pending') pending_events,
  (select count(*) from route_events q where q.src_addr=a.src_addr and (q.payload->'del'='true'::jsonb or q.payload?'deleted')) deletion_markers,
  (select count(*) from route_events q where q.src_addr<>a.src_addr and q.src_addr->'board_id'=a.src_addr->'board_id'
    and q.src_addr->'item_key'=a.src_addr->'item_key' and q.src_addr->'sub_id'=a.src_addr->'sub_id')+
  (select count(*) from route_links l where l.a_addr<>a.src_addr and l.a_addr->'board_id'=a.src_addr->'board_id'
    and l.a_addr->'item_key'=a.src_addr->'item_key' and l.a_addr->'sub_id'=a.src_addr->'sub_id') tuple_variants,
  (select coalesce(jsonb_agg(jsonb_build_object(
   'link_id',l.id,'seq_text',l.seq::text,'owned_target_id',t.target_id,
   'coherent',coalesce(t.coherent,false),'orphaned',l.orphaned_at is not null,
   'creation_delta_ms',round(abs(extract(epoch from c.created_at-t.created_at))*1000,3),
   'same_title',c.title=t.title,'same_tags',c.tags=t.tags,'same_parent',c.parent_id is not distinct from t.parent_id
  ) order by l.id),'[]'::jsonb) from route_links l left join linked_targets t on t.link_id=l.id where l.a_addr=a.src_addr) links
 from addresses a join ready s on true join candidates c on c.id=a.candidate_id and c.user_id=s.owner_id
), rows as (
 select c.id,c.parent_id,c.kind,c.created_at,c.updated_at,c.done,c.tags,c.streak,c.streak_day,
   c.id=s.other_id original_unlinked,
   (select count(*) from per_source a where a.candidate_id=c.id) possible_sources,
   (select coalesce(jsonb_agg(to_jsonb(a)-'candidate_id' order by a.src_addr::text),'[]'::jsonb)
    from per_source a where a.candidate_id=c.id) sources,
   (select count(*) from public.akatsuki_links l where
    ((l.b_app='rm' and l.b_addr->>'id'=c.id::text) or (l.a_app='rm' and l.a_addr->>'id'=c.id::text))) any_known_hub_links
 from candidates c join ready s on c.user_id=s.owner_id
)
select jsonb_build_object(
 'protocol','rm.a4d1.correlation.v1',
 'read_only',current_setting('transaction_read_only'),
 'observed_at',statement_timestamp(),
 'status',case when not exists(select from anchor) then 'HOLD_ANCHOR'
   when not exists(select from scope) then 'HOLD_SCOPE_DRIFT'
   when not exists(select from ready) then 'HOLD_EVIDENCE_LIMIT'
   else 'HOLD_REVIEW_ONLY' end,
 'counts',case when exists(select from anchor) then jsonb_build_object(
   'candidates',(select count(*) from candidates),'links',(select count(*) from route_links),
   'events',(select count(*) from route_events)) end,
 'rows',(select coalesce(jsonb_agg(to_jsonb(r) order by r.id),'[]'::jsonb) from rows r),
 'recovery_authorized',false,
 'note','Correlation only; join with independent Commonplace evidence and review exact candidate IDs. Never infer identity or cleanup from a title, time window or unique result.'
) as rm_a4d1_report;
rollback;
