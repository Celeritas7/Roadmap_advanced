// Synthetic package preservation witnesses. No catalog is read by this module.
// Normalize only the explicit new component scope; installed-shape guards
// independently check every normalized routine, trigger, policy and grant.
import {candidates} from '../suggestion-containment/acl.mjs';
export const lit=s=>"'"+String(s).replaceAll("'","''")+"'";
const list=a=>a.map(lit).join(',');
export const privateTables=['rm_min_roots','rm_min_sources','rm_min_permits','rm_min_pairs',
 'rm_min_receipts','rm_min_commands','rm_min_suggestion_receipts','rm_wf_server_receipts'];
export const fenceFunctions=[
 ['ga_private.rm_min_suggestion_class(uuid,text,uuid,jsonb)','class','integer',true,['anon','authenticated','service_role','rm_min_writer']],
 ['ga_private.rm_min_answer_class(uuid,text,bigint)','class','integer',true,['anon','authenticated','service_role','rm_min_writer']],
 ['ga_private.rm_min_ordinary_answer_event(uuid,text,bigint,text,text,text,text)','event','boolean',true,['anon','authenticated','service_role']],
 ['ga_private.rm_min_suggestion_checked_effect(uuid,text,text,timestamptz,bigint,text,text)','effect','boolean',false,['rm_min_writer']],
 ['ga_private.rm_min_suggestion_statement_lock()','lock','trigger',true,[]],
 ['ga_private.rm_min_suggestion_row_fence()','fence','trigger',false,[]],
 ['ga_private.rm_min_suggestion_answer_fence()','fence','trigger',false,[]]
];
export const fenceTriggers=[
 ['roadmap_suggestions','rm_min_suggestion_lock','rm_min_suggestion_statement_lock',30],
 ['roadmap_suggestions','rm_min_suggestion_rows','rm_min_suggestion_row_fence',29],
 ['roadmap_suggestions','rm_min_suggestion_no_truncate','rm_min_suggestion_row_fence',34],
 ['roadmap_suggestion_answers','rm_min_answer_lock','rm_min_suggestion_statement_lock',30],
 ['roadmap_suggestion_answers','rm_min_answer_rows','rm_min_suggestion_answer_fence',29],
 ['roadmap_suggestion_answers','rm_min_answer_no_truncate','rm_min_suggestion_answer_fence',34]
];
const journalFunctions=['ga_private.rm_wf_command_identity(public.akatsuki_requests)',
 'ga_private.rm_wf_legacy_fence()','ga_private.rm_wf_flat_plan(jsonb,text,text,jsonb,bigint)',
 'ga_private.rm_wf_apply_command(bigint,text)','public.ga_weekly_focus_apply_roadmap_command(bigint,text)'];
const changed=['ga_private.rm_min_command_journal(uuid,public.akatsuki_requests)',
 'ga_private.rm_min_command_guard(text,public.akatsuki_requests,public.akatsuki_requests)'];
const grantedFunctions=['ga_private.rm_min_request_actor()',
 'ga_private.rm_min_command_matches(uuid,public.akatsuki_requests,uuid)'];
const policies=[
 ['ga_private.rm_min_commands','rm_wf_command_read'],['ga_private.rm_min_sources','rm_wf_source_read'],
 ['ga_private.rm_min_pairs','rm_wf_pair_read'],['ga_private.rm_min_permits','rm_wf_permit_read'],
 ['ga_private.rm_min_receipts','rm_wf_base_receipt_read'],['public.akatsuki_requests','rm_wf_request_read'],
 ['public.weekly_focus_entries','rm_wf_entry_read'],['public.weekly_focus_entries','rm_wf_entry_update']
];
const triggers=[...fenceTriggers,
 ['weekly_focus_entries','rm_wf_legacy_fence'],['weekly_focus_entries','rm_wf_legacy_no_truncate']];
const grantRelations=['ga_private.rm_min_commands','ga_private.rm_min_sources','ga_private.rm_min_pairs',
 'ga_private.rm_min_permits','ga_private.rm_min_receipts','public.akatsuki_requests','public.weekly_focus_entries'];
const publicRows=['roadmap_tasks','roadmap_study_sessions','akatsuki_links','akatsuki_requests','akatsuki_cursors',
 'weekly_focus_entries','roadmap_comparisons','roadmap_comparison_items','roadmap_daily_logs','roadmap_suggestions',
 'roadmap_suggestion_answers','roadmap_task_resources','akatsuki_state','akatsuki_audio'];
const hash=expr=>"encode(sha256(convert_to(("+expr+")::text,'UTF8')),'hex')";
const oids=a=>a.map(s=>'to_regprocedure('+lit(s)+')').join(',');
const userSchema="n.nspname not in ('pg_catalog','information_schema') and n.nspname not like 'pg_toast%' and n.nspname not like 'pg_temp%'";
const acl=(expression,exclude='false',kind="'r'",owner='c.relowner')=>
 "(select coalesce(jsonb_agg(jsonb_build_array(a.grantor,a.grantee,a.privilege_type,a.is_grantable) order by a.grantor,a.grantee,a.privilege_type,a.is_grantable),'[]'::jsonb) from aclexplode(nullif(coalesce("+expression+",acldefault("+kind+","+owner+")),'{}'::aclitem[])) a where not ("+exclude+"))";
// PostgreSQL rejects a zero-dimensional empty array in aclexplode. Columns
// with no explicit ACL have no cells; NULL safely expands to no rows.
const columnAcl=(exclude='false')=>"(select coalesce(jsonb_agg(jsonb_build_array(x.grantor,x.grantee,x.privilege_type,x.is_grantable) order by x.grantor,x.grantee,x.privilege_type,x.is_grantable),'[]'::jsonb) from aclexplode(nullif(a.attacl,'{}'::aclitem[])) x where not ("+exclude+"))";
const receipt="coalesce(to_regclass('ga_private.rm_wf_server_receipts')::oid,0)";
const role="coalesce((select oid from pg_roles where rolname='rm_wf_command_writer'),0)";
const newRoleGrant=alias=>alias+".grantee in (select oid from pg_roles where rolname='rm_wf_command_writer')";
// Full mode is used to compare actual pre/post-inverse state. Normalized mode
// is used around only the new extension, after the old package's own guards.
export function catalogExpression(normalized=false){
 const skipRelation=normalized?'c.oid<>'+receipt:'true';
 const newRoutine=normalized?"not exists(select from unnest(array["+oids([...journalFunctions,...fenceFunctions.map(x=>x[0])])+"]) z where z=p.oid)":'true';
 const procBody=normalized?"case when p.oid in ("+oids(changed)+") then to_jsonb(p)-array['prosrc','proacl'] else to_jsonb(p)-'proacl' end":"to_jsonb(p)-'proacl'";
 const procAcl=acl('p.proacl',normalized?"p.oid in ("+oids(grantedFunctions)+") and "+newRoleGrant('a'):'false',"'f'",'p.proowner');
 const removedCells=candidates.map(c=>"(n.nspname='public' and c.relname="+lit(c.relation)+" and a.grantee="+lit(c.role)+"::regrole and a.grantor='postgres'::regrole and a.privilege_type="+lit(c.privilege)+" and not a.is_grantable)").join(' or ');
 const relRemove=normalized?"((n.nspname||'.'||c.relname) in ("+list(grantRelations)+") and "+newRoleGrant('a')+") or ("+removedCells+")":'false';
 const colRemove=normalized?"n.nspname='public' and c.relname='weekly_focus_entries' and a.attname in ('payload','updated_at') and "+newRoleGrant('x'):'false';
 const policySkip=normalized?policies.map(([t,p])=>"(p.polrelid=to_regclass("+lit(t)+") and p.polname="+lit(p)+")").join(' or '):'false';
 const triggerSkip=normalized?triggers.map(([t,n])=>"(t.tgrelid=to_regclass("+lit('public.'+t)+") and t.tgname="+lit(n)+")").join(' or '):'false';
 const sections={
  routines:"select p.oid,jsonb_build_array("+procBody+","+procAcl+") v from pg_proc p join pg_namespace n on n.oid=p.pronamespace where "+userSchema+" and "+newRoutine,
  relations:"select c.oid,jsonb_build_array(c.relname,c.relnamespace,c.relowner,c.relkind,c.relrowsecurity,c.relforcerowsecurity,c.relispartition,"+acl('c.relacl',relRemove,"case when c.relkind='S' then 'S'::\"char\" else 'r'::\"char\" end")+") v from pg_class c join pg_namespace n on n.oid=c.relnamespace where "+userSchema+" and "+skipRelation+" and c.relkind in ('r','p','v','m','f','S')",
  columns:"select c.oid,a.attnum,jsonb_build_array(to_jsonb(a)-'attacl',"+columnAcl(colRemove)+",pg_get_expr(d.adbin,d.adrelid)) v from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum where "+userSchema+" and "+skipRelation+" and c.relkind in ('r','p','v','m','f','S') and a.attnum>0",
  policies:"select p.oid,to_jsonb(p) v from pg_policy p join pg_class c on c.oid=p.polrelid join pg_namespace n on n.oid=c.relnamespace where "+userSchema+" and "+skipRelation+" and not coalesce(("+policySkip+"),false)",
  triggers:"select t.oid,to_jsonb(t) v from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where "+userSchema+" and "+skipRelation+" and not coalesce(("+triggerSkip+"),false)",
  constraints:"select k.oid,to_jsonb(k) v from pg_constraint k join pg_namespace n on n.oid=k.connamespace where "+userSchema+(normalized?" and k.conrelid<>"+receipt:''),
  indexes:"select i.indexrelid,to_jsonb(i) v from pg_index i join pg_class c on c.oid=i.indrelid join pg_namespace n on n.oid=c.relnamespace where "+userSchema+" and "+skipRelation,
  rules:"select r.oid,to_jsonb(r) v from pg_rewrite r join pg_class c on c.oid=r.ev_class join pg_namespace n on n.oid=c.relnamespace where "+userSchema+" and "+skipRelation,
  schemas:"select n.oid,jsonb_build_array(to_jsonb(n)-'nspacl',"+acl('n.nspacl',normalized?"n.nspname in ('public','ga_private') and "+newRoleGrant('a'):'false',"'n'",'n.nspowner')+") v from pg_namespace n where "+userSchema,
  roles:"select r.oid,to_jsonb(r)-'rolpassword' v from pg_roles r"+(normalized?" where r.rolname<>'rm_wf_command_writer'":''),
  memberships:"select m.oid,to_jsonb(m) v from pg_auth_members m"+(normalized?" where m.roleid<>"+role+" and m.member<>"+role:''),
  defaults:"select d.oid,to_jsonb(d) v from pg_default_acl d",
  events:"select e.oid,to_jsonb(e) v from pg_event_trigger e"
 };
 return 'jsonb_build_object('+Object.entries(sections).map(([key,q])=>lit(key)+','+hash("(select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text),'[]'::jsonb) from ("+q+") x)")).join(',')+')';
}
export const rowExpression='jsonb_build_object('+publicRows.map(t=>lit(t)+",(select case when count(*)>100000 then null else "+hash("coalesce(string_agg(h,'' order by h),'')")+" end from (select "+hash('to_jsonb(x)')+' h from public.'+t+' x limit 100001) r)').join(',')+
 ",'akatsuki_seq',(select jsonb_build_array(last_value,is_called) from public.akatsuki_seq),'answer_seq',(select jsonb_build_array(last_value,is_called) from public.roadmap_suggestion_answers_id_seq))";
export const fullCatalogSql="set search_path='';select "+catalogExpression(false)+';';
export const rowsSql="set search_path='';select "+rowExpression+';';
export const beforeWitness="do $rm_containment_before$ declare w jsonb;begin w:="+rowExpression+";if exists(select from jsonb_each(w) x where x.value='null'::jsonb) then raise exception 'RM_CONTAINMENT_ROWS_CAP';end if;perform set_config('rm_containment.rows',w::text,true);perform set_config('rm_containment.catalog',("+catalogExpression(true)+")::text,true);end $rm_containment_before$;\n";
export const afterWitness="do $rm_containment_after$ declare actual jsonb; wanted jsonb; section text;begin if current_setting('rm_containment.rows',true)::jsonb is distinct from "+rowExpression+" then raise exception 'RM_CONTAINMENT_ROWS_CHANGED';end if;actual:="+catalogExpression(true)+";wanted:=current_setting('rm_containment.catalog',true)::jsonb;for section in select jsonb_object_keys(actual) loop if actual->section is distinct from wanted->section then raise exception 'RM_CONTAINMENT_UNRELATED_METADATA_DRIFT: %',section;end if;end loop;end $rm_containment_after$;\n";
