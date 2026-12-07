-- Disposable checked-action successor. No legacy suggestion receipt adoption,
-- generic answer replay, reminder mutation, or new source admission.
create table ga_private.rm_min_suggestion_receipts(
 owner_id uuid not null,request_id uuid not null,suggestion_id text not null,
 command_seq bigint not null,kind text not null,outcome text not null,
 primary key(owner_id,request_id),unique(owner_id,command_seq),
 foreign key(owner_id,request_id) references ga_private.rm_min_commands(owner_id,request_id),
 check(kind in ('task.done','task.skipped')),
 check(outcome in ('recorded','previous-history-retained'))
);
alter table ga_private.rm_min_suggestion_receipts enable row level security;
revoke all on ga_private.rm_min_suggestion_receipts from public,anon,authenticated,service_role,authenticator,cp_excel_owner;
grant select,insert on ga_private.rm_min_suggestion_receipts to rm_min_writer;
create policy rm_min_suggestion_receipt_owner on ga_private.rm_min_suggestion_receipts for all to rm_min_writer
 using(owner_id=ga_private.rm_min_actor()) with check(owner_id=ga_private.rm_min_actor());
create trigger rm_min_suggestion_receipt_immutable before update or delete on ga_private.rm_min_suggestion_receipts
 for each row execute function ga_private.rm_min_review_guard();
create trigger rm_min_suggestion_receipt_no_truncate before truncate on ga_private.rm_min_suggestion_receipts
 for each statement execute function ga_private.rm_min_review_guard();
alter table ga_private.rm_min_suggestion_receipts enable always trigger rm_min_suggestion_receipt_immutable;
alter table ga_private.rm_min_suggestion_receipts enable always trigger rm_min_suggestion_receipt_no_truncate;

-- Narrow grants on existing suggestion records. Older generic writer
-- dispositions remain a final installation gate, not implicitly corrected.
grant select on public.roadmap_suggestions to rm_min_writer;
grant update(done_at,answer,reason,answer_app,answered_at,missed) on public.roadmap_suggestions to rm_min_writer;
create policy rm_min_suggestion_read on public.roadmap_suggestions for select to rm_min_writer using(user_id=ga_private.rm_min_actor());
create policy rm_min_suggestion_update on public.roadmap_suggestions for update to rm_min_writer
 using(user_id=ga_private.rm_min_actor()) with check(user_id=ga_private.rm_min_actor());
grant select(user_id,seq) on public.roadmap_suggestion_answers to rm_min_writer;
grant insert(user_id,seq,suggestion_id,from_app,action,reason,answered_at_app) on public.roadmap_suggestion_answers to rm_min_writer;
create policy rm_min_suggestion_answer_read on public.roadmap_suggestion_answers for select to rm_min_writer using(user_id=ga_private.rm_min_actor());
create policy rm_min_suggestion_answer_insert on public.roadmap_suggestion_answers for insert to rm_min_writer with check(user_id=ga_private.rm_min_actor());

-- Complete the identity proof using the reviewed private pair. Never use a
-- legacy hub cache, title, caller-provided tuple, or a guessed native fallback.
create function public.ga_roadmap_action_context(p_task_id uuid) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $context$
declare actor uuid:=ga_private.rm_min_actor();t public.roadmap_tasks;p ga_private.rm_min_pairs;
 s ga_private.rm_min_sources;address jsonb;revision bigint;items jsonb:='[]'::jsonb;
begin
 select * into t from public.roadmap_tasks where id=p_task_id and user_id=actor and kind='task';
 if not found then raise exception 'RM_CONTEXT_TASK_REQUIRED' using errcode='42501';end if;
 if coalesce(t.tags,'{}')&&array['wf','orphaned','wf-orphan'] or ga_private.rm_min_protected(t.id) then
  select * into p from ga_private.rm_min_pairs where owner_id=actor and task_id=t.id;
  if not found or p.source_deleted or p.ack_seq is null or p.ack_seq is distinct from p.last_seq
   or not coalesce(t.tags,'{}')@>array['wf'] or coalesce(t.tags,'{}')&&array['orphaned','wf-orphan']
  then raise exception 'RM_CONTEXT_PAIR_REQUIRED' using errcode='PT409';end if;
  select * into s from ga_private.rm_min_sources where id=p.source_id and owner_id=actor and enabled and root_id=t.parent_id;
  if not found or not exists(select from public.akatsuki_links l where l.user_id=actor and l.a_app='wf' and l.b_app='rm'
   and l.a_addr=s.address and l.b_addr=jsonb_build_object('id',t.id) and l.seq=p.ack_seq
   and l.kind='task.upsert' and l.source='wf' and l.orphaned_at is null)
   or exists(select from public.akatsuki_requests q where q.user_id=actor and q.from_app='wf' and q.to_app='rm'
    and q.kind='task.upsert' and q.src_addr=s.address and q.seq>p.ack_seq)
  then raise exception 'RM_CONTEXT_PAIR_REQUIRED' using errcode='PT409';end if;
  address:=s.address;revision:=p.ack_seq;
  if not t.done and not coalesce(t.tags,'{}')@>array['parked'] then
   select coalesce(jsonb_agg(to_jsonb(v) order by v.id),'[]'::jsonb) into items from (
    select x.id,x.title,x.say,x.until,x.answer from public.roadmap_suggestions x
    where x.user_id=actor and x.rm_task_id=t.id and x.task=address and x.done_at is null
     and x.missed is distinct from true and (x.answer is null or x.answer='start')
     and x.made_at<=now() and x.until>now()
    order by x.id limit 51
   ) v;
  end if;
 end if;
 if jsonb_array_length(items)>50 then raise exception 'RM_CONTEXT_SUGGESTION_BOUND' using errcode='PT409';end if;
 return jsonb_build_object('protocol','rm-a5c-action-context-v1','owner_id',actor,'task',to_jsonb(t)-'user_id',
  'base_seq',revision,'address',address,'suggestions',items);
end $context$;

-- The action status call takes the same managed actor/owner lock as the
-- receiver and source revocation. The caller must also have the exact current
-- rendered task proof; an old ACK alone is not sufficient.
create function public.ga_roadmap_confirm_action_suggestion(p_request_id uuid,p_task jsonb) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $confirm$
declare actor uuid:=ga_private.rm_min_actor();c ga_private.rm_min_commands;
 receipt ga_private.rm_min_suggestion_receipts;s public.roadmap_suggestions;
 current_status jsonb;sid text;seq_value bigint;reply_at timestamptz;command_at timestamptz;
 outcome_value text:='previous-history-retained';
begin
 select * into c from ga_private.rm_min_commands where owner_id=actor and request_id=p_request_id;
 if not found or c.payload->>'suggestion_id' is null then raise exception 'RM_SUGGESTION_COMMAND_REQUIRED' using errcode='42501';end if;
 sid:=c.payload->>'suggestion_id';
 current_status:=public.ga_roadmap_action_status(c.request_id);
 if current_status->>'state' is distinct from 'confirmed' or current_status->'task' is distinct from p_task
 then raise exception 'RM_SUGGESTION_PROJECTION_REQUIRED' using errcode='PT409';end if;
 seq_value:=(current_status->>'seq')::bigint;
 select * into receipt from ga_private.rm_min_suggestion_receipts where owner_id=actor and request_id=c.request_id;
 if found then
  if receipt.suggestion_id<>sid or receipt.command_seq<>seq_value or receipt.kind<>c.kind
  then raise exception 'RM_SUGGESTION_RECEIPT_CHANGED' using errcode='PT409';end if;
  outcome_value:=receipt.outcome;
 else
  select * into s from public.roadmap_suggestions where user_id=actor and id=sid and rm_task_id=c.task_id and task=c.address for update;
  if not found then raise exception 'RM_SUGGESTION_TARGET_CHANGED' using errcode='PT409';end if;
  command_at:=(c.payload->>'at')::timestamptz;
  reply_at:=(current_status->'reply'->>'at')::timestamptz;
  if command_at<s.made_at or command_at>=s.until or reply_at<command_at
  then raise exception 'RM_SUGGESTION_TIME_CHANGED' using errcode='PT409';end if;
  if c.kind='task.done' then
   -- A start remains a start. Never rewrite an older skip, dismissal or done.
   if s.done_at is null and s.missed is distinct from true and (s.answer is null or s.answer='start') then
    update public.roadmap_suggestions set done_at=reply_at where user_id=actor and id=sid;
    outcome_value:='recorded';
   end if;
  else
   -- The unique actual outgoing command seq is the durable history identity.
   -- Never adopt an unrelated legacy answer log or replace an earlier answer.
   if exists(select from public.roadmap_suggestion_answers where user_id=actor and seq=seq_value)
   then raise exception 'RM_SUGGESTION_LEGACY_LOG_HELD' using errcode='PT409';end if;
   insert into public.roadmap_suggestion_answers(user_id,seq,suggestion_id,from_app,action,reason,answered_at_app)
    values(actor,seq_value,sid,'rm','skip',c.payload->>'reason',current_status->'reply'->>'at');
   if s.answered_at is null and s.answer is null and s.done_at is null and s.missed is distinct from true then
    update public.roadmap_suggestions set answer='skip',reason=c.payload->>'reason',answer_app='rm',
     answered_at=reply_at,missed=false where user_id=actor and id=sid;
    outcome_value:='recorded';
   end if;
  end if;
  insert into ga_private.rm_min_suggestion_receipts(owner_id,request_id,suggestion_id,command_seq,kind,outcome)
   values(actor,c.request_id,sid,seq_value,c.kind,outcome_value);
 end if;
 return jsonb_build_object('protocol','rm-a5c-suggestion-receipt-v1','owner_id',actor,'request_id',c.request_id,
  'task_id',c.task_id,'suggestion_id',sid,'kind',c.kind,'seq',seq_value,'outcome',outcome_value);
end $confirm$;
revoke all on function public.ga_roadmap_action_context(uuid),public.ga_roadmap_confirm_action_suggestion(uuid,jsonb)
 from public,anon,authenticated,service_role,authenticator,cp_excel_owner;
grant execute on function public.ga_roadmap_action_context(uuid),public.ga_roadmap_confirm_action_suggestion(uuid,jsonb) to authenticated;
grant rm_min_writer to postgres with set true, inherit false granted by postgres;
grant create on schema public to rm_min_writer;
alter function public.ga_roadmap_action_context(uuid) owner to rm_min_writer;
alter function public.ga_roadmap_confirm_action_suggestion(uuid,jsonb) owner to rm_min_writer;
revoke create on schema public from rm_min_writer;
revoke rm_min_writer from postgres granted by postgres;
