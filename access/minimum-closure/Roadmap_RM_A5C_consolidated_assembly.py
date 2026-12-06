#!/usr/bin/env python3
"""RM-A5C private offline writer-closure / installation assembly review.
No database client, network, archive decode, repository mutation or SQL execution.
All outputs are PRIVATE; the printed summary contains only counts and digests.
The SQL review text is intentionally non-executable. Never remove comment guards
or substitute a fixture grantor without independent hosted approval.
"""
import argparse
import hashlib
import html
import json
import os
from pathlib import Path
import re
import sys
import tempfile
from collections import Counter, defaultdict, deque

REV = "b9fda83088ee036d124b9048f3290fc5b1012bf0"
PINS = {
    "catalog": "0c4b7997674b47b31870ece0f3e22c290b9d616f9efd73a687d6f225bc15c7bc",
    "worksheet": "1a57723f1c1f403fb4e64738924d059c2e4fe2a7cb143f86ee2f4b156175372a",
    "draft": "31f9b4d25b0c2701893120791261eb712f8a8c640eb48b26c0c825b126f5409a",
    "compatibility": "ed54aff57cf23d43990e641b6bce0d4d588e1d7c32beec652ef7e6d29d805cc3",
    "actual_rehearsal": "bfa44a7b7399f211572d86650d7423346e271589002364e49eb6d726085a5478",
}
CORE = {"roadmap_tasks","roadmap_study_sessions","akatsuki_links","akatsuki_requests","akatsuki_cursors","weekly_focus_entries","akatsuki_seq"}
REPLACEMENTS = {
    ("public","roadmap_start_session","uuid, text, text"),
    ("public","roadmap_complete_session","uuid, text, text, integer, jsonb, text"),
    ("public","akatsuki_consume","text, integer"),
    ("public","akatsuki_replies","text, text, bigint, integer"),
}
RECEIVER = "-- Disposable fresh-only minimum enabled path, NOT an installation artifact.\n-- Requires the separately generated synthetic legacy catalog and fixture marker.\nbegin;\nset local search_path='';\nset local timezone='UTC';\ndo $fixture$ begin\n if current_user<>'postgres' or session_user<>'postgres'\n or current_setting('server_version_num')::int/10000<>17\n or current_setting('rm_min.fixture',true) is distinct from 'synthetic-only'\n or current_database()<>'rm_min_fixture'\n or to_regnamespace('ga_private') is not null\n or exists(select from pg_roles where rolname='rm_min_writer')\n then raise exception 'RM_MIN_DISPOSABLE_ONLY';end if;\nend $fixture$;\ncreate role rm_min_writer nologin noinherit nosuperuser nobypassrls nocreatedb nocreaterole noreplication;\ncreate schema ga_private;\nrevoke all on schema ga_private from public;\ngrant usage on schema ga_private to rm_min_writer,anon,authenticated,service_role;\ngrant usage on schema public to rm_min_writer;\ncreate function ga_private.rm_min_request_actor() returns uuid\nlanguage plpgsql security definer set search_path='' as $actor$\ndeclare actor uuid:=auth.uid();\nbegin\n if actor is null or coalesce((current_setting('request.jwt.claims',true)::jsonb)->>'is_anonymous','false')<>'false'\n then raise exception 'RM_MIN_ACTOR_DENIED' using errcode='42501';end if;\n perform pg_advisory_xact_lock(hashtextextended(actor::text,15015));\n if not exists(select from auth.users where id=actor and email_confirmed_at is not null and is_anonymous=false)\n then raise exception 'RM_MIN_ACTOR_DENIED' using errcode='42501';end if;\n return actor;\nend $actor$;\nrevoke all on function ga_private.rm_min_request_actor() from public,anon,authenticated,service_role;\ngrant execute on function ga_private.rm_min_request_actor() to rm_min_writer;\ncreate function ga_private.rm_min_actor() returns uuid\nlanguage plpgsql security invoker set search_path='' as $actor$\nbegin return ga_private.rm_min_request_actor();end $actor$;\nrevoke all on function ga_private.rm_min_actor() from public,anon,authenticated,service_role;\n\ncreate table ga_private.rm_min_roots(\n owner_id uuid not null,root_id uuid primary key,before_image jsonb not null\n);\ncreate table ga_private.rm_min_sources(\n id uuid primary key,owner_id uuid not null,address jsonb not null,\n root_id uuid not null references ga_private.rm_min_roots(root_id),\n first_seq bigint not null check(first_seq between 1 and 9007199254740991),\n creation_review text not null check(length(btrim(creation_review)) between 1 and 512),\n enabled boolean not null default false,\n unique(owner_id,first_seq),\n check(jsonb_typeof(address)='object' and octet_length(address::text)<=4096\n  and coalesce(jsonb_typeof(address->'board_id')='string' and btrim(address->>'board_id')<>'' and address->>'board_id'<>'rm',false)\n  and coalesce(jsonb_typeof(address->'item_key')='string' and btrim(address->>'item_key')<>'',false)\n  and coalesce(jsonb_typeof(address->'sub_id')='string' and btrim(address->>'sub_id')<>'',false))\n);\ncreate unique index rm_min_source_tuple on ga_private.rm_min_sources(owner_id,(address->>'board_id'),(address->>'item_key'),(address->>'sub_id'));\ncreate table ga_private.rm_min_permits(\n owner_id uuid not null,seq bigint not null check(seq between 1 and 9007199254740991),\n source_id uuid not null references ga_private.rm_min_sources(id),before_image jsonb not null,\n review_ref text not null check(length(btrim(review_ref)) between 1 and 512),primary key(owner_id,seq)\n);\ncreate table ga_private.rm_min_pairs(\n owner_id uuid not null,source_id uuid primary key references ga_private.rm_min_sources(id),\n task_id uuid not null unique,last_seq bigint not null,ack_seq bigint,source_deleted boolean not null,\n check(ack_seq is null or ack_seq<=last_seq)\n);\ncreate table ga_private.rm_min_receipts(\n owner_id uuid not null,seq bigint not null,source_id uuid not null references ga_private.rm_min_sources(id),\n ack_result jsonb,delivered_at timestamptz,primary key(owner_id,seq),\n foreign key(owner_id,seq) references ga_private.rm_min_permits(owner_id,seq),\n check((ack_result is null)=(delivered_at is null))\n);\ndo $acl$ declare t text;begin\n foreach t in array array['rm_min_roots','rm_min_sources','rm_min_permits','rm_min_pairs','rm_min_receipts'] loop\n  execute format('alter table ga_private.%I enable row level security',t);\n  execute format('revoke all on ga_private.%I from public,anon,authenticated,service_role',t);\n  execute format('grant select on ga_private.%I to rm_min_writer',t);\n  execute format('create policy rm_min_owner on ga_private.%I for all to rm_min_writer using(owner_id=ga_private.rm_min_actor()) with check(owner_id=ga_private.rm_min_actor())',t);\n end loop;\nend $acl$;\ngrant insert,update on ga_private.rm_min_pairs,ga_private.rm_min_receipts to rm_min_writer;\ngrant select,insert,update on public.roadmap_tasks,public.akatsuki_links,public.akatsuki_requests,public.akatsuki_cursors to rm_min_writer;\ndo $acl$ declare t text;begin\n foreach t in array array['roadmap_tasks','akatsuki_links','akatsuki_requests','akatsuki_cursors'] loop\n  execute format('create policy rm_min_owner on public.%I for all to rm_min_writer using(user_id=ga_private.rm_min_actor()) with check(user_id=ga_private.rm_min_actor())',t);\n end loop;\nend $acl$;\n\n-- Private operator evidence is immutable except one-way source revocation.\ncreate function ga_private.rm_min_review_guard() returns trigger\nlanguage plpgsql set search_path='' as $guard$\nbegin\n if tg_op='UPDATE' and tg_table_name='rm_min_sources' and current_user='postgres' and session_user='postgres'\n then\n  if old.enabled and not new.enabled and (to_jsonb(old)-'enabled')=(to_jsonb(new)-'enabled') then\n   perform pg_advisory_xact_lock(hashtextextended(old.owner_id::text,15015));return new;\n  end if;\n end if;\n raise exception 'RM_MIN_REVIEW_IMMUTABLE' using errcode='42501';\nend $guard$;\ndo $guard$ declare t text;begin\n foreach t in array array['rm_min_roots','rm_min_sources','rm_min_permits'] loop\n  execute format('create trigger rm_min_review_guard before update or delete on ga_private.%I for each row execute function ga_private.rm_min_review_guard()',t);\n  execute format('create trigger rm_min_review_truncate before truncate on ga_private.%I for each statement execute function ga_private.rm_min_review_guard()',t);\n end loop;\nend $guard$;\n-- A narrow non-exposed boolean predicate intentionally sees all exact IDs,\n-- including links hidden by owner RLS. It cannot return application rows.\ncreate function ga_private.rm_min_protected(p_id uuid) returns boolean\nlanguage sql stable security definer set search_path='' as $protected$\n select exists(select from ga_private.rm_min_roots where root_id=p_id)\n or exists(select from ga_private.rm_min_pairs where task_id=p_id)\n or exists(select from public.akatsuki_links l where\n  (l.a_app='wf' and l.b_app='rm' and\n   case when pg_input_is_valid(l.b_addr->>'id','uuid') then (l.b_addr->>'id')::uuid=p_id else false end)\n  or (l.b_app='wf' and l.a_app='rm' and\n   case when pg_input_is_valid(l.a_addr->>'id','uuid') then (l.a_addr->>'id')::uuid=p_id else false end))\n$protected$;\nrevoke all on function ga_private.rm_min_protected(uuid) from public,anon,authenticated,service_role;\ngrant execute on function ga_private.rm_min_protected(uuid) to anon,authenticated,service_role,rm_min_writer;\n\n-- SECURITY INVOKER is essential here: only the dedicated checked receiver\n-- role can make the narrowly allowed mirror effects. No postgres exemption.\ncreate function ga_private.rm_min_fence() returns trigger\nlanguage plpgsql security invoker set search_path='' as $fence$\ndeclare blocked boolean:=false;\nbegin\n if tg_op='TRUNCATE' then raise exception 'RM_MIN_TRUNCATE_HELD' using errcode='42501';end if;\n if tg_relid='public.roadmap_tasks'::regclass then\n  if tg_op<>'INSERT' then blocked:=coalesce(old.tags,'{}')&&array['wf','orphaned','wf-orphan'] or ga_private.rm_min_protected(old.id);end if;\n  if tg_op<>'DELETE' then blocked:=blocked or coalesce(new.tags,'{}')&&array['wf','orphaned','wf-orphan'] or ga_private.rm_min_protected(new.id);end if;\n  if blocked and current_user='rm_min_writer' and tg_op in ('INSERT','UPDATE') then\n   if new.user_id=ga_private.rm_min_actor() and new.kind='task' and coalesce(new.tags,'{}')@>array['wf']\n    and exists(select from ga_private.rm_min_pairs p join ga_private.rm_min_sources s on s.id=p.source_id\n     where p.owner_id=new.user_id and p.task_id=new.id and s.owner_id=p.owner_id and s.root_id=new.parent_id and s.enabled)\n    and (tg_op='INSERT' or (new.id=old.id and new.user_id=old.user_id and new.parent_id=old.parent_id))\n   then return new;end if;\n  end if;\n elsif tg_relid='public.akatsuki_links'::regclass then\n  if tg_op<>'INSERT' then blocked:=(old.a_app='wf' and old.b_app='rm') or (old.a_app='rm' and old.b_app='wf');end if;\n  if tg_op<>'DELETE' then blocked:=blocked or (new.a_app='wf' and new.b_app='rm') or (new.a_app='rm' and new.b_app='wf');end if;\n  if blocked and current_user='rm_min_writer' and tg_op in ('INSERT','UPDATE') then\n   if new.user_id=ga_private.rm_min_actor() and new.a_app='wf' and new.b_app='rm' and new.kind='task.upsert'\n   and exists(select from ga_private.rm_min_pairs p join ga_private.rm_min_sources s on s.id=p.source_id\n    where p.owner_id=new.user_id and s.owner_id=p.owner_id and s.address=new.a_addr and s.enabled\n     and new.b_addr=jsonb_build_object('id',p.task_id) and new.seq=p.last_seq)\n   and (tg_op='INSERT' or (new.id=old.id and new.a_addr=old.a_addr and new.b_addr=old.b_addr and new.user_id=old.user_id))\n   then return new;end if;\n  end if;\n elsif tg_relid='public.akatsuki_requests'::regclass then\n  if tg_op<>'INSERT' then blocked:=(old.from_app='wf' and old.to_app='rm' and old.kind='task.upsert')\n    or (old.from_app='rm' and old.to_app='wf' and old.kind in ('task.done','task.skipped'));end if;\n  if tg_op<>'DELETE' then\n   if new.from_app='wf' and new.to_app='rm' and new.kind='task.upsert' then\n    if tg_op='INSERT' then\n     -- Serialize new pending events with the same owner lock as the receiver.\n     perform pg_advisory_xact_lock(hashtextextended(new.user_id::text,15015));\n     blocked:=new.status is distinct from 'pending' or new.reply is not null or new.reply_seq is not null\n      or new.delivered_at is not null or new.error is not null or new.attempts is distinct from 0 or new.next_try_at is not null;\n    else blocked:=true;end if;\n   end if;\n   blocked:=blocked or (new.from_app='rm' and new.to_app='wf' and new.kind in ('task.done','task.skipped'));\n  end if;\n  if blocked and current_user='rm_min_writer' and tg_op='UPDATE' then\n   if old.from_app='wf' and old.to_app='rm' and old.kind='task.upsert' and old.user_id=ga_private.rm_min_actor()\n   and old.status='pending' and new.status='delivered' and new.delivered_at is not null\n   and (to_jsonb(old)-array['status','delivered_at'])=(to_jsonb(new)-array['status','delivered_at'])\n   and exists(select from ga_private.rm_min_receipts r where r.owner_id=old.user_id and r.seq=old.seq and r.ack_result is null)\n   then return new;end if;\n  end if;\n else raise exception 'RM_MIN_UNEXPECTED_RELATION' using errcode='42501';end if;\n if blocked then raise exception 'RM_MIN_CHECKED_WRITER_REQUIRED' using errcode='42501';end if;\n if tg_op='DELETE' then return old;else return new;end if;\nend $fence$;\nrevoke all on function ga_private.rm_min_fence() from public,anon,authenticated,service_role;\ndo $fence$ declare t text;begin\n foreach t in array array['roadmap_tasks','akatsuki_links','akatsuki_requests'] loop\n  execute format('create trigger rm_min_fence before insert or update or delete on public.%I for each row execute function ga_private.rm_min_fence()',t);\n  execute format('alter table public.%I enable always trigger rm_min_fence',t);\n end loop;\n foreach t in array array['roadmap_tasks','akatsuki_links','akatsuki_requests','akatsuki_cursors'] loop\n  execute format('create trigger rm_min_truncate before truncate on public.%I for each statement execute function ga_private.rm_min_fence()',t);\n  execute format('alter table public.%I enable always trigger rm_min_truncate',t);\n end loop;\nend $fence$;\n\n\n\n-- Deterministic application conflicts use PT409 (HTTP 409). SQLSTATE 40001\n-- means a transient serialization failure and PostgREST 12 retries it, so it\n-- must not represent a persistent missing receipt, changed event or bad order.\n-- Common validation before either RPC. The exact reviewed event is required,\n-- even for an already paired source. No trusted-source inference from header,\n-- title, missing link, or mere possession of a signed owner JWT.\ncreate function ga_private.rm_min_validate(p_actor uuid,p_seq bigint) returns ga_private.rm_min_sources\nlanguage plpgsql set search_path='' as $validate$\ndeclare v ga_private.rm_min_permits;s ga_private.rm_min_sources;e public.akatsuki_requests;\n r ga_private.rm_min_receipts;root public.roadmap_tasks;project text;\nbegin\n if p_actor is distinct from ga_private.rm_min_actor() or p_seq is null or p_seq not between 1 and 9007199254740991\n then raise exception 'RM_MIN_ACTOR_DENIED' using errcode='42501';end if;\n select * into v from ga_private.rm_min_permits where owner_id=p_actor and seq=p_seq;\n if not found then raise exception 'RM_MIN_EXACT_REVIEW_REQUIRED' using errcode='42501';end if;\n select * into s from ga_private.rm_min_sources where id=v.source_id and owner_id=p_actor;\n if not found or not s.enabled then raise exception 'RM_MIN_SOURCE_HELD' using errcode='42501';end if;\n select * into e from public.akatsuki_requests where user_id=p_actor and seq=p_seq for update;\n if not found or e.src_addr is distinct from s.address or e.from_app<>'wf' or e.to_app<>'rm' or e.kind<>'task.upsert'\n or jsonb_typeof(e.payload) is distinct from 'object' or octet_length(e.payload::text)>16384 or e.payload?'deleted'\n or exists(select from jsonb_each(e.payload) x where x.key in ('done','del','lat') and jsonb_typeof(x.value)<>'boolean')\n or exists(select from jsonb_each(e.payload) x where x.key in ('title','t') and (jsonb_typeof(x.value)<>'string' or octet_length(x.value#>>'{}')>4096))\n or (coalesce(e.payload->'del','false'::jsonb)='false'::jsonb and coalesce(e.payload->>'title',e.payload->>'t','')!~'[^[:space:]]')\n or v.before_image->>'status' is distinct from 'pending' or v.before_image->'delivered_at' is distinct from 'null'::jsonb\n then raise exception 'RM_MIN_EVENT_CHANGED' using errcode='PT409';end if;\n select * into r from ga_private.rm_min_receipts where owner_id=p_actor and seq=p_seq;\n if r.seq is not null and r.source_id is distinct from s.id then raise exception 'RM_MIN_RECEIPT_CHANGED' using errcode='PT409';end if;\n if r.ack_result is null then\n  if to_jsonb(e) is distinct from v.before_image or e.status<>'pending' or e.delivered_at is not null\n  then raise exception 'RM_MIN_EVENT_CHANGED' using errcode='PT409';end if;\n elsif e.status<>'delivered' or e.delivered_at is distinct from r.delivered_at\n or (to_jsonb(e)-array['status','delivered_at']) is distinct from (v.before_image-array['status','delivered_at'])\n then raise exception 'RM_MIN_ACK_CHANGED' using errcode='PT409';end if;\n project:=case when split_part(s.address->>'item_key',':',1)='study' then 'lang' else 'dx' end;\n select * into root from public.roadmap_tasks where id=s.root_id and user_id=p_actor;\n if not found or root.parent_id is not null or root.kind<>'group' or not coalesce(root.tags,'{}')@>array[project]\n or not exists(select from ga_private.rm_min_roots k where k.root_id=root.id and k.owner_id=p_actor and k.before_image=to_jsonb(root))\n then raise exception 'RM_MIN_ROOT_CHANGED' using errcode='PT409';end if;\n -- Exact tuple alias or historical/completion evidence is never treated as a new source.\n if exists(select from public.akatsuki_links q where q.user_id=p_actor and q.a_app='wf' and q.b_app='rm'\n  and jsonb_build_array(q.a_addr->'board_id',q.a_addr->'item_key',q.a_addr->'sub_id')=jsonb_build_array(s.address->'board_id',s.address->'item_key',s.address->'sub_id') and q.a_addr<>s.address)\n or exists(select from public.akatsuki_requests q where q.user_id=p_actor\n  and ((q.from_app='wf' and q.to_app='rm') or (q.from_app='rm' and q.to_app='wf'))\n  and jsonb_build_array(q.src_addr->'board_id',q.src_addr->'item_key',q.src_addr->'sub_id')=jsonb_build_array(s.address->'board_id',s.address->'item_key',s.address->'sub_id')\n  and (q.src_addr<>s.address or q.seq<s.first_seq or q.from_app<>'wf' or q.to_app<>'rm' or q.kind<>'task.upsert'))\n then raise exception 'RM_MIN_HISTORY_HELD' using errcode='PT409';end if;\n return s;\nend $validate$;\n\ncreate function public.ga_roadmap_receive_task_event(p_seq bigint) returns jsonb\nlanguage plpgsql security definer set search_path='' set timezone='UTC' as $receive$\ndeclare actor uuid:=ga_private.rm_min_actor();s ga_private.rm_min_sources;p ga_private.rm_min_pairs;\n e public.akatsuki_requests;r ga_private.rm_min_receipts;t public.roadmap_tasks;\n project text;title_value text;deleted boolean;replay boolean;next_seq bigint;rows jsonb;\nbegin\n s:=ga_private.rm_min_validate(actor,p_seq);\n select * into e from public.akatsuki_requests where user_id=actor and seq=p_seq;\n select * into p from ga_private.rm_min_pairs where source_id=s.id and owner_id=actor for update;\n select * into r from ga_private.rm_min_receipts where owner_id=actor and seq=p_seq;\n replay:=r.seq is not null;\n if p.task_id is null and replay then raise exception 'RM_MIN_PAIR_REQUIRED' using errcode='PT409';end if;\n if p.task_id is not null then\n  select * into t from public.roadmap_tasks where id=p.task_id and user_id=actor;\n  if not found or t.parent_id is distinct from s.root_id or t.kind<>'task' or not coalesce(t.tags,'{}')@>array['wf']\n  or (coalesce(t.tags,'{}')@>array['orphaned']) is distinct from p.source_deleted\n  then raise exception 'RM_MIN_TARGET_CHANGED' using errcode='PT409';end if;\n  if p.ack_seq is not null and not exists(select from public.akatsuki_links l where l.user_id=actor and l.a_app='wf' and l.b_app='rm'\n   and l.a_addr=s.address and l.b_addr=jsonb_build_object('id',p.task_id) and l.kind='task.upsert' and l.seq=p.ack_seq)\n  then raise exception 'RM_MIN_LINK_CHANGED' using errcode='PT409';end if;\n end if;\n if not replay then\n  if p.task_id is not null and p.ack_seq is distinct from p.last_seq\n  then raise exception 'RM_MIN_PREVIOUS_ACK_REQUIRED' using errcode='PT409';end if;\n  select min(q.seq) into next_seq from public.akatsuki_requests q where q.user_id=actor and q.from_app='wf'\n   and q.to_app='rm' and q.kind='task.upsert' and q.src_addr=s.address and q.status='pending';\n  if next_seq is distinct from p_seq or (p.task_id is not null and p_seq<=p.last_seq)\n  then raise exception 'RM_MIN_EVENT_ORDER' using errcode='PT409';end if;\n  project:=case when split_part(s.address->>'item_key',':',1)='study' then 'lang' else 'dx' end;\n  title_value:=btrim(coalesce(e.payload->>'title',e.payload->>'t',''));\n  deleted:=coalesce(e.payload->'del','false'::jsonb)='true'::jsonb;\n  if p.task_id is null then\n   if p_seq<>s.first_seq or deleted or exists(select from public.akatsuki_links l where l.user_id=actor and l.a_app='wf' and l.b_app='rm' and l.a_addr=s.address)\n   then raise exception 'RM_MIN_FRESH_SOURCE_REQUIRED' using errcode='PT409';end if;\n   insert into ga_private.rm_min_pairs(owner_id,source_id,task_id,last_seq,source_deleted)\n    values(actor,s.id,gen_random_uuid(),p_seq,false) returning * into p;\n   insert into public.roadmap_tasks(id,user_id,parent_id,title,kind,position,done,tags)\n    values(p.task_id,actor,s.root_id,title_value,'task',\n     (select coalesce(max(position),-1)+1 from public.roadmap_tasks where user_id=actor and parent_id=s.root_id),\n     coalesce((e.payload->>'done')::boolean,false),array['wf',project]||case when coalesce(e.payload->'lat','false'::jsonb)='true'::jsonb then array['parked'] else '{}'::text[] end);\n   if not found then raise exception 'RM_MIN_TARGET_NOT_SAVED' using errcode='PT409';end if;\n  else\n   update ga_private.rm_min_pairs set last_seq=p_seq,source_deleted=deleted where source_id=s.id returning * into p;\n   update public.roadmap_tasks set title=case when deleted then t.title else title_value end,\n    done=case when deleted or not(e.payload?'done') then t.done else (e.payload->>'done')::boolean end,\n    tags=array['wf',project]||array(select tag from unnest(coalesce(t.tags,'{}')) tag where tag not in ('wf','dx','lang','orphaned','wf-orphan','parked'))\n     ||case when deleted then array['orphaned'] else '{}'::text[] end\n     ||case when coalesce(e.payload->'lat','false'::jsonb)='true'::jsonb then array['parked'] else '{}'::text[] end\n    where id=p.task_id and user_id=actor;\n   if not found then raise exception 'RM_MIN_TARGET_NOT_SAVED' using errcode='PT409';end if;\n  end if;\n  insert into ga_private.rm_min_receipts(owner_id,seq,source_id) values(actor,p_seq,s.id);\n  if not found then raise exception 'RM_MIN_RECEIPT_NOT_SAVED' using errcode='PT409';end if;\n end if;\n select jsonb_agg(to_jsonb(q)-'user_id' order by q.id) into rows from public.roadmap_tasks q where q.user_id=actor and q.id in (p.task_id,s.root_id);\n if jsonb_array_length(rows) is distinct from 2 then raise exception 'RM_MIN_READBACK_REQUIRED' using errcode='PT409';end if;\n return jsonb_build_object('seq',p_seq,'address',s.address,'payload',e.payload,'from_app','wf','to_app','rm','kind','task.upsert',\n 'last_seq',p.last_seq,'replayed',replay,'task_id',p.task_id,'source_deleted',p.source_deleted,'suppressed',false,'tasks',rows);\nend $receive$;\n\ncreate function public.ga_roadmap_ack_task_event(p_seq bigint) returns jsonb\nlanguage plpgsql security definer set search_path='' set timezone='UTC' as $ack$\ndeclare actor uuid:=ga_private.rm_min_actor();s ga_private.rm_min_sources;p ga_private.rm_min_pairs;\n e public.akatsuki_requests;r ga_private.rm_min_receipts;l public.akatsuki_links;\n result jsonb;stamp timestamptz:=now();target jsonb;\nbegin\n s:=ga_private.rm_min_validate(actor,p_seq);\n select * into e from public.akatsuki_requests where user_id=actor and seq=p_seq;\n select * into p from ga_private.rm_min_pairs where source_id=s.id and owner_id=actor for update;\n select * into r from ga_private.rm_min_receipts where owner_id=actor and seq=p_seq for update;\n if p.task_id is null or r.seq is null or p.last_seq<p_seq\n or not exists(select from public.roadmap_tasks t where t.id=p.task_id and t.user_id=actor and t.parent_id=s.root_id and t.kind='task' and coalesce(t.tags,'{}')@>array['wf'])\n then raise exception 'RM_MIN_RECEIVE_REQUIRED' using errcode='PT409';end if;\n if r.ack_result is not null then return r.ack_result||jsonb_build_object('replayed',true);end if;\n if p.last_seq<>p_seq or p.ack_seq=p_seq then raise exception 'RM_MIN_ACK_ORDER' using errcode='PT409';end if;\n target:=jsonb_build_object('id',p.task_id);\n select * into l from public.akatsuki_links where user_id=actor and a_app='wf' and b_app='rm' and a_addr=s.address for update;\n if p.ack_seq is null then\n  if l.id is not null then raise exception 'RM_MIN_EXISTING_LINK_HELD' using errcode='PT409';end if;\n  insert into public.akatsuki_links(user_id,a_app,a_addr,a_clock,b_app,b_addr,kind,seq,source,orphaned_at)\n   values(actor,'wf',s.address,e.src_clock,'rm',target,'task.upsert',p_seq,'wf',case when p.source_deleted then stamp else null end);\n else\n  if l.id is null or l.seq is distinct from p.ack_seq or l.b_addr is distinct from target or l.kind<>'task.upsert'\n  then raise exception 'RM_MIN_LINK_CHANGED' using errcode='PT409';end if;\n  update public.akatsuki_links set a_clock=e.src_clock,seq=p_seq,source='wf',last_synced_at=stamp,\n   orphaned_at=case when p.source_deleted then coalesce(l.orphaned_at,stamp) else null end where id=l.id and user_id=actor;\n end if;\n if not found then raise exception 'RM_MIN_LINK_NOT_SAVED' using errcode='PT409';end if;\n update public.akatsuki_requests set status='delivered',delivered_at=stamp where user_id=actor and seq=p_seq and status='pending';\n if not found then raise exception 'RM_MIN_ACK_NOT_SAVED' using errcode='PT409';end if;\n insert into public.akatsuki_cursors(user_id,app,last_seq) values(actor,'rm',p_seq)\n on conflict(user_id,app) do update set last_seq=greatest(public.akatsuki_cursors.last_seq,excluded.last_seq),updated_at=stamp;\n if not found then raise exception 'RM_MIN_CURSOR_NOT_SAVED' using errcode='PT409';end if;\n update ga_private.rm_min_pairs set ack_seq=p_seq where source_id=s.id;\n result:=jsonb_build_object('seq',p_seq,'address',s.address,'status','delivered','outcome',case when p.source_deleted then 'orphaned' else 'paired' end,'replayed',false);\n update ga_private.rm_min_receipts set ack_result=result,delivered_at=stamp where owner_id=actor and seq=p_seq and ack_result is null;\n if not found then raise exception 'RM_MIN_ACK_RECEIPT_NOT_SAVED' using errcode='PT409';end if;\n return result;\nend $ack$;\n\n-- The existing queue envelope is retained; this is not automatic delivery.\ncreate function public.ga_roadmap_stream_next() returns jsonb\nlanguage plpgsql security definer set search_path='' set timezone='UTC' as $queue$\ndeclare actor uuid:=ga_private.rm_min_actor();s ga_private.rm_min_sources;e public.akatsuki_requests;p ga_private.rm_min_pairs;\n n bigint;\nbegin\n select min(q.seq) into n from public.akatsuki_requests q join ga_private.rm_min_permits v on v.owner_id=q.user_id and v.seq=q.seq\n join ga_private.rm_min_sources s0 on s0.id=v.source_id and s0.owner_id=q.user_id and s0.enabled\n where q.user_id=actor and q.status='pending' and q.src_addr=s0.address;\n if n is null then\n  if not exists(select from ga_private.rm_min_sources where owner_id=actor and enabled) then raise exception 'RM_MIN_SOURCE_HELD' using errcode='42501';end if;\n  return jsonb_build_object('protocol','rm-a5b-stream-v1','owner_id',actor,'scope','prospective-event','task_id',null,'event_text',null,'productionQualified',false);\n end if;\n s:=ga_private.rm_min_validate(actor,n);\n select * into e from public.akatsuki_requests where user_id=actor and seq=n;\n select * into p from ga_private.rm_min_pairs where source_id=s.id and owner_id=actor;\n return jsonb_build_object('protocol','rm-a5b-stream-v1','owner_id',actor,\n  'scope',case when p.task_id is null then 'prospective-event' else 'established-source' end,'task_id',p.task_id,\n  'event_text',jsonb_build_object('seq',n,'address',e.src_addr,'payload',e.payload)::text,'productionQualified',false);\nend $queue$;\n-- The dedicated role owns only these reviewed functions, never tables/schema.\n-- Temporary CREATE is needed for ALTER OWNER, then removed.\nrevoke all on function ga_private.rm_min_actor(),ga_private.rm_min_validate(uuid,bigint),\n ga_private.rm_min_review_guard(),public.ga_roadmap_receive_task_event(bigint),\n public.ga_roadmap_ack_task_event(bigint),public.ga_roadmap_stream_next() from public,anon,authenticated,service_role;\ngrant execute on function public.ga_roadmap_receive_task_event(bigint),public.ga_roadmap_ack_task_event(bigint),public.ga_roadmap_stream_next() to authenticated;\ndo $custody$ begin\n if (select count(*) from pg_auth_members where roleid='rm_min_writer'::regrole or member='rm_min_writer'::regrole)<>1\n or not exists(select from pg_auth_members where roleid='rm_min_writer'::regrole and member='postgres'::regrole\n and grantor='rm_fixture_admin'::regrole and admin_option and not set_option and not inherit_option)\n or pg_has_role('postgres','rm_min_writer','SET') or pg_has_role('postgres','rm_min_writer','USAGE')\n then raise exception 'RM_MANAGED_CREATOR_CUSTODY_MISMATCH';end if;\nend $custody$;\ngrant rm_min_writer to postgres with set true, inherit false granted by postgres;\ngrant create on schema public,ga_private to rm_min_writer;\nalter function ga_private.rm_min_actor() owner to rm_min_writer;\nalter function ga_private.rm_min_validate(uuid,bigint) owner to rm_min_writer;\nalter function public.ga_roadmap_receive_task_event(bigint) owner to rm_min_writer;\nalter function public.ga_roadmap_ack_task_event(bigint) owner to rm_min_writer;\nalter function public.ga_roadmap_stream_next() owner to rm_min_writer;\nrevoke create on schema public,ga_private from rm_min_writer;\nrevoke rm_min_writer from postgres granted by postgres;\ndo $custody$ begin\n if (select count(*) from pg_auth_members where roleid='rm_min_writer'::regrole or member='rm_min_writer'::regrole)<>1\n or not exists(select from pg_auth_members where roleid='rm_min_writer'::regrole and member='postgres'::regrole\n and grantor='rm_fixture_admin'::regrole and admin_option and not set_option and not inherit_option)\n or pg_has_role('postgres','rm_min_writer','SET') or pg_has_role('postgres','rm_min_writer','USAGE')\n then raise exception 'RM_MANAGED_CREATOR_CUSTODY_MISMATCH';end if;\nend $custody$;\n\ncommit;\n"
NATIVE = "-- Disposable-only native safety delta; no change to the original mirror fence.\nbegin;\nset local search_path='';\nset local timezone='UTC';\ndo $guard$ begin\n if current_database()<>'rm_min_fixture' or current_user<>'postgres' or session_user<>'postgres'\n or current_setting('server_version_num')::int<>170006\n or current_setting('rm_native_safety.fixture',true) is distinct from 'synthetic-only'\n or to_regprocedure('ga_private.rm_min_fence()') is null\n or to_regprocedure('public.roadmap_start_session(uuid,text,text)') is null\n or to_regprocedure('public.roadmap_complete_session(uuid,text,text,integer,jsonb,text)') is null\n or to_regprocedure('public.ga_roadmap_native_patch(jsonb)') is not null\n then raise exception 'RM_NATIVE_DISPOSABLE_ONLY';end if;\nend $guard$;\n\n-- Only the current signed identity's confirmation state is returned.\ncreate function ga_private.rm_native_actor_ok() returns boolean\nlanguage sql stable security definer set search_path='' as $actor$\n select coalesce((nullif(current_setting('request.jwt.claims',true),'')::jsonb)->>'is_anonymous','false')='false'\n and auth.uid() is not null and exists(\n  select from auth.users u where u.id=auth.uid() and u.email_confirmed_at is not null and u.is_anonymous=false)\n$actor$;\nrevoke all on function ga_private.rm_native_actor_ok() from public,anon,authenticated,service_role;\ngrant execute on function ga_private.rm_native_actor_ok() to authenticated;\n\ncreate policy rm_native_confirmed_actor on public.roadmap_tasks\n as restrictive for all to authenticated\n using ((select ga_private.rm_native_actor_ok())) with check ((select ga_private.rm_native_actor_ok()));\ncreate policy rm_native_confirmed_actor on public.roadmap_study_sessions\n as restrictive for all to authenticated\n using ((select ga_private.rm_native_actor_ok())) with check ((select ga_private.rm_native_actor_ok()));\n\n-- Definer calls also reach this guard. Existing ledger rows are untouched.\ncreate function ga_private.rm_native_session_owner() returns trigger\nlanguage plpgsql security definer set search_path='' as $session$\ndeclare actor uuid:=auth.uid();\nbegin\n if actor is not null and (not ga_private.rm_native_actor_ok() or new.user_id is distinct from actor)\n then raise exception 'RM_NATIVE_SESSION_OWNER_REQUIRED' using errcode='42501';end if;\n if tg_op='UPDATE' and (new.id is distinct from old.id or new.user_id is distinct from old.user_id)\n then raise exception 'RM_NATIVE_SESSION_IDENTITY_IMMUTABLE' using errcode='42501';end if;\n if new.task_id is not null then\n  perform 1 from public.roadmap_tasks t where t.id=new.task_id and t.user_id=new.user_id for share;\n  if not found then raise exception 'RM_NATIVE_SESSION_TASK_REQUIRED' using errcode='42501';end if;\n end if;\n return new;\nend $session$;\nrevoke all on function ga_private.rm_native_session_owner() from public,anon,authenticated,service_role;\ncreate trigger rm_native_session_owner before insert or update on public.roadmap_study_sessions\n for each row execute function ga_private.rm_native_session_owner();\nalter table public.roadmap_study_sessions enable always trigger rm_native_session_owner;\n\n-- One ordinary task batch = one transaction. Invoker only: no fence bypass.\ncreate function public.ga_roadmap_native_patch(p_changes jsonb) returns jsonb\nlanguage plpgsql security invoker set search_path='' set timezone='UTC' as $patch$\ndeclare actor uuid:=auth.uid();e jsonb;p jsonb;v record;\n before_row public.roadmap_tasks;after_row public.roadmap_tasks;\n results jsonb:='[]'::jsonb;target uuid;requested integer;\nbegin\n if not ga_private.rm_native_actor_ok() then raise exception 'RM_NATIVE_ACTOR_DENIED' using errcode='42501';end if;\n if jsonb_typeof(p_changes) is distinct from 'array' then raise exception 'RM_NATIVE_BATCH_INVALID' using errcode='22023';end if;\n requested:=jsonb_array_length(p_changes);\n if requested not between 1 and 500 or octet_length(p_changes::text)>262144\n then raise exception 'RM_NATIVE_BATCH_INVALID' using errcode='22023';end if;\n for e in select value from jsonb_array_elements(p_changes) loop\n  if jsonb_typeof(e) is distinct from 'object' then raise exception 'RM_NATIVE_BATCH_INVALID' using errcode='22023';end if;\n  if (select count(*) from jsonb_object_keys(e))<>3 or not(e?&array['id','expected_updated_at','patch'])\n   or jsonb_typeof(e->'id') is distinct from 'string' or not coalesce(pg_input_is_valid(e->>'id','uuid'),false)\n   or jsonb_typeof(e->'expected_updated_at') not in ('string','null')\n   or (e->>'expected_updated_at' is not null and not pg_input_is_valid(e->>'expected_updated_at','timestamp with time zone'))\n   or jsonb_typeof(e->'patch') is distinct from 'object'\n  then raise exception 'RM_NATIVE_BATCH_INVALID' using errcode='22023';end if;\n  p:=e->'patch';\n  if p='{}'::jsonb or exists(select from jsonb_object_keys(p) k where k not in ('parent_id','title','done','position','expanded','tags','streak','streak_day'))\n  then raise exception 'RM_NATIVE_PATCH_INVALID' using errcode='22023';end if;\n  for v in select key,value from jsonb_each(p) loop\n   if v.key in ('done','expanded') and jsonb_typeof(v.value)<>'boolean'\n   or v.key in ('position','streak') and (jsonb_typeof(v.value)<>'number' or not coalesce(pg_input_is_valid(v.value#>>'{}','integer'),false))\n   or v.key='title' and (jsonb_typeof(v.value)<>'string' or btrim(v.value#>>'{}')='' or octet_length(v.value#>>'{}')>8192)\n   or v.key='parent_id' and (jsonb_typeof(v.value) not in ('string','null') or (jsonb_typeof(v.value)='string' and not pg_input_is_valid(v.value#>>'{}','uuid')))\n   or v.key='streak_day' and (jsonb_typeof(v.value) not in ('string','null') or (jsonb_typeof(v.value)='string' and not pg_input_is_valid(v.value#>>'{}','date')))\n   or v.key='tags' and jsonb_typeof(v.value)<>'array'\n   then raise exception 'RM_NATIVE_PATCH_INVALID' using errcode='22023';end if;\n   if v.key='tags' then\n    if jsonb_array_length(v.value)>256 or exists(select from jsonb_array_elements(v.value) x where jsonb_typeof(x)<>'string' or octet_length(x#>>'{}')>512)\n    then raise exception 'RM_NATIVE_PATCH_INVALID' using errcode='22023';end if;\n   end if;\n  end loop;\n end loop;\n if (select count(distinct (value->>'id')::uuid) from jsonb_array_elements(p_changes))<>requested\n then raise exception 'RM_NATIVE_DUPLICATE_ID' using errcode='22023';end if;\n perform pg_advisory_xact_lock(hashtextextended(actor::text,15015));\n for e in select value from jsonb_array_elements(p_changes) order by (value->>'id')::uuid loop\n  select * into before_row from public.roadmap_tasks where id=(e->>'id')::uuid and user_id=actor for update;\n  if not found or before_row.updated_at is distinct from (e->>'expected_updated_at')::timestamptz\n  then raise exception 'RM_NATIVE_ROW_STALE_OR_UNAVAILABLE' using errcode='PT409';end if;\n  p:=e->'patch';\n  if p?'parent_id' and p->>'parent_id' is not null then\n   target:=(p->>'parent_id')::uuid;\n   if target=before_row.id then raise exception 'RM_NATIVE_PARENT_REQUIRED' using errcode='PT409';end if;\n   perform 1 from public.roadmap_tasks t where t.id=target and t.user_id=actor and t.kind='group' for share;\n   if not found then raise exception 'RM_NATIVE_PARENT_REQUIRED' using errcode='PT409';end if;\n  end if;\n end loop;\n for e in select value from jsonb_array_elements(p_changes) order by (value->>'id')::uuid loop\n  select * into before_row from public.roadmap_tasks where id=(e->>'id')::uuid and user_id=actor;\n  p:=e->'patch';\n  after_row:=jsonb_populate_record(before_row,p);\n  update public.roadmap_tasks set parent_id=after_row.parent_id,title=after_row.title,done=after_row.done,\n   position=after_row.position,expanded=after_row.expanded,tags=after_row.tags,\n   streak=after_row.streak,streak_day=after_row.streak_day\n   where id=before_row.id and user_id=actor returning * into after_row;\n  if not found then raise exception 'RM_NATIVE_ROW_NOT_SAVED' using errcode='PT409';end if;\n  results:=results||jsonb_build_array(to_jsonb(after_row)-'user_id');\n end loop;\n for e in select value from jsonb_array_elements(p_changes) where (value->'patch')?'parent_id' loop\n  if exists(with recursive ancestry(id,parent_id,path,cycle) as (\n    select t.id,t.parent_id,array[t.id],false from public.roadmap_tasks t where t.id=(e->>'id')::uuid and t.user_id=actor\n    union all\n    select t.id,t.parent_id,a.path||t.id,t.id=any(a.path)\n    from ancestry a join public.roadmap_tasks t on t.id=a.parent_id and t.user_id=actor where not a.cycle)\n   select from ancestry where cycle)\n  then raise exception 'RM_NATIVE_PARENT_CYCLE' using errcode='PT409';end if;\n end loop;\n return results;\nend $patch$;\nrevoke all on function public.ga_roadmap_native_patch(jsonb) from public,anon,authenticated,service_role;\ngrant execute on function public.ga_roadmap_native_patch(jsonb) to authenticated;\n-- The pinned session renderer appends the routine delta and commit.\n"
ADDITIVE_INVERSE = "begin;\nset local search_path='';\nset local lock_timeout='3s';\nset local statement_timeout='30s';\ndo $guard$ begin\n if current_database()<>'rm_min_fixture' or current_user<>'postgres' or session_user<>'postgres'\n or current_setting('server_version_num')::int<>170006\n or current_setting('rm_min.fixture',true) is distinct from 'synthetic-only'\n then raise exception 'RM_MANAGED_INVERSE_DISPOSABLE_ONLY';end if;\nend $guard$;\nlock table ga_private.rm_min_roots,ga_private.rm_min_sources,ga_private.rm_min_permits,\n ga_private.rm_min_pairs,ga_private.rm_min_receipts in access exclusive mode;\ndo $guard$ begin\n if exists(select from ga_private.rm_min_roots) or exists(select from ga_private.rm_min_sources)\n or exists(select from ga_private.rm_min_permits) or exists(select from ga_private.rm_min_pairs)\n or exists(select from ga_private.rm_min_receipts)\n then raise exception 'RM_MANAGED_INVERSE_NONEMPTY';end if;\nend $guard$;\ndrop trigger rm_min_fence on public.roadmap_tasks restrict;\ndrop trigger rm_min_fence on public.akatsuki_links restrict;\ndrop trigger rm_min_fence on public.akatsuki_requests restrict;\ndrop trigger rm_min_truncate on public.roadmap_tasks restrict;\ndrop trigger rm_min_truncate on public.akatsuki_links restrict;\ndrop trigger rm_min_truncate on public.akatsuki_requests restrict;\ndrop trigger rm_min_truncate on public.akatsuki_cursors restrict;\ndrop policy rm_min_owner on public.roadmap_tasks restrict;\ndrop policy rm_min_owner on public.akatsuki_links restrict;\ndrop policy rm_min_owner on public.akatsuki_requests restrict;\ndrop policy rm_min_owner on public.akatsuki_cursors restrict;\ndrop policy rm_min_owner on ga_private.rm_min_roots restrict;\ndrop policy rm_min_owner on ga_private.rm_min_sources restrict;\ndrop policy rm_min_owner on ga_private.rm_min_permits restrict;\ndrop policy rm_min_owner on ga_private.rm_min_pairs restrict;\ndrop policy rm_min_owner on ga_private.rm_min_receipts restrict;\ndrop function ga_private.rm_min_fence() restrict;\ndrop function ga_private.rm_min_protected(uuid) restrict;\ngrant rm_min_writer to postgres with set true, inherit false granted by postgres;\nset local role rm_min_writer;\ndrop function public.ga_roadmap_stream_next() restrict;\ndrop function public.ga_roadmap_ack_task_event(bigint) restrict;\ndrop function public.ga_roadmap_receive_task_event(bigint) restrict;\ndrop function ga_private.rm_min_validate(uuid,bigint) restrict;\ndrop function ga_private.rm_min_actor() restrict;\nreset role;\nrevoke rm_min_writer from postgres granted by postgres;\ndrop table ga_private.rm_min_receipts restrict;\ndrop table ga_private.rm_min_pairs restrict;\ndrop table ga_private.rm_min_permits restrict;\ndrop table ga_private.rm_min_sources restrict;\ndrop table ga_private.rm_min_roots restrict;\ndrop function ga_private.rm_min_review_guard() restrict;\ndrop function ga_private.rm_min_request_actor() restrict;\ndrop schema ga_private restrict;\nrevoke select,insert,update on public.roadmap_tasks,public.akatsuki_links,public.akatsuki_requests,public.akatsuki_cursors from rm_min_writer restrict;\nrevoke usage on schema public from rm_min_writer restrict;\ndrop role rm_min_writer;\ncommit;"
NATIVE_INVERSE = """drop trigger rm_native_session_owner on public.roadmap_study_sessions restrict;
drop policy rm_native_confirmed_actor on public.roadmap_tasks restrict;
drop policy rm_native_confirmed_actor on public.roadmap_study_sessions restrict;
drop function public.ga_roadmap_native_patch(jsonb) restrict;
drop function ga_private.rm_native_session_owner() restrict;
drop function ga_private.rm_native_actor_ok() restrict;"""
CAP = 32 * 1024 * 1024

class Hold(Exception): pass
def need(ok, code):
    if not ok: raise Hold(code)
def sha(s):
    return hashlib.sha256(s.encode("utf-8") if isinstance(s,str) else s).hexdigest()
def strict_json(b):
    def pairs(ps):
        d = {}
        for k,v in ps:
            need(k not in d,"DUPLICATE_JSON_KEY")
            d[k] = v
        return d
    return json.loads(b,object_pairs_hook=pairs)
def key(r): return (r["schema"],r["name"],r["types"])
def signature(k): return k[0]+"."+k[1]+"("+k[2]+")"
def read_file(p):
    need(p.is_file() and not p.is_symlink() and p.stat().st_size<=CAP,"PRIVATE_FILE_UNAVAILABLE_OR_OVERSIZE")
    return p.read_bytes()
def regular_under(p, base):
    try:
        rel=p.relative_to(base)
        return not base.is_symlink() and all(not base.joinpath(*rel.parts[:i]).is_symlink() for i in range(1,len(rel.parts)+1)) and p.is_file()
    except (ValueError,OSError):
        return False
def find_pin(paths, pin, code, base):
    found=[]
    for p in sorted(set(paths)):
        if not regular_under(p,base) or p.stat().st_size>CAP: continue
        b=read_file(p)
        if sha(b)==pin: found.append((p,b))
    need(len(found)==1,code)
    return found[0]
def pin_candidates(dirs):
    # Only known evidence directories, small text artifacts, no archive/log/data
    # enumeration or decoding. Never follow directory symlinks.
    for d in dirs:
        if not d.is_dir() or d.is_symlink(): continue
        for p in d.iterdir():
            if (p.suffix.lower() in {".json",".txt",".sql",".md"} and p.is_file()
                and not p.is_symlink() and re.search(r"packet|draft|inverse|forward|dossier|summary|manifest|receipt|review|candidate|install|rehearsal|assembly",p.name,re.I)
                and not re.search(r"log|raw-result|password|secret|pgpass|dump",p.name,re.I)):
                yield p
def bounded_strings(blob):
    # Reuse exact bytes, including CRLF. No fuzzy body or definition matching.
    s=blob.decode("utf-8")
    yield s
    if s.lstrip().startswith(("{","[")):
        stack=[strict_json(s)]; visits=0
        while stack:
            x=stack.pop();visits+=1
            need(visits<=1000000,"PRIVATE_JSON_TOO_COMPLEX")
            if isinstance(x,str):yield x
            elif isinstance(x,list):stack.extend(x)
            elif isinstance(x,dict):stack.extend(x.values())
def load_evidence():
    base=Path.home()/"private-recovery"/"General_apps"
    roots=[p for p in base.glob("rm-a5c-recovery-*") if p.is_dir() and not p.is_symlink()]
    cp,cbytes=find_pin((p/"source-catalog.private.json" for p in roots),PINS["catalog"],"CATALOG_PIN_NOT_UNIQUE",base)
    root=cp.parent
    focus=[p for p in root.glob("focused-recovery-*") if p.is_dir() and not p.is_symlink()]
    drafts=[d for p in focus for d in p.glob("install-draft-*") if d.is_dir() and not d.is_symlink()]
    dp,dbytes=find_pin(pin_candidates(drafts),PINS["draft"],"LEGACY_DRAFT_PACKET_PIN_NOT_UNIQUE",root)
    cd=dp.parent
    _,compat=find_pin(pin_candidates(cd.glob("candidate-compatibility-*")),PINS["compatibility"],"COMPATIBILITY_DOSSIER_PIN_NOT_UNIQUE",root)
    _,restore=find_pin(pin_candidates(p for f in focus for p in f.glob("actual-row-rehearsal-*")),PINS["actual_rehearsal"],"ACTUAL_REHEARSAL_SUMMARY_PIN_NOT_UNIQUE",root)
    home=Path.home()
    reviews=[p for b in home.glob("rm-a5c-pr74-private-*") if not b.is_symlink() for p in b.glob("final-review-*") if p.is_dir() and not p.is_symlink()]
    wp,wbytes=find_pin((p/"writer-review.private.json" for p in reviews),PINS["worksheet"],"WRITER_WORKSHEET_PIN_NOT_UNIQUE",home)
    # Read the sealed packet and directly adjacent SQL/JSON drafts only.
    draft_blobs=[dbytes]
    for p in pin_candidates([cd]):
        if p!=dp and regular_under(p,root):draft_blobs.append(read_file(p))
    need(sum(map(len,draft_blobs))<=128*1024*1024,"DRAFT_INPUT_CAP")
    # Only small exact-definition artifacts in the previous review directory.
    review_blobs=[wbytes]
    for p in wp.parent.iterdir():
        if (p!=wp and regular_under(p,home) and p.suffix in {".sql",".json",".txt"}
            and re.search(r"definition|routine|body|source|review|packet",p.name,re.I)
            and not re.search(r"raw|log|summary|lead|password",p.name,re.I)
            and p.stat().st_size<=CAP):
            review_blobs.append(read_file(p))
    need(sum(map(len,review_blobs))<=128*1024*1024,"REVIEW_INPUT_CAP")
    return root,strict_json(cbytes),strict_json(wbytes),draft_blobs,review_blobs,cd
def exact(s,a,b):
    need(s.count(a)==1,"LEGACY_BODY_ANCHOR_MISMATCH")
    return s.replace(a,b,1)
def body_parts(defn):
    m=re.search(r"\bAS\s+(\$[A-Za-z_0-9]*\$)",defn,re.I)
    if not m:return None
    end=defn.rfind(m[1])
    if end<m.end():return None
    return defn[:m.end()],defn[m.end():end],defn[end:]
def transform_legacy(k,defn,body_hash):
    parts=body_parts(defn)
    need(parts is not None,"LEGACY_BODY_DELIMITER_UNKNOWN")
    head,body,tail=parts
    need(sha(body.replace("\r",""))==body_hash,"LEGACY_ORIGINAL_BODY_HASH_MISMATCH")
    crlf="\r\n" in body
    need(not crlf or "\n" not in body.replace("\r\n",""),"LEGACY_MIXED_LINE_ENDINGS")
    s=body.replace("\r\n","\n")
    gate="  if not ga_private.rm_native_actor_ok() then raise exception 'RM_NATIVE_ACTOR_DENIED' using errcode='42501'; end if;\n"
    no_row="  if v_id is null then raise exception 'RM_NATIVE_SESSION_OWNER_REQUIRED' using errcode='42501'; end if;\n"
    if k[1]=="roadmap_start_session":
        s=exact(s,"begin\n","begin\n"+gate+"  if not exists(select from public.roadmap_tasks t where t.id=p_task_id and t.user_id=auth.uid()) then raise exception 'RM_NATIVE_SESSION_TASK_REQUIRED' using errcode='42501'; end if;\n")
        s=exact(s,"    set started_at = coalesce(roadmap_study_sessions.started_at, now())\n","    set started_at = coalesce(roadmap_study_sessions.started_at, now())\n    where roadmap_study_sessions.user_id=auth.uid()\n")
        s=exact(s,"  return v_id;",no_row+"  return v_id;")
    elif k[1]=="roadmap_complete_session":
        s=exact(s,"begin\n","begin\n"+gate)
        s=exact(s," or roadmap_study_sessions.user_id is null","")
        s=exact(s,"  return v_id;",no_row+"  return v_id;")
    elif k[1]=="akatsuki_consume":
        s=exact(s,"   order by r.seq\n","     and not (r.from_app = 'wf' and r.to_app = 'rm' and r.kind = 'task.upsert')\n   order by r.seq\n")
    elif k[1]=="akatsuki_replies":
        s=exact(s,"   order by r.reply_seq\n","     and not (r.from_app = 'rm' and r.to_app = 'wf' and r.kind in ('task.done','task.skipped'))\n   order by r.reply_seq\n")
    else:raise Hold("UNKNOWN_LEGACY_REPLACEMENT")
    return head+(s.replace("\n","\r\n") if crlf else s)+tail
def acl_plan(catalog):
    pairs=[("anon","roadmap_tasks")]+[("authenticated",t) for t in ["akatsuki_cursors","akatsuki_links","akatsuki_requests","roadmap_study_sessions","roadmap_tasks","weekly_focus_entries"]]
    specs=[(r,t,"TABLE",p,c) for r,t in pairs for p,c in [("TRUNCATE","D"),("TRIGGER","t"),("MAINTAIN","m"),("REFERENCES","x")]]
    specs += [(r,"akatsuki_seq","SEQUENCE","UPDATE","w") for r in ("anon","authenticated")]
    rels={(r["schema"],r["name"]):r for r in catalog["relations"]}
    effective={(r["role"],r["schema"],r["name"]):r for r in catalog["effective_relation_privileges"]}
    forward=[];inverse=[]
    for role,t,kind,priv,code in specs:
        r=rels[("public",t)];need(r["owner"]=="postgres" and not r["partition"],"ACL_RELATION_OWNER_OR_PARTITION_HOLD")
        entries=[]
        for x in r["acl"] or []:
            m=re.fullmatch(r"([a-z_][a-z_0-9]*|)=([arwdDxtmU*]+)/([a-z_][a-z_0-9]*)",x)
            need(m is not None,"ACL_FORMAT_HOLD")
            cells=re.findall(r"[arwdDxtmU]\*?",m[2])
            need("".join(cells)==m[2] and len({v[0] for v in cells})==len(cells),"ACL_CELL_AMBIGUOUS")
            entries.extend((m[1],v,m[3]) for v in cells)
        matching=[x for x in entries if x[0]==role and x[1][0]==code]
        need(matching==[(role,code,"postgres")] and not any(x[0]=="" and x[1][0]==code for x in entries),"DIRECT_ACL_BEFOREIMAGE_HOLD")
        e=effective[(role,"public",t)]
        need(priv in e["privileges"] and not e["grant_options"] and not e["inherits_owner"] and not e["can_set_owner"],"EFFECTIVE_ACL_BEFOREIMAGE_HOLD")
        need(kind=="SEQUENCE" or not e["any_column_grant_options"],"COLUMN_GRANT_OPTION_HOLD")
        forward.append(f'revoke {priv} on {kind} "public"."{t}" from "{role}" restrict;')
        inverse.append(f'grant {priv} on {kind} "public"."{t}" to "{role}";')
    need(len(set(forward))==len(set(inverse))==30,"ACL_DESCRIPTOR_COUNT")
    return forward,inverse
IDENT=r'(?:"([^"]+)"|([a-z_][a-z_0-9]*))'
WRITE=re.compile(r"\b(?:insert\s+into|update|delete\s+from|merge\s+into|truncate(?:\s+table)?)\s+(?:only\s+)?"+IDENT+r"(?:\s*\.\s*"+IDENT+r")?",re.I)
CALL=re.compile(r"\b([a-z_][a-z_0-9]*)\s*\(",re.I)
DYNAMIC=re.compile(r"\b(execute|prepare|format|dblink|http_post|set_config|setval|nextval|session_replication_role|alter|drop|grant|revoke|truncate|create|copy)\b",re.I)
def scan(text,relation_names,routine_names):
    writes=set()
    for m in WRITE.finditer(text):
        a=m[1] or m[2]; b=m[3] or m[4]
        t=(b or a).lower()
        if t in relation_names:writes.add(t)
    return writes,{x.lower() for x in CALL.findall(text) if x.lower() in routine_names},set(x.lower() for x in DYNAMIC.findall(text))
def review(catalog,worksheet,review_blobs):
    routines={key(r):r for r in catalog["routines"]}
    need(len(routines)==len(catalog["routines"]),"DUPLICATE_ROUTINE_ID")
    roots={key(r) for r in routines.values() if r["schema"]=="public" and r["definer"] and set(r["execute_roles"])&{"anon","authenticated"}}
    ws={tuple(r["identity"]):r for r in worksheet["roots"]}
    need(len(roots)==68 and roots==set(ws),"ROOT_IDENTITY_HOLD")
    need(all(ws[k]["bodyMatched"] and ws[k]["bodySha256"]==routines[k]["body_sha256"] and ws[k]["definitionSha256"]==routines[k]["definition_sha256"] for k in roots),"ROOT_FINGERPRINT_HOLD")
    wanted=set(roots)|REPLACEMENTS
    for r in ws.values():wanted.update(tuple(x) for x in r["candidateCallees"]);wanted.update(tuple(x) for x in r["missingCalleeBodies"])
    reused={k for k,r in ws.items() if r["definitionMatched"] and k not in REPLACEMENTS}
    wanted-=reused
    defs={}
    for k,r in routines.items():
        d=r.get("exact_definition")
        if d is not None:
            need(sha(d)==r["definition_sha256"],"EXACT_DEFINITION_DIGEST_HOLD")
            defs[k]=d
    need(len(wanted)==85 and wanted<=defs.keys(),"REQUESTED_DEFINITION_COVERAGE_HOLD")
    # Four reused definitions may already be in previous exact evidence. Search
    # only exact strings by digest; do not assume similar source is equivalent.
    missing={routines[k]["definition_sha256"]:k for k in reused if k not in defs}
    for blob in review_blobs:
        for text in bounded_strings(blob):
            h=sha(text)
            if h in missing:defs[missing.pop(h)]=text
        if not missing:break
    relation_names={r["name"].lower() for r in catalog["relations"]}
    by_name=defaultdict(set)
    for k in routines:by_name[k[1].lower()].add(k)
    trig_by_relation=defaultdict(list)
    for t in catalog["triggers"]:trig_by_relation[t["relation"].lower()].append(t)
    fk_by_target=defaultdict(list)
    for fk in catalog["foreign_keys"]:fk_by_target[fk["target_relation"].lower()].append(fk)
    details={}
    for k,d in defs.items():
        parts=body_parts(d)
        if parts is None or sha(parts[1].replace("\r",""))!=routines[k]["body_sha256"]:
            details[k]={"body_rebound":False,"writes":[],"calls":[],"dynamic":[]}
            continue
        writes,calls,dynamic=scan(parts[1],relation_names,set(by_name))
        details[k]={"body_rebound":True,"writes":sorted(writes),"calls":sorted(calls),"dynamic":sorted(dynamic)}
    rules_by_relation=defaultdict(list)
    defaults_by_relation=defaultdict(list)
    for r in catalog["rules"]:rules_by_relation[r["relation"].lower()].append(r)
    for r in catalog["columns"]:
        if r["default_expression"] is not None:defaults_by_relation[r["relation"].lower()].append(r)
    lead_reports=[]
    for root in sorted(roots):
        queue=deque([root]);relqueue=deque();seen=set();seenrel=set();writes=set();dynamic=set();unknown=set();effects=set()
        while queue or relqueue:
            if queue:
                k=queue.popleft()
                if k in seen:continue
                seen.add(k)
                d=details.get(k)
                if not d or not d["body_rebound"]:unknown.add(k);continue
                writes.update(d["writes"]);dynamic.update(d["dynamic"]);relqueue.extend(d["writes"])
                for name in d["calls"]:queue.extend(by_name[name]-seen)
                continue
            rel=relqueue.popleft()
            if rel in seenrel:continue
            seenrel.add(rel)
            for t in trig_by_relation[rel]:
                tk=(t["function_schema"],t["function_name"],t["function_types"])
                effects.add(("trigger",t["schema"],t["relation"],t["name"]))
                if tk in routines and routines[tk]["body_sha256"]==t["function_body_sha256"]:queue.append(tk)
                else:unknown.add(tk)
            for fk in fk_by_target[rel]:
                if fk["delete_action"] in {"c","n","d"} or fk["update_action"] in {"c","n","d"}:
                    effects.add(("foreign-key",fk["schema"],fk["relation"],fk["name"]))
                    relqueue.append(fk["relation"].lower())
            for kind,items,field in (("rule",rules_by_relation[rel],"definition"),("column-default",defaults_by_relation[rel],"default_expression")):
                for item in items:
                    effects.add((kind,item["schema"],item["relation"],item["name"]))
                    rw,rc,rd=scan(item[field],relation_names,set(by_name))
                    writes.update(rw);relqueue.extend(rw);dynamic.update(rd)
                    for name in rc:queue.extend(by_name[name]-seen)
        lead_reports.append({"identity":root,"reachable_candidates":[signature(k) for k in sorted(seen)],"protected_write_leads":sorted(seenrel&CORE),"all_write_leads":sorted(writes),"all_relation_effect_leads":sorted(seenrel),"dynamic_ddl_sequence_leads":sorted(dynamic),"unbound_candidate_callees":[signature(k) for k in sorted(unknown)],"trigger_fk_rule_default_leads":sorted(effects),"disposition":"REVIEW_REQUIRED"})
    inbound=[fk for fk in catalog["foreign_keys"] if fk["target_schema"]=="public" and fk["target_relation"]=="roadmap_tasks" and fk["delete_action"] in {"c","n","d"}]
    trigger_rows=[t for t in catalog["triggers"] if t["schema"]=="public" and t["relation"] in CORE]
    return routines,defs,details,lead_reports,sorted(roots),wanted,inbound,trigger_rows
def inert(title,sections):
    # Every line, including all multiline body/definition content, is a comment.
    # splitlines handles CR/LF and Unicode line boundaries conservatively.
    text=title+"\nNO EXECUTION. Review only. No installation or inverse authorized.\n"
    for label,content in sections:text+="\n=== "+label+" ===\n"+content+"\n"
    return "\n".join("-- "+line for line in text.splitlines())+"\n"
def write_new(path,data):
    with path.open("x",encoding="utf-8",newline="\n") as f:f.write(data)
    os.chmod(path,0o600)
def report_html(rows,defs,details,inbound,triggers,catalog):
    esc=lambda x:html.escape(str(x))
    out=["<!doctype html><html><meta charset='utf-8'><title>PRIVATE RM-A5C closure review</title><style>body{font:15px system-ui;max-width:1150px;margin:2rem auto;padding:0 1rem}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#eee;padding:1rem}article{border-bottom:1px solid #aaa;padding:1rem 0}summary{cursor:pointer;font-weight:bold}h1,h2{line-height:1.2}</style><h1>PRIVATE — RM-A5C exact writer-closure review</h1><p>These are conservative leads, not semantic dispositions. Names may be ambiguous, nested/dynamic paths may be missed, and absence of a lead is not proof of safety. Review relation defaults, rules, ownership, RLS, callers, triggers and foreign-key paths. Do not upload this report.</p>"]
    for r in rows:
        k=tuple(r["identity"])
        out.append("<article><h3>"+esc(signature(k))+"</h3><pre>"+esc(json.dumps(r,indent=2,ensure_ascii=False))+"</pre>")
        if k in defs:out.append("<details><summary>Exact local definition</summary><pre>"+esc(defs[k])+"</pre></details>")
        else:out.append("<p>Prior exact-definition fingerprint retained; bytes not rebound here.</p>")
        out.append("</article>")
    out.append("<h2>Inbound Roadmap deletion effects (private)</h2><pre>"+esc(json.dumps(inbound,indent=2,ensure_ascii=False))+"</pre><h2>Exact captured protected-relation trigger definitions</h2><pre>"+esc(json.dumps(triggers,indent=2,ensure_ascii=False))+"</pre>")
    out.append("<h2>Candidate callees and their exact definitions</h2>")
    for k,d in sorted(defs.items()):
        if k not in {tuple(r["identity"]) for r in rows}:out.append("<details><summary>"+esc(signature(k))+"</summary><pre>"+esc(json.dumps(details[k],indent=2))+"</pre><pre>"+esc(d)+"</pre></details>")
    out.append("<h2>Existing defaults, rules, role memberships and ACL custody for review</h2><pre>"+esc(json.dumps({"default_acls":catalog["default_acls"],"memberships":catalog["memberships"],"rules":[r for r in catalog["rules"] if r["relation"] in CORE],"column_defaults":[r for r in catalog["columns"] if r["relation"] in CORE and r["default_expression"] is not None]},indent=2,ensure_ascii=False))+"</pre></html>")
    return "".join(out)
def self_test():
    k=("public","akatsuki_consume","text, integer")
    body="\r\n   order by r.seq\r\n";d="CREATE OR REPLACE FUNCTION public.akatsuki_consume(text, integer)\nAS $function$"+body+"$function$\n"
    n=transform_legacy(k,d,sha(body.replace("\r","")))
    need("task.upsert')\r\n   order by" in n and body_parts(n)[0]==body_parts(d)[0] and body_parts(n)[2]==body_parts(d)[2],"SELFTEST_CRLF")
    need(scan("insert into public.roadmap_tasks values (x); perform nested(); EXECUTE s;",{"roadmap_tasks"},{"nested"})==({"roadmap_tasks"},{"nested"},{"execute"}),"SELFTEST_LEADS")
    need(all(x.startswith("-- ") for x in inert("title",[("sql","begin;\r\nselect 1;\ncommit;")]).splitlines()),"SELFTEST_INERT")
    need(RECEIVER.count("auth.uid()")==1 and "RM_MIN_DISPOSABLE_ONLY" in RECEIVER and "RM_NATIVE_DISPOSABLE_ONLY" in NATIVE and "RM_MANAGED_INVERSE_NONEMPTY" in ADDITIVE_INVERSE,"SELFTEST_FIXTURE_PINS")
    # Validate every reviewed privilege, then fail closed for an alternate
    # grantor. Synthetic ACL inputs contain no hosted metadata.
    table_names=["roadmap_tasks","roadmap_study_sessions","akatsuki_links","akatsuki_requests","akatsuki_cursors","weekly_focus_entries"]
    sample={"relations":[],"effective_relation_privileges":[]}
    for t in table_names+["akatsuki_seq"]:
        seq=t=="akatsuki_seq"
        privileges=["UPDATE"] if seq else ["TRUNCATE","TRIGGER","MAINTAIN","REFERENCES"]
        acl="w" if seq else "Dtmx"
        roles=["anon","authenticated"] if t in {"roadmap_tasks","akatsuki_seq"} else ["authenticated"]
        sample["relations"].append({"schema":"public","name":t,"owner":"postgres","partition":False,"acl":[r+"="+acl+"/postgres" for r in roles]})
        for r in roles:sample["effective_relation_privileges"].append({"schema":"public","name":t,"role":r,"privileges":privileges,"grant_options":[],"inherits_owner":False,"can_set_owner":False,"any_column_grant_options":[]})
    f,i=acl_plan(sample);need(len(f)==len(i)==30,"SELFTEST_ACL")
    sample["relations"][0]["acl"][0]="anon=Dtmx/unreviewed"
    try:acl_plan(sample)
    except Hold:pass
    else:raise Hold("SELFTEST_ACL_GRANTOR")
    print("PASS: exact legacy CRLF transform, lexical leads, exact 30-cell ACL reconstruction, wrong-grantor denial, inert rendering and fixture guards")
def main():
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument("--self-test",action="store_true");ap.add_argument("--fixture-json",action="store_true",help=argparse.SUPPRESS);a=ap.parse_args()
    if a.self_test:self_test();return
    if a.fixture_json:
        print(json.dumps({"receiver":RECEIVER,"native":NATIVE,"inverse":ADDITIVE_INVERSE}));return
    os.umask(0o077)
    summary={"phase":"RM-A5C","status":"HOLD_OFFLINE_ASSEMBLY","roadmap_revision":REV,"hosted_connection_attempted":False,"database_connected":False,"backup_recaptured":False,"sql_executed":False,"production_changes":False,"installation_authorized":False,"installed_writer_closure_verified":False,"complete_production_inverse_qualified":False,"executable_sql_emitted":False}
    try:
        print("Binding existing private catalog, legacy drafts and recovery summaries. OFFLINE ONLY.",flush=True)
        root,c,w,drafts,reviews,cd=load_evidence();summary["retained_pins_verified"]=True
        routines,defs,details,rows,roots,wanted,inbound,triggers=review(c,w,reviews)
        all_text=[t for b in drafts for t in bounded_strings(b)]
        legacy=[];matched=0
        for k in sorted(REPLACEMENTS):
            need(k in defs,"LEGACY_DEFINITION_MISSING")
            before=defs[k];after=transform_legacy(k,before,routines[k]["body_sha256"])
            bound=any(before in t for t in all_text) and any(after in t for t in all_text)
            matched+=int(bound)
            legacy.append((signature(k),before,after,bound))
        forward_acl,inverse_acl=acl_plan(c)
        summary.update(browser_roots=len(roots),requested_definitions=len(wanted),requested_exact_definitions_rebound=sum(k in defs for k in wanted),root_full_definitions_rebound=sum(k in defs for k in roots),root_body_rebound=sum(details.get(k,{}).get("body_rebound",False) for k in roots),root_protected_write_leads=sum(bool(r["protected_write_leads"]) for r in rows),root_dynamic_or_sequence_leads=sum(bool(r["dynamic_ddl_sequence_leads"]) for r in rows),root_unbound_call_leads=sum(bool(r["unbound_candidate_callees"]) for r in rows),root_semantic_review_required=len(rows),inbound_delete_effect_paths=len(inbound),inbound_outside_focused_archive=sum(f["schema"]!="public" or f["relation"] not in CORE for f in inbound),protected_relation_trigger_definitions=len(triggers),legacy_draft_and_inverse_pairs_bound=matched,forward_privileges=len(forward_acl),inverse_privileges=len(inverse_acl))
        # No automatic production gate: actual retained ACLs/defaults, exact
        # managed grantor, deployed clients and indirect effects remain review.
        out=Path(tempfile.mkdtemp(prefix="consolidated-assembly-",dir=cd))
        report=report_html(rows,defs,details,inbound,triggers,c)
        write_new(out/"writer-closure-PRIVATE.html",report)
        # Keep exact fixture guards rather than silently adapting them to
        # production. These are ordered components, not runnable statements.
        forward_sections=[("Unresolved production transaction/target/freshness and role-custody gate","STOP: replace disposable guard only after separately approved exact authority and metadata proof. Preserve existing data; no pair/root/permit admission."),("Qualified receiver source from #78 (fixture guards retained)",RECEIVER),("Native safety source (fixture guard retained)",NATIVE)]
        inverse_sections=[("Unresolved pre-admission containment gate","STOP: verify no new private records, no post-checkpoint incompatible writes, complete exact installed metadata and coordinated quiescence. If nonempty, contain instead of deleting. Never automatically reopen the legacy duplicate writer.")]
        for sig,before,after,bound in legacy:
            label=sig+(" — retained packet match" if bound else " — derived, NOT bound to retained packet")
            forward_sections.append(("Legacy replacement "+label,after))
            inverse_sections.append(("Exact original definition "+label,before))
        forward_sections.append(("30 direct privilege removals, exact owner/grantor precondition","\n".join(forward_acl)))
        inverse_sections.extend([("30 original grants without grant option; separate approval required","\n".join(inverse_acl)),("Native additive inverse review (not yet integrated managed proof)",NATIVE_INVERSE),("Managed additive inverse — disposable-only guard, empty state",ADDITIVE_INVERSE)])
        f=inert("PRIVATE ordered forward component review",forward_sections)
        i=inert("PRIVATE ordered inverse component review",inverse_sections)
        write_new(out/"forward-components-PRIVATE.txt",f);write_new(out/"inverse-components-PRIVATE.txt",i)
        # The commented review normalizes line breaks for reading. Preserve
        # byte-exact original CRLF bodies/definitions in the JSON packet too.
        packet={"protocol":"rm.a5c.consolidated-assembly-review.v1","status":"HOLD","source_revision":REV,"retained_pins":PINS,
          "legacy":[{"signature":sig,"before":before,"after":after,"before_sha256":sha(before),"after_sha256":sha(after),"retained_packet_match":bound} for sig,before,after,bound in legacy],
          "exact_fixture_components":{"receiver":RECEIVER,"native":NATIVE,"managed_inverse":ADDITIVE_INVERSE},
          "forward_order":[label for label,_ in forward_sections],"inverse_order":[label for label,_ in inverse_sections],
          "forward_privileges":forward_acl,"inverse_privileges":inverse_acl,"native_inverse_review":NATIVE_INVERSE,
          "production_gate_unresolved":True,"postadmission_inverse_authorized":False,"installed_closure_verified":False,"executable_sql_emitted":False}
        packet_text=json.dumps(packet,indent=2,ensure_ascii=False)+"\n"
        write_new(out/"assembly-components-PRIVATE.json",packet_text)
        summary.update(assembly_packet_sha256=sha(packet_text),forward_review_sha256=sha(f),inverse_review_sha256=sha(i),writer_review_sha256=sha(report),private_review_prepared=True,fixture_guard_retained=True,status="HOLD_CONSOLIDATED_OFFLINE_REVIEW_PREPARED" if matched==4 else "HOLD_LEGACY_PACKET_BINDING_INCOMPLETE")
        print("Private review directory (keep local):",out)
    except Hold as e:summary["blocker"]=str(e)
    except (OSError,ValueError,KeyError,TypeError,UnicodeError) as e:summary["blocker"]="PRIVATE_EVIDENCE_FORMAT_OR_PATH_HOLD";summary["error_category"]=type(e).__name__
    print("=== SHAREABLE SUMMARY ONLY ===");print(json.dumps(summary,indent=2,sort_keys=True))
if __name__=="__main__":main()
