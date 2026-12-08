-- DISPOSABLE COMPONENT ONLY. No hosted installer or source admission.
-- Preserve native/unreviewed ordinary paths; fence exact enrolled source and
-- command identities, including historical/revoked source associations.
create function ga_private.rm_min_suggestion_class(p_owner uuid,p_sid text,p_task_id uuid,p_address jsonb) returns integer
language plpgsql security definer set search_path='' as $class$
declare scope integer:=0;
begin
 -- Do not expose another owner's source/command existence to a caller.
 -- The fixture operator already owns the catalog; there is no mutation bypass.
 if p_owner is null or (session_user<>'postgres' and auth.uid() is distinct from p_owner) then return 1;end if;
 if exists(select from ga_private.rm_min_sources s
  left join ga_private.rm_min_pairs p on p.source_id=s.id and p.owner_id=s.owner_id
  where s.owner_id=p_owner and
   (p.task_id=p_task_id or
    (s.address->>'board_id'=p_address->>'board_id' and s.address->>'item_key'=p_address->>'item_key'
     and s.address->>'sub_id'=p_address->>'sub_id')))
 then scope:=1;end if;
 if exists(select from ga_private.rm_min_sources s join ga_private.rm_min_pairs p on p.source_id=s.id and p.owner_id=s.owner_id
  where s.owner_id=p_owner and s.enabled and not p.source_deleted and p.task_id=p_task_id and s.address=p_address)
 then scope:=scope|3;end if;
 if exists(select from ga_private.rm_min_commands c where c.owner_id=p_owner and c.payload->>'suggestion_id'=p_sid)
 then scope:=scope|5;end if;
 return scope;
end $class$;
revoke all on function ga_private.rm_min_suggestion_class(uuid,text,uuid,jsonb) from public,anon,authenticated,service_role,authenticator,cp_excel_owner,rm_min_writer;
grant execute on function ga_private.rm_min_suggestion_class(uuid,text,uuid,jsonb) to anon,authenticated,service_role,rm_min_writer;

create function ga_private.rm_min_answer_class(p_owner uuid,p_sid text,p_seq bigint) returns integer
language plpgsql security definer set search_path='' as $class$
declare s public.roadmap_suggestions;scope integer:=0;
begin
 if p_owner is null or (session_user<>'postgres' and auth.uid() is distinct from p_owner) then return 3;end if;
 select * into s from public.roadmap_suggestions where user_id=p_owner and id=p_sid;
 if ga_private.rm_min_suggestion_class(p_owner,p_sid,s.rm_task_id,s.task)<>0 then scope:=1;end if;
 -- A checked outgoing command sequence is reserved regardless of which
 -- suggestion ID an old writer supplies, including an unrelated/native ID.
 if exists(select from public.akatsuki_requests q where q.user_id=p_owner and q.seq=p_seq
  and q.from_app='rm' and q.to_app='wf' and q.kind in ('task.done','task.skipped')
  and q.idempotency_key like 'rm:checked:%')
 then scope:=scope|2;end if;
 return scope;
end $class$;
revoke all on function ga_private.rm_min_answer_class(uuid,text,bigint) from public,anon,authenticated,service_role,authenticator,cp_excel_owner,rm_min_writer;
grant execute on function ga_private.rm_min_answer_class(uuid,text,bigint) to anon,authenticated,service_role,rm_min_writer;

-- Ordinary incoming answer history is not a checked task effect. Match
-- existing non-null event IDs rather than allowing an arbitrary future seq.
-- A null seq is the incumbent local-banner history lane.
create function ga_private.rm_min_ordinary_answer_event(p_owner uuid,p_sid text,p_seq bigint,p_from text,p_action text,p_reason text,p_at text) returns boolean
language plpgsql security definer set search_path='' as $event$
begin
 if p_owner is null or (session_user<>'postgres' and auth.uid() is distinct from p_owner) then return false;end if;
 if p_seq is null then return true;end if;
 return exists(select from public.akatsuki_requests q where q.user_id=p_owner and q.seq=p_seq
  and q.to_app='rm' and q.kind='suggestion.answered' and q.from_app=p_from
  and q.status in ('pending','delivered') and q.payload->>'suggestion_id'=p_sid
  and q.payload->>'action'=p_action
  and nullif(btrim(q.payload->>'reason'),'') is not distinct from p_reason
  and (q.payload->>'at' is not distinct from p_at or
   case when pg_input_is_valid(q.payload->>'at','timestamp with time zone') and pg_input_is_valid(p_at,'timestamp with time zone')
    then (q.payload->>'at')::timestamptz=p_at::timestamptz else false end));
end $event$;
revoke all on function ga_private.rm_min_ordinary_answer_event(uuid,text,bigint,text,text,text,text) from public,anon,authenticated,service_role,authenticator,cp_excel_owner,rm_min_writer;
grant execute on function ga_private.rm_min_ordinary_answer_event(uuid,text,bigint,text,text,text,text) to anon,authenticated,service_role;

-- The non-login checked writer is not a blanket exemption. The allowed
-- row/log transition must be explained by exactly one immutable command,
-- private server receipt and later reviewed, acknowledged projection.
create function ga_private.rm_min_suggestion_checked_effect(p_owner uuid,p_sid text,p_kind text,p_reply_at timestamptz,p_seq bigint,p_reason text,p_reply_text text) returns boolean
language plpgsql security invoker set search_path='' set timezone='UTC' as $effect$
declare actor uuid:=ga_private.rm_min_actor();s public.roadmap_suggestions;c ga_private.rm_min_commands;
 q public.akatsuki_requests;state jsonb;matches integer:=0;
begin
 if current_user<>'rm_min_writer' or actor is distinct from p_owner or p_reply_at is null
 or p_kind not in ('task.done','task.skipped') then return false;end if;
 select * into s from public.roadmap_suggestions where user_id=actor and id=p_sid;
 if not found then return false;end if;
 for c in select * from ga_private.rm_min_commands where owner_id=actor and payload->>'suggestion_id'=p_sid
  and task_id=s.rm_task_id and address=s.task and kind=p_kind and payload->>'reason' is not distinct from p_reason
 loop
  select * into q from public.akatsuki_requests where user_id=actor and idempotency_key='rm:checked:'||c.request_id::text;
  if not found or q.status<>'delivered' or (p_seq is not null and q.seq<>p_seq)
   or not ga_private.rm_min_command_matches(actor,q,c.source_id)
   or not ga_private.rm_min_command_journal(actor,q) then continue;end if;
  if not coalesce(pg_input_is_valid(q.reply->>'at','timestamp with time zone'),false)
   or not coalesce(pg_input_is_valid(c.payload->>'at','timestamp with time zone'),false)
   then continue;end if;
  if (q.reply->>'at')::timestamptz is distinct from p_reply_at
   or (p_reply_text is not null and q.reply->>'at' is distinct from p_reply_text)
   or (c.payload->>'at')::timestamptz<s.made_at or (c.payload->>'at')::timestamptz>=s.until
   or p_reply_at<(c.payload->>'at')::timestamptz then continue;end if;
  state:=public.ga_roadmap_action_status(c.request_id);
  if state->>'state'='confirmed' and (state->>'seq')::bigint=q.seq and state->'reply'=q.reply
   then matches:=matches+1;end if;
 end loop;
 return matches=1;
end $effect$;
revoke all on function ga_private.rm_min_suggestion_checked_effect(uuid,text,text,timestamptz,bigint,text,text) from public,anon,authenticated,service_role,authenticator,cp_excel_owner,rm_min_writer;
grant execute on function ga_private.rm_min_suggestion_checked_effect(uuid,text,text,timestamptz,bigint,text,text) to rm_min_writer;

-- Same owner transaction lock as checked preparation/publication. Take it
-- before ordinary statement row locks. Non-read-committed writer snapshots
-- remain held; actual old caller/isolation compatibility must be reviewed.
create function ga_private.rm_min_suggestion_statement_lock() returns trigger
language plpgsql security definer set search_path='' as $lock$
declare actor uuid:=auth.uid();
begin
 if current_setting('transaction_isolation')<>'read committed'
 then raise exception 'RM_SUGGESTION_ISOLATION_HELD' using errcode='PT409';end if;
 if actor is not null then perform pg_advisory_xact_lock(hashtextextended(actor::text,15015));end if;
 return null;
end $lock$;
revoke all on function ga_private.rm_min_suggestion_statement_lock() from public,anon,authenticated,service_role,authenticator,cp_excel_owner,rm_min_writer;

create function ga_private.rm_min_suggestion_row_fence() returns trigger
language plpgsql security invoker set search_path='' as $fence$
declare old_scope integer:=0;new_scope integer:=0;
 answer_fields text[]:=array['answer','reason','answer_app','answered_at','missed'];
 terminal_fields text[]:=array['answer','reason','answer_app','answered_at','missed','done_at'];
begin
 if tg_op='TRUNCATE' then raise exception 'RM_SUGGESTION_TRUNCATE_HELD' using errcode='42501';end if;
 if tg_op<>'INSERT' then old_scope:=ga_private.rm_min_suggestion_class(old.user_id,old.id,old.rm_task_id,old.task);end if;
 if tg_op<>'DELETE' then new_scope:=ga_private.rm_min_suggestion_class(new.user_id,new.id,new.rm_task_id,new.task);end if;
 if (old_scope|new_scope)=0 then return null;end if;
 if tg_op='DELETE' then raise exception 'RM_SUGGESTION_PROTECTED_HISTORY' using errcode='42501';end if;
 if tg_op='INSERT' then
  if new_scope=3 and new.answer is null and new.reason is null and new.answer_app is null
   and new.answered_at is null and new.missed is null and new.done_at is null then return null;end if;
  raise exception 'RM_SUGGESTION_PROTECTED_OFFER' using errcode='42501';
 end if;
 if to_jsonb(new)=to_jsonb(old) then return null;end if;
 if (old_scope&2)=0 or (new_scope&2)=0
 or (to_jsonb(new)-terminal_fields) is distinct from (to_jsonb(old)-terminal_fields)
 then raise exception 'RM_SUGGESTION_PROTECTED_IDENTITY' using errcode='42501';end if;
 if current_user='rm_min_writer' then
  if old.done_at is null and old.missed is distinct from true and (old.answer is null or old.answer='start')
   and new.done_at is not null and (to_jsonb(new)-'done_at')=(to_jsonb(old)-'done_at')
   and ga_private.rm_min_suggestion_checked_effect(new.user_id,new.id,'task.done',new.done_at,null,null,null)
  then return null;end if;
  if old.answered_at is null and old.answer is null and old.done_at is null and old.missed is distinct from true
   and new.answer='skip' and new.answer_app='rm' and new.reason is not null and new.answered_at is not null
   and new.missed=false and (to_jsonb(new)-answer_fields)=(to_jsonb(old)-answer_fields)
   and ga_private.rm_min_suggestion_checked_effect(new.user_id,new.id,'task.skipped',new.answered_at,null,new.reason,null)
  then return null;end if;
  raise exception 'RM_SUGGESTION_CHECKED_EFFECT_REQUIRED' using errcode='42501';
 end if;
 -- Retain the original non-effect transitions: a first ordinary start,
 -- dismissal, skip without a reason (miss), auto no-fit replacement and
 -- expiry. Never let the old completion/park path forge checked history.
 if old.answered_at is null and old.answer is null and old.done_at is null and old.missed is distinct from true
  and new.done_at is not distinct from old.done_at then
  if old.missed is null and new.missed=true and old.until<=clock_timestamp()
   and (to_jsonb(new)-'missed')=(to_jsonb(old)-'missed') then return null;end if;
  if new.answered_at is not null then
   if new.answer_app is not null and octet_length(new.answer_app) between 1 and 128
    and ((new.answer='start' and new.missed=false) or (new.answer='dismiss' and new.missed=true)
      or (new.answer='skip' and new.reason is null and new.missed=true))
    then return null;end if;
   if new.answer='skip' and old.answer_app is null and new.answer_app is null and new.missed=false
    and new.reason in ('not doable here','not enough time') then return null;end if;
  end if;
 end if;
 raise exception 'RM_SUGGESTION_CHECKED_EFFECT_REQUIRED' using errcode='42501';
end $fence$;
revoke all on function ga_private.rm_min_suggestion_row_fence() from public,anon,authenticated,service_role,authenticator,cp_excel_owner,rm_min_writer;

create function ga_private.rm_min_suggestion_answer_fence() returns trigger
language plpgsql security invoker set search_path='' as $fence$
declare old_scope integer:=0;new_scope integer:=0;
begin
 if tg_op='TRUNCATE' then raise exception 'RM_SUGGESTION_TRUNCATE_HELD' using errcode='42501';end if;
 if tg_op<>'INSERT' then old_scope:=ga_private.rm_min_answer_class(old.user_id,old.suggestion_id,old.seq);end if;
 if tg_op<>'DELETE' then new_scope:=ga_private.rm_min_answer_class(new.user_id,new.suggestion_id,new.seq);end if;
 if (old_scope|new_scope)=0 then return null;end if;
 if tg_op<>'INSERT' then
  if tg_op='UPDATE' and to_jsonb(new)=to_jsonb(old) then return null;end if;
  raise exception 'RM_SUGGESTION_PROTECTED_ANSWER_HISTORY' using errcode='42501';
 end if;
 if current_user='rm_min_writer' then
  if new_scope=3 and new.seq is not null and new.from_app='rm' and new.action='skip' and new.reason is not null
   and coalesce(pg_input_is_valid(new.answered_at_app,'timestamp with time zone'),false) then
   if ga_private.rm_min_suggestion_checked_effect(new.user_id,new.suggestion_id,'task.skipped',new.answered_at_app::timestamptz,
     new.seq,new.reason,new.answered_at_app) then return null;end if;
  end if;
  raise exception 'RM_SUGGESTION_CHECKED_ANSWER_REQUIRED' using errcode='42501';
 end if;
 if new_scope=1 and octet_length(new.from_app) between 1 and 128
  and (new.action in ('start','dismiss') or (new.action='skip' and new.reason is null))
  and ga_private.rm_min_ordinary_answer_event(new.user_id,new.suggestion_id,new.seq,new.from_app,new.action,new.reason,new.answered_at_app)
 then return null;end if;
 raise exception 'RM_SUGGESTION_CHECKED_ANSWER_REQUIRED' using errcode='42501';
end $fence$;
revoke all on function ga_private.rm_min_suggestion_answer_fence() from public,anon,authenticated,service_role,authenticator,cp_excel_owner,rm_min_writer;

-- AFTER row triggers check the actual final row, not a proposed row another
-- existing BEFORE trigger might rewrite. No role exception for history.
create trigger rm_min_suggestion_lock before insert or update or delete on public.roadmap_suggestions for each statement execute function ga_private.rm_min_suggestion_statement_lock();
create trigger rm_min_suggestion_rows after insert or update or delete on public.roadmap_suggestions for each row execute function ga_private.rm_min_suggestion_row_fence();
create trigger rm_min_suggestion_no_truncate before truncate on public.roadmap_suggestions for each statement execute function ga_private.rm_min_suggestion_row_fence();
create trigger rm_min_answer_lock before insert or update or delete on public.roadmap_suggestion_answers for each statement execute function ga_private.rm_min_suggestion_statement_lock();
create trigger rm_min_answer_rows after insert or update or delete on public.roadmap_suggestion_answers for each row execute function ga_private.rm_min_suggestion_answer_fence();
create trigger rm_min_answer_no_truncate before truncate on public.roadmap_suggestion_answers for each statement execute function ga_private.rm_min_suggestion_answer_fence();
alter table public.roadmap_suggestions enable always trigger rm_min_suggestion_lock;
alter table public.roadmap_suggestions enable always trigger rm_min_suggestion_rows;
alter table public.roadmap_suggestions enable always trigger rm_min_suggestion_no_truncate;
alter table public.roadmap_suggestion_answers enable always trigger rm_min_answer_lock;
alter table public.roadmap_suggestion_answers enable always trigger rm_min_answer_rows;
alter table public.roadmap_suggestion_answers enable always trigger rm_min_answer_no_truncate;
