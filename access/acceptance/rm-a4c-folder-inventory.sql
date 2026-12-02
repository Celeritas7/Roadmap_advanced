-- RM-A4C: read-only folder reconciliation evidence; NOT a repair, migration or admission script.
-- Null inputs intentionally fail closed. Supply exact privately approved values only after approval.
-- Never commit real owner, task, link, source address, sequence, title or report data.
begin transaction isolation level repeatable read read only;
set local search_path=pg_catalog,public;
set local statement_timeout='20s';
set local lock_timeout='2s';

with recursive input(owner_id,anchor_id,link_id,event_seq,address) as (
 values (null::uuid, null::uuid, null::uuid, null::bigint, null::jsonb) -- APPROVED_INPUTS
), owner_scope as (
 select i.owner_id as owner
 from input i
 join auth.users u on u.id=i.owner_id and u.email_confirmed_at is not null and u.is_anonymous is false
 join public.roadmap_tasks t on t.id=i.anchor_id and t.user_id=i.owner_id and t.kind='task'
 join public.akatsuki_links l on l.id=i.link_id and l.user_id=i.owner_id and l.a_app='wf' and l.b_app='rm'
   and l.kind='task.upsert' and l.a_addr=i.address and l.b_addr=jsonb_build_object('id',i.anchor_id)
   and l.seq=i.event_seq and l.orphaned_at is null
 join public.akatsuki_requests q on q.user_id=i.owner_id and q.seq=i.event_seq and q.src_addr=i.address
   and q.from_app='wf' and q.to_app='rm' and q.kind='task.upsert' and q.status='delivered'
   and q.reply is null and q.reply_seq is null and jsonb_typeof(q.payload)='object' and not q.payload?'deleted'
 where i.event_seq>0 and jsonb_typeof(i.address)='object'
 and i.address ?& array['board_id','item_key','sub_id']
 and not exists(select from jsonb_each(case when jsonb_typeof(i.address)='object' then i.address else '{}'::jsonb end) e
   where e.key in ('board_id','item_key','sub_id') and
   (jsonb_typeof(e.value)<>'string' or e.value#>>'{}'!~'[^[:space:]]'))
 and (select count(*) from public.akatsuki_links x where x.user_id=i.owner_id
   and x.a_app='wf' and x.b_app='rm' and x.a_addr=i.address)=1
 and (select count(*) from public.akatsuki_links x where x.user_id=i.owner_id
   and x.a_app='wf' and x.b_app='rm' and x.b_addr->>'id'=i.anchor_id::text)=1
), root_matches as (
 -- Mirrors the exact candidate 19 selection predicates. The receiver counts
 -- all matching roots BEFORE checking eligibility, including title-only matches.
 select t.id,t.user_id,t.title,t.tags,t.position,t.expanded,t.created_at,t.updated_at,
   (coalesce('dx'=any(t.tags),false) or t.title like 'DX Engineer%') as dx_match,
   (coalesce('lang'=any(t.tags),false) or t.title like 'Languages%') as lang_match,
   (coalesce('dx'=any(t.tags),false) and not coalesce(t.tags,'{}')&&array['wf','orphaned','wf-orphan']) as dx_eligible_if_unique,
   (coalesce('lang'=any(t.tags),false) and not coalesce(t.tags,'{}')&&array['wf','orphaned','wf-orphan']) as lang_eligible_if_unique
 from owner_scope o join public.roadmap_tasks t on t.user_id=o.owner
 where t.parent_id is null and t.kind='group'
 and (t.title like 'DX Engineer%' or 'dx'=any(t.tags) or t.title like 'Languages%' or 'lang'=any(t.tags))
), shape as (
 select (select count(*) from root_matches where dx_match) as dx_candidates,
        (select count(*) from root_matches where lang_match) as lang_candidates,
        (select count(*) from root_matches) as distinct_candidates,
        (select count(*) from root_matches where dx_match and lang_match) as overlap,
        (select count(*) from public.roadmap_tasks t where t.user_id=o.owner) as owned_records
 from owner_scope o
), scoped_roots as (
 select r.* from root_matches r cross join shape s
 where s.dx_candidates=2 and s.lang_candidates=2 and s.distinct_candidates=4 and s.overlap=0 and s.owned_records<=5000
), subtree(root_id,owner,id,depth,path) as (
 select r.id,r.user_id,r.id,0,array[r.id] from scoped_roots r
 union all
 select p.root_id,p.owner,t.id,p.depth+1,p.path||t.id from subtree p
 join public.roadmap_tasks t on t.parent_id=p.id and t.user_id=p.owner
 where not t.id=any(p.path)
), node_evidence as (
 select n.root_id,n.depth,t.id,t.parent_id,t.kind,t.position,t.expanded,t.tags,t.done,t.streak,t.streak_day,t.created_at,t.updated_at,
   coalesce(t.tags,'{}')&&array['wf','orphaned','wf-orphan'] as mirror_tagged,
   (select count(*) from public.roadmap_tasks x where x.parent_id=t.id and x.user_id=n.owner) as owned_children,
   (select count(*) from public.roadmap_tasks x where x.parent_id=t.id and x.user_id is distinct from n.owner) as foreign_children,
   (select count(*) from public.roadmap_daily_logs x where x.task_id=t.id) as daily_logs,
   (select count(*) from public.roadmap_study_sessions x where x.task_id=t.id) as study_sessions,
   (select count(*) from public.roadmap_task_resources x where x.task_id=t.id) as resources,
   (select count(*) from public.roadmap_comparisons x where x.task_id=t.id) as comparisons,
   (select count(*) from public.roadmap_comparison_items x join public.roadmap_comparisons c on c.id=x.comparison_id
     where c.task_id=t.id) as comparison_items,
   (select count(*) from public.roadmap_suggestions x where x.rm_task_id=t.id) as suggestions,
   (select count(*) from public.roadmap_suggestion_answers x join public.roadmap_suggestions s on s.id=x.suggestion_id
     where s.rm_task_id=t.id) as suggestion_answers,
   (select count(*) from public.akatsuki_tasks x where x.source_app='rm' and x.source_task_id='task:'||t.id::text) as native_reminder_identities,
   (select count(*) from public.akatsuki_links l where l.b_app='rm' and l.b_addr->>'id'=t.id::text) as all_inbound_hub_links,
   (select count(*) from public.akatsuki_links l where l.a_app='rm' and l.a_addr->>'id'=t.id::text) as known_outbound_hub_links,
   (select count(*) from public.akatsuki_links l where l.user_id is distinct from n.owner
     and ((l.b_app='rm' and l.b_addr->>'id'=t.id::text) or (l.a_app='rm' and l.a_addr->>'id'=t.id::text))) as foreign_hub_links,
   (select count(*) from public.akatsuki_links l where l.user_id=n.owner and l.a_app='wf' and l.b_app='rm'
     and l.b_addr->>'id'=t.id::text) as wf_links,
   (select coalesce(jsonb_agg(jsonb_build_object(
      'link_id',l.id,'seq',l.seq,'orphaned',l.orphaned_at is not null,
      'expected_project',case when split_part(l.a_addr->>'item_key',':',1)='study' then 'lang' else 'dx' end,
      'source_shape_valid',coalesce(jsonb_typeof(l.a_addr)='object' and l.a_addr ?& array['board_id','item_key','sub_id']
        and not exists(select from jsonb_each(case when jsonb_typeof(l.a_addr)='object' then l.a_addr else '{}'::jsonb end) e
         where e.key in ('board_id','item_key','sub_id') and
           (jsonb_typeof(e.value)<>'string' or e.value#>>'{}'!~'[^[:space:]]')),false),
      'matching_delivered_event',coalesce(l.kind='task.upsert' and q.status='delivered' and q.kind='task.upsert'
         and q.from_app='wf' and q.to_app='rm' and q.src_addr=l.a_addr and l.b_addr=jsonb_build_object('id',t.id)
         and q.reply is null and q.reply_seq is null and jsonb_typeof(q.payload)='object' and not q.payload?'deleted',false)
    ) order by l.id),'[]'::jsonb)
    from public.akatsuki_links l left join public.akatsuki_requests q on q.user_id=l.user_id and q.seq=l.seq
    where l.user_id=n.owner and l.a_app='wf' and l.b_app='rm' and l.b_addr->>'id'=t.id::text) as wf_link_evidence
 from subtree n join public.roadmap_tasks t on t.id=n.id and t.user_id=n.owner
), root_evidence as (
 select r.id,r.title,r.tags,r.position,r.expanded,r.created_at,r.updated_at,
   r.dx_match,r.lang_match,r.dx_eligible_if_unique,r.lang_eligible_if_unique,
   (select count(*) from node_evidence e where e.root_id=r.id and e.depth>0) as descendants,
   (select count(*) from node_evidence e where e.root_id=r.id and e.depth>0 and e.kind='task' and e.wf_links>0) as linked_tasks,
   (select count(*) from node_evidence e where e.root_id=r.id and e.depth>0 and e.kind='task' and e.wf_links=0 and e.mirror_tagged) as unlinked_tagged_tasks,
   (select count(*) from node_evidence e where e.root_id=r.id and e.depth>0 and e.kind='task' and e.wf_links=0 and not e.mirror_tagged) as untagged_unlinked_tasks,
   (select coalesce(sum(e.foreign_children),0) from node_evidence e where e.root_id=r.id) as foreign_children,
   (select coalesce(jsonb_agg(to_jsonb(e)-'root_id' order by e.depth,e.parent_id,e.position,e.id),'[]'::jsonb)
    from node_evidence e where e.root_id=r.id) as records
 from scoped_roots r
)
select jsonb_build_object(
 'report','RM-A4C-folder-inventory-v1',
 'read_only',current_setting('transaction_read_only'),
 'observed_at',statement_timestamp(),
 'scope_verified',exists(select from owner_scope),
 'candidate_shape',(select to_jsonb(s) from shape s),
 'expected_shape_verified',(select count(*)=4 from scoped_roots),
 'folders',(select coalesce(jsonb_agg(to_jsonb(r) order by r.id),'[]'::jsonb) from root_evidence r),
 'task_foreign_key_references',case when exists(select from scoped_roots) then
   (select coalesce(jsonb_agg(jsonb_build_object('relation',conrelid::regclass::text,'definition',pg_get_constraintdef(oid))
    order by conrelid::regclass::text,conname),'[]'::jsonb)
    from pg_constraint where contype='f' and confrelid='public.roadmap_tasks'::regclass)
   else '[]'::jsonb end,
 'canonical_selection_authorized',false,
 'recovery_authorized',false,
 'note','Read-only evidence. Expected four distinct roots required. Candidate eligibility is hypothetical if unique; no canonical selection, move, rename, retag, merge or deletion authorized.'
) as rm_a4c_inventory;
rollback;
