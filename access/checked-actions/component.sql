-- Disposable component only; rendered by prepare.mjs after exact managed fixture.
-- No old source is admitted, no Weekly Focus task is written by Roadmap.
create table ga_private.rm_min_commands(
 owner_id uuid not null, request_id uuid not null, source_id uuid not null references ga_private.rm_min_sources(id),
 task_id uuid not null, base_seq bigint not null check(base_seq between 1 and 9007199254740991),
 kind text not null check(kind in ('task.done','task.skipped')), address jsonb not null, payload jsonb not null,
 primary key(owner_id,request_id),unique(owner_id,source_id,base_seq)
);
alter table ga_private.rm_min_commands enable row level security;
revoke all on ga_private.rm_min_commands from public,anon,authenticated,service_role,authenticator,cp_excel_owner;
grant select,insert on ga_private.rm_min_commands to rm_min_writer;
create policy rm_min_command_owner on ga_private.rm_min_commands for all to rm_min_writer
 using(owner_id=ga_private.rm_min_actor()) with check(owner_id=ga_private.rm_min_actor());
create trigger rm_min_command_immutable before update or delete on ga_private.rm_min_commands
 for each row execute function ga_private.rm_min_review_guard();
create trigger rm_min_command_no_truncate before truncate on ga_private.rm_min_commands
 for each statement execute function ga_private.rm_min_review_guard();
alter table ga_private.rm_min_commands enable always trigger rm_min_command_immutable;
alter table ga_private.rm_min_commands enable always trigger rm_min_command_no_truncate;

-- Only an immutable checked command may explain outgoing history. No title,
-- timestamp, app header or user-supplied request payload establishes a pair.
create function ga_private.rm_min_command_matches(p_actor uuid,q public.akatsuki_requests,p_source uuid) returns boolean
language sql stable security invoker set search_path='' as $match$
 select coalesce(q.user_id=p_actor and q.from_app='rm' and q.to_app='wf'
 and q.kind in ('task.done','task.skipped') and q.src_clock is null
 and q.status in ('pending','delivered') and q.seq between 1 and 9007199254740991
 and exists(select from ga_private.rm_min_commands c where c.owner_id=p_actor and c.source_id=p_source
 and q.seq>c.base_seq and q.kind=c.kind and q.src_addr=c.address and q.payload=c.payload
 and q.idempotency_key='rm:checked:'||c.request_id::text),false)
$match$;
revoke all on function ga_private.rm_min_command_matches(uuid,public.akatsuki_requests,uuid) from public,anon,authenticated,service_role,authenticator,cp_excel_owner;
grant execute on function ga_private.rm_min_command_matches(uuid,public.akatsuki_requests,uuid) to rm_min_writer;

-- Exact optional suggestion association; no suggestion mutation here.
create function ga_private.rm_min_command_suggestion(p_actor uuid,p_task uuid,p_suggestion text,p_address jsonb) returns boolean
language plpgsql security definer set search_path='' as $suggestion$
begin
 if ga_private.rm_min_request_actor() is distinct from p_actor then return false;end if;
 return p_suggestion is null or exists(select from public.roadmap_suggestions s
  where s.user_id=p_actor and s.id=p_suggestion and s.rm_task_id=p_task and s.task=p_address);
end $suggestion$;
revoke all on function ga_private.rm_min_command_suggestion(uuid,uuid,text,jsonb) from public,anon,authenticated,service_role,authenticator,cp_excel_owner;
grant execute on function ga_private.rm_min_command_suggestion(uuid,uuid,text,jsonb) to rm_min_writer;

-- C6 Weekly Focus receipt format. A receipt records a historical outcome,
-- not current task state. Shared same-owner JWT is not independent app proof.
create function ga_private.rm_min_command_journal(p_actor uuid,q public.akatsuki_requests) returns boolean
language plpgsql security definer set search_path='' set timezone='UTC' as $journal$
declare intent jsonb; claim jsonb; receipt jsonb; outcome text;
begin
 if ga_private.rm_min_request_actor() is distinct from p_actor or q.user_id is distinct from p_actor
 or q.from_app<>'rm' or q.to_app<>'wf' or q.kind not in ('task.done','task.skipped')
 or q.reply is null or jsonb_typeof(q.reply) is distinct from 'object'
 or q.reply->>'status' is null or q.reply->>'status' not in ('applied','already','unknown','stale')
 or not coalesce(q.reply->>'at' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$',false)
 or not coalesce(pg_input_is_valid(q.reply->>'at','timestamp with time zone'),false)
 or not coalesce(pg_input_is_valid(q.payload->>'at','timestamp with time zone'),false)
 then return false;end if;
 intent:=jsonb_build_object('seq',q.seq::text,'kind',q.kind,'board',q.src_addr->>'board_id',
  'item',q.src_addr->>'item_key','sub',q.src_addr->>'sub_id',
  'createdAt',to_char(q.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  'requestedAt',to_char((q.payload->>'at')::timestamptz at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
 select payload into claim from public.weekly_focus_entries where user_id=p_actor
  and board_id=q.src_addr->>'board_id' and item_key='__rm_request:'||q.seq::text||':intent';
 select payload into receipt from public.weekly_focus_entries where user_id=p_actor
  and board_id=q.src_addr->>'board_id' and item_key='__rm_request:'||q.seq::text||':receipt';
 outcome:=case when q.reply->>'status'='applied' then 'apply' else q.reply->>'status' end;
 if receipt is distinct from jsonb_build_object('format',1,'type','receipt','intent',intent,'reply',q.reply)
 or claim is null or claim->>'outcome' is distinct from outcome
 or claim->'intent' is distinct from intent or claim->'format' is distinct from '1'::jsonb or claim->>'type' is distinct from 'intent'
 or q.reply is distinct from jsonb_build_object('status',q.reply->>'status','at',claim->>'at')
 then return false;end if;
 if outcome='apply' and (not coalesce(claim->>'baseHash' ~ '^[a-f0-9]{64}$',false)
  or not coalesce(pg_input_is_valid(claim->>'baseAt','timestamp with time zone'),false)) then return false;end if;
 return true;
end $journal$;
revoke all on function ga_private.rm_min_command_journal(uuid,public.akatsuki_requests) from public,anon,authenticated,service_role,authenticator,cp_excel_owner;
grant execute on function ga_private.rm_min_command_journal(uuid,public.akatsuki_requests) to rm_min_writer;

-- Called only for the protected outgoing request lane by the invoker fence.
-- 0=refuse, 1=exact protocol transition, 2=retain the original delivered row.
-- Generic hub publication/ACK/defer still run as the signed invoker. No new
-- writer role may edit Weekly Focus entries or allocate sequence values.
create function ga_private.rm_min_command_guard(p_op text,p_old public.akatsuki_requests,p_new public.akatsuki_requests) returns integer
language plpgsql security definer set search_path='' as $command_guard$
declare actor uuid:=ga_private.rm_min_request_actor();c ga_private.rm_min_commands;s ga_private.rm_min_sources;
 p ga_private.rm_min_pairs;existing public.akatsuki_requests;allocated bigint;
begin
 if p_op not in ('INSERT','UPDATE') or p_new.user_id is distinct from actor then return 0;end if;
 select * into c from ga_private.rm_min_commands x where x.owner_id=actor and 'rm:checked:'||x.request_id::text=p_new.idempotency_key;
 if not found or not ga_private.rm_min_command_matches(actor,p_new,c.source_id) then return 0;end if;
 if p_op='INSERT' then
  begin allocated:=currval('public.akatsuki_seq');exception when object_not_in_prerequisite_state then return 0;end;
  if p_new.seq is distinct from allocated then return 0;end if;
  if p_new.status is distinct from 'pending' or p_new.reply is not null or p_new.reply_seq is not null or p_new.error is not null
   or p_new.delivered_at is not null or p_new.attempts is distinct from 0 or p_new.next_try_at is not null
   or p_new.created_at is distinct from now() then return 0;end if;
  -- ON CONFLICT DO NOTHING must replay the same exact command even if the
  -- source has since advanced; unique(owner,key) prevents a second row.
  select * into existing from public.akatsuki_requests where user_id=actor and idempotency_key=p_new.idempotency_key;
  if found then
   if ga_private.rm_min_command_matches(actor,existing,c.source_id) then return 1;else return 0;end if;
  end if;
  select * into s from ga_private.rm_min_sources where owner_id=actor and id=c.source_id and enabled;
  if not found or s.address is distinct from c.address then return 0;end if;
  select * into p from ga_private.rm_min_pairs where owner_id=actor and source_id=s.id;
  if not found or p.task_id is distinct from c.task_id or p.source_deleted or p.last_seq<>c.base_seq or p.ack_seq is distinct from c.base_seq
   or exists(select from public.akatsuki_requests q where q.user_id=actor and q.from_app='wf' and q.to_app='rm'
    and q.kind='task.upsert' and q.src_addr=s.address and q.seq>c.base_seq)
  then return 0;end if;
  return 1;
 end if;
 if p_old.user_id is distinct from actor or not ga_private.rm_min_command_matches(actor,p_old,c.source_id)
 then return 0;end if;
 -- Preserve already published request identity even if the owner revokes its
 -- source: WF can finish the original request, but new sends remain denied.
 if p_old.status='pending' and p_new.status='pending'
 and (to_jsonb(p_old)-array['attempts','error','next_try_at'])=(to_jsonb(p_new)-array['attempts','error','next_try_at'])
 and p_old.attempts<2147483647 and p_new.attempts=p_old.attempts+1
 and p_new.next_try_at=now()+make_interval(mins=>least(2 ^ least(p_old.attempts,6),60)::int)
 and coalesce(length(p_new.error),0)<=500 then return 1;end if;
 begin allocated:=currval('public.akatsuki_seq');exception when object_not_in_prerequisite_state then return 0;end;
 if p_new.reply_seq is distinct from allocated or p_new.reply_seq>9007199254740991 then return 0;end if;
 if p_new.status is distinct from 'delivered' or p_new.delivered_at is distinct from now() or p_new.next_try_at is not null
 or p_new.reply_seq is null or p_new.reply_seq<=p_new.seq
 or (to_jsonb(p_old)-array['status','delivered_at','next_try_at','reply','reply_seq'])
    is distinct from (to_jsonb(p_new)-array['status','delivered_at','next_try_at','reply','reply_seq'])
 or not ga_private.rm_min_command_journal(actor,p_new) then return 0;end if;
 if p_old.status='pending' and p_old.reply is null and p_old.reply_seq is null then return 1;end if;
 if p_old.status='delivered' and p_new.reply is not distinct from p_old.reply then return 2;end if;
 return 0;
end $command_guard$;
revoke all on function ga_private.rm_min_command_guard(text,public.akatsuki_requests,public.akatsuki_requests) from public,anon,authenticated,service_role,authenticator,cp_excel_owner;
grant execute on function ga_private.rm_min_command_guard(text,public.akatsuki_requests,public.akatsuki_requests) to authenticated;

-- One exact reviewed base per source. Distinct devices asking for the same
-- effect reuse its request id; different effects on that base are held.
create function public.ga_roadmap_prepare_action(p_task_id uuid,p_request_id uuid,p_base_seq bigint,p_kind text,p_suggestion_id text,p_reason text) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $prepare$
declare actor uuid:=ga_private.rm_min_actor();c ga_private.rm_min_commands;s ga_private.rm_min_sources;
 p ga_private.rm_min_pairs;t public.roadmap_tasks;at_text text;
begin
 if p_task_id is null or p_request_id is null or p_base_seq is null or p_base_seq not between 1 and 9007199254740991
 or p_kind is null or p_kind not in ('task.done','task.skipped')
 or (p_suggestion_id is not null and (btrim(p_suggestion_id)='' or octet_length(p_suggestion_id)>200))
 or (p_kind='task.done' and p_reason is not null)
 or (p_kind='task.skipped' and (p_reason is null or btrim(p_reason)='' or p_reason<>btrim(p_reason) or octet_length(p_reason)>500))
 then raise exception 'RM_ACTION_INVALID' using errcode='22023';end if;
 select * into c from ga_private.rm_min_commands where owner_id=actor and request_id=p_request_id;
 if not found then
  select * into p from ga_private.rm_min_pairs where owner_id=actor and task_id=p_task_id;
  if not found then raise exception 'RM_ACTION_PAIR_REQUIRED' using errcode='42501';end if;
  select * into c from ga_private.rm_min_commands where owner_id=actor and source_id=p.source_id and base_seq=p_base_seq;
 end if;
 if c.request_id is not null then
  if c.task_id is distinct from p_task_id or c.base_seq is distinct from p_base_seq or c.kind is distinct from p_kind
   or c.payload->>'suggestion_id' is distinct from p_suggestion_id or c.payload->>'reason' is distinct from p_reason
   then raise exception 'RM_ACTION_ORIGINAL_CONFLICT' using errcode='PT409';end if;
 else
  if p.task_id is null or p.source_deleted or p.last_seq is distinct from p_base_seq or p.ack_seq is distinct from p_base_seq
  then raise exception 'RM_ACTION_CURRENT_PAIR_REQUIRED' using errcode='PT409';end if;
  s:=ga_private.rm_min_validate(actor,p_base_seq);
  if s.id is distinct from p.source_id or s.address->>'item_key' !~ '^(app|study|office):.+'
   or not exists(select from public.akatsuki_links l where l.user_id=actor and l.a_app='wf' and l.b_app='rm'
    and l.a_addr=s.address and l.b_addr=jsonb_build_object('id',p_task_id) and l.seq=p_base_seq
    and l.kind='task.upsert' and l.source='wf' and l.orphaned_at is null)
   or exists(select from public.akatsuki_requests q where q.user_id=actor and q.from_app='wf' and q.to_app='rm'
    and q.kind='task.upsert' and q.src_addr=s.address and q.seq>p_base_seq)
  then raise exception 'RM_ACTION_CURRENT_PAIR_REQUIRED' using errcode='PT409';end if;
  select * into t from public.roadmap_tasks where user_id=actor and id=p_task_id;
  if not found or t.kind<>'task' or t.parent_id is distinct from s.root_id or not coalesce(t.tags,'{}')@>array['wf']
   or coalesce(t.tags,'{}')&&array['orphaned','wf-orphan','parked'] or t.done is distinct from false
   or not ga_private.rm_min_command_suggestion(actor,p_task_id,p_suggestion_id,s.address)
  then raise exception 'RM_ACTION_CURRENT_TASK_REQUIRED' using errcode='PT409';end if;
  at_text:=to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  insert into ga_private.rm_min_commands(owner_id,request_id,source_id,task_id,base_seq,kind,address,payload)
  values(actor,p_request_id,s.id,p_task_id,p_base_seq,p_kind,s.address,
    jsonb_build_object('board_id',s.address->>'board_id','item_key',s.address->>'item_key','sub_id',s.address->>'sub_id',
     'at',at_text,'suggestion_id',p_suggestion_id)||case when p_kind='task.skipped' then jsonb_build_object('reason',p_reason) else '{}'::jsonb end)
  returning * into c;
 end if;
 return jsonb_build_object('protocol','rm-a5c-action-v1','owner_id',actor,'requested_id',p_request_id,
  'request_id',c.request_id,'task_id',c.task_id,'base_seq',c.base_seq,'effect',
  jsonb_build_object('from_app','rm','to_app','wf','kind',c.kind,'src_addr',c.address,'src_clock',null,
   'payload',c.payload,'idempotency_key','rm:checked:'||c.request_id::text));
end $prepare$;

-- Never write done/parked or suggestion history from a historical reply.
-- Successful WF effects wait for a later checked and acknowledged projection.
create function public.ga_roadmap_action_status(p_request_id uuid) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $status$
declare actor uuid:=ga_private.rm_min_actor();c ga_private.rm_min_commands;s ga_private.rm_min_sources;
 p ga_private.rm_min_pairs;e public.akatsuki_requests;t public.roadmap_tasks;state text;
begin
 select * into c from ga_private.rm_min_commands where owner_id=actor and request_id=p_request_id;
 if not found then raise exception 'RM_ACTION_REQUEST_REQUIRED' using errcode='42501';end if;
 select * into s from ga_private.rm_min_sources where owner_id=actor and id=c.source_id and enabled;
 if not found then raise exception 'RM_ACTION_SOURCE_HELD' using errcode='42501';end if;
 select * into p from ga_private.rm_min_pairs where owner_id=actor and source_id=s.id and task_id=c.task_id;
 if not found then raise exception 'RM_ACTION_PAIR_REQUIRED' using errcode='42501';end if;
 select * into t from public.roadmap_tasks where user_id=actor and id=c.task_id and parent_id=s.root_id and kind='task';
 if not found then raise exception 'RM_ACTION_TARGET_REQUIRED' using errcode='42501';end if;
 select * into e from public.akatsuki_requests where user_id=actor and idempotency_key='rm:checked:'||c.request_id::text;
 if not found then state:='prepared';
 elsif not ga_private.rm_min_command_matches(actor,e,c.source_id) then raise exception 'RM_ACTION_ORIGINAL_CONFLICT' using errcode='PT409';
 elsif e.status='pending' then state:='pending';
 elsif e.status<>'delivered' or not ga_private.rm_min_command_journal(actor,e) then raise exception 'RM_ACTION_JOURNAL_REQUIRED' using errcode='PT409';
 elsif e.reply->>'status' in ('unknown','stale') then state:=e.reply->>'status';
 elsif p.ack_seq is distinct from p.last_seq or p.ack_seq is null or p.ack_seq<=e.seq
  or exists(select from public.akatsuki_requests q where q.user_id=actor and q.from_app='wf' and q.to_app='rm'
   and q.kind='task.upsert' and q.src_addr=s.address and q.seq>p.ack_seq)
 then state:='awaiting-projection';
 elsif p.source_deleted then state:='superseded';
 elsif (c.kind='task.done' and t.done=true) or (c.kind='task.skipped' and coalesce(t.tags,'{}')@>array['parked']) then state:='confirmed';
 else state:='superseded';end if;
 return jsonb_build_object('protocol','rm-a5c-action-v1','owner_id',actor,'request_id',c.request_id,'task_id',c.task_id,
  'base_seq',c.base_seq,'kind',c.kind,'seq',e.seq,'reply',e.reply,'state',state,'task',to_jsonb(t)-'user_id');
end $status$;
revoke all on function public.ga_roadmap_prepare_action(uuid,uuid,bigint,text,text,text),public.ga_roadmap_action_status(uuid)
 from public,anon,authenticated,service_role,authenticator,cp_excel_owner;
grant execute on function public.ga_roadmap_prepare_action(uuid,uuid,bigint,text,text,text),public.ga_roadmap_action_status(uuid) to authenticated;
grant rm_min_writer to postgres with set true, inherit false granted by postgres;
grant create on schema public to rm_min_writer;
alter function public.ga_roadmap_prepare_action(uuid,uuid,bigint,text,text,text) owner to rm_min_writer;
alter function public.ga_roadmap_action_status(uuid) owner to rm_min_writer;
revoke create on schema public from rm_min_writer;
revoke rm_min_writer from postgres granted by postgres;
