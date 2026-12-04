-- RM-A5B DISPOSABLE continuation of the exact prospective-event pilot.
-- No hosted installation or owner/source admission utility.
begin;
set local search_path='';
set local timezone='UTC';
do $fixture$
declare c jsonb;
begin
 if current_user<>'postgres' or session_user<>'postgres'
 or current_setting('server_version_num')::int/10000<>17
 or current_setting('rm_a5b_stream.fixture',true) is distinct from 'synthetic-only'
 or to_regprocedure('ga_private.rm_a5b_reviewed_event(uuid,bigint,jsonb,jsonb)') is null
 or to_regclass('ga_private.rm_a5b_stream_reviews') is not null
 or to_regprocedure('public.ga_roadmap_stream_next()') is not null
 then raise exception 'RM_STREAM_DISPOSABLE_ONLY';end if;
 c:=ga_private.rm_hold_c3b3_catalog();
 if c->>'routine_count' is distinct from '24' or c->>'preserved' is distinct from 'true'
 or c->>'intact' is distinct from 'true' or ga_private.rm_hold_c2_unknown_fk()
 then raise exception 'RM_STREAM_PREDECESSOR_CHANGED';end if;
end $fixture$;

-- A distinct review is required AFTER actual receipt/ACK of the original
-- prospective event. A one-event permit does not imply future authorization.
-- The original pilot is one source per owner; no wildcard source admission.
create table ga_private.rm_a5b_stream_reviews(
 owner_id uuid primary key,
 anchor_seq bigint not null check(anchor_seq between 1 and 9007199254740991),
 source_address jsonb not null check(jsonb_typeof(source_address)='object'),
 task_id uuid not null,
 link_id uuid not null,
 review_ref text not null check(length(btrim(review_ref)) between 1 and 512),
 enabled boolean not null default false
);
alter table ga_private.rm_a5b_stream_reviews enable row level security;
revoke all on ga_private.rm_a5b_stream_reviews from public,anon,authenticated,service_role;
create function ga_private.rm_a5b_stream_review_guard() returns trigger
language plpgsql set search_path='' as $guard$
begin
 if tg_op='UPDATE' then
  if current_user='postgres' and session_user='postgres' and old.enabled and not new.enabled
   and (to_jsonb(old)-'enabled')=(to_jsonb(new)-'enabled') then return new;end if;
 end if;
 raise exception 'RM_STREAM_REVIEW_IMMUTABLE' using errcode='42501';
end $guard$;
create trigger rm_a5b_stream_review_guard before update or delete on ga_private.rm_a5b_stream_reviews
 for each row execute function ga_private.rm_a5b_stream_review_guard();
create trigger rm_a5b_stream_review_truncate before truncate on ga_private.rm_a5b_stream_reviews
 for each statement execute function ga_private.rm_a5b_stream_review_guard();

-- The existing checked receiver/ACK owns the real effects. This helper only
-- permits continuing one already-established exact pair. It must never permit
-- creation or adoption of a missing pair, guessed source or historical receipt.
create function ga_private.rm_a5b_stream_event(
 v ga_private.rm_a5b_event_permits,p_seq bigint,p_address jsonb,p_payload jsonb)
returns void language plpgsql set search_path='' set timezone='UTC' as $stream$
declare r ga_private.rm_a5b_stream_reviews;
 p ga_private.roadmap_mirror_pairs;l public.akatsuki_links;
 t public.roadmap_tasks;root public.roadmap_tasks;e public.akatsuki_requests;
 m ga_private.roadmap_mirror_receipts;h ga_private.roadmap_hub_received;
 a ga_private.roadmap_hub_acknowledged;
 project text;is_del boolean;anchor_found boolean:=false;
 last_found boolean:=false;link_found boolean:=false;request_found boolean:=false;
 prior_count integer:=0;applied_count integer:=0;ack_count integer:=0;
 next_seq bigint;event_count integer:=0;
begin
 if v.owner_id is null or v.owner_id is distinct from auth.uid() then
  raise exception 'RM_STREAM_OWNER_DENIED' using errcode='42501';end if;
 perform ga_private.rm_hold_lock(v.owner_id);
 select * into r from ga_private.rm_a5b_stream_reviews where owner_id=v.owner_id for share;
 if not found or not r.enabled then raise exception 'RM_STREAM_REVIEW_REQUIRED' using errcode='42501';end if;
 if r.anchor_seq is distinct from v.event_seq or r.source_address is distinct from v.source_address
 or p_address is distinct from r.source_address or p_seq is null
 or p_seq<r.anchor_seq or p_seq>9007199254740991
 or (v.mode='legacy' and (r.task_id is distinct from v.legacy_task_id
  or r.link_id::text is distinct from v.legacy_link_before->>'id'))
 then raise exception 'RM_STREAM_EXACT_SOURCE_REQUIRED' using errcode='40001';end if;
 if ga_private.rm_hold_c2_unknown_fk()
 or ga_private.rm_a5b_preserved_digest(v.owner_id,v.source_address,v.legacy_task_id) is distinct from v.preserved_digest
 then raise exception 'RM_STREAM_PRESERVED_SCOPE_CHANGED' using errcode='40001';end if;
 project:=case when split_part(p_address->>'item_key',':',1)='study' then 'lang' else 'dx' end;
 select * into root from public.roadmap_tasks where id=v.root_id and user_id=v.owner_id for share;
 if not found or root.parent_id is not null or root.kind is distinct from 'group'
 or not coalesce(root.tags,'{}')@>array[project]
 or coalesce(root.tags,'{}')&&array['wf','orphaned','wf-orphan']
 or to_jsonb(root) is distinct from v.root_before or ga_private.rm_hold_active(root.id)
 then raise exception 'RM_STREAM_ROOT_CHANGED' using errcode='40001';end if;
 select * into p from ga_private.roadmap_mirror_pairs
 where auth_user_id=v.owner_id and address_hash=md5(p_address::text) for share;
 if not found or p.address is distinct from p_address or p.task_id is distinct from r.task_id
 or p.project is distinct from project or p.last_seq<r.anchor_seq or p.last_seq>9007199254740991
 or p.effect_seq is distinct from p.last_seq or p.suppressed
 then raise exception 'RM_STREAM_ESTABLISHED_PAIR_REQUIRED' using errcode='40001';end if;
 select * into t from public.roadmap_tasks where id=r.task_id and user_id=v.owner_id for share;
 if not found or t.kind is distinct from 'task' or t.parent_id is distinct from root.id
 or ga_private.rm_hold_active(t.id) or not coalesce(t.tags,'{}')@>array['wf',project]
 or coalesce(t.tags,'{}')&&array['wf-orphan','daily-routine']
 or (coalesce(t.tags,'{}')@>array['orphaned']) is distinct from p.source_deleted
 then raise exception 'RM_STREAM_TARGET_CHANGED' using errcode='40001';end if;
 select * into l from public.akatsuki_links
 where user_id=v.owner_id and a_app='wf' and b_app='rm' and a_addr=p_address for share;
 if not found or l.id is distinct from r.link_id
 or l.b_addr is distinct from jsonb_build_object('id',r.task_id)
 or l.kind is distinct from 'task.upsert' or l.source is distinct from 'wf'
 or l.seq is null or l.seq<r.anchor_seq or l.seq>p.last_seq
 then raise exception 'RM_STREAM_LINK_CHANGED' using errcode='40001';end if;
 if exists(select from public.akatsuki_links q where q.id<>l.id and
  ((q.b_app='rm' and ga_private.rm_hold_c2_uuid(q.b_addr->>'id')=r.task_id)
  or (q.a_app='rm' and ga_private.rm_hold_c2_uuid(q.a_addr->>'id')=r.task_id)))
 or exists(select from ga_private.roadmap_mirror_pairs q where q.task_id=r.task_id
  and (q.auth_user_id is distinct from v.owner_id or q.address is distinct from p_address))
 then raise exception 'RM_STREAM_TARGET_CONFLICT' using errcode='40001';end if;
 -- Full JSONB equality, including opaque source fields. A matching tuple with
 -- different extra bytes is held rather than treated as a new source.
 if exists(select from public.akatsuki_links q where q.user_id=v.owner_id and q.a_app='wf' and q.b_app='rm'
  and q.a_addr->>'board_id'=p_address->>'board_id' and q.a_addr->>'item_key'=p_address->>'item_key'
  and q.a_addr->>'sub_id'=p_address->>'sub_id' and q.a_addr is distinct from p_address)
 or exists(select from ga_private.roadmap_mirror_pairs q where q.auth_user_id=v.owner_id
  and q.address->>'board_id'=p_address->>'board_id' and q.address->>'item_key'=p_address->>'item_key'
  and q.address->>'sub_id'=p_address->>'sub_id' and q.address is distinct from p_address)
 or exists(select from public.akatsuki_requests q where q.user_id=v.owner_id and
  ((q.from_app='wf' and q.to_app='rm') or (q.from_app='rm' and q.to_app='wf'))
  and q.src_addr->>'board_id'=p_address->>'board_id' and q.src_addr->>'item_key'=p_address->>'item_key'
  and q.src_addr->>'sub_id'=p_address->>'sub_id' and q.src_addr is distinct from p_address)
 then raise exception 'RM_STREAM_SOURCE_ALIAS_REVIEW_REQUIRED' using errcode='40001';end if;

 -- Revalidate the complete bounded exact-address chain. Only a genuinely
 -- applied event may have receipts; all later events wait for the prior ACK.
 -- The strict pilot intentionally excludes RM->WF completion ordering until
 -- separately qualified; it cannot silently overwrite a completion effect.
 for e in select * from public.akatsuki_requests q where q.user_id=v.owner_id
  and ((q.from_app='wf' and q.to_app='rm') or (q.from_app='rm' and q.to_app='wf'))
  and q.src_addr=p_address order by q.seq for share
 loop
  event_count:=event_count+1;
  if event_count>20000 then raise exception 'RM_STREAM_HISTORY_TOO_LARGE' using errcode='54000';end if;
  if e.seq<r.anchor_seq then
   prior_count:=prior_count+1;
   if v.mode<>'legacy' or prior_count<>1 or to_jsonb(e) is distinct from v.legacy_event_before
   then raise exception 'RM_STREAM_LEGACY_HISTORY_CHANGED' using errcode='40001';end if;
   continue;
  end if;
  if e.seq>9007199254740991 or e.from_app<>'wf' or e.to_app<>'rm' or e.kind<>'task.upsert'
   or e.status not in ('pending','delivered') or e.reply is not null or e.reply_seq is not null or e.error is not null
   or jsonb_typeof(e.payload) is distinct from 'object' or octet_length(e.payload::text)>16384
   or e.payload?'deleted'
   or exists(select from jsonb_each(e.payload) q where q.key in ('done','del','lat') and jsonb_typeof(q.value)<>'boolean')
   or exists(select from jsonb_each(e.payload) q where q.key in ('title','t')
     and (jsonb_typeof(q.value)<>'string' or octet_length(q.value#>>'{}')>4096))
   or (coalesce(e.payload->'del','false'::jsonb)='false'::jsonb and
     coalesce(e.payload->>'title',e.payload->>'t','')!~'[^[:space:]]')
  then raise exception 'RM_STREAM_EVENT_REVIEW_REQUIRED' using errcode='40001';end if;
  is_del:=coalesce(e.payload->'del','false'::jsonb)='true'::jsonb;
  if e.seq=r.anchor_seq then
   if is_del or e.status<>'delivered'
    or ga_private.roadmap_hub_evidence(e) is distinct from jsonb_build_object(
     'from_app',v.event_before->'from_app','to_app',v.event_before->'to_app','kind',v.event_before->'kind',
     'src_addr',v.event_before->'src_addr','src_clock',v.event_before->'src_clock',
     'payload',v.event_before->'payload','idempotency_key',v.event_before->'idempotency_key')
   then raise exception 'RM_STREAM_ANCHOR_CHANGED' using errcode='40001';end if;
   anchor_found:=true;
  end if;
  if e.seq=p_seq then
   if e.payload is distinct from p_payload then raise exception 'RM_STREAM_PAYLOAD_CHANGED' using errcode='40001';end if;
   request_found:=true;
  end if;
  select * into m from ga_private.roadmap_mirror_receipts where auth_user_id=v.owner_id and seq=e.seq;
  select * into h from ga_private.roadmap_hub_received where auth_user_id=v.owner_id and seq=e.seq;
  select * into a from ga_private.roadmap_hub_acknowledged where auth_user_id=v.owner_id and seq=e.seq;
  if e.seq<=p.last_seq then
   applied_count:=applied_count+1;
   if m.seq is null or m.address is distinct from p_address or m.payload is distinct from e.payload
    or h.seq is null or h.evidence is distinct from ga_private.roadmap_hub_evidence(e)
   then raise exception 'RM_STREAM_RECEIPT_CHAIN_CHANGED' using errcode='40001';end if;
   if e.seq=p.last_seq then
    if p.last_payload is distinct from e.payload or p.source_deleted is distinct from is_del
    then raise exception 'RM_STREAM_PAIR_PROGRESS_CHANGED' using errcode='40001';end if;
    last_found:=true;
   end if;
   if e.seq<=l.seq then
    ack_count:=ack_count+1;
    if e.status<>'delivered' or e.delivered_at is null or e.delivered_at<e.created_at
     or a.seq is null or a.result is distinct from jsonb_build_object('seq',e.seq,'address',p_address,
      'status','delivered','outcome',case when is_del then 'orphaned' else 'paired' end,'replayed',false)
    then raise exception 'RM_STREAM_ACK_CHAIN_CHANGED' using errcode='40001';end if;
    if e.seq=l.seq then
     if l.a_clock is distinct from e.src_clock or (l.orphaned_at is not null) is distinct from is_del
     then raise exception 'RM_STREAM_ACK_LINK_CHANGED' using errcode='40001';end if;
     link_found:=true;
    end if;
   elsif e.seq<>p.last_seq or e.status<>'pending' or e.delivered_at is not null or a.seq is not null
   then raise exception 'RM_STREAM_UNACKNOWLEDGED_PROGRESS' using errcode='40001';end if;
  else
   if e.status<>'pending' or e.delivered_at is not null or m.seq is not null or h.seq is not null or a.seq is not null
   then raise exception 'RM_STREAM_FUTURE_EVENT_CHANGED' using errcode='40001';end if;
   if next_seq is null then next_seq:=e.seq;end if;
  end if;
 end loop;
 if not anchor_found or not last_found or not link_found or not request_found
 or prior_count<>(case when v.mode='legacy' then 1 else 0 end)
 or applied_count<>(select count(*) from ga_private.roadmap_mirror_receipts q where q.auth_user_id=v.owner_id and q.address=p_address)
 or applied_count<>(select count(*) from ga_private.roadmap_hub_received q where q.auth_user_id=v.owner_id and q.evidence->'src_addr'=p_address)
 or ack_count<>(select count(*) from ga_private.roadmap_hub_acknowledged q where q.auth_user_id=v.owner_id and q.result->'address'=p_address)
 then raise exception 'RM_STREAM_INCOMPLETE_CHAIN' using errcode='40001';end if;
 if p_seq>p.last_seq and (l.seq is distinct from p.last_seq or p_seq is distinct from next_seq)
 then raise exception 'RM_STREAM_PREVIOUS_ACK_REQUIRED' using errcode='40001';end if;
end $stream$;

-- Owner-bound review queue, not a writer or admission grant. The original
-- prospective permit can be displayed before bootstrap; continuation is only
-- available after a separately reviewed genuine anchor. Exact JSON text avoids
-- a browser having to infer a source identity from rendered task labels.
create function public.ga_roadmap_stream_next() returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $queue$
declare actor uuid;v ga_private.rm_a5b_event_permits;r ga_private.rm_a5b_stream_reviews;
 p ga_private.roadmap_mirror_pairs;e public.akatsuki_requests;next_seq bigint;
 scope text;target uuid;
begin
 actor:=ga_private.roadmap_hub_actor();
 select * into v from ga_private.rm_a5b_event_permits where owner_id=actor for share;
 if not found then raise exception 'RM_STREAM_REVIEW_REQUIRED' using errcode='42501';end if;
 select * into r from ga_private.rm_a5b_stream_reviews where owner_id=actor for share;
 if found then
  if not r.enabled then raise exception 'RM_STREAM_REVIEW_REQUIRED' using errcode='42501';end if;
  scope:='established-source';target:=r.task_id;
  select * into p from ga_private.roadmap_mirror_pairs where auth_user_id=actor and address_hash=md5(v.source_address::text);
  if not found then raise exception 'RM_STREAM_ESTABLISHED_PAIR_REQUIRED' using errcode='40001';end if;
  select min(q.seq) into next_seq from public.akatsuki_requests q where q.user_id=actor
   and q.from_app='wf' and q.to_app='rm' and q.kind='task.upsert'
   and q.src_addr=v.source_address and q.seq>=r.anchor_seq and q.status='pending';
  select * into e from public.akatsuki_requests where user_id=actor and seq=coalesce(next_seq,p.last_seq);
 else
  scope:='prospective-event';target:=v.legacy_task_id;
  select * into e from public.akatsuki_requests where user_id=actor and seq=v.event_seq;
  if found and e.status='pending' then next_seq:=e.seq;end if;
 end if;
 if e.seq is null then raise exception 'RM_STREAM_EVENT_REVIEW_REQUIRED' using errcode='40001';end if;
 perform ga_private.rm_a5b_reviewed_event(actor,e.seq,e.src_addr,e.payload);
 return jsonb_build_object('protocol','rm-a5b-stream-v1','owner_id',actor,'scope',scope,'task_id',target,
  'event_text',case when next_seq is null then null else jsonb_build_object('seq',e.seq,'address',e.src_addr,'payload',e.payload)::text end,
  'productionQualified',false);
end $queue$;
revoke all on function ga_private.rm_a5b_stream_review_guard(),
 ga_private.rm_a5b_stream_event(ga_private.rm_a5b_event_permits,bigint,jsonb,jsonb),
 public.ga_roadmap_stream_next() from public,anon,authenticated,service_role;
grant execute on function public.ga_roadmap_stream_next() to authenticated;
-- prepare.mjs appends the checked single predecessor-helper body delta.
