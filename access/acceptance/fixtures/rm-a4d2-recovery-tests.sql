-- Synthetic CI only; use psql -v ON_ERROR_STOP=1 against roadmap_recovery_fixture.
set timezone='UTC';
set datestyle='ISO,YMD';
set statement_timeout='30s';
set lock_timeout='2s';
create temp table rehearsal_input as select
 rm_recovery_fixture.uid(1) owner_id,rm_recovery_fixture.uid(1001) anchor_id,rm_recovery_fixture.uid(2001) candidate_id,
 rm_recovery_fixture.uid(4001) link_id,1::bigint seq,rm_recovery_fixture.addr(1) addr,
 (select rm_recovery_fixture.digest(to_jsonb(t)) from public.roadmap_tasks t where t.id=rm_recovery_fixture.uid(2001)) candidate_hash,
 rm_recovery_fixture.digest(rm_recovery_fixture.protected_snapshot()) evidence_hash,rm_recovery_fixture.catalog_fingerprint() catalog_hash;
create function pg_temp.apply_hold() returns text language sql as $$
 select rm_recovery_fixture.prepare_hold(owner_id,anchor_id,candidate_id,link_id,seq,addr,candidate_hash,evidence_hash,catalog_hash) from rehearsal_input
$$;
create function pg_temp.release_hold() returns text language sql as $$
 select rm_recovery_fixture.release_hold(owner_id,candidate_id,candidate_hash,evidence_hash) from rehearsal_input
$$;
create function pg_temp.assert_base(expected_holds int) returns void language plpgsql as $$
begin
 if (select count(*) from rm_recovery_fixture.holds)<>expected_holds
 or (select count(*) from public.roadmap_tasks where user_id=rm_recovery_fixture.uid(1))<>612
 or (select count(*) from public.roadmap_tasks where user_id=rm_recovery_fixture.uid(1) and kind='group' and parent_id is null)<>4
 or (select count(*) from public.akatsuki_links where user_id=rm_recovery_fixture.uid(1))<>241
 or (select count(*) from public.roadmap_tasks t where t.user_id=rm_recovery_fixture.uid(1) and t.tags&&array['wf','orphaned','wf-orphan'] and not exists(select from public.akatsuki_links l where l.user_id=t.user_id and l.b_addr=jsonb_build_object('id',t.id)))<>69
 or rm_recovery_fixture.digest(rm_recovery_fixture.protected_snapshot()) is distinct from (select evidence_hash from rehearsal_input)
 then raise exception 'protected state or hold count differs';end if;
end$$;
-- Transaction abort removes the tentative marker without touching any protected row.
begin;
select pg_temp.apply_hold();
select pg_temp.assert_base(1);
rollback;
select pg_temp.assert_base(0);
-- Commit a synthetic marker, verify exact before image, then release it separately.
begin;
select pg_temp.apply_hold();
select pg_temp.assert_base(1);
do $$begin
 if not exists(select from rm_recovery_fixture.holds h join public.roadmap_tasks t on t.id=h.task_id and t.user_id=h.owner_id where h.before_task=to_jsonb(t) and h.reason='review_only_preserve_row')
 then raise exception 'incorrect before image';end if;
end$$;
commit;
select pg_temp.assert_base(1);
-- Refuse release when the protected state has changed; retain marker.
begin;
update public.roadmap_tasks set title='Synthetic drift' where id=rm_recovery_fixture.uid(2001);
do $$begin
 begin perform pg_temp.release_hold();raise exception 'unexpected release';
 exception when others then if sqlerrm<>'HOLD_RELEASE_DRIFT' then raise;end if;end;
 if (select count(*) from rm_recovery_fixture.holds)<>1 then raise exception 'marker lost';end if;
end$$;
rollback;
begin;
select pg_temp.release_hold();
select pg_temp.assert_base(0);
commit;
select pg_temp.assert_base(0);
-- Each refusal runs in a disposable nested transaction and must not add any marker.
do $$
declare mode text; wanted text; i record;
begin
 select * into i from rehearsal_input;
 foreach mode in array array['foreign_owner','wrong_anchor','partial_address','stale_hash','candidate_edit','dependency','foreign_dependency','native_reminder','study_event','candidate_link','newer_event','address_variant','unknown_fk','scope_drift'] loop
  wanted:=case mode when 'foreign_owner' then 'HOLD_CANDIDATE' when 'wrong_anchor' then 'HOLD_EXACT_LINK_EVENT'
    when 'partial_address' then 'HOLD_EXACT_LINK_EVENT' when 'stale_hash' then 'HOLD_SNAPSHOT_DRIFT'
    when 'candidate_edit' then 'HOLD_CANDIDATE_METADATA' when 'dependency' then 'HOLD_DEPENDENCY'
    when 'foreign_dependency' then 'HOLD_DEPENDENCY' when 'native_reminder' then 'HOLD_DEPENDENCY'
    when 'study_event' then 'HOLD_DEPENDENCY' when 'candidate_link' then 'HOLD_LINK_OR_SOURCE_DRIFT'
    when 'newer_event' then 'HOLD_LINK_OR_SOURCE_DRIFT' when 'address_variant' then 'HOLD_LINK_OR_SOURCE_DRIFT'
    when 'unknown_fk' then 'HOLD_CATALOG_DRIFT' when 'scope_drift' then 'HOLD_SCOPE_DRIFT' end;
  begin
   case mode
    when 'foreign_owner' then perform rm_recovery_fixture.prepare_hold(rm_recovery_fixture.uid(2),i.anchor_id,i.candidate_id,i.link_id,i.seq,i.addr,i.candidate_hash,i.evidence_hash,i.catalog_hash);
    when 'wrong_anchor' then perform rm_recovery_fixture.prepare_hold(i.owner_id,rm_recovery_fixture.uid(1002),i.candidate_id,i.link_id,i.seq,i.addr,i.candidate_hash,i.evidence_hash,i.catalog_hash);
    when 'partial_address' then perform rm_recovery_fixture.prepare_hold(i.owner_id,i.anchor_id,i.candidate_id,i.link_id,i.seq,i.addr-'opaque',i.candidate_hash,i.evidence_hash,i.catalog_hash);
    when 'stale_hash' then perform rm_recovery_fixture.prepare_hold(i.owner_id,i.anchor_id,i.candidate_id,i.link_id,i.seq,i.addr,repeat('0',64),i.evidence_hash,i.catalog_hash);
    when 'candidate_edit' then update public.roadmap_tasks set done=true where id=i.candidate_id;perform pg_temp.apply_hold();
    when 'dependency' then insert into public.roadmap_task_resources values(rm_recovery_fixture.uid(9901),i.owner_id,i.candidate_id);perform pg_temp.apply_hold();
    when 'foreign_dependency' then insert into public.roadmap_daily_logs values(rm_recovery_fixture.uid(9901),rm_recovery_fixture.uid(2),i.candidate_id);perform pg_temp.apply_hold();
    when 'native_reminder' then insert into public.akatsuki_tasks values(rm_recovery_fixture.uid(9901),i.owner_id,'rm','task:'||i.candidate_id::text);perform pg_temp.apply_hold();
    when 'study_event' then insert into public.akatsuki_requests(seq,user_id,from_app,to_app,kind,src_addr,payload,status) values(9901,i.owner_id,'study','rm','session.completed','{}',jsonb_build_object('task_id',i.candidate_id),'delivered');perform pg_temp.apply_hold();
    when 'candidate_link' then insert into public.akatsuki_links values(rm_recovery_fixture.uid(9901),i.owner_id,'wf',rm_recovery_fixture.addr(9999),null,'rm',jsonb_build_object('id',i.candidate_id),'task.upsert',9901,null);perform pg_temp.apply_hold();
    when 'newer_event' then insert into public.akatsuki_requests select 9901,user_id,from_app,to_app,kind,src_addr,src_clock,payload,'pending',reply,reply_seq,created_at,null from public.akatsuki_requests where seq=i.seq;perform pg_temp.apply_hold();
    when 'address_variant' then insert into public.akatsuki_requests select 9901,user_id,from_app,to_app,kind,src_addr||'{"opaque":{"version":2}}'::jsonb,src_clock,payload,status,reply,reply_seq,created_at,delivered_at from public.akatsuki_requests where seq=i.seq;perform pg_temp.apply_hold();
    when 'unknown_fk' then create table public.unknown_fixture_reference(id uuid references public.roadmap_tasks(id));perform pg_temp.apply_hold();
    when 'scope_drift' then insert into public.roadmap_tasks(id,user_id,title,kind,tags,created_at,updated_at) values(rm_recovery_fixture.uid(9901),i.owner_id,'New synthetic row','task','{}',now(),now());perform pg_temp.apply_hold();
   end case;
   raise exception 'unexpected recovery success: %',mode;
  exception when others then
   if sqlerrm<>wanted then raise exception 'case % expected %, got %',mode,wanted,sqlerrm;end if;
  end;
  perform pg_temp.assert_base(0);
 end loop;
end$$;
select pg_temp.assert_base(0);
-- Duplicate apply and wrong release identity also fail without modifying protected state.
begin;
select pg_temp.apply_hold();
do $$begin
 begin perform pg_temp.apply_hold();raise exception 'unexpected duplicate hold';
 exception when others then if sqlerrm<>'HOLD_ALREADY_EXISTS' then raise;end if;end;
 begin perform rm_recovery_fixture.release_hold(rm_recovery_fixture.uid(2),rm_recovery_fixture.uid(2001),repeat('0',64),repeat('0',64));raise exception 'unexpected foreign release';
 exception when others then if sqlerrm<>'HOLD_RELEASE_IDENTITY' then raise;end if;end;
end$$;
select pg_temp.assert_base(1);
rollback;
select pg_temp.assert_base(0);
select 'RM-A4D2 disposable hold/abort/commit/release, exact identity, 14 refusal cases, all protected records unchanged PASS';
