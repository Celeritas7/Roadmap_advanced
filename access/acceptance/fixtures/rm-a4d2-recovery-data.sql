-- RM-A4D2 disposable rehearsal ONLY. Not a migration or hosted recovery script.
-- All identities and data below are synthetic. No live identifiers, credentials or title.
do $$begin
 if current_database()<>'roadmap_recovery_fixture' or current_user<>'postgres' then
  raise exception 'fixture database required';
 end if;
end$$;
create schema auth;
create schema rm_recovery_fixture;
revoke all on schema rm_recovery_fixture from public;
create table auth.users(id uuid primary key,email_confirmed_at timestamptz,is_anonymous boolean);
create table public.roadmap_tasks(
 id uuid primary key,user_id uuid not null,parent_id uuid references public.roadmap_tasks(id) on delete cascade,
 title text not null,kind text not null,position int default 0,expanded boolean default true,tags text[] not null,
 done boolean default false,streak int default 0,streak_day date,created_at timestamptz not null,updated_at timestamptz not null);
create table public.akatsuki_links(id uuid primary key,user_id uuid not null,a_app text,a_addr jsonb,a_clock text,b_app text,b_addr jsonb,kind text,seq bigint,orphaned_at timestamptz);
create table public.akatsuki_requests(seq bigint primary key,user_id uuid not null,from_app text,to_app text,kind text,src_addr jsonb,src_clock text,payload jsonb,status text,reply jsonb,reply_seq bigint,created_at timestamptz,delivered_at timestamptz);
create table public.roadmap_daily_logs(id uuid primary key,user_id uuid,task_id uuid references public.roadmap_tasks(id) on delete set null);
create table public.roadmap_study_sessions(id uuid primary key,user_id uuid,task_id uuid references public.roadmap_tasks(id) on delete cascade);
create table public.roadmap_task_resources(id uuid primary key,user_id uuid,task_id uuid references public.roadmap_tasks(id) on delete cascade);
create table public.roadmap_comparisons(id uuid primary key,user_id uuid,task_id uuid references public.roadmap_tasks(id) on delete set null);
create table public.roadmap_comparison_items(id uuid primary key,user_id uuid,comparison_id uuid references public.roadmap_comparisons(id) on delete cascade);
create table public.roadmap_suggestions(id uuid primary key,user_id uuid,rm_task_id uuid references public.roadmap_tasks(id) on delete set null,task jsonb);
create table public.roadmap_suggestion_answers(id uuid primary key,user_id uuid,suggestion_id uuid);
create table public.akatsuki_tasks(id uuid primary key,user_id uuid,source_app text,source_task_id text,unique(user_id,id));
create table public.akatsuki_broadcasts(id uuid primary key,user_id uuid,task_id uuid,foreign key(user_id,task_id) references public.akatsuki_tasks(user_id,id));
create table public.akatsuki_broadcast_rules(id uuid primary key,user_id uuid,task_id uuid,foreign key(user_id,task_id) references public.akatsuki_tasks(user_id,id));
create table public.akatsuki_task_conditions(id uuid primary key,user_id uuid,task_id uuid,foreign key(user_id,task_id) references public.akatsuki_tasks(user_id,id));
create table public.akatsuki_task_events(id uuid primary key,user_id uuid,task_id uuid,foreign key(user_id,task_id) references public.akatsuki_tasks(user_id,id));
-- Separate immutable-in-rehearsal evidence, not an actual checked mirror pair or source receipt.
create table rm_recovery_fixture.holds(
 owner_id uuid not null,task_id uuid not null,anchor_task_id uuid not null,link_id uuid not null,
 source_seq bigint not null,address jsonb not null,candidate_hash text not null,
 evidence_hash text not null,reason text not null check(reason='review_only_preserve_row'),
 before_task jsonb not null,primary key(owner_id,task_id));
revoke all on rm_recovery_fixture.holds from public;
create function rm_recovery_fixture.uid(n integer) returns uuid language sql immutable as $$
 select ('a4200000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
create function rm_recovery_fixture.addr(n integer) returns jsonb language sql immutable as $$
 select jsonb_build_object('board_id','fixture','item_key','app:fixture','sub_id',n::text,'opaque',jsonb_build_object('version',1))
$$;
insert into auth.users values (rm_recovery_fixture.uid(1),now(),false),(rm_recovery_fixture.uid(2),now(),false);
insert into public.roadmap_tasks(id,user_id,parent_id,title,kind,position,tags,created_at,updated_at)
select rm_recovery_fixture.uid(n),rm_recovery_fixture.uid(1),null,title,'group',pos,tags,'2026-01-01Z','2026-01-01Z'
from (values(10,'DX Engineer fixture',0,array['dx']),(11,'DX Engineer other',0,array[]::text[]),
(12,'Languages fixture',1,array['lang']),(13,'Languages other',1,array[]::text[])) x(n,title,pos,tags);
-- 241 authoritative links and 69 tagged unlinked tasks; 298 ordinary records; 4 roots = 612.
insert into public.roadmap_tasks(id,user_id,parent_id,title,kind,position,tags,created_at,updated_at)
select rm_recovery_fixture.uid(1000+n),rm_recovery_fixture.uid(1),rm_recovery_fixture.uid(case when n<=229 then 10 else 12 end),
 case when n=1 then 'Synthetic original pair' else 'Synthetic linked '||n end,'task',n,
 array['wf',case when n<=229 then 'dx' else 'lang' end],
 '2026-01-02 12:00:00Z'::timestamptz+n*interval '10 seconds','2026-01-02 12:00:00Z'::timestamptz+n*interval '10 seconds'
from generate_series(1,241) n;
insert into public.roadmap_tasks(id,user_id,parent_id,title,kind,position,tags,created_at,updated_at)
select rm_recovery_fixture.uid(2000+n),rm_recovery_fixture.uid(1),rm_recovery_fixture.uid(case when n<=54 then 10 else 11 end),
 case when n=1 then 'Synthetic original pair' else 'Synthetic unresolved '||n end,'task',n+300,array['wf','dx'],
 '2026-01-02 12:00:00Z'::timestamptz+n*interval '10 seconds'+interval '22 milliseconds',
 '2026-01-02 12:00:00Z'::timestamptz+n*interval '10 seconds'+interval '22 milliseconds'
from generate_series(1,69) n;
insert into public.roadmap_tasks(id,user_id,parent_id,title,kind,position,tags,created_at,updated_at)
select rm_recovery_fixture.uid(3000+n),rm_recovery_fixture.uid(1),rm_recovery_fixture.uid(case when n%2=0 then 11 else 13 end),
 'Synthetic personal '||n,'task',n,array['personal'],'2026-01-01Z','2026-01-01Z' from generate_series(1,298) n;
insert into public.roadmap_tasks(id,user_id,parent_id,title,kind,tags,created_at,updated_at)
values(rm_recovery_fixture.uid(9001),rm_recovery_fixture.uid(2),null,'Other owner synthetic','task',array['wf'],'2026-01-01Z','2026-01-01Z');
insert into public.akatsuki_requests(seq,user_id,from_app,to_app,kind,src_addr,src_clock,payload,status,created_at,delivered_at)
select n,rm_recovery_fixture.uid(1),'wf','rm','task.upsert',rm_recovery_fixture.addr(n),'clock-'||n,
 jsonb_build_object('title',t.title,'done',false),'delivered',t.created_at-interval '1 second',t.created_at+interval '1 second'
from generate_series(1,241) n join public.roadmap_tasks t on t.id=rm_recovery_fixture.uid(1000+n);
insert into public.akatsuki_links(id,user_id,a_app,a_addr,a_clock,b_app,b_addr,kind,seq)
select rm_recovery_fixture.uid(4000+n),rm_recovery_fixture.uid(1),'wf',rm_recovery_fixture.addr(n),'clock-'||n,'rm',
 jsonb_build_object('id',rm_recovery_fixture.uid(1000+n)),'task.upsert',n from generate_series(1,241) n;
-- Unrelated history must survive, including a resource attached to a linked task.
insert into public.roadmap_task_resources values(rm_recovery_fixture.uid(6001),rm_recovery_fixture.uid(1),rm_recovery_fixture.uid(1002));
insert into public.roadmap_study_sessions values(rm_recovery_fixture.uid(6002),rm_recovery_fixture.uid(1),rm_recovery_fixture.uid(1002));
insert into public.roadmap_daily_logs values(rm_recovery_fixture.uid(6003),rm_recovery_fixture.uid(1),rm_recovery_fixture.uid(3001));
insert into public.roadmap_suggestions values(rm_recovery_fixture.uid(6004),rm_recovery_fixture.uid(1),rm_recovery_fixture.uid(1002),rm_recovery_fixture.addr(2));
insert into public.roadmap_suggestion_answers values(rm_recovery_fixture.uid(6005),rm_recovery_fixture.uid(1),rm_recovery_fixture.uid(6004));
insert into public.akatsuki_tasks values(rm_recovery_fixture.uid(6006),rm_recovery_fixture.uid(1),'rm','task:'||rm_recovery_fixture.uid(3001)::text);
insert into public.akatsuki_task_events values(rm_recovery_fixture.uid(6007),rm_recovery_fixture.uid(1),rm_recovery_fixture.uid(6006));
