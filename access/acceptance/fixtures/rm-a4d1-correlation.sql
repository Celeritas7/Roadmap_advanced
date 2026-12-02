-- Disposable PostgreSQL fixture only. No live IDs.
create schema auth;
create table auth.users(id uuid primary key,email_confirmed_at timestamptz,is_anonymous boolean);
create table public.roadmap_tasks(id uuid primary key,user_id uuid,parent_id uuid,title text,kind text,
 tags text[],created_at timestamptz,updated_at timestamptz,done boolean default false,streak int default 0,streak_day date);
create table public.akatsuki_links(id uuid primary key,user_id uuid,a_app text,b_app text,kind text,a_addr jsonb,b_addr jsonb,
 seq bigint,a_clock text,orphaned_at timestamptz);
create table public.akatsuki_requests(seq bigint primary key,user_id uuid,from_app text,to_app text,kind text,src_addr jsonb,
 src_clock text,status text,payload jsonb,created_at timestamptz,delivered_at timestamptz,reply jsonb,reply_seq bigint);
insert into auth.users values ('a4100000-0000-4000-8000-000000000001',now(),false),('a4100000-0000-4000-8000-000000000002',now(),false);
-- Linked targets 10/11/12; unlinked 20/21/22/23. 20 renamed target, 21 different tags,
-- 22 multiple nearby sources, 23 same title far away (no attribution).
insert into public.roadmap_tasks(id,user_id,parent_id,title,kind,tags,created_at,updated_at)
select ('a4100000-0000-4000-8000-000000000'||lpad(n::text,3,'0'))::uuid,
 'a4100000-0000-4000-8000-000000000001'::uuid,null,title,'task',tags,stamp::timestamptz,stamp::timestamptz
from (values
 (10,'RENAMED_PRIVATE',array['wf','dx'],'2026-01-01 12:00:00Z'),
 (11,'OTHER_PRIVATE',array['wf','dx'],'2026-01-01 12:00:10Z'),
 (12,'OTHER_PRIVATE',array['wf','dx'],'2026-01-01 12:00:10.5Z'),
 (20,'HISTORIC_PRIVATE',array['wf','dx'],'2026-01-01 12:00:00.022Z'),
 (21,'OTHER_PRIVATE',array['wf','dx','parked'],'2026-01-01 12:00:09.1Z'),
 (22,'OTHER_PRIVATE',array['wf','dx'],'2026-01-01 12:00:10.2Z'),
 (23,'HISTORIC_PRIVATE',array['wf','dx'],'2026-01-02 12:00:00Z')
) as x(n,title,tags,stamp);
insert into public.roadmap_tasks values ('a4100000-0000-4000-8000-000000000099','a4100000-0000-4000-8000-000000000002',null,'FOREIGN_PRIVATE','task','{wf,dx}',now(),now(),false,0,null);
insert into public.akatsuki_requests(seq,user_id,from_app,to_app,kind,src_addr,src_clock,status,payload,created_at,delivered_at)
select seq,'a4100000-0000-4000-8000-000000000001','wf','rm','task.upsert',
 jsonb_build_object('board_id','fixture','item_key','app:fixture','sub_id',sub,'opaque',jsonb_build_object('version',1)),
 'clock','delivered',jsonb_build_object('title',title),start_at::timestamptz,end_at::timestamptz
from (values
 (100,'a','HISTORIC_PRIVATE','2026-01-01 11:59:59Z','2026-01-01 12:00:00.1Z'),
 (101,'a','RENAMED_PRIVATE','2026-01-01 13:00:00Z','2026-01-01 13:00:01Z'),
 (102,'b','OTHER_PRIVATE','2026-01-01 12:00:09Z','2026-01-01 12:00:10.1Z'),
 (103,'c','OTHER_PRIVATE','2026-01-01 12:00:10.4Z','2026-01-01 12:00:10.6Z')
) as x(seq,sub,title,start_at,end_at);
insert into public.akatsuki_links(id,user_id,a_app,b_app,kind,a_addr,b_addr,seq,a_clock)
select ('a4100000-0000-4000-8000-000000000'||lpad(n::text,3,'0'))::uuid,q.user_id,'wf','rm','task.upsert',q.src_addr,
 jsonb_build_object('id',('a4100000-0000-4000-8000-000000000'||lpad(t::text,3,'0'))::uuid),q.seq,q.src_clock
from (values (40,10,101),(41,11,102),(42,12,103)) x(n,t,s) join public.akatsuki_requests q on q.seq=x.s;
