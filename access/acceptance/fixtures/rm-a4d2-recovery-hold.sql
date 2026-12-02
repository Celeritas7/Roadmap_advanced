-- RM-A4D2 synthetic recovery-hold rehearsal ONLY; never install in General_apps.
-- Functions intentionally require the named disposable fixture database and postgres.
do $$begin
 if current_database()<>'roadmap_recovery_fixture' or current_user<>'postgres' then
  raise exception 'fixture database required';
 end if;
end$$;
create function rm_recovery_fixture.digest(j jsonb) returns text language sql immutable as $$
 select encode(sha256(convert_to(j::text,'UTF8')),'hex')
$$;
-- Capture the complete fixture's protected state, not the hold table. Production must
-- use a separately reviewed, private exact-ID manifest, not this global test snapshot.
create function rm_recovery_fixture.protected_snapshot() returns jsonb language sql stable as $$
 select jsonb_build_object(
 'tasks',(select jsonb_agg(to_jsonb(t) order by id) from public.roadmap_tasks t),
 'links',(select jsonb_agg(to_jsonb(t) order by id) from public.akatsuki_links t),
 'requests',(select jsonb_agg(to_jsonb(t) order by seq) from public.akatsuki_requests t),
 'daily_logs',(select jsonb_agg(to_jsonb(t) order by id) from public.roadmap_daily_logs t),
 'sessions',(select jsonb_agg(to_jsonb(t) order by id) from public.roadmap_study_sessions t),
 'resources',(select jsonb_agg(to_jsonb(t) order by id) from public.roadmap_task_resources t),
 'comparisons',(select jsonb_agg(to_jsonb(t) order by id) from public.roadmap_comparisons t),
 'comparison_items',(select jsonb_agg(to_jsonb(t) order by id) from public.roadmap_comparison_items t),
 'suggestions',(select jsonb_agg(to_jsonb(t) order by id) from public.roadmap_suggestions t),
 'answers',(select jsonb_agg(to_jsonb(t) order by id) from public.roadmap_suggestion_answers t),
 'reminders',(select jsonb_agg(to_jsonb(t) order by id) from public.akatsuki_tasks t),
 'occurrences',(select jsonb_agg(to_jsonb(t) order by id) from public.akatsuki_broadcasts t),
 'rules',(select jsonb_agg(to_jsonb(t) order by id) from public.akatsuki_broadcast_rules t),
 'conditions',(select jsonb_agg(to_jsonb(t) order by id) from public.akatsuki_task_conditions t),
 'reminder_history',(select jsonb_agg(to_jsonb(t) order by id) from public.akatsuki_task_events t),
 'owners',(select jsonb_agg(to_jsonb(t) order by id) from auth.users t))
$$;
create function rm_recovery_fixture.catalog_fingerprint() returns text language sql stable as $$
 select rm_recovery_fixture.digest(coalesce(jsonb_agg(jsonb_build_array(conrelid::regclass::text,conname,pg_get_constraintdef(oid),convalidated)
 order by conrelid::regclass::text,conname),'[]'::jsonb))
 from pg_constraint where contype='f' and confrelid in ('public.roadmap_tasks'::regclass,'public.roadmap_comparisons'::regclass,'public.akatsuki_tasks'::regclass)
$$;
create function rm_recovery_fixture.lock_scope(p_owner uuid) returns void language plpgsql as $$
begin
 if current_database()<>'roadmap_recovery_fixture' or current_user<>'postgres' then raise exception 'fixture database required';end if;
 if p_owner is null then raise exception 'owner required';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_owner::text,15015));
 -- Broad locks only in this disposable fixture; not a proposed production locking plan.
 lock table auth.users,public.roadmap_tasks,public.akatsuki_links,public.akatsuki_requests,
 public.roadmap_daily_logs,public.roadmap_study_sessions,public.roadmap_task_resources,public.roadmap_comparisons,
 public.roadmap_comparison_items,public.roadmap_suggestions,public.roadmap_suggestion_answers,public.akatsuki_tasks,
 public.akatsuki_broadcasts,public.akatsuki_broadcast_rules,public.akatsuki_task_conditions,public.akatsuki_task_events,
 rm_recovery_fixture.holds in share row exclusive mode;
end$$;
create function rm_recovery_fixture.prepare_hold(
 p_owner uuid,p_anchor uuid,p_candidate uuid,p_link uuid,p_seq bigint,p_addr jsonb,
 p_candidate_hash text,p_evidence_hash text,p_catalog_hash text
) returns text language plpgsql as $$
declare t public.roadmap_tasks; a public.roadmap_tasks; before_state jsonb;
begin
 perform rm_recovery_fixture.lock_scope(p_owner);
 if p_anchor is null or p_candidate is null or p_anchor=p_candidate or p_link is null or p_seq is null or p_seq<=0
 or p_addr is null or jsonb_typeof(p_addr)<>'object' or not p_addr?&array['board_id','item_key','sub_id']
 or exists(select from jsonb_each(p_addr) e where e.key in ('board_id','item_key','sub_id') and (jsonb_typeof(e.value)<>'string' or e.value#>>'{}'!~'[^[:space:]]'))
 or p_candidate_hash is null or p_evidence_hash is null or p_catalog_hash is null then raise exception 'HOLD_INPUT';end if;
 if rm_recovery_fixture.catalog_fingerprint() is distinct from p_catalog_hash then raise exception 'HOLD_CATALOG_DRIFT';end if;
 if not exists(select from auth.users where id=p_owner and email_confirmed_at is not null and is_anonymous is false) then raise exception 'HOLD_OWNER';end if;
 select * into t from public.roadmap_tasks where id=p_candidate and user_id=p_owner and kind='task';
 if not found then raise exception 'HOLD_CANDIDATE';end if;
 select * into a from public.roadmap_tasks where id=p_anchor and user_id=p_owner and kind='task';
 if not found then raise exception 'HOLD_ANCHOR';end if;
 if not exists(select from public.akatsuki_links l join public.akatsuki_requests q on q.seq=l.seq and q.user_id=l.user_id
 where l.id=p_link and l.user_id=p_owner and l.a_app='wf' and l.b_app='rm' and l.kind='task.upsert'
 and l.a_addr=p_addr and l.b_addr=jsonb_build_object('id',p_anchor) and l.seq=p_seq and l.orphaned_at is null
 and q.from_app='wf' and q.to_app='rm' and q.kind='task.upsert' and q.src_addr=p_addr and q.src_clock is not distinct from l.a_clock
 and q.status='delivered' and q.reply is null and q.reply_seq is null and q.delivered_at>=q.created_at
 and jsonb_typeof(q.payload)='object' and not(q.payload?'deleted') and coalesce(q.payload->'del','false'::jsonb)='false'::jsonb
 and jsonb_typeof(q.payload->'title')='string' and btrim(q.payload->>'title')=t.title
 and t.created_at between q.created_at and q.delivered_at and a.created_at between q.created_at and q.delivered_at)
 then raise exception 'HOLD_EXACT_LINK_EVENT';end if;
 if (select count(*) from public.akatsuki_links l where l.user_id=p_owner and l.a_app='wf' and l.b_app='rm' and l.a_addr=p_addr)<>1
 or (select count(*) from public.akatsuki_links l where l.b_app='rm' and l.b_addr->>'id'=p_anchor::text)<>1
 or exists(select from public.akatsuki_links l where (l.b_app='rm' and l.b_addr->>'id'=p_candidate::text) or (l.a_app='rm' and l.a_addr->>'id'=p_candidate::text))
 or exists(select from public.akatsuki_requests q where q.user_id=p_owner and q.from_app='wf' and q.to_app='rm' and q.kind='task.upsert'
 and (q.src_addr=p_addr and (q.seq>p_seq or q.status='pending' or q.payload?'deleted' or q.payload->'del'='true'::jsonb)
 or q.src_addr<>p_addr and q.src_addr->'board_id'=p_addr->'board_id' and q.src_addr->'item_key'=p_addr->'item_key' and q.src_addr->'sub_id'=p_addr->'sub_id'))
 or exists(select from public.akatsuki_links l where l.user_id=p_owner and l.a_app='wf' and l.b_app='rm' and l.a_addr<>p_addr
 and l.a_addr->'board_id'=p_addr->'board_id' and l.a_addr->'item_key'=p_addr->'item_key' and l.a_addr->'sub_id'=p_addr->'sub_id')
 then raise exception 'HOLD_LINK_OR_SOURCE_DRIFT';end if;
 if not ('wf'=any(t.tags) and 'wf'=any(a.tags)) or t.tags is distinct from a.tags
 or t.tags&&array['orphaned','wf-orphan'] or t.title is distinct from a.title or t.parent_id is distinct from a.parent_id
 or t.done is distinct from false or t.streak<>0 or t.streak_day is not null or t.updated_at is distinct from t.created_at
 or abs(extract(epoch from t.created_at-a.created_at))>1 then raise exception 'HOLD_CANDIDATE_METADATA';end if;
 if not exists(select from public.roadmap_tasks g where g.id=t.parent_id and g.user_id=p_owner and g.kind='group' and g.parent_id is null)
 then raise exception 'HOLD_PARENT';end if;
 if exists(select from public.roadmap_tasks x where x.parent_id=p_candidate)
 or exists(select from public.roadmap_daily_logs x where x.task_id=p_candidate)
 or exists(select from public.roadmap_study_sessions x where x.task_id=p_candidate)
 or exists(select from public.roadmap_task_resources x where x.task_id=p_candidate)
 or exists(select from public.roadmap_comparisons x where x.task_id=p_candidate)
 or exists(select from public.roadmap_suggestions x where x.rm_task_id=p_candidate)
 or exists(select from public.akatsuki_tasks x where x.source_app='rm' and x.source_task_id='task:'||p_candidate::text)
 or exists(select from public.akatsuki_requests q where q.to_app='rm' and q.kind='session.completed' and (q.payload->>'task_id'=p_candidate::text or q.payload->>'taskId'=p_candidate::text))
 then raise exception 'HOLD_DEPENDENCY';end if;
 if (select count(*) from public.roadmap_tasks where user_id=p_owner)<>612
 or (select count(*) from public.akatsuki_links where user_id=p_owner and a_app='wf' and b_app='rm')<>241
 or (select count(*) from public.roadmap_tasks x where x.user_id=p_owner and x.tags&&array['wf','orphaned','wf-orphan']
 and not exists(select from public.akatsuki_links l where l.user_id=p_owner and l.a_app='wf' and l.b_app='rm' and l.b_addr=jsonb_build_object('id',x.id)))<>69
 then raise exception 'HOLD_SCOPE_DRIFT';end if;
 if exists(select from rm_recovery_fixture.holds) then raise exception 'HOLD_ALREADY_EXISTS';end if;
 before_state:=rm_recovery_fixture.protected_snapshot();
 if rm_recovery_fixture.digest(to_jsonb(t)) is distinct from p_candidate_hash
 or rm_recovery_fixture.digest(before_state) is distinct from p_evidence_hash then raise exception 'HOLD_SNAPSHOT_DRIFT';end if;
 -- Never use title/time correlation as independent identity proof. This is a preservation
 -- marker for a synthetic reviewed candidate only. It cannot authorize a pair or delete.
 insert into rm_recovery_fixture.holds values(p_owner,p_candidate,p_anchor,p_link,p_seq,p_addr,p_candidate_hash,p_evidence_hash,
 'review_only_preserve_row',to_jsonb(t));
 if rm_recovery_fixture.protected_snapshot() is distinct from before_state then raise exception 'HOLD_UNEXPECTED_MUTATION';end if;
 return 'REHEARSAL_HOLD_CREATED';
end$$;
create function rm_recovery_fixture.release_hold(p_owner uuid,p_candidate uuid,p_candidate_hash text,p_evidence_hash text) returns text language plpgsql as $$
declare h rm_recovery_fixture.holds; before_state jsonb;
begin
 perform rm_recovery_fixture.lock_scope(p_owner);
 select * into h from rm_recovery_fixture.holds where owner_id=p_owner and task_id=p_candidate;
 if not found or p_candidate_hash is distinct from h.candidate_hash or p_evidence_hash is distinct from h.evidence_hash
 then raise exception 'HOLD_RELEASE_IDENTITY';end if;
 before_state:=rm_recovery_fixture.protected_snapshot();
 if rm_recovery_fixture.digest(before_state) is distinct from h.evidence_hash or not exists(
 select from public.roadmap_tasks t where t.user_id=p_owner and t.id=p_candidate
 and to_jsonb(t)=h.before_task and rm_recovery_fixture.digest(to_jsonb(t))=h.candidate_hash)
 then raise exception 'HOLD_RELEASE_DRIFT';end if;
 delete from rm_recovery_fixture.holds where owner_id=p_owner and task_id=p_candidate;
 if not found or rm_recovery_fixture.protected_snapshot() is distinct from before_state then raise exception 'HOLD_UNEXPECTED_MUTATION';end if;
 return 'REHEARSAL_HOLD_RELEASED';
end$$;
-- No checked receiver is installed here; no pair admission, no effect on the real
-- candidate 19/21B unpaired gate, no hiding tasks from production UI.
revoke all on all functions in schema rm_recovery_fixture from public;
