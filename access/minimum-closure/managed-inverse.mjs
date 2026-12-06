// Exact additive inverse, only for the fresh network-isolated comparison.
// It deliberately refuses any admitted source, pair, permit, root or receipt.
// Production recovery must additionally bind legacy inverses, the actual catalog,
// quiescence, all new data and installed metadata. Never use this as production SQL.
export const inverseSql = `begin;
set local search_path='';
set local lock_timeout='3s';
set local statement_timeout='30s';
do $guard$ begin
 if current_database()<>'rm_min_fixture' or current_user<>'postgres' or session_user<>'postgres'
 or current_setting('server_version_num')::int<>170006
 or current_setting('rm_min.fixture',true) is distinct from 'synthetic-only'
 then raise exception 'RM_MANAGED_INVERSE_DISPOSABLE_ONLY';end if;
end $guard$;
lock table ga_private.rm_min_roots,ga_private.rm_min_sources,ga_private.rm_min_permits,
 ga_private.rm_min_pairs,ga_private.rm_min_receipts in access exclusive mode;
do $guard$ begin
 if exists(select from ga_private.rm_min_roots) or exists(select from ga_private.rm_min_sources)
 or exists(select from ga_private.rm_min_permits) or exists(select from ga_private.rm_min_pairs)
 or exists(select from ga_private.rm_min_receipts)
 then raise exception 'RM_MANAGED_INVERSE_NONEMPTY';end if;
end $guard$;
drop trigger rm_min_fence on public.roadmap_tasks restrict;
drop trigger rm_min_fence on public.akatsuki_links restrict;
drop trigger rm_min_fence on public.akatsuki_requests restrict;
drop trigger rm_min_truncate on public.roadmap_tasks restrict;
drop trigger rm_min_truncate on public.akatsuki_links restrict;
drop trigger rm_min_truncate on public.akatsuki_requests restrict;
drop trigger rm_min_truncate on public.akatsuki_cursors restrict;
drop policy rm_min_owner on public.roadmap_tasks restrict;
drop policy rm_min_owner on public.akatsuki_links restrict;
drop policy rm_min_owner on public.akatsuki_requests restrict;
drop policy rm_min_owner on public.akatsuki_cursors restrict;
drop policy rm_min_owner on ga_private.rm_min_roots restrict;
drop policy rm_min_owner on ga_private.rm_min_sources restrict;
drop policy rm_min_owner on ga_private.rm_min_permits restrict;
drop policy rm_min_owner on ga_private.rm_min_pairs restrict;
drop policy rm_min_owner on ga_private.rm_min_receipts restrict;
drop function ga_private.rm_min_fence() restrict;
drop function ga_private.rm_min_protected(uuid) restrict;
grant rm_min_writer to postgres with set true, inherit false granted by postgres;
set local role rm_min_writer;
drop function public.ga_roadmap_stream_next() restrict;
drop function public.ga_roadmap_ack_task_event(bigint) restrict;
drop function public.ga_roadmap_receive_task_event(bigint) restrict;
drop function ga_private.rm_min_validate(uuid,bigint) restrict;
drop function ga_private.rm_min_actor() restrict;
reset role;
revoke rm_min_writer from postgres granted by postgres;
drop table ga_private.rm_min_receipts restrict;
drop table ga_private.rm_min_pairs restrict;
drop table ga_private.rm_min_permits restrict;
drop table ga_private.rm_min_sources restrict;
drop table ga_private.rm_min_roots restrict;
drop function ga_private.rm_min_review_guard() restrict;
drop function ga_private.rm_min_request_actor() restrict;
drop schema ga_private restrict;
revoke select,insert,update on public.roadmap_tasks,public.akatsuki_links,public.akatsuki_requests,public.akatsuki_cursors from rm_min_writer restrict;
revoke usage on schema public from rm_min_writer restrict;
drop role rm_min_writer;
commit;`;
