-- RM-A3C: catalog-only qualification of candidate 21B and prerequisite 09.
-- No production data, Auth rows, RPC execution or writes. Not an installation.
-- Pins: Commonplace b1c1ddd7f4aebad149db14ea7e7c7cd68b197672
-- 21B blob 7db520fbf97629ae2981243d2924e752517d8ab2; 09 blob ae41cc64e45382dd1e95bcdcb385ae66d06ed08d.
begin transaction read only;
set local search_path=pg_catalog,public;
set local statement_timeout='20s';
set local lock_timeout='2s';

with audio as (
 select (select count(*) from pg_trigger
         where tgrelid=to_regclass('public.akatsuki_requests') and not tgisinternal) as trigger_count,
        exists(select from pg_trigger t join pg_proc p on p.oid=t.tgfoid
     where t.tgrelid=to_regclass('public.akatsuki_requests') and t.tgname='akatsuki_audio_enqueue' and not t.tgisinternal
     and t.tgenabled='O' and t.tgtype=5 and t.tgnargs=0 and t.tgconstraint=0
     and t.tgattr::text='' and t.tgoldtable is null and t.tgnewtable is null
     and replace(pg_get_triggerdef(t.oid,false),'public.','')=
      'CREATE TRIGGER akatsuki_audio_enqueue AFTER INSERT ON akatsuki_requests FOR EACH ROW WHEN ((new.kind = ''audio.wanted''::text)) EXECUTE FUNCTION akatsuki_audio_enqueue()'
     and p.oid=to_regprocedure('public.akatsuki_audio_enqueue()')
     and p.prorettype='trigger'::regtype and p.prokind='f' and p.pronargs=0
     and p.prolang=(select oid from pg_language where lanname='plpgsql')
     and p.prosecdef and p.provolatile='v' and not p.proisstrict and not p.proleakproof
     and pg_get_userbyid(p.proowner)='postgres' and p.proconfig=array['search_path=public, pg_temp']
     and replace(p.prosrc,chr(13),'')=$r019body$
declare
  v_voice text; v_rate text; v_fmt text; v_n int;
begin
  if new.kind <> 'audio.wanted' or new.to_app <> 'tts' then return new; end if;
  v_n := jsonb_array_length(coalesce(new.payload->'items','[]'));
  if v_n > 2000 then perform akatsuki_fail('AK110','too_large', format('audio.wanted has %s items — max 2000 per request', v_n)); end if;

  select coalesce(new.payload->>'voice', vo.schema->'values'->(new.payload->>'lang')->>'default')
    into v_voice from akatsuki_vocab vo where vo.user_id = new.user_id and vo.ns = 'enum' and vo.id = 'tts_voice';
  if v_voice is null then perform akatsuki_fail('AK102','missing_field', format('no voice for lang %s', new.payload->>'lang')); end if;
  v_rate := coalesce(new.payload->>'rate', '-15%');
  v_fmt  := coalesce(new.payload->>'format', 'audio-24khz-48kbitrate-mono-mp3');

  insert into akatsuki_audio as a (lang, key, text, kind, voice, rate, format, user_id, req_seq)
  select new.payload->>'lang', i->>'key', normalize(i->>'text', NFC), coalesce(i->>'kind','word'), v_voice, v_rate, v_fmt, new.user_id, new.seq
    from jsonb_array_elements(new.payload->'items') i
   where coalesce(i->>'key','') <> '' and coalesce(i->>'text','') <> ''
  on conflict (lang, key) do update set
    text = excluded.text, kind = excluded.kind, voice = excluded.voice, rate = excluded.rate, format = excluded.format,
    req_seq = excluded.req_seq, status = 'wanted', attempts = 0, error = null, updated_at = now()
  where a.status = 'failed'
     or (a.text, a.voice, a.rate, a.format) is distinct from (excluded.text, excluded.voice, excluded.rate, excluded.format);

  update akatsuki_requests set status = 'delivered', delivered_at = now() where seq = new.seq;
  return new;
end $r019body$) as exact_binding
), source09(tbl,columns_hash,constraints_hash,triggers_hash) as (values
  ('roadmap_comparison_items','54d4f2d38ae629988167dd5d497ee964','ed406382c846791c85d72df89187729f','d41d8cd98f00b204e9800998ecf8427e'),
  ('roadmap_comparisons','23cf4cc592896be9cf6e2dbee91fecd0','2b029d0030c87d14881cf5e72574ce42','f5efbcc55954f28e1738bff0663ea610'),
  ('roadmap_contexts_map','36cdda469a1bf446b8a083ca22949ad6','b6c1c25099513e961bd03bbae9223984','d41d8cd98f00b204e9800998ecf8427e'),
  ('roadmap_daily_logs','526f5c0e42d4801502ad3886c5030261','445db7ae20cf40999212dbdbdb199aa0','d41d8cd98f00b204e9800998ecf8427e'),
  ('roadmap_projects','d31efaf7a17d9b1d6a38ef616246e021','37c7e1aef624335aeb7badeb1d29b5a0','99b96f8c986e69acf010c05c5b5fb672'),
  ('roadmap_role_locations','738367c7551adef8c774e1539afc0b1d','bf144f8a2b25e7771ab3a0433c13272a','d41d8cd98f00b204e9800998ecf8427e'),
  ('roadmap_roles','c1cc6d631eb1575c5db354779f7eaa17','7a46e12181d50f4f6973ade4305c2646','e1a11ba7fc3a39a9a799b08f0c5fb340'),
  ('roadmap_suggestion_answers','e97bf4bcd99712b857be4f3cba7b0845','1f0bff451b876cbb35e5eb283609c54c','d41d8cd98f00b204e9800998ecf8427e'),
  ('roadmap_suggestions','96815abf3a89c8c717c69c3c9a736dd2','48669088787f91d889489956fc96ea6d','d41d8cd98f00b204e9800998ecf8427e'),
  ('roadmap_task_resources','2ad4803976b1ea3cb31bc384b6073c8c','13cc17d742e43e0d5bbc555e1dd6ec16','d41d8cd98f00b204e9800998ecf8427e'),
  ('roadmap_user_settings','406dc0e7802199f570fe69c9be3d45e6','6612049f3686faf63bde4f80c441106b','1472d60cf869a4498b21c6c33ec6ed66')
), actual09 as (
 select s.*,to_regclass(format('public.%I',s.tbl)) as relation from source09 s
), verified09 as (
 select s.tbl, s.relation is not null as present,
  (select md5(string_agg(a.attname||':'||format_type(a.atttypid,a.atttypmod)||':'||a.attnotnull||':'||
   coalesce(pg_get_expr(d.adbin,d.adrelid),'')||':'||a.attidentity::text,E'\n' order by a.attnum))
   from pg_attribute a left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
   where a.attrelid=s.relation and a.attnum>0 and not a.attisdropped) is not distinct from s.columns_hash as columns_match,
  (select md5(string_agg(conname||':'||pg_get_constraintdef(oid)||':'||convalidated,E'\n' order by conname))
   from pg_constraint where conrelid=s.relation) is not distinct from s.constraints_hash as constraints_match,
  (select md5(coalesce(string_agg(tgname||':'||pg_get_triggerdef(oid)||':'||tgenabled::text,E'\n' order by tgname),''))
   from pg_trigger where tgrelid=s.relation and not tgisinternal) is not distinct from s.triggers_hash as triggers_match,
  exists(select from pg_class where oid=s.relation and relkind='r' and relrowsecurity
    and pg_get_userbyid(relowner)='postgres') as owned_rls_table,
  ((select count(*) from pg_policies where schemaname='public' and tablename=s.tbl)=1
   and exists(select from pg_policies where schemaname='public' and tablename=s.tbl
    and cmd='ALL' and roles='{authenticated}' and permissive='PERMISSIVE'
    and qual='(user_id = auth.uid())' and with_check=qual)) as owner_policy_match
 from actual09 s
), routine_pins(signature,body_hash) as (values
 ('public.roadmap_start_session(uuid,text,text)','28491d7335aeefe874e6167b984c57ad'),
 ('public.roadmap_complete_session(uuid,text,text,integer,jsonb,text)','4f1fbfe95c409b88a6e17f3e080c3c9e'),
 ('public.roadmap_save_comparison(jsonb)','c97af579e4426bddda51449b3251027a'),
 ('public.roadmap_set_updated_at()','9b1889f56258bf9d6554213c05019c76')
), routine_report as (
 select r.signature,p.oid is not null as present,
  md5(replace(p.prosrc,E'\r\n',E'\n')) is not distinct from r.body_hash as body_match,
  pg_get_userbyid(p.proowner) as owner,p.prosecdef as security_definer,p.proconfig as settings,
  format_type(p.prorettype,null) as result_type
 from routine_pins r left join pg_proc p on p.oid=to_regprocedure(r.signature)
), private_dependencies(name) as (values
 ('ga_private.owner_links'),('ga_private.roadmap_control'),('ga_private.roadmap_creation_ids'),
 ('ga_private.roadmap_creation_receipts'),('ga_private.roadmap_mirror_access'),('ga_private.roadmap_mirror_pairs'),
 ('ga_private.roadmap_mirror_receipts'),('ga_private.roadmap_completion_access'),
 ('ga_private.roadmap_hub_access'),('ga_private.roadmap_hub_received'),('ga_private.roadmap_hub_acknowledged')
), foundation_references(name) as (values
 ('public.code_sensei_users'),('public.healthlog_visits_old'),('public.healthlog_clinics_old'),
 ('public.healthlog_dose_logs_old'),('public.authentication_mode_user_roles')
), protected(name) as (values ('roadmap_tasks'),('akatsuki_requests'),('akatsuki_links'),('akatsuki_cursors')
), protected_report as (
 select n.name,c.oid is not null as present,
  coalesce(c.relkind='r' and c.relpersistence='p' and not c.relispartition and c.relrowsecurity
    and not c.relforcerowsecurity and pg_get_userbyid(c.relowner)='postgres',false) as plain_owned_rls_table,
  exists(select from pg_inherits i where i.inhrelid=c.oid or i.inhparent=c.oid) as has_inheritance,
  exists(select from pg_rewrite w where w.ev_class=c.oid) as has_rewrite,
  coalesce((select jsonb_agg(jsonb_build_object('name',t.tgname,'enabled',t.tgenabled,'definition',pg_get_triggerdef(t.oid)) order by t.tgname)
   from pg_trigger t where t.tgrelid=c.oid and not t.tgisinternal),'[]'::jsonb) as triggers
 from protected n left join pg_class c on c.oid=to_regclass(format('public.%I',n.name))
)
select jsonb_build_object(
 'report','RM-A3C-21B-catalog-v1','transaction_read_only',current_setting('transaction_read_only'),
 'observed_at',statement_timestamp(),'server_version',current_setting('server_version'),
 'postgres_executor',current_user='postgres',
 'audio', (select jsonb_build_object('trigger_count',trigger_count,'exact_binding_and_body',exact_binding,
  'matches_21b_audio_guard',trigger_count=1 and exact_binding) from audio),
 'browser_role_shape_matches',(select count(*)=2 from pg_roles where rolname in ('anon','authenticated')
  and not rolsuper and not rolbypassrls and not rolcreaterole and not rolcreatedb and not rolreplication and not rolcanlogin),
 'browser_roles_have_membership',exists(select from pg_auth_members m join pg_roles p on p.oid=m.member
  where p.rolname in ('anon','authenticated')),
 'candidate09_tables',(select jsonb_agg(to_jsonb(s) order by tbl) from verified09 s),
 'routine_pins',(select jsonb_agg(to_jsonb(s) order by signature) from routine_report s),
 'foundation_schema_present',to_regnamespace('ga_private') is not null,
 'foundation_references',(select jsonb_object_agg(name,to_regclass(name) is not null) from foundation_references),
 'budget_routine_present',to_regprocedure('public.akatsuki_fn_budget_take(text,integer)') is not null,
 'private_dependencies',(select jsonb_object_agg(name,to_regclass(name) is not null) from private_dependencies),
 'protected_tables',(select jsonb_agg(to_jsonb(p) order by name) from protected_report p),
 'ready_to_install',false,
 'note','Catalog evidence only; owner reconciliation, prerequisite qualification, coordinated client deployment and explicit approval are separate.'
) as rm_a3c_catalog;
rollback;
