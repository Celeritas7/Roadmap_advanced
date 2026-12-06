// Run the complete production-shaped renderer against the already owned
// network-isolated PostgreSQL fixture. Same thirteen projection sections,
// synthetic records and metadata only; never read an actual private catalog.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {descriptors} from '../minimum-privilege-scope/acceptance.mjs';
import {renderFixtureReview} from './production-candidate.mjs';
import {commitShapedDraft,fixtureExecutable,invariantGuard} from './final-qualification.mjs';
const sha=s=>createHash('sha256').update(s).digest('hex');
const lit=s=>"'"+String(s).replaceAll("'","''")+"'";
const exact=(s,a,b)=>{assert.equal(s.split(a).length,2);return s.replace(a,()=>b)};
const root=fileURLToPath(new URL('../../',import.meta.url));
const core=['roadmap_tasks','roadmap_study_sessions','akatsuki_links','akatsuki_requests','akatsuki_cursors','weekly_focus_entries','akatsuki_seq'].map(lit).join(',');
const actors=['anon','authenticated','authenticator','service_role','cp_excel_owner'].map(lit).join(',');
const digest=s=>"encode(sha256(convert_to("+s+",'UTF8')),'hex')";
const bodyHash=digest("replace(p.prosrc,chr(13),'')");
const cols={
 routines:"select n.nspname schema,p.proname name,oidvectortypes(p.proargtypes) types,p.prokind kind,l.lanname language,pg_get_userbyid(p.proowner) owner,p.prosecdef definer,p.provolatile volatility,p.pronargdefaults default_count,p.proacl::text[] acl,"+bodyHash+" body_sha256,case when p.prokind<>'a' then "+digest('pg_get_functiondef(p.oid)')+" end definition_sha256,array(select a.rolname from actors a where has_function_privilege(a.oid,p.oid,'EXECUTE') order by a.rolname) execute_roles,(select e.extname from pg_depend d join pg_extension e on e.oid=d.refobjid where d.classid='pg_proc'::regclass and d.objid=p.oid and d.refclassid='pg_extension'::regclass and d.deptype='e' limit 1) extension from pg_proc p join pg_namespace n on n.oid=p.pronamespace join pg_language l on l.oid=p.prolang where n.nspname in ('public','auth','rm_fixture_events','ga_private')",
 relations:"select n.nspname schema,c.relname name,c.relkind kind,c.relispartition partition,c.relrowsecurity rls,c.relforcerowsecurity force_rls,pg_get_userbyid(c.relowner) owner,c.relacl::text[] acl from rel_scope c join pg_namespace n on n.oid=c.relnamespace",
 columns:"select n.nspname schema,c.relname relation,a.attname name,a.attnum number,format_type(a.atttypid,a.atttypmod) type,a.attnotnull not_null,a.attidentity identity,a.attgenerated generated,a.attisdropped dropped,a.attacl::text[] acl,case when d.oid is not null then "+digest('pg_get_expr(d.adbin,d.adrelid)')+" end default_sha256 from pg_attribute a join rel_scope c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace left join pg_attrdef d on d.adrelid=c.oid and d.adnum=a.attnum where a.attnum>0",
 triggers:"select n.nspname schema,c.relname relation,t.tgname name,t.tgenabled enabled,t.tgtype type,t.tgisinternal internal,t.tgdeferrable deferrable,t.tginitdeferred initially_deferred,pn.nspname function_schema,p.proname function_name,oidvectortypes(p.proargtypes) function_types,"+digest('pg_get_triggerdef(t.oid,true)')+" definition_sha256,"+bodyHash+" function_body_sha256 from pg_trigger t join rel_scope c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace join pg_proc p on p.oid=t.tgfoid join pg_namespace pn on pn.oid=p.pronamespace where not t.tgisinternal",
 foreign_keys:"select n.nspname schema,c.relname relation,k.conname name,rn.nspname target_schema,rc.relname target_relation,k.confdeltype delete_action,k.confupdtype update_action,k.conkey columns,k.confkey target_columns,k.convalidated validated,k.condeferrable deferrable,k.condeferred initially_deferred from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace join pg_class rc on rc.oid=k.confrelid join pg_namespace rn on rn.oid=rc.relnamespace where k.contype='f' and (k.conrelid in(select oid from rel_scope) or k.confrelid in(select oid from core))",
 rules:"select n.nspname schema,c.relname relation,r.rulename name,r.ev_enabled enabled,"+digest('pg_get_ruledef(r.oid,true)')+" definition_sha256 from pg_rewrite r join rel_scope c on c.oid=r.ev_class join pg_namespace n on n.oid=c.relnamespace",
 policies:"select n.nspname schema,c.relname relation,p.polname name,p.polcmd command,p.polpermissive permissive,array(select case when x=0 then 'PUBLIC' else pg_get_userbyid(x)::text end from unnest(p.polroles) x order by x) roles,case when p.polqual is not null then "+digest('pg_get_expr(p.polqual,p.polrelid)')+" end using_sha256,case when p.polwithcheck is not null then "+digest('pg_get_expr(p.polwithcheck,p.polrelid)')+" end check_sha256 from pg_policy p join rel_scope c on c.oid=p.polrelid join pg_namespace n on n.oid=c.relnamespace",
 roles:"select rolname name,rolsuper superuser,rolcreaterole create_role,rolcreatedb create_database,rolcanlogin login,rolinherit inherit,rolreplication replication,rolbypassrls bypass_rls from pg_roles",
 memberships:"select pg_get_userbyid(roleid) role,pg_get_userbyid(member) member,pg_get_userbyid(grantor) grantor,admin_option,inherit_option,set_option from pg_auth_members",
 default_acls:"select pg_get_userbyid(d.defaclrole) owner,coalesce(n.nspname,'*') schema,d.defaclobjtype kind,d.defaclacl::text[] acl from pg_default_acl d left join pg_namespace n on n.oid=d.defaclnamespace where d.defaclnamespace=0 or n.nspname in('public','ga_private','auth','cp_excel_private','cp_excel_rpc_private')",
 event_triggers:"select e.evtname name,e.evtevent event,e.evtenabled enabled,pg_get_userbyid(e.evtowner) owner,p.proname routine,n.nspname routine_schema,"+bodyHash+" routine_body_sha256 from pg_event_trigger e join pg_proc p on p.oid=e.evtfoid join pg_namespace n on n.oid=p.pronamespace",
 missing_definitions:"select n.nspname schema,p.proname name,oidvectortypes(p.proargtypes) types,pg_get_functiondef(p.oid) definition from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='auth' and p.proname='uid' and p.pronargs=0",
 acl_cells:"select a.rolname role,c.relname name,c.relkind kind,pg_get_userbyid(c.relowner) owner,array(select v from unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) v where case when c.relkind='S' then false else has_table_privilege(a.oid,c.oid,v) end order by v) table_privileges,array(select v from unnest(array['USAGE','SELECT','UPDATE']) v where case when c.relkind='S' then has_sequence_privilege(a.oid,c.oid,v) else false end order by v) sequence_privileges,pg_has_role(a.oid,c.relowner,'SET') can_set_owner,pg_has_role(a.oid,c.relowner,'USAGE') inherits_owner,pg_has_role(a.oid,c.relowner,'MEMBER') member_of_owner,has_schema_privilege(a.oid,c.relnamespace,'CREATE') schema_create from actors a cross join core c"
};
const query="with actors as materialized (select oid,rolname from pg_roles where rolname in ("+actors+")),rel_scope as materialized (select c.* from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','auth','rm_fixture_events') and c.relkind in ('r','p','v','m','f','S')),core as materialized (select c.* from rel_scope c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in ("+core+")) select jsonb_build_object("+Object.entries(cols).map(([k,v])=>lit(k)+",(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from ("+v+") x)").join(',')+")";
function fixturePacket(before,after){
 const installed=new Map(after);
 const legacy=before.map(([sig,def])=>({signature:sig.replaceAll(',',', '),before:def,after:installed.get(sig),before_sha256:sha(def),after_sha256:sha(installed.get(sig))}));
 assert.equal(legacy.length,4);assert.equal(installed.size,4);
 const acl_changes=descriptors.map(d=>({role:d.role,relation:d.relation,kind:d.kind,privilege:d.privilege,grantor:'postgres',grant_option:false,current_effective_before:true}));
 const forward=descriptors.map(d=>'revoke '+d.privilege+' on '+d.kind+' "'+d.schema+'"."'+d.relation+'" from "'+d.role+'" restrict;');
 const inverse=descriptors.map(d=>'grant '+d.privilege+' on '+d.kind+' "'+d.schema+'"."'+d.relation+'" to "'+d.role+'";');
 // Reuse the exact earlier private assembly transformation on the
 // synthetic before-images. Independently rederive all four replacements.
 const py=[
 'import hashlib,json,runpy,sys,types',
 'a=runpy.run_path("access/minimum-closure/Roadmap_RM_A5C_consolidated_assembly.py")',
 'i=runpy.run_path("access/minimum-closure/Roadmap_RM_A5C_integrated_candidate.py")',
 'x=json.load(sys.stdin)',
 'for r in x["legacy"]:',
 ' sig=r["signature"];name,args=sig[len("public."):].split("(",1)',
 ' key=("public",name,args[:-1])',
 ' body=a["body_parts"](r["before"])[1]',
 ' h=hashlib.sha256(body.replace("\\r","").encode()).hexdigest()',
 ' assert a["transform_legacy"](key,r["before"],h)==r["after"],"fixture legacy transform differs from actual installed definition"',
 'f,b=i["transactions"](types.SimpleNamespace(**{k:v for k,v in a.items() if not k.startswith("__")}),x["legacy"],x["forward"],x["inverse"])',
 'print(json.dumps({"forward_review_transaction":f,"inverse_review_transaction":b}))'
 ].join('\n');
 const review=JSON.parse(execFileSync('python3',['-c',py],{cwd:root,input:JSON.stringify({legacy,forward,inverse}),encoding:'utf8',maxBuffer:8*1024*1024}));
 return {...review,legacy,acl_changes};
}
export function qualifyFinalFixture({op,denied,marker,originalDefinitions,installedDefinitions,eventRows,catalog,data,expectedCatalog,expectedData}){
 const unchanged=()=>{assert.equal(catalog(),expectedCatalog);assert.equal(data(),expectedData)};
 const meta=JSON.parse(op("set search_path='';"+query+';'));
 assert.equal(Object.keys(meta).length,13);
 const packet=fixturePacket(originalDefinitions,installedDefinitions);
 const review=renderFixtureReview(packet,meta,query,eventRows);
 const draft=commitShapedDraft(review);
 denied('full commit-shaped draft refuses execution without separate fixture adapter','postgres',marker+draft.f,/RM_A5C_REVIEW_ONLY_NOT_APPROVED/);
 unchanged();
 const executable=fixtureExecutable(draft);
 const anchor=invariantGuard();
 assert.equal(executable.f.split(anchor).length,2);
 const weak=exact(executable.f,anchor,"alter policy rm_native_confirmed_actor on public.roadmap_tasks using (true);\n"+anchor);
 denied('full transaction refuses weakened native policy','postgres',marker+weak,/RM_QUALIFY_NATIVE_POLICY_EXPRESSION/);
 unchanged();
 const noIndex=exact(executable.f,anchor,"drop index ga_private.rm_min_source_tuple restrict;\n"+anchor);
 denied('full transaction refuses missing source identity index','postgres',marker+noIndex,/RM_QUALIFY_SOURCE_TUPLE_INDEX/);
 unchanged();
 op(marker+exact(executable.f,'\ncommit;\n','\nrollback;\n'));unchanged();
 console.log('PASS full rendered candidate transaction rollback');
 op(marker+executable.f);assert.equal(data(),expectedData);
 denied('full commit-shaped inverse still refuses execution','postgres',marker+draft.i,/RM_A5C_REVIEW_ONLY_NOT_APPROVED/);
 op(marker+executable.i);unchanged();
 console.log('PASS full rendered candidate commit and exact empty-state inverse');
 return executable;
}
