// RM-A5C production-shaped candidate preparation. No database connection or execution.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,lstat,readdir,mkdtemp,writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join,dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {installedGuard,preservationDigest} from './observed-authority.mjs';

const revision='f27033e7bc6a34838604ed08880dc9eda7245e19';
const packetPin='6a9c4a8a363c211179bd417ca53d9450ae22b0877ccf7f38ddfeb122473da7ee';
const metaPin='e3fa45c0270e19e0060f32ac1a55ef9114e18ce9f14243ed2b5c119913814ba1';
const queryPin='1c3ee430a1ffa59a31cd8c6af337bbf0ee6d393f5e5925d82aa0895659bbdeac';
const forwardPin='2836f2cd413e629cd96417d577f6d0b3446e2a8f28b52a4080ef0686af4e3d3f';
const inversePin='148ac3cb79a1499d4f3ed93ae73348bc7cadd16cefb452e7a9726cd1df5b8016';
const root=join(homedir(),'private-recovery/General_apps/rm-a5c-recovery-47z0b_ex/focused-recovery-c6qurwev/install-draft-zxy4ovhc/consolidated-assembly-b9ymb3us');
const candidateDir=join(root,'integrated-candidate-k2ku4g3q');
const sha=v=>createHash('sha256').update(v).digest('hex');
const blob=v=>createHash('sha1').update('blob '+v.length+'\0').update(v).digest('hex');
const lit=v=>"'"+String(v).replaceAll("'","''")+"'";
const jlit=v=>lit(JSON.stringify(v))+'::jsonb';
const ident=v=>'"'+String(v).replaceAll('"','""')+'"';
const qtable=t=>'public.'+ident(t);
const need=(ok,code)=>{if(!ok)throw Error(code)};
const exact=(s,a,b)=>{need(s.split(a).length===2,'RM_FINAL_SOURCE_ANCHOR');return s.replace(a,()=>b)};
const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
const same=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
const actors=['anon','authenticated','service_role','authenticator','cp_excel_owner'];
const newRoutines=[
 ...['rm_min_request_actor','rm_min_actor','rm_min_review_guard','rm_min_protected','rm_min_fence','rm_min_validate','rm_native_actor_ok','rm_native_session_owner'].map((name,i)=>({schema:'ga_private',name,types:i===3?'uuid':i===5?'uuid, bigint':''})),
 ...['ga_roadmap_receive_task_event','ga_roadmap_ack_task_event','ga_roadmap_stream_next','ga_roadmap_native_patch'].map((name,i)=>({schema:'public',name,types:i<2?'bigint':i===3?'jsonb':''}))
];
const privateTables=['rm_min_roots','rm_min_sources','rm_min_permits','rm_min_pairs','rm_min_receipts'];
const writerTables=['roadmap_tasks','akatsuki_links','akatsuki_requests','akatsuki_cursors'];
const publicTables=['roadmap_tasks','roadmap_study_sessions','akatsuki_links','akatsuki_requests','akatsuki_cursors','weekly_focus_entries',
 'roadmap_comparisons','roadmap_comparison_items','roadmap_daily_logs','roadmap_suggestions','roadmap_task_resources','akatsuki_state','akatsuki_audio'];
const publicTriggers=[
 ...['roadmap_tasks','akatsuki_links','akatsuki_requests'].map(relation=>({schema:'public',relation,name:'rm_min_fence',fn:'rm_min_fence',type:31})),
 ...writerTables.map(relation=>({schema:'public',relation,name:'rm_min_truncate',fn:'rm_min_fence',type:34})),
 {schema:'public',relation:'roadmap_study_sessions',name:'rm_native_session_owner',fn:'rm_native_session_owner',type:23}
];
const publicPolicies=[
 ...writerTables.map(relation=>({schema:'public',relation,name:'rm_min_owner',role:'rm_min_writer',permissive:true})),
 ...['roadmap_tasks','roadmap_study_sessions'].map(relation=>({schema:'public',relation,name:'rm_native_confirmed_actor',role:'authenticated',permissive:false}))
];
const custody={role:'rm_min_writer',member:'postgres',grantor:'supabase_admin',admin_option:true,inherit_option:false,set_option:false};
const exclusions={
 routines:newRoutines,roles:[{name:'rm_min_writer'}],memberships:[custody],
 triggers:publicTriggers.map(({schema,relation,name})=>({schema,relation,name})),
 policies:publicPolicies.map(({schema,relation,name})=>({schema,relation,name}))
};
// Only non-personal managed routine fingerprints/shapes from the approved
// targeted observation; no actual private definitions or raw catalogs.
const actualEventRows=[
 ['issue_graphql_placeholder','sql_drop',['DROP EXTENSION'],'set_graphql_placeholder','80e0c97f0a475697c1b517e0d27887bfa0c2baf138229735a58a345d2168505b'],
 ['issue_pg_cron_access','ddl_command_end',['CREATE EXTENSION'],'grant_pg_cron_access','00db212b76cecd4b0794b2f20c414ab4988d675959747cd12d3eb4c6d6736f38'],
 ['issue_pg_graphql_access','ddl_command_end',['CREATE FUNCTION'],'grant_pg_graphql_access','03de03bb70da1d448f7a674215d1b63a924dc7115db657dae34b1aa8977e030e'],
 ['issue_pg_net_access','ddl_command_end',['CREATE EXTENSION'],'grant_pg_net_access','754e58111dbe32030af4d91591dfd78cb3cf8e8f4f56a5fcc199bb0cf7f4ac2b'],
 ['pgrst_ddl_watch','ddl_command_end',null,'pgrst_ddl_watch','0d19428db507118f0e3a9451ba8aa9a7d2d7ded28c79ada5e830fa7d80ba022b'],
 ['pgrst_drop_watch','sql_drop',null,'pgrst_drop_watch','57b57541248ebbe7a864d0dc51336da0426bb6b2beea92b010e6d0edb7847f8b']
].map(([name,event,tags,routine,body_sha256])=>({name,event,tags,routine,body_sha256,enabled:'O',owner:'supabase_admin',
 routine_owner:'supabase_admin',routine_schema:'extensions',security_definer:false,language:'plpgsql',config:['search_path=""']}));
const actualProfile={database:'postgres',bootstrap:'supabase_admin',tls:true};
function bindEventEvidence(packet,meta){
 const fields=['name','event','enabled','owner','routine_schema','routine'];
 const old=packet.authority.events.map(x=>x.metadata);
 need(old.length===6&&meta.event_triggers.length===6,'RM_FINAL_EVENT_COUNT');
 for(const row of actualEventRows)for(const set of [old,meta.event_triggers]){
  const a=set.filter(x=>x.name===row.name);
  need(a.length===1&&fields.every(k=>a[0][k]===row[k])&&a[0].routine_body_sha256===row.body_sha256,'RM_FINAL_EVENT_FINGERPRINT_DRIFT');
 }
 const c=packet.authority.roles.required_future_custody;
 need(c.role===custody.role&&c.member===custody.member&&c.grantor===null&&c.admin_option===true&&c.inherit_option===false&&c.set_option===false,'RM_FINAL_CUSTODY_EVIDENCE');
 return actualEventRows;
}
export const eventWitness="(select coalesce(jsonb_agg(jsonb_build_object('name',e.evtname,'event',e.evtevent,'tags',e.evttags,'enabled',e.evtenabled,'owner',pg_get_userbyid(e.evtowner),'routine_schema',n.nspname,'routine',p.proname,'routine_owner',pg_get_userbyid(p.proowner),'security_definer',p.prosecdef,'language',l.lanname,'config',p.proconfig,'body_sha256',encode(sha256(convert_to(replace(p.prosrc,chr(13),''),'UTF8')),'hex')) order by e.evtname),'[]'::jsonb) from pg_event_trigger e join pg_proc p on p.oid=e.evtfoid join pg_namespace n on n.oid=p.pronamespace join pg_language l on l.oid=p.prolang)";
export function eventGuard(expected){
 need(Array.isArray(expected)&&expected.length>0&&expected.every(e=>/^[0-9a-f]{64}$/.test(e.body_sha256)),'RM_FINAL_EVENT_SHAPE');
 return "do $rm_events$ begin if "+eventWitness+" is distinct from "+jlit(expected)+" then raise exception 'RM_FINAL_EVENT_DRIFT';end if;end $rm_events$;\n";
}
const check=(expr,code)=>"if not coalesce(("+expr+"),false) then raise exception "+lit(code)+";end if;\n";
export function targetGuard(profile,installed){
 let s=check("current_database()="+lit(profile.database)+" and current_user='postgres' and session_user='postgres' and current_setting('server_version_num')::int=170006 and current_setting('createrole_self_grant')='' and current_setting('transaction_read_only')='off'","RM_FINAL_OPERATOR");
 s+=check("exists(select from pg_roles where oid=10 and rolname="+lit(profile.bootstrap)+" and rolsuper)","RM_FINAL_BOOTSTRAP");
 s+=check("exists(select from pg_roles where rolname='postgres' and not rolsuper and rolcreaterole and rolcreatedb and rolbypassrls and rolinherit and rolreplication and rolcanlogin)","RM_FINAL_OPERATOR_ATTRIBUTES");
 if(profile.tls)s+=check("exists(select from pg_stat_ssl where pid=pg_backend_pid() and ssl)","RM_FINAL_TLS_REQUIRED");
 s+=check("has_database_privilege(current_user,current_database(),'CREATE') and has_schema_privilege(current_user,'public','CREATE') and has_schema_privilege(current_user,'auth','USAGE') and has_function_privilege(current_user,'auth.uid()','EXECUTE') and has_column_privilege(current_user,'auth.users','id','SELECT') and has_column_privilege(current_user,'auth.users','email_confirmed_at','SELECT') and has_column_privilege(current_user,'auth.users','is_anonymous','SELECT')","RM_FINAL_BRIDGE_AUTHORITY");
 s+=check(installed?"to_regnamespace('ga_private') is not null and exists(select from pg_roles where rolname='rm_min_writer')":"to_regnamespace('ga_private') is null and not exists(select from pg_roles where rolname='rm_min_writer') and not exists(select from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ("+newRoutines.filter(x=>x.schema==='public').map(x=>lit(x.name)).join(',')+"))","RM_FINAL_INSTALLATION_STATE");
 return "do $rm_target$ begin\n"+s+"end $rm_target$;\n";
}
export function custodyGuard(profile){
 let s=check("(select count(*)=1 from pg_auth_members where roleid='rm_min_writer'::regrole or member='rm_min_writer'::regrole) and exists(select from pg_auth_members where roleid='rm_min_writer'::regrole and member='postgres'::regrole and grantor="+lit(profile.bootstrap)+"::regrole and admin_option and not set_option and not inherit_option)","RM_FINAL_CREATOR_CUSTODY");
 s+=check("not pg_has_role('postgres','rm_min_writer','SET') and not pg_has_role('postgres','rm_min_writer','USAGE')","RM_FINAL_TEMPORARY_ROLE_AUTHORITY");
 s+=check("exists(select from pg_roles where rolname='rm_min_writer' and not rolcanlogin and not rolsuper and not rolbypassrls and not rolcreaterole and not rolcreatedb and not rolreplication and not rolinherit)","RM_FINAL_WRITER_ATTRIBUTES");
 s+=check("not has_schema_privilege('rm_min_writer','auth','USAGE') and not has_function_privilege('rm_min_writer','auth.uid()','EXECUTE') and not has_any_column_privilege('rm_min_writer','auth.users','SELECT,INSERT,UPDATE,REFERENCES') and not has_database_privilege('rm_min_writer',current_database(),'CREATE') and not has_schema_privilege('rm_min_writer','public','CREATE') and not has_schema_privilege('rm_min_writer','ga_private','CREATE')","RM_FINAL_WRITER_AUTHORITY");
 for(const role of actors)s+=check("not pg_has_role("+lit(role)+",'rm_min_writer','MEMBER') and not pg_has_role("+lit(role)+",'postgres','MEMBER')","RM_FINAL_ACTOR_CUSTODY_PATH");
 return "do $rm_custody$ begin\n"+s+"end $rm_custody$;\n";
}
const sections=['routines','relations','columns','triggers','foreign_keys','rules','policies','roles','memberships','default_acls','event_triggers','missing_definitions','acl_cells'];
function snapshot(meta){
 return Object.fromEntries(sections.map(k=>{need(Array.isArray(meta[k]),'RM_FINAL_METADATA_SHAPE');return [k,meta[k]]}));
}
function stripCapturedQuery(raw){
 need(sha(raw)===queryPin,'RM_FINAL_QUERY_PIN');
 const s=raw.toString('utf8'),start=s.indexOf('\nwith\n');
 need(start>=0&&s.indexOf('\nwith\n',start+1)<0&&/\nrollback;\s*$/.test(s),'RM_FINAL_QUERY_BOUNDARY');
 const selected=s.slice(start+1).replace(/;\s*\nrollback;\s*$/,'');
 need(selected.startsWith('with\n')&&selected.includes('select pg_catalog.jsonb_build_object(')&&!selected.includes('\n\\'),'RM_FINAL_QUERY_SHAPE');
 return selected;
}
// Compare metadata arrays as multisets, preserving FK column order. Only
// explicitly listed new objects may be excluded; checked separately below.
export function snapshotGuard(query,expected,ignore={}){
 const norm="(select jsonb_object_agg(k,case when k in ('acl','roles','execute_roles','table_privileges','sequence_privileges') and jsonb_typeof(v)='array' then (select coalesce(jsonb_agg(a order by a),'[]'::jsonb) from jsonb_array_elements(v) a) else v end) from jsonb_each(x.item) j(k,v))";
 const agg="select coalesce(jsonb_agg(z.norm order by z.norm),'[]'::jsonb) from jsonb_array_elements(SOURCE->section) x(item) cross join lateral (select "+norm+" norm) z";
 const current=agg.replace('SOURCE','actual')+" where not exists(select from jsonb_array_elements(coalesce(ignored->section,'[]'::jsonb)) e(entry) where x.item @> e.entry)";
 return "do $rm_snapshot$ declare actual jsonb; wanted jsonb:="+jlit(expected)+"; ignored jsonb:="+jlit(ignore)+"; section text; got jsonb; prior jsonb;begin\n"+
 "select result into strict actual from ("+query+") q(result);\n"+
 "for section in select jsonb_object_keys(wanted) loop\n"+
 "if jsonb_typeof(actual->section) is distinct from 'array' then raise exception 'RM_FINAL_SNAPSHOT_SECTION: %',section;end if;\n"+
 "got:=("+current+");prior:=("+agg.replace('SOURCE','wanted')+");\n"+
 "if got is distinct from prior then raise exception 'RM_FINAL_SNAPSHOT_DRIFT: %',section;end if;\nend loop;\nend $rm_snapshot$;\n";
}
const privilegeCodes={TRUNCATE:'D',TRIGGER:'t',MAINTAIN:'m',REFERENCES:'x',UPDATE:'w'};
function postSnapshot(meta,packet){
 const result=structuredClone(snapshot(meta));
 const by=(rows,fn,code)=>{const a=rows.filter(fn);need(a.length===1,code);return a[0]};
 for(const r of packet.legacy){
  const x=by(result.routines,v=>v.schema+'.'+v.name+'('+v.types+')'===r.signature,'RM_FINAL_LEGACY_IDENTITY');
  need(x.definition_sha256===r.before_sha256&&sha(r.before)===r.before_sha256&&sha(r.after)===r.after_sha256,'RM_FINAL_LEGACY_PIN');
  const m=/\bAS\s+(\$[A-Za-z_0-9]*\$)/i.exec(r.after);
  need(m&&r.after.lastIndexOf(m[1])>m.index+m[0].length,'RM_FINAL_LEGACY_BODY');
  x.body_sha256=sha(r.after.slice(m.index+m[0].length,r.after.lastIndexOf(m[1])).replaceAll('\r',''));
  x.definition_sha256=r.after_sha256;
 }
 for(const c of packet.acl_changes){
  const r=by(result.relations,x=>x.schema==='public'&&x.name===c.relation,'RM_FINAL_ACL_IDENTITY');
  need(c.grantor==='postgres'&&c.grant_option===false&&c.current_effective_before===true&&Array.isArray(r.acl)&&Object.hasOwn(privilegeCodes,c.privilege),'RM_FINAL_ACL_EVIDENCE');
  const prefix=c.role+'=',suffix='/postgres',match=r.acl.filter(x=>x.startsWith(prefix)&&x.endsWith(suffix));
  need(match.length===1,'RM_FINAL_ACL_GRANTOR');
  const v=match[0].slice(prefix.length,-suffix.length),letter=privilegeCodes[c.privilege];
  need(v.includes(letter)&&!v.includes(letter+'*')&&v.split(letter).length===2,'RM_FINAL_ACL_CELL');
  const rest=v.replace(letter,'');
  r.acl=r.acl.flatMap(x=>x===match[0]?(rest?[prefix+rest+suffix]:[]):[x]);
  const e=by(result.acl_cells,x=>x.role===c.role&&x.name===c.relation,'RM_FINAL_EFFECTIVE_IDENTITY');
  const field=c.kind==='SEQUENCE'?'sequence_privileges':'table_privileges';
  need(e[field].includes(c.privilege),'RM_FINAL_EFFECTIVE_BEFORE');e[field]=e[field].filter(x=>x!==c.privilege);
 }
 for(const t of writerTables){
  const r=by(result.relations,x=>x.schema==='public'&&x.name===t,'RM_FINAL_WRITER_RELATION');
  need(r.owner==='postgres'&&Array.isArray(r.acl)&&!r.acl.some(x=>x.startsWith('rm_min_writer=')),'RM_FINAL_WRITER_RELATION_ACL');
  r.acl.push('rm_min_writer=arw/postgres');
 }
 return result;
}
function expectedBodies(sql){
 const entries=[],re=/^create function ((?:public|ga_private)\.[a-z_]+)\([^\n]*?\)[\s\S]*?\bas\s+(\$[A-Za-z_0-9]*\$)/gm;
 let m;
 while((m=re.exec(sql))){
  const end=sql.indexOf(m[2],re.lastIndex);need(end>=re.lastIndex,'RM_FINAL_NEW_BODY_DELIMITER');
  entries.push({name:m[1],hash:sha(sql.slice(re.lastIndex,end).replaceAll('\r',''))});re.lastIndex=end+m[2].length;
 }
 need(entries.length===12&&same(entries.map(x=>x.name).sort(),newRoutines.map(x=>x.schema+'.'+x.name).sort()),'RM_FINAL_NEW_BODY_SCOPE');
 return entries;
}
export function newObjectsGuard(sql){
 let checks='';
 for(const row of expectedBodies(sql)){
  const sig=newRoutines.find(x=>x.schema+'.'+x.name===row.name);
  checks+=check("exists(select from pg_proc p where p.oid=to_regprocedure("+lit(row.name+'('+sig.types+')')+") and encode(sha256(convert_to(replace(p.prosrc,chr(13),''),'UTF8')),'hex')="+lit(row.hash)+")","RM_FINAL_NEW_ROUTINE_BODY");
 }
 for(const t of publicTriggers)checks+=check("exists(select from pg_trigger where tgrelid="+lit(t.schema+'.'+t.relation)+"::regclass and tgname="+lit(t.name)+" and tgenabled='A' and not tgisinternal and tgtype="+t.type+" and tgfoid="+lit('ga_private.'+t.fn+'()')+"::regprocedure)","RM_FINAL_PUBLIC_FENCE_SHAPE");
 for(const p of [...publicPolicies,...privateTables.map(relation=>({schema:'ga_private',relation,name:'rm_min_owner',role:'rm_min_writer',permissive:true}))]){
  const expr=p.name==='rm_min_owner'?(p.schema==='public'?'(user_id=ga_private.rm_min_actor())':'(owner_id=ga_private.rm_min_actor())'):null;
  const norm=x=>"regexp_replace(pg_get_expr("+x+",polrelid),'[[:space:]]','','g')";
  const shape=expr?" and "+norm('polqual')+"="+lit(expr)+" and "+norm('polwithcheck')+"="+lit(expr):" and polqual is not null and polwithcheck is not null";
  checks+=check("exists(select from pg_policy where polrelid="+lit(p.schema+'.'+p.relation)+"::regclass and polname="+lit(p.name)+" and polcmd='*' and polpermissive="+p.permissive+" and polroles=array["+lit(p.role)+"::regrole::oid]"+shape+")","RM_FINAL_POLICY_SHAPE");
 }
 checks+=check(privateTables.map(t=>"not exists(select from ga_private."+ident(t)+")").join(' and '),"RM_FINAL_PRIVATE_STATE_NONEMPTY");
 return "do $rm_new$ begin\n"+checks+"end $rm_new$;\n";
}
const fullWitness=preservationDigest.slice("set search_path='';select ".length);
need(preservationDigest.startsWith("set search_path='';select ")&&fullWitness.startsWith('jsonb_build_object('),'RM_FINAL_WITNESS_SOURCE');
const hashExpr=s=>"encode(sha256(convert_to(("+s+")::text,'UTF8')),'hex')";
const catalogWitness=hashExpr(fullWitness);
// Bounded private, in-transaction aggregate content witnesses; no raw rows
// emitted. Requires separately approved installation; not run by this helper.
const rowWitness="jsonb_build_object("+publicTables.map(t=>lit(t)+", (select case when count(*)>100000 then null else "+hashExpr("coalesce(string_agg(h,'' order by h),'')")+" end from (select "+hashExpr("to_jsonb(x)")+" h from "+qtable(t)+" x limit 100001) r)").join(',')+",'akatsuki_seq',(select jsonb_build_array(last_value,is_called) from public.akatsuki_seq))";
function startWitness(){
 return "do $rm_before$ declare w jsonb; begin w:="+rowWitness+"; if exists(select from jsonb_each(w) x where x.value='null'::jsonb) then raise exception 'RM_FINAL_ROW_WITNESS_CAP';end if;perform set_config('rm_a5c.row_witness',w::text,true);perform set_config('rm_a5c.catalog_witness',"+catalogWitness+",true);end $rm_before$;\n";
}
function finishWitness(){
 return "do $rm_after$ begin if current_setting('rm_a5c.row_witness',true)::jsonb is distinct from "+rowWitness+" then raise exception 'RM_FINAL_ROWS_CHANGED';end if;if current_setting('rm_a5c.catalog_witness',true) is distinct from "+catalogWitness+" then raise exception 'RM_FINAL_UNRELATED_METADATA_CHANGED';end if;end $rm_after$;\n";
}
function fullInstalledGuard(profile){
 let s=installedGuard();
 const prefix="if current_database()<>'rm_min_fixture' or current_user<>'postgres' or session_user<>'postgres' or current_setting('rm_min.fixture',true) is distinct from 'synthetic-only' then raise exception 'RM_PROFILE_DISPOSABLE_ONLY';end if;";
 s=exact(s,prefix,"if current_database()<>"+lit(profile.database)+" or current_user<>'postgres' or session_user<>'postgres' then raise exception 'RM_FINAL_OPERATOR';end if;");
 s=exact(s,"'rm_fixture_admin'::regrole",lit(profile.bootstrap)+"::regrole");return s+'\n';
}
const settings="set local lock_timeout='3s';\nset local statement_timeout='30s';\nset local standard_conforming_strings=on;\nset local search_path='';\nset local timezone='UTC';\n";
const lockSql="lock table "+publicTables.map(qtable).join(',')+" in access exclusive mode;\n";
const privateLock="lock table "+privateTables.map(x=>'ga_private.'+ident(x)).join(',')+" in access exclusive mode;\n";
function replaceBlock(sql,delimiter,code,replacement){
 const re=new RegExp('do \\$'+delimiter+'\\$ begin[\\s\\S]*?end \\$'+delimiter+'\\$;','g');
 const hits=[...sql.matchAll(re)].filter(x=>x[0].includes(code));need(hits.length===1,'RM_FINAL_GUARD_ANCHOR');
 return exact(sql,hits[0][0],replacement);
}
// Shared renderer: the local private path retains its hard-coded digests.
function renderGuardedReview(packet,meta,query,events,profile,pins){
 const before=snapshot(meta),after=postSnapshot(meta,packet);
 const permitted={...exclusions,memberships:[{...custody,grantor:profile.bootstrap}]};
 let f=packet.forward_review_transaction,i=packet.inverse_review_transaction;
 need(sha(f)===pins.forward&&sha(i)===pins.inverse,'RM_FINAL_TRANSACTION_PINS');
 need(f.includes('RM_A5C_REVIEW_ONLY_NOT_APPROVED')&&i.includes('RM_A5C_REVIEW_ONLY_NOT_APPROVED'),'RM_FINAL_REFUSAL_LOST');
 f=replaceBlock(f,'fixture','RM_MIN_DISPOSABLE_ONLY',settings+targetGuard(profile,false)+lockSql+eventGuard(events)+snapshotGuard(query,before)+startWitness());
 const admin="'rm_fixture_admin'::regrole";
 need(f.split(admin).length===3,'RM_FINAL_CREATOR_ANCHORS');f=f.replaceAll(admin,lit(profile.bootstrap)+"::regrole");
 f=exact(f,"set local rm_native_safety.fixture='synthetic-only';\n",'');
 f=replaceBlock(f,'guard','RM_NATIVE_DISPOSABLE_ONLY',targetGuard(profile,true)+custodyGuard(profile));
 const post="set local search_path='';\n"+targetGuard(profile,true)+eventGuard(events)+custodyGuard(profile)+fullInstalledGuard(profile)+newObjectsGuard(f)+snapshotGuard(query,after,permitted)+finishWitness();
 f=exact(f,"\nrollback;\n","\n"+post+"rollback;\n");
 i=replaceBlock(i,'guard','RM_MANAGED_INVERSE_DISPOSABLE_ONLY',settings+targetGuard(profile,true)+lockSql+privateLock+eventGuard(events)+custodyGuard(profile)+fullInstalledGuard(profile)+newObjectsGuard(f)+snapshotGuard(query,after,permitted)+startWitness());
 i=exact(i,"\nrollback;\n","\nset local search_path='';\n"+targetGuard(profile,false)+eventGuard(events)+snapshotGuard(query,before)+finishWitness()+"rollback;\n");
 need(i.indexOf('RM_MANAGED_INVERSE_NONEMPTY')>=0&&i.indexOf('RM_MANAGED_INVERSE_NONEMPTY')<i.indexOf('drop trigger rm_min_fence on public.roadmap_tasks restrict;'),'RM_FINAL_INVERSE_GUARD_ORDER');
 for(const sql of [f,i])need((sql.match(/^begin;$/gm)||[]).length===1&&(sql.match(/^rollback;$/gm)||[]).length===1&&!/^commit;$/m.test(sql)&&sql.includes('RM_A5C_REVIEW_ONLY_NOT_APPROVED'),'RM_FINAL_REVIEW_BOUNDARY');
 return {f,i};
}
function renderReview(packet,meta,query,events){
 return renderGuardedReview(packet,meta,query,events,actualProfile,{forward:forwardPin,inverse:inversePin});
}
// Test-only renderer; the execution adapter separately guards the owned
// synthetic database. Does not read any actual private catalog.
export function renderFixtureReview(packet,meta,query,events){
 return renderGuardedReview(packet,meta,query,events,{database:'rm_min_fixture',bootstrap:'rm_fixture_admin',tls:false},{
  forward:sha(packet.forward_review_transaction),inverse:sha(packet.inverse_review_transaction)
 });
}
// Add the same new SQL checks to the established disposable integrated runner.
export function fixtureGuardedForward(sql,events,bootstrap){
 const profile={database:'rm_min_fixture',bootstrap,tls:false};
 const pre=settings+targetGuard(profile,false)+lockSql+eventGuard(events)+startWitness();
 const post="set local search_path='';\n"+targetGuard(profile,true)+eventGuard(events)+custodyGuard(profile)+fullInstalledGuard(profile)+newObjectsGuard(sql)+finishWitness();
 return exact(exact(sql,'create role rm_min_writer',pre+'create role rm_min_writer'),'\ncommit;','\n'+post+'commit;');
}
export function fixtureSnapshotTests(op,denied,marker){
 const expected={routines:[{name:'a',acl:['z','a']},{name:'b',acl:null}],foreign_keys:[{name:'fk',columns:[1,2]}]};
 const ok={routines:[{name:'b',acl:null},{name:'a',acl:['a','z']},{name:'new',acl:[]}],foreign_keys:[{name:'fk',columns:[1,2]}]};
 op(marker+"begin;\nset local search_path='';\n"+snapshotGuard("select "+jlit(ok),expected,{routines:[{name:'new'}]})+"rollback;");
 const drift=structuredClone(ok);drift.foreign_keys[0].columns=[2,1];
 denied('candidate snapshot refuses reordered FK column mapping','postgres',marker+"begin;\nset local search_path='';\n"+snapshotGuard("select "+jlit(drift),expected,{routines:[{name:'new'}]})+"rollback;",/RM_FINAL_SNAPSHOT_DRIFT: foreign_keys/);
}
async function readBound(path,pin){
 let p=path;
 while(p!==dirname(p)){const info=await lstat(p);need(!info.isSymbolicLink(),'RM_FINAL_SYMLINK');p=dirname(p)}
 const st=await lstat(path);need(st.isFile()&&st.size<=32*1024*1024,'RM_FINAL_INPUT_SIZE');
 const b=await readFile(path);need(sha(b)===pin,'RM_FINAL_INPUT_PIN');return b;
}
async function localMain(){
 need(process.argv.slice(2).length===0,'RM_FINAL_ARGUMENTS');process.umask(0o077);
 const observed=await readFile(new URL('./observed-authority.mjs',import.meta.url));
 need(blob(observed)==='4311e15cf88f1b5f988e8dd1584e8a709003caec','RM_FINAL_REVIEWED_MODULE_PIN');
 const packet=JSON.parse(await readBound(join(candidateDir,'integrated-candidate-PRIVATE.json'),packetPin));
 need(packet.protocol==='rm.a5c.integrated-private-review.v1'&&packet.status==='HOLD'&&packet.installation_authorized===false,'RM_FINAL_PACKET_STATE');
 const matches=[];
 for(const e of await readdir(root,{withFileTypes:true})){
  if(!e.isDirectory()||!e.name.startsWith('final-preflight-'))continue;
  const p=join(root,e.name,'metadata-PRIVATE.json');
  try{const st=await lstat(p);if(st.isFile()&&!st.isSymbolicLink()&&st.size<=32*1024*1024&&sha(await readFile(p))===metaPin)matches.push(p)}catch(e){if(e.code!=='ENOENT')throw e}
 }
 need(matches.length===1,'RM_FINAL_METADATA_PIN_NOT_UNIQUE');
 const meta=JSON.parse(await readBound(matches[0],metaPin));
 const query=stripCapturedQuery(await readBound(join(dirname(matches[0]),'query-PRIVATE.sql'),queryPin));
 const events=bindEventEvidence(packet,meta);
 need(packet.legacy.length===4&&packet.acl_changes.length===30&&packet.inbound_fk_beforeimages.length===6&&meta.routines.length===565,'RM_FINAL_RETAINED_COUNTS');
 need(publicTables.every(name=>meta.relations.some(r=>r.schema==='public'&&r.name===name&&r.kind==='r')),'RM_FINAL_ROW_WITNESS_TABLE_SCOPE');
 for(const role of actors){const c=packet.authority.execution.by_role[role];need(c.explicit_model_matches===565&&!c.observed_execute_change&&!c.explicit_model_unexplained,'RM_FINAL_EXECUTION_COMPARISON')}
 const {f,i}=renderReview(packet,meta,query,events);
 const result={protocol:'rm.a5c.production-shaped-review.v1',revision,prior_candidate_sha256:packetPin,metadata_sha256:metaPin,query_sha256:queryPin,
  managed_events:events,accepted_expected_custody:custody,actual_future_custody_verified:false,
  forward_review_sha256:sha(f),inverse_review_sha256:sha(i),forward_review:f,inverse_review:i,
  remaining_gates:['Private semantic writer closure not established','Actual local guard rendering and exact source qualification required','Project endpoint identity and freshness, coordinated quiescence and exact installation approval required','Actual signed hosted caller and PostgREST schema-cache delivery remain unverified'],
  historical_fk_column_array_comparison_available:false,private_row_witness_requires_future_authorized_installation:true,
  status:'HOLD',installation_authorized:false,production_qualified:false,executable_sql_emitted:false};
 const out=await mkdtemp(join(candidateDir,'production-shaped-review-'));
 const payload=JSON.stringify(result,null,2)+'\n',comment=s=>s.split(/\r\n|\r|\n/).map(x=>'-- '+x).join('\n');
 for(const [name,body] of [['production-candidate-PRIVATE.json',payload],['forward-REVIEW-ONLY.txt',comment(f)],['inverse-REVIEW-ONLY.txt',comment(i)]])await writeFile(join(out,name),body,{flag:'wx',mode:0o600});
 console.log('Private review directory (keep local): '+out);console.log('=== SHAREABLE SUMMARY ONLY ===');
 console.log(JSON.stringify({status:'HOLD_PRODUCTION_SHAPED_REVIEW_PREPARED',private_candidate_sha256:sha(payload),prior_candidate_verified:true,managed_event_fingerprints_bound:events.length,expected_custody_accepted:true,actual_future_custody_verified:false,forward_review_sha256:sha(f),inverse_review_sha256:sha(i),exact_pre_post_projection_sections:sections.length,private_row_witness_tables:publicTables.length,installation_authorized:false,production_changes:false,database_connected:false,sql_executed:false,executable_sql_emitted:false},null,2));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{await localMain()}catch(e){console.log(JSON.stringify({status:'HOLD_PRODUCTION_SHAPED_REVIEW_STOPPED',reason:/^RM_FINAL_[A-Z_]+$/.test(e.message)?e.message:'RM_FINAL_PRIVATE_INPUT_OR_RENDER_HOLD',database_connected:false,installation_authorized:false}));process.exitCode=1}
}
