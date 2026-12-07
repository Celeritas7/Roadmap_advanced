// Offline review renderer. Never connects to a database and never produces
// an approved hosted transaction. The old refusal stays at the entry.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {render} from '../minimum-closure/managed-authority.mjs';
import {targetGuard,custodyGuard} from '../minimum-closure/production-candidate.mjs';
import {disposableSnapshotSql} from '../application-contracts/snapshot-contract.mjs';
import {actionDelta} from '../checked-actions/prepare.mjs';
import {suggestionDelta} from '../akatsuki-compatibility/prepare-sql.mjs';
export const revision='48a8b17e45f3394de3c120d9c36abf6fda3cee53';
export const pins={
 'minimum-closure/final-qualification.mjs':'1e277c82d06a3122de6f3d52251deeed49504410',
 'minimum-closure/production-candidate.mjs':'258ca828a32d7e823e62f691039ea31fb955014a',
 'minimum-closure/observed-authority.mjs':'4311e15cf88f1b5f988e8dd1584e8a709003caec',
 'minimum-closure/managed-authority.mjs':'2c0e85129c8a0c72bc6edc12ad779fb3b12a9746',
 'minimum-enabled/enabled-fixture.sql':'996aacf70e165325fd3414a4262d8c409837ed72',
 'application-contracts/snapshot-contract.mjs':'1741c0408b66d864836c1f5b8bbe14075efc36ae',
 'checked-actions/prepare.mjs':'9b3b2fc283bb01636ce1560f0902d847b1a2c0bc',
 'checked-actions/component.sql':'2d568b450312753b208ec0b241146dcb31a85766',
 'checked-actions/client.ts':'13e43461c224261401ebbb6030fdd6ada4304967',
 'checked-actions-ui/prepare-client.mjs':'ee6b9b96881a84d8d1290ab3ffb31ba9f9773bbe',
 'checked-actions-ui/runtime.ts':'68950cc8e5613b6e325c43ab889ccf942de32b92',
 'google-auth-integration/prepare-client.mjs':'f517e05c5c3653a063b4a5de76e933a12e7afa19',
 'google-auth-integration/gate.ts':'5dcb2fdc70580018c722951af90c946b69107874',
 'google-auth-integration/auth-client.ts':'ad793c12407a61132f6684dd6020130fe3b4dfa6',
 'akatsuki-compatibility/prepare-client.mjs':'0788e40486f48e2b7554d115119f32da693379c4',
 'akatsuki-compatibility/prepare-sql.mjs':'d3ef64da070624ef71bb793f56c611efeed24e0e',
 'akatsuki-compatibility/component.sql':'18751ed33970efee61a98ff528bd6702914935d4',
 'akatsuki-compatibility/reminder-runtime.ts':'001218cffc20f7a0b58fc5c3c018bcc9d5cdcc5f',
 'signed-cross-app/acceptance.mjs':'76385772a72e58c6047ccb8f2c4d347b916da9ea',
 'signed-cross-app/run.mjs':'70ce77e10a702651ca226ee176b413cb06b10411',
 'signed-cross-app/weekly-focus.mjs':'b1537fdb2ee76ba3f7c5050292d54d6a46c5271b',
};
export const sha=x=>createHash('sha256').update(x).digest('hex');
const blob=x=>createHash('sha1').update('blob '+x.length+'\0').update(x).digest('hex');
const need=(ok,code)=>{if(!ok)throw Error(code)};
const exact=(s,a,b)=>{need(s.split(a).length===2,'RM_PACKAGE_ANCHOR_DRIFT');return s.replace(a,()=>b)};
const lit=s=>"'"+String(s).replaceAll("'","''")+"'";
const list=a=>a.map(lit).join(',');
const refusal="do $hold$ begin raise exception 'RM_A5C_REVIEW_ONLY_NOT_APPROVED';end $hold$;";
const profiles={fixture:{database:'rm_min_fixture',bootstrap:'rm_fixture_admin',tls:false},'hosted-review':{database:'postgres',bootstrap:'supabase_admin',tls:true}};
const tables=['rm_min_commands','rm_min_suggestion_receipts'];
const privateBase=['rm_min_roots','rm_min_sources','rm_min_permits','rm_min_pairs','rm_min_receipts'];
const publicBase=['roadmap_tasks','roadmap_study_sessions','akatsuki_links','akatsuki_requests','akatsuki_cursors','weekly_focus_entries',
 'roadmap_comparisons','roadmap_comparison_items','roadmap_daily_logs','roadmap_suggestions','roadmap_task_resources','akatsuki_state','akatsuki_audio'];
const publicRows=[...publicBase,'roadmap_suggestion_answers'];
const actors=['anon','authenticated','service_role','authenticator','cp_excel_owner','rm_min_writer'];
const pcols=['done_at','answer','reason','answer_app','answered_at','missed'];
const acols=['user_id','seq','suggestion_id','from_app','action','reason','answered_at_app'];
const signatures=[
 ['public.ga_roadmap_minimum_snapshot()','snapshot','rm_min_writer',true,'s',['authenticated'],['search_path=""','TimeZone=UTC']],
 ['public.ga_roadmap_prepare_action(uuid,uuid,bigint,text,text,text)','prepare','rm_min_writer',true,'v',['authenticated'],['search_path=""','TimeZone=UTC']],
 ['public.ga_roadmap_action_status(uuid)','status','rm_min_writer',true,'v',['authenticated'],['search_path=""','TimeZone=UTC']],
 ['public.ga_roadmap_action_context(uuid)','context','rm_min_writer',true,'v',['authenticated'],['search_path=""','TimeZone=UTC']],
 ['public.ga_roadmap_confirm_action_suggestion(uuid,jsonb)','confirm','rm_min_writer',true,'v',['authenticated'],['search_path=""','TimeZone=UTC']],
 ['ga_private.rm_min_command_matches(uuid,public.akatsuki_requests,uuid)','match','postgres',false,'s',['rm_min_writer'],['search_path=""']],
 ['ga_private.rm_min_command_suggestion(uuid,uuid,text,jsonb)','suggestion','postgres',true,'v',['rm_min_writer'],['search_path=""']],
 ['ga_private.rm_min_command_journal(uuid,public.akatsuki_requests)','journal','postgres',true,'v',['rm_min_writer'],['search_path=""','TimeZone=UTC']],
 ['ga_private.rm_min_command_guard(text,public.akatsuki_requests,public.akatsuki_requests)','command_guard','postgres',true,'v',['authenticated'],['search_path=""']]
];
const replaced=[['ga_private.rm_min_fence()','fence'],['ga_private.rm_min_validate(uuid,bigint)','validate']];
const policies=[
 ['public.roadmap_suggestions','rm_min_suggestion_read','r','user_id',true,false],
 ['public.roadmap_suggestions','rm_min_suggestion_update','w','user_id',true,true],
 ['public.roadmap_suggestion_answers','rm_min_suggestion_answer_read','r','user_id',true,false],
 ['public.roadmap_suggestion_answers','rm_min_suggestion_answer_insert','a','user_id',false,true],
 ['ga_private.rm_min_commands','rm_min_command_owner','*','owner_id',true,true],
 ['ga_private.rm_min_suggestion_receipts','rm_min_suggestion_receipt_owner','*','owner_id',true,true],
];
const qtable=(schema,name)=>schema+'."'+name+'"';
const publicLock="lock table "+publicBase.map(t=>qtable('public',t)).join(',')+" in access exclusive mode;\n";
const privateLock="lock table "+privateBase.map(t=>qtable('ga_private',t)).join(',')+" in access exclusive mode;\n";
const lockExtra="lock table public.roadmap_suggestion_answers in access exclusive mode;\n";
const lockPrivateExtra="lock table ga_private.rm_min_commands,ga_private.rm_min_suggestion_receipts in access exclusive mode;\n";
const allPublicLock="lock table "+publicRows.map(t=>qtable('public',t)).join(',')+" in access exclusive mode;\n";
const fail=(expr,code)=>"if not coalesce(("+expr+"),false) then raise exception "+lit(code)+";end if;\n";
const hashExpr=expr=>"encode(sha256(convert_to(("+expr+")::text,'UTF8')),'hex')";
const eqBody=(sig,body)=>"exists(select from pg_proc where oid=to_regprocedure("+lit(sig)+") and "+hashExpr("replace(prosrc,chr(13),'')")+"="+lit(sha(body.replaceAll('\r','')))+")";
function extract(sql,sig,tag,last=false){
 const name=sig.split('(')[0],re=new RegExp('^create (?:or replace )?function '+name.replaceAll('.','\\.')+'\\(','gm');
 const matches=[...sql.matchAll(re)];need(matches.length===(last?2:1)||last&&matches.length===1,'RM_PACKAGE_ROUTINE_ANCHOR');
 const start=matches[last?matches.length-1:0].index;
 const open='as $'+tag+'$',at=sql.indexOf(open,start),end=sql.indexOf('$'+tag+'$;',at+open.length);
 need(at>start&&end>at,'RM_PACKAGE_ROUTINE_DELIMITER');
 return {sql:sql.slice(start,end+tag.length+3),body:sql.slice(at+open.length,end)};
}
function inner(s,profile,marker){
 need((s.match(/^begin;$/gm)||[]).length===1&&(s.match(/^commit;$/gm)||[]).length===1&&!/^rollback;$/m.test(s),'RM_PACKAGE_COMPONENT_BOUNDARY');
 s=s.replace(/^begin;\n/,'').replace(/\ncommit;\s*$/,'\n');
 // Keep every component-specific guard. Adapt only the disposable target
 // marker and custody identity for the never-executable hosted REVIEW shape.
 if(profile.tls){
  s=exact(s,"current_database()<>'rm_min_fixture'","current_database()<>'postgres'");
  s=exact(s,"current_setting('"+marker+"',true) is distinct from 'synthetic-only'",
   "not exists(select from pg_stat_ssl where pid=pg_backend_pid() and ssl)");
  s=s.replaceAll("'rm_fixture_admin'::regrole","'supabase_admin'::regrole");
 }else s="set local "+marker+"='synthetic-only';\n"+s;
 return s;
}
export async function verifySources(){
 for(const [p,expected] of Object.entries(pins))need(blob(await readFile(new URL('../'+p,import.meta.url)))===expected,'RM_PACKAGE_SOURCE_PIN');
}
function boundary(s,profile){
 need(typeof s==='string'&&s.length<32*1024*1024&&(s.match(/^begin;$/gm)||[]).length===1&&
 (s.match(/^commit;$/gm)||[]).length===1&&!/^rollback;$/m.test(s)&&s.split(refusal).length===2&&
 s.indexOf(refusal)<s.indexOf('do $rm_target$')&&s.includes("current_database()="+lit(profile.database))&&
 s.includes(lit(profile.bootstrap)+"::regrole")&&/\ncommit;\n$/.test(s),'RM_PACKAGE_BASE_BOUNDARY');
}
const seq="public.roadmap_suggestion_answers_id_seq";
const answerDigest="jsonb_build_array((select case when count(*)>100000 then null else "+hashExpr("coalesce(string_agg(h,'' order by h),'')")+" end from (select "+hashExpr('to_jsonb(x)')+" h from public.roadmap_suggestion_answers x limit 100001) r),(select jsonb_build_array(last_value,is_called) from "+seq+"))";
const extraBefore="do $rm_pkg_answer_before$ declare w jsonb; begin w:="+answerDigest+"; if w->0='null'::jsonb then raise exception 'RM_PACKAGE_ROWS_CAP';end if;perform set_config('rm_a5c.package_answer_witness',w::text,true);end $rm_pkg_answer_before$;\n";
const extraAfter="do $rm_pkg_answer_after$ begin if current_setting('rm_a5c.package_answer_witness',true)::jsonb is distinct from "+answerDigest+" then raise exception 'RM_PACKAGE_ANSWER_ROWS_CHANGED';end if;end $rm_pkg_answer_after$;\n";
const rowDigest="jsonb_build_object("+publicRows.map(t=>lit(t)+",(select case when count(*)>100000 then null else "+hashExpr("coalesce(string_agg(h,'' order by h),'')")+" end from (select "+hashExpr("to_jsonb(x)")+" h from public."+t+" x limit 100001) r)").join(',')+",'akatsuki_seq',(select jsonb_build_array(last_value,is_called) from public.akatsuki_seq),'answer_seq',(select jsonb_build_array(last_value,is_called) from "+seq+"))";
// A second in-transaction witness compares the whole existing catalog scope
// before/after the extension. Only the precisely checked new objects, two
// replacement bodies and six+seven column grants are normalized out.
function catalogDigest(){
 const newOids=signatures.map(([s])=>"to_regprocedure("+lit(s)+")").join(',');
 const oldOids=replaced.map(([s])=>"to_regprocedure("+lit(s)+")").join(',');
 const rels=tables.map(t=>"'ga_private."+t+"'").join(',');
 const acl=(expr,remove)=>"(select coalesce(jsonb_agg(v order by v),'[]'::jsonb) from unnest(coalesce("+expr+"::text[],array[]::text[])) v where not ("+remove+" and v like 'rm_min_writer=%'))";
 const privRel="n.nspname='public' and c.relname='roadmap_suggestions'";
 const privCol="n.nspname='public' and ((c.relname='roadmap_suggestions' and a.attname in ("+list(pcols)+")) or (c.relname='roadmap_suggestion_answers' and a.attname in ("+list(acols)+")))";
 const policySkip=policies.map(([t,name])=>"(p.polrelid=to_regclass("+lit(t)+") and p.polname="+lit(name)+")").join(' or ');
 const userSchema="n.nspname not in ('pg_catalog','information_schema') and n.nspname not like 'pg_toast%' and n.nspname not like 'pg_temp%'";
 const relScope="(n.nspname||'.'||c.relname) not in ("+rels+")";
 const sections={
  routines:"select p.oid,case when p.oid in ("+oldOids+") then to_jsonb(p)-'prosrc' else to_jsonb(p) end v from pg_proc p join pg_namespace n on n.oid=p.pronamespace where "+userSchema+" and not exists(select from unnest(array["+newOids+"]) x where x=p.oid)",
  relations:"select c.oid,jsonb_build_array(c.relname,c.relnamespace,c.relowner,c.relkind,c.relrowsecurity,c.relforcerowsecurity,c.relispartition,"+acl('c.relacl',privRel)+") v from pg_class c join pg_namespace n on n.oid=c.relnamespace where "+userSchema+" and "+relScope+" and c.relkind in ('r','p','v','m','f','S')",
  columns:"select c.oid,a.attnum,jsonb_build_array(to_jsonb(a)-'attacl',"+acl('a.attacl',privCol)+",pg_get_expr(d.adbin,d.adrelid)) v from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum where "+userSchema+" and "+relScope+" and c.relkind in ('r','p','v','m','f','S') and a.attnum>0",
  policies:"select p.oid,to_jsonb(p) v from pg_policy p join pg_class c on c.oid=p.polrelid join pg_namespace n on n.oid=c.relnamespace where "+userSchema+" and "+relScope+" and not coalesce(("+policySkip+"),false)",
  triggers:"select t.oid,to_jsonb(t) v from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where "+userSchema+" and "+relScope+" and not t.tgisinternal",
  constraints:"select k.oid,to_jsonb(k) v from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace where "+userSchema+" and "+relScope,
  indexes:"select i.indexrelid,to_jsonb(i) v from pg_index i join pg_class c on c.oid=i.indrelid join pg_namespace n on n.oid=c.relnamespace where "+userSchema+" and "+relScope,
  rules:"select r.oid,to_jsonb(r) v from pg_rewrite r join pg_class c on c.oid=r.ev_class join pg_namespace n on n.oid=c.relnamespace where "+userSchema+" and "+relScope,
  schemas:"select n.oid,to_jsonb(n) v from pg_namespace n where "+userSchema,
  roles:"select oid,to_jsonb(r)-'rolpassword' v from pg_roles r",
  memberships:"select oid,to_jsonb(m) v from pg_auth_members m",
  defaults:"select oid,to_jsonb(d) v from pg_default_acl d",
  events:"select oid,to_jsonb(e) v from pg_event_trigger e",
 };
 return "jsonb_build_object("+Object.entries(sections).map(([k,query])=>lit(k)+","+hashExpr("(select coalesce(jsonb_agg(to_jsonb(q) order by to_jsonb(q)::text),'[]'::jsonb) from ("+query+") q)")).join(',')+")";
}
const beforeWitness=()=> "do $rm_pkg_before$ declare package_row_witness jsonb;begin package_row_witness:="+rowDigest+";if exists(select from jsonb_each(package_row_witness) v where v.value='null'::jsonb) then raise exception 'RM_PACKAGE_ROWS_CAP';end if;perform set_config('rm_a5c.package_rows',package_row_witness::text,true);perform set_config('rm_a5c.package_catalog',("+catalogDigest()+")::text,true);end $rm_pkg_before$;\n";
const afterWitness=()=> "do $rm_pkg_after$ declare actual jsonb; wanted jsonb; section text;begin if current_setting('rm_a5c.package_rows',true)::jsonb is distinct from "+rowDigest+" then raise exception 'RM_PACKAGE_ROWS_CHANGED';end if;actual:="+catalogDigest()+";wanted:=current_setting('rm_a5c.package_catalog',true)::jsonb;for section in select jsonb_object_keys(actual) loop if actual->section is distinct from wanted->section then raise exception 'RM_PACKAGE_UNRELATED_METADATA_DRIFT: %',section;end if;end loop;end $rm_pkg_after$;\n";
function dependencyGuard(){
 let s='';
 for(const t of ['roadmap_suggestions','roadmap_suggestion_answers','weekly_focus_entries'])s+=fail("exists(select from pg_class where oid=to_regclass("+lit('public.'+t)+") and relowner='postgres'::regrole and relkind='r' and relrowsecurity)",'RM_PACKAGE_DEPENDENCY');
 s+=fail("pg_get_serial_sequence('public.roadmap_suggestion_answers','id')="+lit(seq),"RM_PACKAGE_ANSWER_SEQUENCE");
 s+=fail("exists(select from pg_constraint where conrelid='public.roadmap_suggestion_answers'::regclass and contype='u' and convalidated and not condeferrable and array(select a.attname::text from unnest(conkey) with ordinality k(num,pos) join pg_attribute a on a.attrelid=conrelid and a.attnum=k.num order by k.pos)=array['user_id','seq'])",'RM_PACKAGE_ANSWER_IDENTITY');
 return "do $rm_pkg_dependencies$ begin\n"+s+"end $rm_pkg_dependencies$;\n";
}
function absentGuard(old){
 let s='';
 for(const [sig] of signatures)s+=fail("to_regprocedure("+lit(sig)+") is null",'RM_PACKAGE_OBJECT_COLLISION');
 for(const t of tables)s+=fail("to_regclass("+lit('ga_private.'+t)+") is null",'RM_PACKAGE_OBJECT_COLLISION');
 for(const [t,name] of policies.filter(p=>p[0].startsWith('public.')))s+=fail("not exists(select from pg_policy where polrelid="+lit(t)+"::regclass and polname="+lit(name)+")",'RM_PACKAGE_OBJECT_COLLISION');
 for(const t of ['public.roadmap_suggestions','public.roadmap_suggestion_answers','public.weekly_focus_entries']){
  s+=fail("not has_any_column_privilege('rm_min_writer',"+lit(t)+",'SELECT,INSERT,UPDATE,REFERENCES') and not has_table_privilege('rm_min_writer',"+lit(t)+",'DELETE,TRUNCATE,TRIGGER,MAINTAIN')",'RM_PACKAGE_PRIOR_WRITER_SCOPE');
 }
 for(const [sig,body] of old)s+=fail(eqBody(sig,body.body),'RM_PACKAGE_PRIOR_BODY');
 return "do $rm_pkg_absent$ begin\n"+s+"end $rm_pkg_absent$;\n";
}
function installedGuard(bodies,latest){
 let s='';
 for(const [sig,tag,owner,definer,volatility,allowed,config] of signatures){
  const o=lit(sig)+'::regprocedure',body=bodies.get(sig);
  s+=fail(eqBody(sig,body.body)+" and exists(select from pg_proc where oid="+o+" and proowner="+lit(owner)+"::regrole and prosecdef="+definer+" and provolatile="+lit(volatility)+" and proconfig=array["+list(config)+"])",'RM_PACKAGE_ROUTINE_BODY_OR_SHAPE');
  s+=fail("not exists(select from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where p.oid="+o+" and (a.grantee=0 or pg_get_userbyid(a.grantee) not in ("+list([owner,...allowed])+") or a.grantor<>p.proowner or a.privilege_type<>'EXECUTE' or (a.grantee<>p.proowner and a.is_grantable)))",'RM_PACKAGE_ROUTINE_ACL');
  for(const actor of actors)s+=fail((allowed.includes(actor)||actor===owner?'':'not ')+"has_function_privilege("+lit(actor)+","+o+",'EXECUTE')",'RM_PACKAGE_ROUTINE_EFFECTIVE');
 }
 for(const [sig,r] of latest)s+=fail(eqBody(sig,r.body),'RM_PACKAGE_REPLACED_BODY');
 for(const t of tables){
  const o=lit('ga_private.'+t)+'::regclass';
  s+=fail("exists(select from pg_class where oid="+o+" and relkind='r' and relrowsecurity and not relforcerowsecurity and relowner='postgres'::regrole)",'RM_PACKAGE_PRIVATE_RELATION');
  s+=fail("not exists(select from pg_class c cross join lateral aclexplode(c.relacl) a where c.oid="+o+" and (a.grantee not in ('postgres'::regrole,'rm_min_writer'::regrole) or a.grantor<>c.relowner or (a.grantee='rm_min_writer'::regrole and (a.is_grantable or a.privilege_type not in ('SELECT','INSERT'))))) and not exists(select from pg_attribute where attrelid="+o+" and attnum>0 and attacl is not null)",'RM_PACKAGE_PRIVATE_ACL');
  for(const actor of actors)for(const privilege of ['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'])
   s+=fail((actor==='rm_min_writer'&&['SELECT','INSERT'].includes(privilege)?'':'not ')+"has_table_privilege("+lit(actor)+","+o+","+lit(privilege)+")",'RM_PACKAGE_PRIVATE_EFFECTIVE');
  const prefix=t==='rm_min_commands'?'rm_min_command':'rm_min_suggestion_receipt';
  for(const [name,type] of [[prefix+'_immutable',27],[prefix+'_no_truncate',34]])s+=fail("exists(select from pg_trigger where tgrelid="+o+" and tgname="+lit(name)+" and tgenabled='A' and tgtype="+type+" and not tgisinternal and tgfoid='ga_private.rm_min_review_guard()'::regprocedure)",'RM_PACKAGE_IMMUTABLE_TRIGGER');
  s+=fail("(select count(*)=2 from pg_trigger where tgrelid="+o+" and not tgisinternal) and (select count(*)=1 from pg_policy where polrelid="+o+")",'RM_PACKAGE_PRIVATE_SCOPE');
 }
 const identity=(t,type,cols)=>"exists(select from pg_constraint k join pg_index i on i.indexrelid=k.conindid where k.conrelid="+lit('ga_private.'+t)+"::regclass and k.contype="+lit(type)+" and k.convalidated and not k.condeferrable and i.indisunique and i.indisvalid and i.indisready and i.indimmediate and i.indpred is null and i.indnkeyatts="+cols.length+" and array(select a.attname::text from unnest(k.conkey) with ordinality c(num,pos) join pg_attribute a on a.attrelid=k.conrelid and a.attnum=c.num order by c.pos)=array["+list(cols)+"])";
 for(const [t,k,c] of [['rm_min_commands','p',['owner_id','request_id']],['rm_min_commands','u',['owner_id','source_id','base_seq']],['rm_min_suggestion_receipts','p',['owner_id','request_id']],['rm_min_suggestion_receipts','u',['owner_id','command_seq']]])s+=fail(identity(t,k,c),'RM_PACKAGE_PRIVATE_IDENTITY');
 for(const [t,name,cmd,field,use,check] of policies){
  const norm="("+field+"=ga_private.rm_min_actor())";
  s+=fail("exists(select from pg_policy where polrelid="+lit(t)+"::regclass and polname="+lit(name)+" and polcmd="+lit(cmd)+" and polpermissive and polroles=array['rm_min_writer'::regrole::oid] and "+(use?"regexp_replace(pg_get_expr(polqual,polrelid),'[[:space:]]','','g')="+lit(norm):"polqual is null")+" and "+(check?"regexp_replace(pg_get_expr(polwithcheck,polrelid),'[[:space:]]','','g')="+lit(norm):"polwithcheck is null")+")",'RM_PACKAGE_POLICY_SHAPE');
 }
 for(const [t,allowed] of [['roadmap_suggestions',['SELECT']],['roadmap_suggestion_answers',[]]]){
  const o=lit('public.'+t)+'::regclass';
  for(const p of ['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'])
   s+=fail((allowed.includes(p)?'':'not ')+"has_table_privilege('rm_min_writer',"+o+","+lit(p)+") and not has_table_privilege('rm_min_writer',"+o+","+lit(p+' WITH GRANT OPTION')+")",'RM_PACKAGE_PUBLIC_WRITER_SCOPE');
  s+=fail("not exists(select from pg_class c cross join lateral aclexplode(c.relacl) a where c.oid="+o+" and a.grantee='rm_min_writer'::regrole and (a.grantor<>c.relowner or a.is_grantable"+(allowed.length?" or a.privilege_type not in ("+list(allowed)+")":" or true")+"))",'RM_PACKAGE_PUBLIC_GRANTOR');
  const cells=t==='roadmap_suggestions'?pcols.map(c=>[c,'UPDATE']):[...['user_id','seq'].map(c=>[c,'SELECT']),...acols.map(c=>[c,'INSERT'])];
  const expected=cells.map(([c,p])=>"("+lit(c)+","+lit(p)+")").join(',');
  s+=fail("(select count(*)="+cells.length+" from pg_attribute a cross join lateral aclexplode(a.attacl) x where a.attrelid="+o+" and x.grantee='rm_min_writer'::regrole) and not exists(select from pg_attribute a cross join lateral aclexplode(a.attacl) x where a.attrelid="+o+" and x.grantee='rm_min_writer'::regrole and (x.grantor<>'postgres'::regrole or x.is_grantable or (a.attname::text,x.privilege_type) not in ("+expected+")))",'RM_PACKAGE_COLUMN_SCOPE');
  for(const [c,p] of cells)s+=fail("has_column_privilege('rm_min_writer',"+o+","+lit(c)+","+lit(p)+") and not has_column_privilege('rm_min_writer',"+o+","+lit(c)+","+lit(p+' WITH GRANT OPTION')+")",'RM_PACKAGE_COLUMN_EFFECTIVE');
 }
 s+=fail("not has_any_column_privilege('rm_min_writer','public.weekly_focus_entries','SELECT,INSERT,UPDATE,REFERENCES') and not has_sequence_privilege('rm_min_writer',"+lit(seq)+",'USAGE,SELECT,UPDATE')",'RM_PACKAGE_WRITER_EXTERNAL_SCOPE');
 return "do $rm_pkg_installed$ begin\n"+s+"end $rm_pkg_installed$;\n";
}
export async function composeDraft(base,kind){
 const profile=profiles[kind];need(!!profile,'RM_PACKAGE_PROFILE');
 for(const x of [base.f,base.i])boundary(x,profile);
 await verifySources();
 const original=render(await readFile(new URL('../minimum-enabled/enabled-fixture.sql',import.meta.url),'utf8'));
 const old=new Map(replaced.map(([sig,tag])=>[sig,extract(original,sig,tag)]));
 for(const [sig,r] of old)need(base.f.includes(r.sql),'RM_PACKAGE_BASE_ROUTINE_DRIFT');
 const rawSnapshot=await disposableSnapshotSql(),rawAction=await actionDelta(),rawSuggestion=await suggestionDelta();
 const stages=[['snapshot',rawSnapshot,'rm_app_contract.fixture'],['checked-action',rawAction,'rm_checked_actions.fixture'],['suggestion',rawSuggestion,'rm_akatsuki_compat.fixture']];
 const forward=stages.map(([name,s,marker])=>'-- Reviewed component: '+name+'\n'+inner(s,profile,marker)).join('\n');
 const latest=new Map(replaced.map(([sig,tag])=>[sig,extract(rawAction,sig,tag)]));
 const combined=rawSnapshot+'\n'+rawAction+'\n'+rawSuggestion;
 const bodies=new Map(signatures.map(([sig,tag])=>[sig,extract(combined,sig,tag,sig.includes('rm_min_command_suggestion'))]));
 const post=installedGuard(bodies,latest),pre=absentGuard(old);
 const empty="do $rm_pkg_empty$ begin\n"+[...privateBase,...tables].map(t=>fail("not exists(select from ga_private."+t+")",'RM_PACKAGE_INVERSE_NONEMPTY')).join('')+"end $rm_pkg_empty$;\n";
 // Empty-state inverse only; restore replaced bodies before dropping helpers.
 const inverse=[
  "grant rm_min_writer to postgres with set true, inherit false granted by postgres;",
  "grant create on schema ga_private to rm_min_writer;",
  "set local role rm_min_writer;",
  ...signatures.filter(x=>x[0].startsWith('public.')).slice().reverse().map(([sig])=>'drop function '+sig+' restrict;'),
  old.get('ga_private.rm_min_validate(uuid,bigint)').sql.replace('create function','create or replace function'),
  "reset role;","revoke create on schema ga_private from rm_min_writer;","revoke rm_min_writer from postgres granted by postgres;",
  old.get('ga_private.rm_min_fence()').sql.replace('create function','create or replace function'),
  ...signatures.filter(x=>x[0].startsWith('ga_private.')).slice().reverse().map(([sig])=>'drop function '+sig+' restrict;'),
  "drop table ga_private.rm_min_suggestion_receipts restrict;","drop table ga_private.rm_min_commands restrict;",
  ...policies.filter(p=>p[0].startsWith('public.')).map(([t,n])=>'drop policy '+n+' on '+t+' restrict;'),
  "revoke select on public.roadmap_suggestions from rm_min_writer restrict;",
  "revoke update("+pcols.join(',')+") on public.roadmap_suggestions from rm_min_writer restrict;",
  "revoke select(user_id,seq) on public.roadmap_suggestion_answers from rm_min_writer restrict;",
  "revoke insert("+acols.join(',')+") on public.roadmap_suggestion_answers from rm_min_writer restrict;",
 ].join('\n')+'\n';
 const target=targetGuard(profile,true)+custodyGuard(profile);
 // Extend the old lock set in the same order in both directions. The old
 // forward witnesses still validate the entire old installer BEFORE the
 // extension. The old inverse validates the same baseline AFTER unwinding it.
 let f=exact(base.f,publicLock,allPublicLock+dependencyGuard()+extraBefore);
 f=exact(f,'\ncommit;\n','\n'+target+pre+beforeWitness()+forward+'\n'+target+post+empty+afterWitness()+extraAfter+'commit;\n');
 let i=exact(base.i,publicLock,allPublicLock+dependencyGuard()+extraBefore);
 const eventBlock=/do \$rm_events\$ begin[\s\S]*?end \$rm_events\$;\n/.exec(i)?.[0];
 need(!!eventBlock,'RM_PACKAGE_EVENT_GUARD');
 i=exact(i,privateLock,privateLock+lockPrivateExtra+target+eventBlock+post+empty+beforeWitness()+inverse+target+pre+afterWitness());
 i=exact(i,'\ncommit;\n','\n'+extraAfter+'commit;\n');
 for(const s of [f,i])boundary(s,profile);
 need(i.indexOf('RM_PACKAGE_INVERSE_NONEMPTY')<i.indexOf('drop function public.ga_roadmap_confirm_action_suggestion')&&
  i.indexOf('drop table ga_private.rm_min_suggestion_receipts')<i.indexOf('drop table ga_private.rm_min_commands')&&
  i.indexOf('drop table ga_private.rm_min_commands')<i.indexOf('RM_PROFILE_PRIVATE_ROUTINE_COUNT'),'RM_PACKAGE_INVERSE_ORDER');
 return {f,i,manifest:{protocol:'rm.a5c.private-package-successor.v1',revision,sourcePins:pins,
  base:{forward:sha(base.f),inverse:sha(base.i)},components:stages.map(([name,s])=>({name,sha256:sha(s)})),
  publicRoutines:signatures.filter(x=>x[0].startsWith('public.')).map(x=>x[0]),privateRoutines:signatures.filter(x=>x[0].startsWith('ga_private.')).map(x=>x[0]),
  privateTables:tables.map(t=>'ga_private.'+t),replacedRoutines:replaced.map(x=>x[0]),forward:sha(f),inverse:sha(i),
  emptyStateInverseOnly:true,entryRefusalRetained:true,reviewOnly:true,productionQualified:false,installationAuthorized:false,activationAuthorized:false,
  hostedApplicationConfigured:false,sourceAdmissionAllowed:false,
  gates:['remaining legacy writer dispositions','actual private catalog/column and identity-sequence compatibility','hosted runtime and reminder status-view verification','final combined app and database qualification','separate owner authorization for exact transaction and deployment']}};
}
