-- Disposable fresh-only minimum enabled path, NOT an installation artifact.
-- Requires the separately generated synthetic legacy catalog and fixture marker.
begin;
set local search_path='';
set local timezone='UTC';
do $fixture$ begin
 if current_user<>'postgres' or session_user<>'postgres'
 or current_setting('server_version_num')::int/10000<>17
 or current_setting('rm_min.fixture',true) is distinct from 'synthetic-only'
 or current_database()<>'rm_min_fixture'
 or to_regnamespace('ga_private') is not null
 or exists(select from pg_roles where rolname='rm_min_writer')
 then raise exception 'RM_MIN_DISPOSABLE_ONLY';end if;
end $fixture$;
create role rm_min_writer nologin noinherit nosuperuser nobypassrls nocreatedb nocreaterole noreplication;
create schema ga_private;
revoke all on schema ga_private from public;
grant usage on schema ga_private to rm_min_writer,anon,authenticated,service_role;
grant usage on schema public,auth to rm_min_writer;
grant execute on function auth.uid() to rm_min_writer;
grant select(id,email_confirmed_at,is_anonymous) on auth.users to rm_min_writer;

create table ga_private.rm_min_roots(
 owner_id uuid not null,root_id uuid primary key,before_image jsonb not null
);
create table ga_private.rm_min_sources(
 id uuid primary key,owner_id uuid not null,address jsonb not null,
 root_id uuid not null references ga_private.rm_min_roots(root_id),
 first_seq bigint not null check(first_seq between 1 and 9007199254740991),
 creation_review text not null check(length(btrim(creation_review)) between 1 and 512),
 enabled boolean not null default false,
 unique(owner_id,first_seq),
 check(jsonb_typeof(address)='object' and octet_length(address::text)<=4096
  and coalesce(jsonb_typeof(address->'board_id')='string' and btrim(address->>'board_id')<>'' and address->>'board_id'<>'rm',false)
  and coalesce(jsonb_typeof(address->'item_key')='string' and btrim(address->>'item_key')<>'',false)
  and coalesce(jsonb_typeof(address->'sub_id')='string' and btrim(address->>'sub_id')<>'',false))
);
create unique index rm_min_source_tuple on ga_private.rm_min_sources(owner_id,(address->>'board_id'),(address->>'item_key'),(address->>'sub_id'));
create table ga_private.rm_min_permits(
 owner_id uuid not null,seq bigint not null check(seq between 1 and 9007199254740991),
 source_id uuid not null references ga_private.rm_min_sources(id),before_image jsonb not null,
 review_ref text not null check(length(btrim(review_ref)) between 1 and 512),primary key(owner_id,seq)
);
create table ga_private.rm_min_pairs(
 owner_id uuid not null,source_id uuid primary key references ga_private.rm_min_sources(id),
 task_id uuid not null unique,last_seq bigint not null,ack_seq bigint,source_deleted boolean not null,
 check(ack_seq is null or ack_seq<=last_seq)
);
create table ga_private.rm_min_receipts(
 owner_id uuid not null,seq bigint not null,source_id uuid not null references ga_private.rm_min_sources(id),
 ack_result jsonb,delivered_at timestamptz,primary key(owner_id,seq),
 foreign key(owner_id,seq) references ga_private.rm_min_permits(owner_id,seq),
 check((ack_result is null)=(delivered_at is null))
);
do $acl$ declare t text;begin
 foreach t in array array['rm_min_roots','rm_min_sources','rm_min_permits','rm_min_pairs','rm_min_receipts'] loop
  execute format('alter table ga_private.%I enable row level security',t);
  execute format('revoke all on ga_private.%I from public,anon,authenticated,service_role',t);
  execute format('grant select on ga_private.%I to rm_min_writer',t);
  execute format('create policy rm_min_owner on ga_private.%I for all to rm_min_writer using(owner_id=auth.uid()) with check(owner_id=auth.uid())',t);
 end loop;
end $acl$;
grant insert,update on ga_private.rm_min_pairs,ga_private.rm_min_receipts to rm_min_writer;
grant select,insert,update on public.roadmap_tasks,public.akatsuki_links,public.akatsuki_requests,public.akatsuki_cursors to rm_min_writer;
do $acl$ declare t text;begin
 foreach t in array array['roadmap_tasks','akatsuki_links','akatsuki_requests','akatsuki_cursors'] loop
  execute format('create policy rm_min_owner on public.%I for all to rm_min_writer using(user_id=auth.uid()) with check(user_id=auth.uid())',t);
 end loop;
end $acl$;

-- Private operator evidence is immutable except one-way source revocation.
create function ga_private.rm_min_review_guard() returns trigger
language plpgsql set search_path='' as $guard$
begin
 if tg_op='UPDATE' and tg_table_name='rm_min_sources' and current_user='postgres' and session_user='postgres'
 then
  if old.enabled and not new.enabled and (to_jsonb(old)-'enabled')=(to_jsonb(new)-'enabled') then
   perform pg_advisory_xact_lock(hashtextextended(old.owner_id::text,15015));return new;
  end if;
 end if;
 raise exception 'RM_MIN_REVIEW_IMMUTABLE' using errcode='42501';
end $guard$;
do $guard$ declare t text;begin
 foreach t in array array['rm_min_roots','rm_min_sources','rm_min_permits'] loop
  execute format('create trigger rm_min_review_guard before update or delete on ga_private.%I for each row execute function ga_private.rm_min_review_guard()',t);
  execute format('create trigger rm_min_review_truncate before truncate on ga_private.%I for each statement execute function ga_private.rm_min_review_guard()',t);
 end loop;
end $guard$;
-- A narrow non-exposed boolean predicate intentionally sees all exact IDs,
-- including links hidden by owner RLS. It cannot return application rows.
create function ga_private.rm_min_protected(p_id uuid) returns boolean
language sql stable security definer set search_path='' as $protected$
 select exists(select from ga_private.rm_min_roots where root_id=p_id)
 or exists(select from ga_private.rm_min_pairs where task_id=p_id)
 or exists(select from public.akatsuki_links l where
  (l.a_app='wf' and l.b_app='rm' and
   case when pg_input_is_valid(l.b_addr->>'id','uuid') then (l.b_addr->>'id')::uuid=p_id else false end)
  or (l.b_app='wf' and l.a_app='rm' and
   case when pg_input_is_valid(l.a_addr->>'id','uuid') then (l.a_addr->>'id')::uuid=p_id else false end))
$protected$;
revoke all on function ga_private.rm_min_protected(uuid) from public,anon,authenticated,service_role;
grant execute on function ga_private.rm_min_protected(uuid) to anon,authenticated,service_role,rm_min_writer;

-- SECURITY INVOKER is essential here: only the dedicated checked receiver
-- role can make the narrowly allowed mirror effects. No postgres exemption.
create function ga_private.rm_min_fence() returns trigger
language plpgsql security invoker set search_path='' as $fence$
declare blocked boolean:=false;
begin
 if tg_op='TRUNCATE' then raise exception 'RM_MIN_TRUNCATE_HELD' using errcode='42501';end if;
 if tg_relid='public.roadmap_tasks'::regclass then
  if tg_op<>'INSERT' then blocked:=coalesce(old.tags,'{}')&&array['wf','orphaned','wf-orphan'] or ga_private.rm_min_protected(old.id);end if;
  if tg_op<>'DELETE' then blocked:=blocked or coalesce(new.tags,'{}')&&array['wf','orphaned','wf-orphan'] or ga_private.rm_min_protected(new.id);end if;
  if blocked and current_user='rm_min_writer' and tg_op in ('INSERT','UPDATE') then
   if new.user_id=auth.uid() and new.kind='task' and coalesce(new.tags,'{}')@>array['wf']
    and exists(select from ga_private.rm_min_pairs p join ga_private.rm_min_sources s on s.id=p.source_id
     where p.owner_id=new.user_id and p.task_id=new.id and s.owner_id=p.owner_id and s.root_id=new.parent_id and s.enabled)
    and (tg_op='INSERT' or (new.id=old.id and new.user_id=old.user_id and new.parent_id=old.parent_id))
   then return new;end if;
  end if;
 elsif tg_relid='public.akatsuki_links'::regclass then
  if tg_op<>'INSERT' then blocked:=(old.a_app='wf' and old.b_app='rm') or (old.a_app='rm' and old.b_app='wf');end if;
  if tg_op<>'DELETE' then blocked:=blocked or (new.a_app='wf' and new.b_app='rm') or (new.a_app='rm' and new.b_app='wf');end if;
  if blocked and current_user='rm_min_writer' and tg_op in ('INSERT','UPDATE') then
   if new.user_id=auth.uid() and new.a_app='wf' and new.b_app='rm' and new.kind='task.upsert'
   and exists(select from ga_private.rm_min_pairs p join ga_private.rm_min_sources s on s.id=p.source_id
    where p.owner_id=new.user_id and s.owner_id=p.owner_id and s.address=new.a_addr and s.enabled
     and new.b_addr=jsonb_build_object('id',p.task_id) and new.seq=p.last_seq)
   and (tg_op='INSERT' or (new.id=old.id and new.a_addr=old.a_addr and new.b_addr=old.b_addr and new.user_id=old.user_id))
   then return new;end if;
  end if;
 elsif tg_relid='public.akatsuki_requests'::regclass then
  if tg_op<>'INSERT' then blocked:=(old.from_app='wf' and old.to_app='rm' and old.kind='task.upsert')
    or (old.from_app='rm' and old.to_app='wf' and old.kind in ('task.done','task.skipped'));end if;
  if tg_op<>'DELETE' then
   if new.from_app='wf' and new.to_app='rm' and new.kind='task.upsert' then
    if tg_op='INSERT' then
     -- Serialize new pending events with the same owner lock as the receiver.
     perform pg_advisory_xact_lock(hashtextextended(new.user_id::text,15015));
     blocked:=new.status is distinct from 'pending' or new.reply is not null or new.reply_seq is not null
      or new.delivered_at is not null or new.error is not null or new.attempts is distinct from 0 or new.next_try_at is not null;
    else blocked:=true;end if;
   end if;
   blocked:=blocked or (new.from_app='rm' and new.to_app='wf' and new.kind in ('task.done','task.skipped'));
  end if;
  if blocked and current_user='rm_min_writer' and tg_op='UPDATE' then
   if old.from_app='wf' and old.to_app='rm' and old.kind='task.upsert' and old.user_id=auth.uid()
   and old.status='pending' and new.status='delivered' and new.delivered_at is not null
   and (to_jsonb(old)-array['status','delivered_at'])=(to_jsonb(new)-array['status','delivered_at'])
   and exists(select from ga_private.rm_min_receipts r where r.owner_id=old.user_id and r.seq=old.seq and r.ack_result is null)
   then return new;end if;
  end if;
 else raise exception 'RM_MIN_UNEXPECTED_RELATION' using errcode='42501';end if;
 if blocked then raise exception 'RM_MIN_CHECKED_WRITER_REQUIRED' using errcode='42501';end if;
 if tg_op='DELETE' then return old;else return new;end if;
end $fence$;
revoke all on function ga_private.rm_min_fence() from public,anon,authenticated,service_role;
do $fence$ declare t text;begin
 foreach t in array array['roadmap_tasks','akatsuki_links','akatsuki_requests'] loop
  execute format('create trigger rm_min_fence before insert or update or delete on public.%I for each row execute function ga_private.rm_min_fence()',t);
  execute format('alter table public.%I enable always trigger rm_min_fence',t);
 end loop;
 foreach t in array array['roadmap_tasks','akatsuki_links','akatsuki_requests','akatsuki_cursors'] loop
  execute format('create trigger rm_min_truncate before truncate on public.%I for each statement execute function ga_private.rm_min_fence()',t);
  execute format('alter table public.%I enable always trigger rm_min_truncate',t);
 end loop;
end $fence$;

create function ga_private.rm_min_actor() returns uuid
language plpgsql set search_path='' as $actor$
declare actor uuid:=auth.uid();
begin
 if actor is null or coalesce((current_setting('request.jwt.claims',true)::jsonb)->>'is_anonymous','false')<>'false'
 then raise exception 'RM_MIN_ACTOR_DENIED' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text,15015));
 if not exists(select from auth.users where id=actor and email_confirmed_at is not null and is_anonymous=false)
 then raise exception 'RM_MIN_ACTOR_DENIED' using errcode='42501';end if;
 return actor;
end $actor$;

-- Deterministic application conflicts use PT409 (HTTP 409). SQLSTATE 40001
-- means a transient serialization failure and PostgREST 12 retries it, so it
-- must not represent a persistent missing receipt, changed event or bad order.
-- Common validation before either RPC. The exact reviewed event is required,
-- even for an already paired source. No trusted-source inference from header,
-- title, missing link, or mere possession of a signed owner JWT.
create function ga_private.rm_min_validate(p_actor uuid,p_seq bigint) returns ga_private.rm_min_sources
language plpgsql set search_path='' as $validate$
declare v ga_private.rm_min_permits;s ga_private.rm_min_sources;e public.akatsuki_requests;
 r ga_private.rm_min_receipts;root public.roadmap_tasks;project text;
begin
 if p_actor is distinct from auth.uid() or p_seq is null or p_seq not between 1 and 9007199254740991
 then raise exception 'RM_MIN_ACTOR_DENIED' using errcode='42501';end if;
 select * into v from ga_private.rm_min_permits where owner_id=p_actor and seq=p_seq;
 if not found then raise exception 'RM_MIN_EXACT_REVIEW_REQUIRED' using errcode='42501';end if;
 select * into s from ga_private.rm_min_sources where id=v.source_id and owner_id=p_actor;
 if not found or not s.enabled then raise exception 'RM_MIN_SOURCE_HELD' using errcode='42501';end if;
 select * into e from public.akatsuki_requests where user_id=p_actor and seq=p_seq for update;
 if not found or e.src_addr is distinct from s.address or e.from_app<>'wf' or e.to_app<>'rm' or e.kind<>'task.upsert'
 or jsonb_typeof(e.payload) is distinct from 'object' or octet_length(e.payload::text)>16384 or e.payload?'deleted'
 or exists(select from jsonb_each(e.payload) x where x.key in ('done','del','lat') and jsonb_typeof(x.value)<>'boolean')
 or exists(select from jsonb_each(e.payload) x where x.key in ('title','t') and (jsonb_typeof(x.value)<>'string' or octet_length(x.value#>>'{}')>4096))
 or (coalesce(e.payload->'del','false'::jsonb)='false'::jsonb and coalesce(e.payload->>'title',e.payload->>'t','')!~'[^[:space:]]')
 or v.before_image->>'status' is distinct from 'pending' or v.before_image->'delivered_at' is distinct from 'null'::jsonb
 then raise exception 'RM_MIN_EVENT_CHANGED' using errcode='PT409';end if;
 select * into r from ga_private.rm_min_receipts where owner_id=p_actor and seq=p_seq;
 if r.seq is not null and r.source_id is distinct from s.id then raise exception 'RM_MIN_RECEIPT_CHANGED' using errcode='PT409';end if;
 if r.ack_result is null then
  if to_jsonb(e) is distinct from v.before_image or e.status<>'pending' or e.delivered_at is not null
  then raise exception 'RM_MIN_EVENT_CHANGED' using errcode='PT409';end if;
 elsif e.status<>'delivered' or e.delivered_at is distinct from r.delivered_at
 or (to_jsonb(e)-array['status','delivered_at']) is distinct from (v.before_image-array['status','delivered_at'])
 then raise exception 'RM_MIN_ACK_CHANGED' using errcode='PT409';end if;
 project:=case when split_part(s.address->>'item_key',':',1)='study' then 'lang' else 'dx' end;
 select * into root from public.roadmap_tasks where id=s.root_id and user_id=p_actor;
 if not found or root.parent_id is not null or root.kind<>'group' or not coalesce(root.tags,'{}')@>array[project]
 or not exists(select from ga_private.rm_min_roots k where k.root_id=root.id and k.owner_id=p_actor and k.before_image=to_jsonb(root))
 then raise exception 'RM_MIN_ROOT_CHANGED' using errcode='PT409';end if;
 -- Exact tuple alias or historical/completion evidence is never treated as a new source.
 if exists(select from public.akatsuki_links q where q.user_id=p_actor and q.a_app='wf' and q.b_app='rm'
  and jsonb_build_array(q.a_addr->'board_id',q.a_addr->'item_key',q.a_addr->'sub_id')=jsonb_build_array(s.address->'board_id',s.address->'item_key',s.address->'sub_id') and q.a_addr<>s.address)
 or exists(select from public.akatsuki_requests q where q.user_id=p_actor
  and ((q.from_app='wf' and q.to_app='rm') or (q.from_app='rm' and q.to_app='wf'))
  and jsonb_build_array(q.src_addr->'board_id',q.src_addr->'item_key',q.src_addr->'sub_id')=jsonb_build_array(s.address->'board_id',s.address->'item_key',s.address->'sub_id')
  and (q.src_addr<>s.address or q.seq<s.first_seq or q.from_app<>'wf' or q.to_app<>'rm' or q.kind<>'task.upsert'))
 then raise exception 'RM_MIN_HISTORY_HELD' using errcode='PT409';end if;
 return s;
end $validate$;

create function public.ga_roadmap_receive_task_event(p_seq bigint) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $receive$
declare actor uuid:=ga_private.rm_min_actor();s ga_private.rm_min_sources;p ga_private.rm_min_pairs;
 e public.akatsuki_requests;r ga_private.rm_min_receipts;t public.roadmap_tasks;
 project text;title_value text;deleted boolean;replay boolean;next_seq bigint;rows jsonb;
begin
 s:=ga_private.rm_min_validate(actor,p_seq);
 select * into e from public.akatsuki_requests where user_id=actor and seq=p_seq;
 select * into p from ga_private.rm_min_pairs where source_id=s.id and owner_id=actor for update;
 select * into r from ga_private.rm_min_receipts where owner_id=actor and seq=p_seq;
 replay:=r.seq is not null;
 if p.task_id is null and replay then raise exception 'RM_MIN_PAIR_REQUIRED' using errcode='PT409';end if;
 if p.task_id is not null then
  select * into t from public.roadmap_tasks where id=p.task_id and user_id=actor;
  if not found or t.parent_id is distinct from s.root_id or t.kind<>'task' or not coalesce(t.tags,'{}')@>array['wf']
  or (coalesce(t.tags,'{}')@>array['orphaned']) is distinct from p.source_deleted
  then raise exception 'RM_MIN_TARGET_CHANGED' using errcode='PT409';end if;
  if p.ack_seq is not null and not exists(select from public.akatsuki_links l where l.user_id=actor and l.a_app='wf' and l.b_app='rm'
   and l.a_addr=s.address and l.b_addr=jsonb_build_object('id',p.task_id) and l.kind='task.upsert' and l.seq=p.ack_seq)
  then raise exception 'RM_MIN_LINK_CHANGED' using errcode='PT409';end if;
 end if;
 if not replay then
  if p.task_id is not null and p.ack_seq is distinct from p.last_seq
  then raise exception 'RM_MIN_PREVIOUS_ACK_REQUIRED' using errcode='PT409';end if;
  select min(q.seq) into next_seq from public.akatsuki_requests q where q.user_id=actor and q.from_app='wf'
   and q.to_app='rm' and q.kind='task.upsert' and q.src_addr=s.address and q.status='pending';
  if next_seq is distinct from p_seq or (p.task_id is not null and p_seq<=p.last_seq)
  then raise exception 'RM_MIN_EVENT_ORDER' using errcode='PT409';end if;
  project:=case when split_part(s.address->>'item_key',':',1)='study' then 'lang' else 'dx' end;
  title_value:=btrim(coalesce(e.payload->>'title',e.payload->>'t',''));
  deleted:=coalesce(e.payload->'del','false'::jsonb)='true'::jsonb;
  if p.task_id is null then
   if p_seq<>s.first_seq or deleted or exists(select from public.akatsuki_links l where l.user_id=actor and l.a_app='wf' and l.b_app='rm' and l.a_addr=s.address)
   then raise exception 'RM_MIN_FRESH_SOURCE_REQUIRED' using errcode='PT409';end if;
   insert into ga_private.rm_min_pairs(owner_id,source_id,task_id,last_seq,source_deleted)
    values(actor,s.id,gen_random_uuid(),p_seq,false) returning * into p;
   insert into public.roadmap_tasks(id,user_id,parent_id,title,kind,position,done,tags)
    values(p.task_id,actor,s.root_id,title_value,'task',
     (select coalesce(max(position),-1)+1 from public.roadmap_tasks where user_id=actor and parent_id=s.root_id),
     coalesce((e.payload->>'done')::boolean,false),array['wf',project]||case when coalesce(e.payload->'lat','false'::jsonb)='true'::jsonb then array['parked'] else '{}'::text[] end);
   if not found then raise exception 'RM_MIN_TARGET_NOT_SAVED' using errcode='PT409';end if;
  else
   update ga_private.rm_min_pairs set last_seq=p_seq,source_deleted=deleted where source_id=s.id returning * into p;
   update public.roadmap_tasks set title=case when deleted then t.title else title_value end,
    done=case when deleted or not(e.payload?'done') then t.done else (e.payload->>'done')::boolean end,
    tags=array['wf',project]||array(select tag from unnest(coalesce(t.tags,'{}')) tag where tag not in ('wf','dx','lang','orphaned','wf-orphan','parked'))
     ||case when deleted then array['orphaned'] else '{}'::text[] end
     ||case when coalesce(e.payload->'lat','false'::jsonb)='true'::jsonb then array['parked'] else '{}'::text[] end
    where id=p.task_id and user_id=actor;
   if not found then raise exception 'RM_MIN_TARGET_NOT_SAVED' using errcode='PT409';end if;
  end if;
  insert into ga_private.rm_min_receipts(owner_id,seq,source_id) values(actor,p_seq,s.id);
  if not found then raise exception 'RM_MIN_RECEIPT_NOT_SAVED' using errcode='PT409';end if;
 end if;
 select jsonb_agg(to_jsonb(q)-'user_id' order by q.id) into rows from public.roadmap_tasks q where q.user_id=actor and q.id in (p.task_id,s.root_id);
 if jsonb_array_length(rows) is distinct from 2 then raise exception 'RM_MIN_READBACK_REQUIRED' using errcode='PT409';end if;
 return jsonb_build_object('seq',p_seq,'address',s.address,'payload',e.payload,'from_app','wf','to_app','rm','kind','task.upsert',
 'last_seq',p.last_seq,'replayed',replay,'task_id',p.task_id,'source_deleted',p.source_deleted,'suppressed',false,'tasks',rows);
end $receive$;

create function public.ga_roadmap_ack_task_event(p_seq bigint) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $ack$
declare actor uuid:=ga_private.rm_min_actor();s ga_private.rm_min_sources;p ga_private.rm_min_pairs;
 e public.akatsuki_requests;r ga_private.rm_min_receipts;l public.akatsuki_links;
 result jsonb;stamp timestamptz:=now();target jsonb;
begin
 s:=ga_private.rm_min_validate(actor,p_seq);
 select * into e from public.akatsuki_requests where user_id=actor and seq=p_seq;
 select * into p from ga_private.rm_min_pairs where source_id=s.id and owner_id=actor for update;
 select * into r from ga_private.rm_min_receipts where owner_id=actor and seq=p_seq for update;
 if p.task_id is null or r.seq is null or p.last_seq<p_seq
 or not exists(select from public.roadmap_tasks t where t.id=p.task_id and t.user_id=actor and t.parent_id=s.root_id and t.kind='task' and coalesce(t.tags,'{}')@>array['wf'])
 then raise exception 'RM_MIN_RECEIVE_REQUIRED' using errcode='PT409';end if;
 if r.ack_result is not null then return r.ack_result||jsonb_build_object('replayed',true);end if;
 if p.last_seq<>p_seq or p.ack_seq=p_seq then raise exception 'RM_MIN_ACK_ORDER' using errcode='PT409';end if;
 target:=jsonb_build_object('id',p.task_id);
 select * into l from public.akatsuki_links where user_id=actor and a_app='wf' and b_app='rm' and a_addr=s.address for update;
 if p.ack_seq is null then
  if l.id is not null then raise exception 'RM_MIN_EXISTING_LINK_HELD' using errcode='PT409';end if;
  insert into public.akatsuki_links(user_id,a_app,a_addr,a_clock,b_app,b_addr,kind,seq,source,orphaned_at)
   values(actor,'wf',s.address,e.src_clock,'rm',target,'task.upsert',p_seq,'wf',case when p.source_deleted then stamp else null end);
 else
  if l.id is null or l.seq is distinct from p.ack_seq or l.b_addr is distinct from target or l.kind<>'task.upsert'
  then raise exception 'RM_MIN_LINK_CHANGED' using errcode='PT409';end if;
  update public.akatsuki_links set a_clock=e.src_clock,seq=p_seq,source='wf',last_synced_at=stamp,
   orphaned_at=case when p.source_deleted then coalesce(l.orphaned_at,stamp) else null end where id=l.id and user_id=actor;
 end if;
 if not found then raise exception 'RM_MIN_LINK_NOT_SAVED' using errcode='PT409';end if;
 update public.akatsuki_requests set status='delivered',delivered_at=stamp where user_id=actor and seq=p_seq and status='pending';
 if not found then raise exception 'RM_MIN_ACK_NOT_SAVED' using errcode='PT409';end if;
 insert into public.akatsuki_cursors(user_id,app,last_seq) values(actor,'rm',p_seq)
 on conflict(user_id,app) do update set last_seq=greatest(public.akatsuki_cursors.last_seq,excluded.last_seq),updated_at=stamp;
 if not found then raise exception 'RM_MIN_CURSOR_NOT_SAVED' using errcode='PT409';end if;
 update ga_private.rm_min_pairs set ack_seq=p_seq where source_id=s.id;
 result:=jsonb_build_object('seq',p_seq,'address',s.address,'status','delivered','outcome',case when p.source_deleted then 'orphaned' else 'paired' end,'replayed',false);
 update ga_private.rm_min_receipts set ack_result=result,delivered_at=stamp where owner_id=actor and seq=p_seq and ack_result is null;
 if not found then raise exception 'RM_MIN_ACK_RECEIPT_NOT_SAVED' using errcode='PT409';end if;
 return result;
end $ack$;

-- The existing queue envelope is retained; this is not automatic delivery.
create function public.ga_roadmap_stream_next() returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $queue$
declare actor uuid:=ga_private.rm_min_actor();s ga_private.rm_min_sources;e public.akatsuki_requests;p ga_private.rm_min_pairs;
 n bigint;
begin
 select min(q.seq) into n from public.akatsuki_requests q join ga_private.rm_min_permits v on v.owner_id=q.user_id and v.seq=q.seq
 join ga_private.rm_min_sources s0 on s0.id=v.source_id and s0.owner_id=q.user_id and s0.enabled
 where q.user_id=actor and q.status='pending' and q.src_addr=s0.address;
 if n is null then
  if not exists(select from ga_private.rm_min_sources where owner_id=actor and enabled) then raise exception 'RM_MIN_SOURCE_HELD' using errcode='42501';end if;
  return jsonb_build_object('protocol','rm-a5b-stream-v1','owner_id',actor,'scope','prospective-event','task_id',null,'event_text',null,'productionQualified',false);
 end if;
 s:=ga_private.rm_min_validate(actor,n);
 select * into e from public.akatsuki_requests where user_id=actor and seq=n;
 select * into p from ga_private.rm_min_pairs where source_id=s.id and owner_id=actor;
 return jsonb_build_object('protocol','rm-a5b-stream-v1','owner_id',actor,
  'scope',case when p.task_id is null then 'prospective-event' else 'established-source' end,'task_id',p.task_id,
  'event_text',jsonb_build_object('seq',n,'address',e.src_addr,'payload',e.payload)::text,'productionQualified',false);
end $queue$;
-- The dedicated role owns only these reviewed functions, never tables/schema.
-- Temporary CREATE is needed for ALTER OWNER, then removed.
grant create on schema public,ga_private to rm_min_writer;
alter function ga_private.rm_min_actor() owner to rm_min_writer;
alter function ga_private.rm_min_validate(uuid,bigint) owner to rm_min_writer;
alter function public.ga_roadmap_receive_task_event(bigint) owner to rm_min_writer;
alter function public.ga_roadmap_ack_task_event(bigint) owner to rm_min_writer;
alter function public.ga_roadmap_stream_next() owner to rm_min_writer;
revoke create on schema public,ga_private from rm_min_writer;
revoke all on function ga_private.rm_min_actor(),ga_private.rm_min_validate(uuid,bigint),
 ga_private.rm_min_review_guard(),public.ga_roadmap_receive_task_event(bigint),
 public.ga_roadmap_ack_task_event(bigint),public.ga_roadmap_stream_next() from public,anon,authenticated,service_role;
grant execute on function public.ga_roadmap_receive_task_event(bigint),public.ga_roadmap_ack_task_event(bigint),public.ga_roadmap_stream_next() to authenticated;
commit;
