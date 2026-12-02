-- Synthetic-only fixture. Never use on General_apps.
create schema auth;
create table auth.users(id uuid primary key,email_confirmed_at timestamptz,is_anonymous boolean);
create table public.roadmap_tasks(id uuid primary key,user_id uuid,parent_id uuid references public.roadmap_tasks(id),
 title text not null,kind text not null,position int default 0,expanded bool default true,tags text[] not null default '{}',
 done bool default false,streak int default 0,streak_day date,created_at timestamptz default now(),updated_at timestamptz default now());
create table public.akatsuki_requests(seq bigint primary key,user_id uuid,from_app text,to_app text,kind text,status text,src_addr jsonb,payload jsonb,reply jsonb,reply_seq bigint);
create table public.akatsuki_links(id uuid primary key,user_id uuid,a_app text,b_app text,kind text,a_addr jsonb,b_addr jsonb,seq bigint,orphaned_at timestamptz);
create table public.roadmap_daily_logs(task_id uuid references public.roadmap_tasks(id));
create table public.roadmap_study_sessions(task_id uuid references public.roadmap_tasks(id));
create table public.roadmap_task_resources(task_id uuid references public.roadmap_tasks(id));
create table public.roadmap_comparisons(id uuid primary key,task_id uuid references public.roadmap_tasks(id));
create table public.roadmap_comparison_items(comparison_id uuid references public.roadmap_comparisons(id));
create table public.roadmap_suggestions(id text primary key,user_id uuid,rm_task_id uuid references public.roadmap_tasks(id));
create table public.roadmap_suggestion_answers(suggestion_id text,user_id uuid);
create table public.akatsuki_tasks(user_id uuid,source_app text,source_task_id text);
insert into auth.users values
 ('a4000000-0000-4000-8000-000000000001',now(),false),
 ('a4000000-0000-4000-8000-000000000002',now(),false);
insert into public.roadmap_tasks(id,user_id,parent_id,title,kind,tags) values
 ('a4000000-0000-4000-8000-000000000010','a4000000-0000-4000-8000-000000000001',null,'DX Engineer fixture','group','{dx}'),
 ('a4000000-0000-4000-8000-000000000011','a4000000-0000-4000-8000-000000000001',null,'DX Engineer personal fixture','group','{}'),
 ('a4000000-0000-4000-8000-000000000020','a4000000-0000-4000-8000-000000000001',null,'Study fixture','group','{lang}'),
 ('a4000000-0000-4000-8000-000000000021','a4000000-0000-4000-8000-000000000001',null,'Languages fixture','group','{lang,wf}'),
 ('a4000000-0000-4000-8000-000000000030','a4000000-0000-4000-8000-000000000001','a4000000-0000-4000-8000-000000000010','PRIVATE_ANCHOR_TITLE','task','{dx,wf}'),
 ('a4000000-0000-4000-8000-000000000031','a4000000-0000-4000-8000-000000000001','a4000000-0000-4000-8000-000000000011','PRIVATE_NESTED_GROUP','group','{}'),
 ('a4000000-0000-4000-8000-000000000032','a4000000-0000-4000-8000-000000000001','a4000000-0000-4000-8000-000000000031','PRIVATE_PERSONAL_TITLE','task','{personal}'),
 ('a4000000-0000-4000-8000-000000000033','a4000000-0000-4000-8000-000000000001','a4000000-0000-4000-8000-000000000020','PRIVATE_DUP_TITLE','task','{lang,wf}'),
 ('a4000000-0000-4000-8000-000000000040','a4000000-0000-4000-8000-000000000002',null,'DX Engineer OTHER_OWNER_ROOT','group','{dx}'),
 ('a4000000-0000-4000-8000-000000000041','a4000000-0000-4000-8000-000000000002','a4000000-0000-4000-8000-000000000011','OTHER_OWNER_CHILD','task','{}');
insert into public.akatsuki_requests(seq,user_id,from_app,to_app,kind,status,src_addr,payload) values
 (11,'a4000000-0000-4000-8000-000000000001','wf','rm','task.upsert','delivered',
 '{"board_id":"fixture","item_key":"app:fixture","sub_id":"fixture"}','{"title":"PRIVATE_PAYLOAD"}');
insert into public.akatsuki_links(id,user_id,a_app,b_app,kind,a_addr,b_addr,seq) values
 ('a4000000-0000-4000-8000-000000000050','a4000000-0000-4000-8000-000000000001','wf','rm','task.upsert',
 '{"board_id":"fixture","item_key":"app:fixture","sub_id":"fixture"}','{"id":"a4000000-0000-4000-8000-000000000030"}',11),
 ('a4000000-0000-4000-8000-000000000051','a4000000-0000-4000-8000-000000000002','wf','rm','task.upsert',
 '{"board_id":"foreign"}','{"id":"a4000000-0000-4000-8000-000000000032"}',999);
update public.roadmap_tasks set done=true,streak=3,streak_day='2026-01-01' where id='a4000000-0000-4000-8000-000000000032';
insert into public.roadmap_daily_logs values ('a4000000-0000-4000-8000-000000000032');
insert into public.roadmap_study_sessions values ('a4000000-0000-4000-8000-000000000032');
insert into public.roadmap_task_resources values ('a4000000-0000-4000-8000-000000000032');
insert into public.roadmap_comparisons values ('a4000000-0000-4000-8000-000000000060','a4000000-0000-4000-8000-000000000032');
insert into public.roadmap_comparison_items values ('a4000000-0000-4000-8000-000000000060');
insert into public.roadmap_suggestions values ('synthetic','a4000000-0000-4000-8000-000000000001','a4000000-0000-4000-8000-000000000032');
insert into public.roadmap_suggestion_answers values ('synthetic','a4000000-0000-4000-8000-000000000001');
insert into public.akatsuki_tasks values ('a4000000-0000-4000-8000-000000000001','rm','task:a4000000-0000-4000-8000-000000000032');
