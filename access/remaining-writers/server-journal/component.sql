-- DISPOSABLE COMPONENT ONLY. Rendered by prepare.mjs after the exact checked-action fixture.
-- No production migration, source admission, historical receipt adoption or hosted connection.
create role rm_wf_command_writer nologin noinherit nosuperuser nobypassrls nocreatedb nocreaterole noreplication;
grant usage on schema public,ga_private to rm_wf_command_writer;
grant execute on function ga_private.rm_min_request_actor(),ga_private.rm_min_command_matches(uuid,public.akatsuki_requests,uuid) to rm_wf_command_writer;
grant select on ga_private.rm_min_commands,ga_private.rm_min_sources,ga_private.rm_min_pairs,
 ga_private.rm_min_permits,ga_private.rm_min_receipts to rm_wf_command_writer;
grant select on public.akatsuki_requests to rm_wf_command_writer;
grant select on public.weekly_focus_entries to rm_wf_command_writer;
grant update(payload,updated_at) on public.weekly_focus_entries to rm_wf_command_writer;
create policy rm_wf_command_read on ga_private.rm_min_commands for select to rm_wf_command_writer using(owner_id=ga_private.rm_min_request_actor());
create policy rm_wf_source_read on ga_private.rm_min_sources for select to rm_wf_command_writer using(owner_id=ga_private.rm_min_request_actor());
create policy rm_wf_pair_read on ga_private.rm_min_pairs for select to rm_wf_command_writer using(owner_id=ga_private.rm_min_request_actor());
create policy rm_wf_permit_read on ga_private.rm_min_permits for select to rm_wf_command_writer using(owner_id=ga_private.rm_min_request_actor());
create policy rm_wf_base_receipt_read on ga_private.rm_min_receipts for select to rm_wf_command_writer using(owner_id=ga_private.rm_min_request_actor());
create policy rm_wf_request_read on public.akatsuki_requests for select to rm_wf_command_writer using(user_id=ga_private.rm_min_request_actor());
create policy rm_wf_entry_read on public.weekly_focus_entries for select to rm_wf_command_writer using(user_id=ga_private.rm_min_request_actor());
create policy rm_wf_entry_update on public.weekly_focus_entries for update to rm_wf_command_writer
 using(user_id=ga_private.rm_min_request_actor()) with check(user_id=ga_private.rm_min_request_actor());

-- Only the server transition may create proof. No browser-supplied result,
-- task payload, marker or hash is accepted as a receipt.
create table ga_private.rm_wf_server_receipts(
 owner_id uuid not null,seq bigint not null check(seq between 1 and 9007199254740991),
 request_id uuid not null,source_id uuid not null,request_identity jsonb not null,
 reply jsonb not null,before_sha256 text not null,after_sha256 text not null,
 primary key(owner_id,seq),unique(owner_id,request_id),
 check(before_sha256 ~ '^[a-f0-9]{64}$' and after_sha256 ~ '^[a-f0-9]{64}$')
);
alter table ga_private.rm_wf_server_receipts enable row level security;
revoke all on ga_private.rm_wf_server_receipts from public,anon,authenticated,service_role,authenticator,cp_excel_owner,rm_min_writer;
grant select,insert on ga_private.rm_wf_server_receipts to rm_wf_command_writer;
create policy rm_wf_receipt_read on ga_private.rm_wf_server_receipts for select to rm_wf_command_writer using(owner_id=ga_private.rm_min_request_actor());
create policy rm_wf_receipt_insert on ga_private.rm_wf_server_receipts for insert to rm_wf_command_writer with check(owner_id=ga_private.rm_min_request_actor());
create trigger rm_wf_receipt_immutable before update or delete on ga_private.rm_wf_server_receipts for each row execute function ga_private.rm_min_review_guard();
create trigger rm_wf_receipt_no_truncate before truncate on ga_private.rm_wf_server_receipts for each statement execute function ga_private.rm_min_review_guard();
alter table ga_private.rm_wf_server_receipts enable always trigger rm_wf_receipt_immutable;
alter table ga_private.rm_wf_server_receipts enable always trigger rm_wf_receipt_no_truncate;

create function ga_private.rm_wf_command_identity(q public.akatsuki_requests) returns jsonb
language sql stable security invoker set search_path='' set timezone='UTC' as $identity$
 select jsonb_build_object('seq',q.seq,'user_id',q.user_id,'from_app',q.from_app,'to_app',q.to_app,
 'kind',q.kind,'address',q.src_addr,'src_clock',q.src_clock,'payload',q.payload,
 'idempotency_key',q.idempotency_key,'created_at',q.created_at)
$identity$;
revoke all on function ga_private.rm_wf_command_identity(public.akatsuki_requests) from public,anon,authenticated,service_role,authenticator,cp_excel_owner;
grant execute on function ga_private.rm_wf_command_identity(public.akatsuki_requests) to rm_wf_command_writer;

-- Preserve all historical reserved rows without adopting them as authority.
-- Ordinary row CAS, note edits, intentional reopen, and deletion of unmarked
-- rows remain available. Marker-bearing historical deletes/renames are held
-- for exact recovery/legacy caller review, not silently erased.
create function ga_private.rm_wf_legacy_fence() returns trigger
language plpgsql security invoker set search_path='' as $fence$
declare old_task boolean:=false;new_task boolean:=false;
begin
 if tg_op='TRUNCATE' then raise exception 'RM_WF_TRUNCATE_HELD' using errcode='42501';end if;
 if tg_op<>'INSERT' then
  if left(old.item_key,length('__rm_request:'))='__rm_request:' then
   raise exception 'RM_WF_LEGACY_JOURNAL_HELD' using errcode='42501';end if;
  old_task:=old.item_key ~ '^(app|study|office):.+' and old.item_key<>'app:cost-requests';
 end if;
 if tg_op<>'DELETE' then
  if left(new.item_key,length('__rm_request:'))='__rm_request:' then
   raise exception 'RM_WF_LEGACY_JOURNAL_HELD' using errcode='42501';end if;
  new_task:=new.item_key ~ '^(app|study|office):.+' and new.item_key<>'app:cost-requests';
 end if;
 if tg_op='INSERT' then
  if new_task and new.payload?'wfRoadmapCommits' then raise exception 'RM_WF_MARKER_HELD' using errcode='42501';end if;
  return new;
 elsif tg_op='DELETE' then
  if old_task and old.payload?'wfRoadmapCommits' then raise exception 'RM_WF_MARKER_HELD' using errcode='42501';end if;
  return old;
 end if;
 if (new_task and not old_task and new.payload?'wfRoadmapCommits')
 or ((old_task or new_task) and (old.payload->'wfRoadmapCommits') is distinct from (new.payload->'wfRoadmapCommits'))
 or (old_task and old.payload?'wfRoadmapCommits' and
  (old.user_id,old.board_id,old.item_key) is distinct from (new.user_id,new.board_id,new.item_key))
 then raise exception 'RM_WF_MARKER_HELD' using errcode='42501';end if;
 return new;
end $fence$;
revoke all on function ga_private.rm_wf_legacy_fence() from public,anon,authenticated,service_role,authenticator,cp_excel_owner;
create trigger rm_wf_legacy_fence after insert or update or delete on public.weekly_focus_entries for each row execute function ga_private.rm_wf_legacy_fence();
create trigger rm_wf_legacy_no_truncate before truncate on public.weekly_focus_entries for each statement execute function ga_private.rm_wf_legacy_fence();
alter table public.weekly_focus_entries enable always trigger rm_wf_legacy_fence;
alter table public.weekly_focus_entries enable always trigger rm_wf_legacy_no_truncate;

-- A deliberately narrow first checked lane: explicit string IDs, flat v1
-- subtasks, typed projection values and bounded clocks. Legacy/generated
-- IDs, duplicate IDs, unsupported/nested/recurring formats and ambiguous
-- data are held without changing the normal WF task writer.
create function ga_private.rm_wf_flat_plan(p_payload jsonb,p_sub text,p_kind text,p_base jsonb,p_now bigint) returns jsonb
language plpgsql security invoker set search_path='' as $plan$
declare item jsonb;hit jsonb;projection jsonb;next_payload jsonb;patch jsonb;
 ids text[]:=array[]::text[];idx integer:=0;hit_idx integer;field text;
 key_name text;clock_value bigint;max_clock bigint:=0;outcome text;
begin
 if p_kind is null or p_kind not in ('task.done','task.skipped')
 or p_sub is null or octet_length(p_sub) not between 1 and 512
 or p_now is null or p_now not between 0 and 9007199254740991
 or jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text)>1048576
 or jsonb_typeof(p_payload->'subtasks') is distinct from 'array'
 or (p_payload?'taskSchemaVersion' and p_payload->'taskSchemaVersion' is distinct from '1'::jsonb)
 then raise exception 'RM_WF_UNSUPPORTED_TASK' using errcode='PT409';end if;
 if jsonb_array_length(p_payload->'subtasks') not between 1 and 1000
 then raise exception 'RM_WF_UNSUPPORTED_TASK' using errcode='PT409';end if;
 for item in select value from jsonb_array_elements(p_payload->'subtasks') loop
  if jsonb_typeof(item) is distinct from 'object' or jsonb_typeof(item->'id') is distinct from 'string'
  or octet_length(item->>'id') not between 1 and 512 or item->>'id'=any(ids)
  or (item?'parentId' and item->'parentId' is distinct from 'null'::jsonb)
  or (item?'occurrenceId' and item->'occurrenceId' is distinct from 'null'::jsonb)
  or (item?'archived' and item->'archived' not in ('false'::jsonb,'null'::jsonb))
  then raise exception 'RM_WF_UNSUPPORTED_TASK' using errcode='PT409';end if;
  ids:=array_append(ids,item->>'id');
  foreach key_name in array array['done','del','lat','urg','dl'] loop
   if item?key_name and jsonb_typeof(item->key_name) is distinct from 'boolean'
   then raise exception 'RM_WF_UNSUPPORTED_TASK' using errcode='PT409';end if;
  end loop;
  foreach key_name in array array['u','latAt'] loop
   if item?key_name then
    if jsonb_typeof(item->key_name) is distinct from 'number' or (item->>key_name)!~'^(0|[1-9][0-9]{0,15})$'
    then raise exception 'RM_WF_UNSUPPORTED_TASK' using errcode='PT409';end if;
    clock_value:=(item->>key_name)::bigint;
    if clock_value>9007199254740991 then raise exception 'RM_WF_UNSUPPORTED_TASK' using errcode='PT409';end if;
    if key_name='u' then max_clock:=greatest(max_clock,clock_value);end if;
   end if;
  end loop;
  if item->>'id'=p_sub then hit:=item;hit_idx:=idx;end if;
  idx:=idx+1;
 end loop;
 if hit is null or coalesce(hit->'del','false'::jsonb)='true'::jsonb
 then raise exception 'RM_WF_SOURCE_CHANGED' using errcode='PT409';end if;
 if jsonb_typeof(hit->'t') is distinct from 'string' or octet_length(hit->>'t') not between 1 and 4096
 or (hit->>'t')!~'[^[:space:]]'
 or (hit?'when' and jsonb_typeof(hit->'when') is distinct from 'string')
 or (hit?'ctx' and jsonb_typeof(hit->'ctx') is distinct from 'array')
 then raise exception 'RM_WF_UNSUPPORTED_TASK' using errcode='PT409';end if;
 if exists(select from jsonb_array_elements(coalesce(hit->'ctx','[]'::jsonb)) x where jsonb_typeof(x.value)<>'string')
 then raise exception 'RM_WF_UNSUPPORTED_TASK' using errcode='PT409';end if;
 -- Compare with the exact reviewed projection, not a browser-supplied
 -- hash. Raw titles with JS-trimming differences are conservatively held.
 projection:=jsonb_build_object('id',hit->'id','title',hit->'t','done',coalesce(hit->'done','false'::jsonb),
  'ctx',coalesce(hit->'ctx','[]'::jsonb),'urg',coalesce(hit->'urg','false'::jsonb),'dl',coalesce(hit->'dl','false'::jsonb),
  'lat',coalesce(hit->'lat','false'::jsonb),'latAt',coalesce(hit->'latAt','0'::jsonb),
  'when',left(coalesce(hit->>'when',''),10),'del',coalesce(hit->'del','false'::jsonb),'u',coalesce(hit->'u','0'::jsonb));
 if projection is distinct from p_base
 then raise exception 'RM_WF_SOURCE_CHANGED' using errcode='PT409';end if;
 field:=case when p_kind='task.done' then 'done' else 'lat' end;
 if hit->field='true'::jsonb then
  return jsonb_build_object('outcome','already','payload',p_payload);
 end if;
 if max_clock>=9007199254740991
 then raise exception 'RM_WF_CLOCK_HELD' using errcode='PT409';end if;
 patch:=jsonb_build_object(field,true,'u',greatest(p_now,max_clock+1));
 if field='lat' then patch:=patch||jsonb_build_object('latAt',p_now);end if;
 next_payload:=jsonb_set(p_payload,array['subtasks',hit_idx::text],hit||patch,false);
 return jsonb_build_object('outcome','applied','payload',next_payload);
end $plan$;
revoke all on function ga_private.rm_wf_flat_plan(jsonb,text,text,jsonb,bigint) from public,anon,authenticated,service_role,authenticator,cp_excel_owner;
grant execute on function ga_private.rm_wf_flat_plan(jsonb,text,text,jsonb,bigint) to rm_wf_command_writer;

create function ga_private.rm_wf_apply_command(p_seq bigint,p_board text) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $apply$
declare actor uuid:=ga_private.rm_min_request_actor();q public.akatsuki_requests;base public.akatsuki_requests;
 c ga_private.rm_min_commands;s ga_private.rm_min_sources;p ga_private.rm_min_pairs;
 permit ga_private.rm_min_permits;ack ga_private.rm_min_receipts;
 row0 public.weekly_focus_entries;row1 public.weekly_focus_entries;
 receipt ga_private.rm_wf_server_receipts;identity_value jsonb;plan jsonb;reply_value jsonb;
 stamp timestamptz;now_ms bigint;before_digest text;after_digest text;
begin
 if p_seq is null or p_seq not between 1 and 9007199254740991 or p_board is null or octet_length(p_board) not between 1 and 1024
 then raise exception 'RM_WF_INVALID_COMMAND' using errcode='22023';end if;
 select * into q from public.akatsuki_requests where user_id=actor and seq=p_seq;
 if not found or q.from_app<>'rm' or q.to_app<>'wf' or q.kind not in ('task.done','task.skipped')
 or q.src_addr->>'board_id' is distinct from p_board or q.idempotency_key !~ '^rm:checked:[a-f0-9-]{36}$'
 then raise exception 'RM_WF_COMMAND_REQUIRED' using errcode='42501';end if;
 select * into c from ga_private.rm_min_commands where owner_id=actor and 'rm:checked:'||request_id::text=q.idempotency_key;
 if not found or not ga_private.rm_min_command_matches(actor,q,c.source_id)
 or c.address->>'item_key' !~ '^(app|study|office):.+' or c.address->>'item_key'='app:cost-requests'
 or jsonb_typeof(c.address->'sub_id') is distinct from 'string'
 then raise exception 'RM_WF_COMMAND_REQUIRED' using errcode='42501';end if;
 identity_value:=ga_private.rm_wf_command_identity(q);
 select * into receipt from ga_private.rm_wf_server_receipts where owner_id=actor and seq=p_seq;
 if found then
  if receipt.request_id is distinct from c.request_id or receipt.source_id is distinct from c.source_id
   or receipt.request_identity is distinct from identity_value
  then raise exception 'RM_WF_RECEIPT_CHANGED' using errcode='PT409';end if;
  -- Receipt replay precedes source/row reads: never undo a later reopen/deletion.
  return jsonb_build_object('protocol','rm-wf-server-receipt-v1','owner_id',actor,'seq',p_seq,
   'board',p_board,'item',c.address->>'item_key','reply',receipt.reply);
 end if;
 if q.status<>'pending' or q.reply is not null or q.reply_seq is not null
 then raise exception 'RM_WF_HISTORICAL_COMMAND_HELD' using errcode='PT409';end if;
 select * into s from ga_private.rm_min_sources where owner_id=actor and id=c.source_id and enabled;
 if not found or s.address is distinct from c.address then raise exception 'RM_WF_SOURCE_HELD' using errcode='PT409';end if;
 select * into p from ga_private.rm_min_pairs where owner_id=actor and source_id=s.id and task_id=c.task_id;
 if not found or p.source_deleted or p.last_seq is distinct from c.base_seq or p.ack_seq is distinct from c.base_seq
 then raise exception 'RM_WF_SOURCE_CHANGED' using errcode='PT409';end if;
 select * into base from public.akatsuki_requests where user_id=actor and seq=c.base_seq;
 if not found or base.from_app<>'wf' or base.to_app<>'rm' or base.kind<>'task.upsert' or base.status<>'delivered'
 or base.src_addr is distinct from c.address or base.src_clock is distinct from base.payload->>'u'
 then raise exception 'RM_WF_BASE_REQUIRED' using errcode='PT409';end if;
 select * into permit from ga_private.rm_min_permits where owner_id=actor and seq=c.base_seq and source_id=c.source_id;
 if not found or (permit.before_image-array['status','delivered_at']) is distinct from (to_jsonb(base)-array['status','delivered_at'])
 then raise exception 'RM_WF_BASE_REQUIRED' using errcode='PT409';end if;
 select * into ack from ga_private.rm_min_receipts where owner_id=actor and seq=c.base_seq and source_id=c.source_id;
 if not found or ack.ack_result is null or ack.delivered_at is distinct from base.delivered_at
 then raise exception 'RM_WF_BASE_REQUIRED' using errcode='PT409';end if;
 if exists(select from public.akatsuki_requests newer where newer.user_id=actor and newer.from_app='wf' and newer.to_app='rm'
    and newer.kind='task.upsert' and newer.src_addr=c.address and newer.seq>c.base_seq)
 then raise exception 'RM_WF_SOURCE_CHANGED' using errcode='PT409';end if;
 -- The actor bridge already holds the same per-owner transaction lock as
 -- checked preparation/publication. Row lock serializes ordinary CAS writes.
 select * into row0 from public.weekly_focus_entries where user_id=actor and board_id=p_board and item_key=c.address->>'item_key' for update;
 if not found then raise exception 'RM_WF_SOURCE_CHANGED' using errcode='PT409';end if;
 stamp:=clock_timestamp();now_ms:=floor(extract(epoch from stamp)*1000)::bigint;
 plan:=ga_private.rm_wf_flat_plan(row0.payload,c.address->>'sub_id',c.kind,base.payload,now_ms);
 if not coalesce(pg_input_is_valid(q.payload->>'at','timestamp with time zone'),false)
 or (base.payload->>'u')::bigint>floor(extract(epoch from least(q.created_at,(q.payload->>'at')::timestamptz))*1000)
 then raise exception 'RM_WF_CLOCK_HELD' using errcode='PT409';end if;
 before_digest:=encode(sha256(convert_to(row0.payload::text,'UTF8')),'hex');
 if plan->>'outcome'='applied' then
  update public.weekly_focus_entries set payload=plan->'payload',updated_at=stamp
   where user_id=actor and board_id=p_board and item_key=c.address->>'item_key'
   and payload=row0.payload and updated_at=row0.updated_at returning * into row1;
  if not found or row1.payload is distinct from plan->'payload'
   or row1.updated_at is distinct from stamp
   or (row1.user_id,row1.board_id,row1.item_key) is distinct from (row0.user_id,row0.board_id,row0.item_key)
  then raise exception 'RM_WF_COMMIT_CHANGED' using errcode='PT409';end if;
 else row1:=row0;end if;
 after_digest:=encode(sha256(convert_to(row1.payload::text,'UTF8')),'hex');
 reply_value:=jsonb_build_object('status',plan->>'outcome','at',to_char(stamp,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
 insert into ga_private.rm_wf_server_receipts(owner_id,seq,request_id,source_id,request_identity,reply,before_sha256,after_sha256)
  values(actor,p_seq,c.request_id,c.source_id,identity_value,reply_value,before_digest,after_digest);
 return jsonb_build_object('protocol','rm-wf-server-receipt-v1','owner_id',actor,'seq',p_seq,
  'board',p_board,'item',c.address->>'item_key','reply',reply_value);
end $apply$;
revoke all on function ga_private.rm_wf_apply_command(bigint,text) from public,anon,authenticated,service_role,authenticator,cp_excel_owner;
grant execute on function ga_private.rm_wf_apply_command(bigint,text) to authenticated;
create function public.ga_weekly_focus_apply_roadmap_command(p_seq bigint,p_board text) returns jsonb
language sql security invoker set search_path='' as $rpc$
 select ga_private.rm_wf_apply_command(p_seq,p_board)
$rpc$;
revoke all on function public.ga_weekly_focus_apply_roadmap_command(bigint,text) from public,anon,authenticated,service_role,authenticator,cp_excel_owner;
grant execute on function public.ga_weekly_focus_apply_roadmap_command(bigint,text) to authenticated;
-- Exact checked command guard continues to call this identity; no legacy
-- browser-written journal row or marker can satisfy the new receipt check.
create or replace function ga_private.rm_min_command_journal(p_actor uuid,q public.akatsuki_requests) returns boolean
language plpgsql security definer set search_path='' set timezone='UTC' as $journal$
begin
 if ga_private.rm_min_request_actor() is distinct from p_actor or q.user_id is distinct from p_actor
 or q.status is distinct from 'delivered' or q.from_app<>'rm' or q.to_app<>'wf'
 or q.kind not in ('task.done','task.skipped') or q.reply is null
 then return false;end if;
 return exists(select from ga_private.rm_wf_server_receipts j join ga_private.rm_min_commands c
  on c.owner_id=j.owner_id and c.request_id=j.request_id and c.source_id=j.source_id
  where j.owner_id=p_actor and j.seq=q.seq and j.request_identity=ga_private.rm_wf_command_identity(q)
   and j.reply=q.reply and ga_private.rm_min_command_matches(p_actor,q,c.source_id));
end $journal$;

-- Only the fixture operator receives transient SET/CREATE for owner transfer;
-- existing rm_min_writer and existing browser role grants remain unchanged.
grant rm_wf_command_writer to postgres with set true, inherit false granted by postgres;
grant create on schema ga_private to rm_wf_command_writer;
alter function ga_private.rm_wf_apply_command(bigint,text) owner to rm_wf_command_writer;
revoke create on schema ga_private from rm_wf_command_writer;
revoke rm_wf_command_writer from postgres granted by postgres;
