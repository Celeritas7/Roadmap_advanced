-- RM-A4: read-only reconciliation inventory. NOT a recovery or pair-seeding script.
-- Supply only separately approved IDs and exact original WF JSON address at runtime.
-- The checked-in null inputs intentionally fail closed and never select an owner.
-- Never commit real owner IDs, task IDs, titles or source addresses into this public repository.
begin transaction isolation level repeatable read read only;
set local search_path=pg_catalog,public;
set local statement_timeout='20s';
set local lock_timeout='2s';

with input(canonical_id,candidate_id,address) as (
 values (null::uuid, null::uuid, null::jsonb) -- APPROVED_INPUTS
), owner_scope as (
 select c.user_id as owner,c.id as canonical_id,d.id as candidate_id,i.address
 from input i
 join public.roadmap_tasks c on c.id=i.canonical_id
 join public.roadmap_tasks d on d.id=i.candidate_id and d.user_id=c.user_id
 where c.id<>d.id and c.user_id is not null and c.kind='task' and d.kind='task'
 and jsonb_typeof(i.address)='object'
 and i.address ?& array['board_id','item_key','sub_id']
 and not exists(select from jsonb_each(case when jsonb_typeof(i.address)='object' then i.address else '{}'::jsonb end) e where e.key in ('board_id','item_key','sub_id')
    and (jsonb_typeof(e.value)<>'string' or e.value#>>'{}'!~'[^[:space:]]'))
 and (select count(*) from public.akatsuki_links l where l.user_id=c.user_id and l.a_app='wf' and l.b_app='rm'
   and l.b_addr->>'id'=c.id::text)=1
 and exists(select from public.akatsuki_links l where l.user_id=c.user_id and l.a_app='wf' and l.b_app='rm'
   and l.kind='task.upsert' and l.a_addr=i.address and l.b_addr=jsonb_build_object('id',c.id)
   and l.orphaned_at is null)
 and not exists(select from public.akatsuki_links l where l.user_id=d.user_id and l.b_app='rm'
   and l.b_addr->>'id'=d.id::text)
), owner_links as (
 select l.*,t.id as owned_target_id,t.kind as target_kind,t.tags as target_tags,
  q.seq as evidence_seq,
  coalesce(q.status='delivered' and q.kind='task.upsert' and q.from_app='wf' and q.to_app='rm'
    and q.src_addr=l.a_addr and q.reply is null and q.reply_seq is null
    and jsonb_typeof(q.payload)='object' and not q.payload?'deleted',false) as matching_delivered_event
 from owner_scope o join public.akatsuki_links l on l.user_id=o.owner and l.a_app='wf' and l.b_app='rm'
 left join public.roadmap_tasks t on t.user_id=o.owner and t.id::text=l.b_addr->>'id'
 left join public.akatsuki_requests q on q.user_id=o.owner and q.seq=l.seq
), target_ids as (
 select o.owner,o.canonical_id as id,'linked'::text as label from owner_scope o
 union all select o.owner,o.candidate_id,'unlinked' from owner_scope o
), evidence as (
 select z.label,t.kind,t.done,t.tags,t.streak,t.streak_day,t.created_at,t.updated_at,
  (select count(*) from public.roadmap_tasks x where x.parent_id=z.id) as children,
  (select count(*) from public.roadmap_daily_logs x where x.task_id=z.id) as daily_logs,
  (select count(*) from public.roadmap_study_sessions x where x.task_id=z.id) as study_sessions,
  (select count(*) from public.roadmap_task_resources x where x.task_id=z.id) as resources,
  (select count(*) from public.roadmap_comparisons x where x.task_id=z.id) as comparisons,
  (select count(*) from public.roadmap_comparison_items x join public.roadmap_comparisons c on c.id=x.comparison_id
   where c.task_id=z.id) as comparison_items,
  (select count(*) from public.roadmap_suggestions x where x.rm_task_id=z.id) as suggestions,
  (select count(*) from public.roadmap_suggestion_answers x join public.roadmap_suggestions s on s.id=x.suggestion_id and x.user_id=s.user_id
   where s.rm_task_id=z.id) as suggestion_answers,
  (select count(*) from public.akatsuki_tasks x where x.user_id=z.owner and x.source_app='rm'
   and x.source_task_id='task:'||z.id::text) as native_reminder_identities,
  (select count(*) from public.akatsuki_links l where l.b_app='rm' and l.b_addr->>'id'=z.id::text) as all_inbound_hub_links
 from target_ids z join public.roadmap_tasks t on t.id=z.id and t.user_id=z.owner
), owner_inventory as (
 select
  (select count(*) from public.roadmap_tasks t where t.user_id=o.owner) as owned_tasks,
  (select count(*) from public.roadmap_tasks t where t.user_id=o.owner and coalesce(t.tags,'{}')&&array['wf','orphaned','wf-orphan']) as tagged_mirrors,
  (select count(*) from public.roadmap_tasks t where t.user_id=o.owner and coalesce(t.tags,'{}')&&array['wf','orphaned','wf-orphan']
   and not exists(select from owner_links l where l.owned_target_id=t.id)) as tagged_without_wf_link,
  (select count(*) from owner_links) as wf_links,
  (select count(*) from owner_links l where l.orphaned_at is not null) as orphaned_links,
  (select count(*) from owner_links l where l.owned_target_id is null) as missing_or_not_owned_targets,
  (select count(*) from owner_links l where l.owned_target_id is not null and
   (l.target_kind is distinct from 'task' or not coalesce(l.target_tags,'{}')&&array['wf','orphaned','wf-orphan'])) as unexpected_target_shape,
  (select count(*) from (select owned_target_id from owner_links where owned_target_id is not null group by owned_target_id having count(*)>1) a) as ambiguous_targets,
  (select count(*) from owner_links where not matching_delivered_event) as links_without_matching_delivered_event,
  (select count(*) from public.akatsuki_requests q where q.user_id=o.owner and q.from_app='wf' and q.to_app='rm'
   and q.kind='task.upsert' and q.status='pending') as pending_mirror_deliveries,
  (select count(*) from public.roadmap_tasks t where t.user_id=o.owner and t.kind='group' and t.parent_id is null
   and (t.title like 'DX Engineer%' or 'dx'=any(t.tags))) as dx_folder_candidates,
  (select count(*) from public.roadmap_tasks t where t.user_id=o.owner and t.kind='group' and t.parent_id is null
   and (t.title like 'Languages%' or 'lang'=any(t.tags))) as language_folder_candidates,
  (select count(*) from public.akatsuki_tasks t where t.user_id=o.owner and t.source_app='wf'
    and t.source_task_id='['||to_json(o.address->>'board_id')::text||','||to_json(o.address->>'item_key')::text||','||
      to_json(o.address->>'sub_id')::text||']') as original_wf_reminder_identities,
  exists(select from auth.users u where u.id=o.owner and u.email_confirmed_at is not null and u.is_anonymous is false) as verified_nonanonymous_owner
 from owner_scope o
)
select jsonb_build_object(
 'report','RM-A4-reconciliation-inventory-v1',
 'read_only',current_setting('transaction_read_only'),
 'observed_at',statement_timestamp(),
 'scope_verified',exists(select from owner_scope),
 'owner_inventory',(select to_jsonb(x) from owner_inventory x),
 'two_records',(select coalesce(jsonb_agg(to_jsonb(e) order by e.label),'[]'::jsonb) from evidence e),
 'same_title',(select c.title=d.title from owner_scope o join public.roadmap_tasks c on c.id=o.canonical_id join public.roadmap_tasks d on d.id=o.candidate_id),
 'same_parent',(select c.parent_id is not distinct from d.parent_id from owner_scope o join public.roadmap_tasks c on c.id=o.canonical_id join public.roadmap_tasks d on d.id=o.candidate_id),
 'canonical_link_event',(select jsonb_build_object('seq',l.seq,'matching_delivered_event',l.matching_delivered_event,
    'orphaned',l.orphaned_at is not null) from owner_scope o join owner_links l on l.owned_target_id=o.canonical_id),
 'task_foreign_key_references',(select coalesce(jsonb_agg(jsonb_build_object('relation',conrelid::regclass::text,
     'definition',pg_get_constraintdef(oid)) order by conrelid::regclass::text,conname),'[]'::jsonb)
    from pg_constraint where contype='f' and confrelid='public.roadmap_tasks'::regclass),
 'recovery_authorized',false,
 'note','No title-based attribution or pair admission. Exact known task IDs, owner scope and source link required; any mismatch or unexplained dependency is a hold.'
) as rm_a4_inventory;
rollback;
