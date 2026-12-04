-- DISPOSABLE RM-A5B prospective event pilot. Not a production installer.
-- No automatic admission, source discovery, old-event replay or receipt seed.
begin;
set local search_path='';
set local timezone='UTC';
do $fixture$
declare c jsonb;
begin
 if current_user<>'postgres' or session_user<>'postgres'
 or current_setting('server_version_num')::int/10000<>17
 or current_setting('rm_a5b_prospective.fixture',true) is distinct from 'synthetic-only'
 or to_regprocedure('ga_private.rm_hold_c3b3_catalog()') is null
 or to_regprocedure('ga_private.rm_hold_c2_unknown_fk()') is null
 or to_regclass('ga_private.rm_a5b_event_permits') is not null
 then raise exception 'RM_A5B_PROSPECTIVE_DISPOSABLE_ONLY';end if;
 c:=ga_private.rm_hold_c3b3_catalog();
 if c->>'routine_count' is distinct from '24' or c->>'preserved' is distinct from 'true'
 or c->>'intact' is distinct from 'true' or ga_private.rm_hold_c2_unknown_fk()
 then raise exception 'RM_A5B_PROSPECTIVE_PREDECESSOR_CHANGED';end if;
 if exists(select from unnest(array['anon','authenticated','service_role']) r
  where has_function_privilege(r,'public.ga_roadmap_receive_task(jsonb,jsonb,bigint)','execute'))
 then raise exception 'RM_A5B_PROSPECTIVE_DIRECT_RECEIVE_OPEN';end if;
end $fixture$;

-- Exactly ONE event per synthetic owner, including exact retry of that event.
-- A separate operator review must supply source creation evidence for fresh
-- mode; absence of old hub history does NOT prove a new Weekly Focus task.
-- This fixture has no operator command that prepares a real permit.
create table ga_private.rm_a5b_event_permits(
 owner_id uuid primary key,
 mode text not null check(mode in ('fresh','legacy')),
 event_seq bigint not null check(event_seq between 1 and 9007199254740991),
 cutoff_seq bigint not null check(cutoff_seq>=0 and cutoff_seq<event_seq),
 source_address jsonb not null check(jsonb_typeof(source_address)='object'),
 event_before jsonb not null check(jsonb_typeof(event_before)='object'),
 root_id uuid not null,
 root_before jsonb not null check(jsonb_typeof(root_before)='object'),
 legacy_task_id uuid,
 legacy_task_before jsonb,
 legacy_link_before jsonb,
 legacy_event_before jsonb,
 preserved_digest text not null check(preserved_digest~'^[0-9a-f]{64}$'),
 review_ref text not null check(length(btrim(review_ref)) between 1 and 512),
 source_creation_ref text,
 check((mode='fresh' and legacy_task_id is null and legacy_task_before is null
  and legacy_link_before is null and legacy_event_before is null
  and source_creation_ref is not null and length(btrim(source_creation_ref)) between 1 and 512)
 or (mode='legacy' and legacy_task_id is not null and jsonb_typeof(legacy_task_before)='object'
  and jsonb_typeof(legacy_link_before)='object' and jsonb_typeof(legacy_event_before)='object'
  and legacy_task_before is not null and legacy_link_before is not null and legacy_event_before is not null
  and source_creation_ref is null))
);
alter table ga_private.rm_a5b_event_permits enable row level security;
revoke all on ga_private.rm_a5b_event_permits from public,anon,authenticated,service_role;
create function ga_private.rm_a5b_permit_immutable() returns trigger
language plpgsql set search_path='' as $immutable$
begin raise exception 'RM_A5B_PERMIT_IMMUTABLE' using errcode='42501';end $immutable$;
create trigger rm_a5b_permit_immutable before update or delete on ga_private.rm_a5b_event_permits
 for each row execute function ga_private.rm_a5b_permit_immutable();
create trigger rm_a5b_permit_truncate before truncate on ga_private.rm_a5b_event_permits
 for each statement execute function ga_private.rm_a5b_permit_immutable();

-- Full JSONB bytes inside PostgreSQL, not JavaScript reserialization.
-- All unpaired tagged/linked tasks except the explicitly selected legacy
-- target, all other WF→RM links, and every root group stay frozen for the pilot.
create function ga_private.rm_a5b_preserved_digest(p_owner uuid,p_address jsonb,p_target uuid)
returns text language plpgsql stable set search_path='' set timezone='UTC' as $scope$
declare v jsonb;
begin
 if (select count(*) from public.roadmap_tasks t where t.user_id=p_owner)>5000
 or (select count(*) from public.akatsuki_links l where l.user_id=p_owner and l.a_app='wf' and l.b_app='rm')>5000
 or (select count(*) from public.akatsuki_requests e where e.user_id=p_owner and
   ((e.from_app='wf' and e.to_app='rm') or (e.from_app='rm' and e.to_app='wf')))>20000
 then raise exception 'RM_A5B_PRESERVATION_SCOPE_TOO_LARGE' using errcode='54000';end if;
 select jsonb_build_object(
 'unpaired',(select coalesce(jsonb_agg(to_jsonb(t) order by t.id),'[]') from public.roadmap_tasks t
  where t.user_id=p_owner and t.id is distinct from p_target
  and (coalesce(t.tags,'{}')&&array['wf','orphaned','wf-orphan'] or exists(
    select from public.akatsuki_links l where l.user_id=p_owner and l.a_app='wf' and l.b_app='rm'
    and ga_private.rm_hold_c2_uuid(l.b_addr->>'id')=t.id))
  and not exists(select from ga_private.roadmap_mirror_pairs p where p.auth_user_id=p_owner and p.task_id=t.id)),
 'links',(select coalesce(jsonb_agg(to_jsonb(l) order by l.id),'[]') from public.akatsuki_links l
  where l.user_id=p_owner and l.a_app='wf' and l.b_app='rm' and l.a_addr is distinct from p_address),
 'roots',(select coalesce(jsonb_agg(to_jsonb(t) order by t.id),'[]') from public.roadmap_tasks t
  where t.user_id=p_owner and t.parent_id is null and t.kind='group')) into v;
 if octet_length(v::text)>16777216 then raise exception 'RM_A5B_PRESERVATION_SCOPE_TOO_LARGE' using errcode='54000';end if;
 return encode(sha256(convert_to(v::text,'UTF8')),'hex');
end $scope$;

-- Called only inside existing checked receive/ack owner locks. Does NOT
-- approve an owner, change the old gates or fabricate any historical receipt.
-- With no permit, the existing behavior remains unchanged.
create function ga_private.rm_a5b_reviewed_event(p_owner uuid,p_seq bigint,p_address jsonb,p_payload jsonb)
returns ga_private.rm_a5b_event_permits
language plpgsql set search_path='' set timezone='UTC' as $review$
declare v ga_private.rm_a5b_event_permits;e public.akatsuki_requests;old_event public.akatsuki_requests;
 l public.akatsuki_links;t public.roadmap_tasks;root public.roadmap_tasks;
 pair ga_private.roadmap_mirror_pairs;pair_found boolean;link_found boolean;
 m ga_private.roadmap_mirror_receipts;received ga_private.roadmap_hub_received;
 ack ga_private.roadmap_hub_acknowledged;acked boolean;target uuid;project text;prior_count integer;
begin
 if p_owner is distinct from auth.uid() then raise exception 'RM_A5B_SOURCE_OWNER_DENIED' using errcode='42501';end if;
 perform ga_private.rm_hold_lock(p_owner);
 select * into v from ga_private.rm_a5b_event_permits where owner_id=p_owner for share;
 if not found then return null;end if;
 if v.event_seq is distinct from p_seq or v.source_address is distinct from p_address
 or v.event_before->'payload' is distinct from p_payload
 or p_address->>'board_id'='rm'
 or jsonb_typeof(p_address) is distinct from 'object' or octet_length(p_address::text)>4096
 or exists(select from unnest(array['board_id','item_key','sub_id']) k
  where jsonb_typeof(p_address->k) is distinct from 'string' or btrim(p_address->>k)='')
 or jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text)>16384
 or p_payload?'deleted' or coalesce(p_payload->'del','false'::jsonb) is distinct from 'false'::jsonb
 or coalesce(p_payload->>'title',p_payload->>'t','')!~'[^[:space:]]'
 then raise exception 'RM_A5B_EXACT_EVENT_REVIEW_REQUIRED' using errcode='40001';end if;
 select * into e from public.akatsuki_requests where user_id=p_owner and seq=p_seq for share;
 if not found or e.from_app<>'wf' or e.to_app<>'rm' or e.kind<>'task.upsert'
 or e.src_addr is distinct from p_address or e.payload is distinct from p_payload
 or ga_private.roadmap_hub_evidence(e) is distinct from jsonb_build_object(
  'from_app',v.event_before->'from_app','to_app',v.event_before->'to_app','kind',v.event_before->'kind',
  'src_addr',v.event_before->'src_addr','src_clock',v.event_before->'src_clock',
  'payload',v.event_before->'payload','idempotency_key',v.event_before->'idempotency_key')
 or e.reply is not null or e.reply_seq is not null or e.error is not null
 then raise exception 'RM_A5B_EVENT_EVIDENCE_CHANGED' using errcode='40001';end if;
 if ga_private.rm_a5b_preserved_digest(p_owner,p_address,v.legacy_task_id) is distinct from v.preserved_digest
 then raise exception 'RM_A5B_PRESERVED_SCOPE_CHANGED' using errcode='40001';end if;
 project:=case when split_part(p_address->>'item_key',':',1)='study' then 'lang' else 'dx' end;
 select * into root from public.roadmap_tasks where id=v.root_id and user_id=p_owner for share;
 if not found or root.parent_id is not null or root.kind<>'group'
 or not coalesce(root.tags,'{}')@>array[project] or coalesce(root.tags,'{}')&&array['wf','orphaned','wf-orphan']
 or to_jsonb(root) is distinct from v.root_before or ga_private.rm_hold_active(root.id)
 then raise exception 'RM_A5B_EXACT_FOLDER_CHANGED' using errcode='40001';end if;
 -- A matching tuple with different opaque address bytes is not new identity.
 -- Any unexplained alias is a hold, not a reason to manufacture a second task.
 if exists(select from public.akatsuki_links q where q.user_id=p_owner and q.a_app='wf' and q.b_app='rm'
  and q.a_addr->>'board_id'=p_address->>'board_id' and q.a_addr->>'item_key'=p_address->>'item_key'
  and q.a_addr->>'sub_id'=p_address->>'sub_id' and q.a_addr is distinct from p_address)
 or exists(select from ga_private.roadmap_mirror_pairs q where q.auth_user_id=p_owner
  and q.address->>'board_id'=p_address->>'board_id' and q.address->>'item_key'=p_address->>'item_key'
  and q.address->>'sub_id'=p_address->>'sub_id' and q.address is distinct from p_address)
 or exists(select from public.akatsuki_requests q where q.user_id=p_owner and
  ((q.from_app='wf' and q.to_app='rm') or (q.from_app='rm' and q.to_app='wf'))
  and q.src_addr->>'board_id'=p_address->>'board_id' and q.src_addr->>'item_key'=p_address->>'item_key'
  and q.src_addr->>'sub_id'=p_address->>'sub_id' and q.src_addr is distinct from p_address)
 then raise exception 'RM_A5B_SOURCE_ALIAS_REVIEW_REQUIRED' using errcode='40001';end if;
 select * into pair from ga_private.roadmap_mirror_pairs where auth_user_id=p_owner and address_hash=md5(p_address::text) for share;
 pair_found:=found;
 select * into l from public.akatsuki_links where user_id=p_owner and a_app='wf' and b_app='rm' and a_addr=p_address for share;
 link_found:=found;
 select * into m from ga_private.roadmap_mirror_receipts where auth_user_id=p_owner and seq=p_seq;
 select * into received from ga_private.roadmap_hub_received where auth_user_id=p_owner and seq=p_seq;
 select * into ack from ga_private.roadmap_hub_acknowledged where auth_user_id=p_owner and seq=p_seq;
 acked:=found;
 if not pair_found then
  -- Permit preparation or an old delivered event can never seed a receipt.
  if m.seq is not null or received.seq is not null or acked or e.status<>'pending'
   or e.delivered_at is not null or to_jsonb(e) is distinct from v.event_before
   or exists(select from ga_private.roadmap_mirror_receipts q where q.auth_user_id=p_owner and q.address=p_address)
   or exists(select from ga_private.roadmap_hub_received q where q.auth_user_id=p_owner and q.evidence->'src_addr'=p_address)
   or exists(select from ga_private.roadmap_hub_acknowledged q where q.auth_user_id=p_owner and q.result->'address'=p_address)
  then raise exception 'RM_A5B_NO_HISTORICAL_RECEIPT_ADOPTION' using errcode='40001';end if;
  select count(*)::int into prior_count from public.akatsuki_requests q where q.user_id=p_owner
   and ((q.from_app='wf' and q.to_app='rm') or (q.from_app='rm' and q.to_app='wf'))
   and q.src_addr=p_address and q.seq<>p_seq;
  if v.mode='fresh' then
   if link_found or prior_count<>0 then raise exception 'RM_A5B_FRESH_SOURCE_NOT_PROVEN' using errcode='40001';end if;
  else
   -- Strict pilot: a single coherent delivered predecessor; no additional
   -- deletion/completion/pending history. Broader legacy cases remain held.
   if not link_found or to_jsonb(l) is distinct from v.legacy_link_before
    or l.b_addr is distinct from jsonb_build_object('id',v.legacy_task_id)
    or l.kind<>'task.upsert' or l.source is distinct from 'wf' or l.orphaned_at is not null
    or l.seq is null or l.seq<1 or l.seq>v.cutoff_seq or prior_count<>1
   then raise exception 'RM_A5B_LEGACY_LINK_REVIEW_REQUIRED' using errcode='40001';end if;
   select * into old_event from public.akatsuki_requests where user_id=p_owner and seq=l.seq for share;
   if not found or to_jsonb(old_event) is distinct from v.legacy_event_before
    or old_event.from_app<>'wf' or old_event.to_app<>'rm' or old_event.kind<>'task.upsert'
    or old_event.src_addr is distinct from p_address or old_event.src_clock is distinct from l.a_clock
    or old_event.status<>'delivered' or old_event.error is not null or old_event.reply is not null or old_event.reply_seq is not null
    or old_event.delivered_at is null or old_event.delivered_at<old_event.created_at
    or old_event.payload?'deleted' or coalesce(old_event.payload->'del','false'::jsonb) is distinct from 'false'::jsonb
    or coalesce(old_event.payload->>'title',old_event.payload->>'t','')!~'[^[:space:]]'
   then raise exception 'RM_A5B_LEGACY_EVENT_REVIEW_REQUIRED' using errcode='40001';end if;
   target:=v.legacy_task_id;
   select * into t from public.roadmap_tasks where id=target and user_id=p_owner for update;
   if not found or to_jsonb(t) is distinct from v.legacy_task_before or t.kind<>'task' or t.parent_id is distinct from v.root_id
    or not coalesce(t.tags,'{}')@>array['wf',project] or coalesce(t.tags,'{}')&&array['orphaned','wf-orphan','daily-routine']
    or ga_private.rm_hold_active(target)
    or exists(select from ga_private.roadmap_mirror_pairs q where q.task_id=target)
   then raise exception 'RM_A5B_LEGACY_TARGET_REVIEW_REQUIRED' using errcode='40001';end if;
  end if;
 else
  -- Only a genuine receive can establish this prospective pair. Subsequent
  -- retry requires the real exact mirror and hub receipt, not the permit alone.
  if pair.address is distinct from p_address or pair.task_id is null
   or pair.project is distinct from project or pair.last_seq is distinct from p_seq
   or pair.last_payload is distinct from p_payload or pair.effect_seq<p_seq
   or pair.suppressed or pair.source_deleted
   or (v.mode='legacy' and pair.task_id is distinct from v.legacy_task_id)
   or m.seq is null or m.address is distinct from p_address or m.payload is distinct from p_payload
   or received.seq is null or received.evidence is distinct from ga_private.roadmap_hub_evidence(e)
  then raise exception 'RM_A5B_PROSPECTIVE_RECEIPT_REQUIRED' using errcode='40001';end if;
  target:=pair.task_id;
  select * into t from public.roadmap_tasks where id=target and user_id=p_owner for share;
  if not found or t.kind<>'task' or t.parent_id is distinct from v.root_id or ga_private.rm_hold_active(target)
   or not coalesce(t.tags,'{}')@>array['wf',project] or coalesce(t.tags,'{}')&&array['orphaned','wf-orphan','daily-routine']
  then raise exception 'RM_A5B_PROSPECTIVE_TARGET_CHANGED' using errcode='40001';end if;
  if acked then
   if e.status<>'delivered' or not link_found or l.b_addr is distinct from jsonb_build_object('id',target)
    or l.kind<>'task.upsert' or l.source is distinct from 'wf' or l.seq is distinct from p_seq
    or l.a_clock is distinct from e.src_clock or l.orphaned_at is not null
    or (v.mode='legacy' and l.id::text is distinct from v.legacy_link_before->>'id')
    or ack.result is distinct from jsonb_build_object('seq',p_seq,'address',p_address,'status','delivered','outcome','paired','replayed',false)
   then raise exception 'RM_A5B_PROSPECTIVE_ACK_CHANGED' using errcode='40001';end if;
  elsif e.status<>'pending' or to_jsonb(e) is distinct from v.event_before
   or (v.mode='legacy' and (not link_found or to_jsonb(l) is distinct from v.legacy_link_before))
   or (v.mode='fresh' and link_found)
  then raise exception 'RM_A5B_PROSPECTIVE_PENDING_CHANGED' using errcode='40001';end if;
 end if;
 -- One exact authoritative target; reject reverse, foreign and conflicting
 -- inbound identities. Nothing is removed even when review refuses.
 if target is not null and exists(select from public.akatsuki_links q where
   ((q.b_app='rm' and ga_private.rm_hold_c2_uuid(q.b_addr->>'id')=target)
    or (q.a_app='rm' and ga_private.rm_hold_c2_uuid(q.a_addr->>'id')=target))
   and not(link_found and q.id=l.id))
 then raise exception 'RM_A5B_TARGET_LINK_CONFLICT' using errcode='40001';end if;
 return v;
end $review$;

revoke all on function ga_private.rm_a5b_permit_immutable(),
 ga_private.rm_a5b_preserved_digest(uuid,jsonb,uuid),
 ga_private.rm_a5b_reviewed_event(uuid,bigint,jsonb,jsonb) from public,anon,authenticated,service_role;
-- prepare.mjs appends the exact source-checked three routine body changes and
-- the transaction COMMIT. This file is deliberately not a standalone installer.
