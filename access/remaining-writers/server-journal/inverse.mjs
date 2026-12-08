// Exact empty-state inverse of the pinned disposable journal component.
// No hosted profile, private input, installer, admission or history deletion.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const sha=s=>createHash('sha256').update(s).digest('hex');
const lit=s=>"'"+String(s).replaceAll("'","''")+"'";
const list=xs=>xs.map(lit).join(',');
const fail=(condition,code)=>`if not coalesce((${condition}),false) then raise exception '${code}';end if;\n`;
// Empty catalog ACLs are zero-dimensional arrays in PostgreSQL. aclexplode
// rejects those arrays, although they correctly represent no explicit cells.
// NULL likewise means no explicit cells here: effective/default privileges
// are checked separately, and expected nonempty ACLs still fail exact matching.
const acl=expression=>`aclexplode(case when cardinality(${expression})>0 then ${expression} else null::aclitem[] end)`;
async function pinned(path,expected){
 const text=await readFile(new URL(path,import.meta.url),'utf8');
 assert.equal(blob(text),expected,path);return text;
}
const checked=await pinned('../../checked-actions/component.sql','2d568b450312753b208ec0b241146dcb31a85766');
const component=await pinned('./component.sql','8e536283c40f733b8c2f14518c6c661a588511bd');
function extract(source,name,tag){
 const re=new RegExp('create (?:or replace )?function '+name.replaceAll('.','\\.')+'\\([\\s\\S]*? as \\$'+tag+'\\$([\\s\\S]*?)\\$'+tag+'\\$;','g');
 const matches=[...source.matchAll(re)];assert.equal(matches.length,1,name);
 return {sql:matches[0][0],body:matches[0][1]};
}
const writer='rm_wf_command_writer';
const journal='ga_private.rm_min_command_journal(uuid,public.akatsuki_requests)';
const priorJournal=extract(checked,'ga_private.rm_min_command_journal','journal');
const priorCommandGuard=extract(checked,'ga_private.rm_min_command_guard','command_guard');
const privateTables=['rm_min_roots','rm_min_sources','rm_min_permits','rm_min_pairs','rm_min_receipts',
 'rm_min_commands','rm_min_suggestion_receipts','rm_wf_server_receipts'];
const readTables=['ga_private.rm_min_commands','ga_private.rm_min_sources','ga_private.rm_min_pairs',
 'ga_private.rm_min_permits','ga_private.rm_min_receipts','public.akatsuki_requests','public.weekly_focus_entries'];
const receipt='ga_private.rm_wf_server_receipts';
const actors=['anon','authenticated','service_role','authenticator','cp_excel_owner','rm_min_writer',writer];
// signature, delimiter, owner, language, definer, volatility, config, grantees,
// argument names, result type. All source bytes above are immutable pins.
const routines=[
 ['ga_private.rm_wf_command_identity(public.akatsuki_requests)','identity','postgres','sql',false,'s',['search_path=""','TimeZone=UTC'],[writer],['q'],'jsonb'],
 ['ga_private.rm_wf_legacy_fence()','fence','postgres','plpgsql',false,'v',['search_path=""'],[],[],'trigger'],
 ['ga_private.rm_wf_flat_plan(jsonb,text,text,jsonb,bigint)','plan','postgres','plpgsql',false,'v',['search_path=""'],[writer],['p_payload','p_sub','p_kind','p_base','p_now'],'jsonb'],
 ['ga_private.rm_wf_apply_command(bigint,text)','apply',writer,'plpgsql',true,'v',['search_path=""','TimeZone=UTC'],['authenticated'],['p_seq','p_board'],'jsonb'],
 ['public.ga_weekly_focus_apply_roadmap_command(bigint,text)','rpc','postgres','sql',false,'v',['search_path=""'],['authenticated'],['p_seq','p_board'],'jsonb'],
 [journal,'journal','postgres','plpgsql',true,'v',['search_path=""','TimeZone=UTC'],['rm_min_writer'],['p_actor','q'],'boolean']
];
const newRoutines=routines.slice(0,-1);
const bodies=new Map(routines.map(([sig,tag])=>[sig,extract(component,sig.split('(')[0],tag)]));
const policies=[
 ['ga_private.rm_min_commands','rm_wf_command_read','r','owner_id',true,false],
 ['ga_private.rm_min_sources','rm_wf_source_read','r','owner_id',true,false],
 ['ga_private.rm_min_pairs','rm_wf_pair_read','r','owner_id',true,false],
 ['ga_private.rm_min_permits','rm_wf_permit_read','r','owner_id',true,false],
 ['ga_private.rm_min_receipts','rm_wf_base_receipt_read','r','owner_id',true,false],
 ['public.akatsuki_requests','rm_wf_request_read','r','user_id',true,false],
 ['public.weekly_focus_entries','rm_wf_entry_read','r','user_id',true,false],
 ['public.weekly_focus_entries','rm_wf_entry_update','w','user_id',true,true],
 [receipt,'rm_wf_receipt_read','r','owner_id',true,false],
 [receipt,'rm_wf_receipt_insert','a','owner_id',false,true]
];
const triggers=[
 ['public.weekly_focus_entries','rm_wf_legacy_fence','ga_private.rm_wf_legacy_fence()',29],
 ['public.weekly_focus_entries','rm_wf_legacy_no_truncate','ga_private.rm_wf_legacy_fence()',34],
 [receipt,'rm_wf_receipt_immutable','ga_private.rm_min_review_guard()',27],
 [receipt,'rm_wf_receipt_no_truncate','ga_private.rm_min_review_guard()',34]
];
const suggestionFunctions=[
 'ga_private.rm_min_suggestion_class(uuid,text,uuid,jsonb)',
 'ga_private.rm_min_answer_class(uuid,text,bigint)',
 'ga_private.rm_min_ordinary_answer_event(uuid,text,bigint,text,text,text,text)',
 'ga_private.rm_min_suggestion_checked_effect(uuid,text,text,timestamptz,bigint,text,text)',
 'ga_private.rm_min_suggestion_statement_lock()',
 'ga_private.rm_min_suggestion_row_fence()',
 'ga_private.rm_min_suggestion_answer_fence()'
];
const suggestionTriggers=[['roadmap_suggestions','rm_min_suggestion_lock'],['roadmap_suggestions','rm_min_suggestion_rows'],
 ['roadmap_suggestions','rm_min_suggestion_no_truncate'],['roadmap_suggestion_answers','rm_min_answer_lock'],
 ['roadmap_suggestion_answers','rm_min_answer_rows'],['roadmap_suggestion_answers','rm_min_answer_no_truncate']];

const target=()=>"do $rm_wf_inverse_target$ begin\n"+
 fail("current_database()='rm_min_fixture' and current_user='postgres' and session_user='postgres'"+
  " and current_setting('server_version_num')::int=170006"+
  " and current_setting('rm_wf_server_journal.fixture',true)='synthetic-only'"+
  " and current_setting('session_replication_role')='origin'"+
  " and exists(select from pg_roles where rolname='postgres' and rolcreaterole and not rolsuper)",
  'RM_WF_INVERSE_DISPOSABLE_ONLY')+
 privateTables.map(t=>fail(`to_regclass('ga_private.${t}') is not null`,'RM_WF_INVERSE_PREDECESSOR')).join('')+
 "end $rm_wf_inverse_target$;\n";
const empty=()=>"do $rm_wf_inverse_empty$ begin\n"+
 privateTables.map(t=>fail(`not exists(select from ga_private.${t})`,'RM_WF_INVERSE_NONEMPTY')).join('')+
 "end $rm_wf_inverse_empty$;\n";
const locks="lock table public.akatsuki_requests,public.weekly_focus_entries,public.roadmap_suggestions,public.roadmap_suggestion_answers in access exclusive mode;\n"+
 'lock table '+privateTables.map(t=>'ga_private.'+t).join(',')+' in access exclusive mode;\n';

function routineCheck(spec,body){
 const [sig,,owner,language,definer,volatility,config,allowed,args,result]=spec;
 const oid=`to_regprocedure(${lit(sig)})`,grantees=[owner,...allowed];
 let sql=fail(`exists(select from pg_proc p join pg_language l on l.oid=p.prolang where p.oid=${oid}`+
  ` and p.proowner=${lit(owner)}::regrole and l.lanname=${lit(language)} and p.prokind='f'`+
  ` and p.prosecdef=${definer} and p.provolatile=${lit(volatility)} and p.proparallel='u'`+
  ` and not p.proleakproof and not p.proisstrict and not p.proretset and p.prorettype=${lit(result)}::regtype`+
  ` and p.proconfig=array[${list(config)}]::text[] and p.pronargdefaults=0 and p.proargdefaults is null`+
  ` and p.proargmodes is null and p.proallargtypes is null and p.prosupport=0 and p.probin is null and p.prosqlbody is null`+
  ` and p.procost=100 and p.prorows=0 and ${args.length?`p.proargnames=array[${list(args)}]::text[]`:'p.proargnames is null'}`+
  ` and encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')=${lit(sha(body))})`,'RM_WF_INVERSE_ROUTINE_DRIFT');
 sql+=fail(`exists(select from pg_proc where oid=${oid} and proacl is not null)`+
  ` and (select count(*)=${grantees.length} from pg_proc p cross join lateral ${acl('p.proacl')} a where p.oid=${oid})`+
  ` and not exists(select from pg_proc p cross join lateral ${acl('p.proacl')} a where p.oid=${oid}`+
  ` and (a.grantee=0 or pg_get_userbyid(a.grantee) not in (${list(grantees)}) or a.grantor<>p.proowner`+
  " or a.privilege_type<>'EXECUTE' or a.is_grantable))",'RM_WF_INVERSE_ROUTINE_ACL');
 for(const actor of actors)sql+=fail(`${grantees.includes(actor)?'':'not '}has_function_privilege(${lit(actor)},${oid},'EXECUTE')`,'RM_WF_INVERSE_ROUTINE_EFFECTIVE');
 return sql;
}
function sameRows(actual,expected,code){
 return fail(`not exists(with actual as (${actual}),expected as (${expected})`+
  ' select from ((select * from actual except select * from expected) union all (select * from expected except select * from actual)) difference)',code);
}
function authorityCheck(){
 let sql=fail(`exists(select from pg_roles where rolname='${writer}' and not rolcanlogin and not rolinherit`+
  ' and not rolsuper and not rolbypassrls and not rolcreaterole and not rolcreatedb and not rolreplication'+
  ' and rolconnlimit=-1 and rolvaliduntil is null and rolconfig is null)','RM_WF_INVERSE_ROLE_DRIFT');
 sql+=fail(`(select count(*)=1 from pg_auth_members where roleid='${writer}'::regrole or member='${writer}'::regrole)`+
  ` and exists(select from pg_auth_members where roleid='${writer}'::regrole and member='postgres'::regrole`+
  " and grantor='rm_fixture_admin'::regrole and admin_option and not set_option and not inherit_option)"+
  ` and not pg_has_role('postgres','${writer}','SET') and not pg_has_role('postgres','${writer}','USAGE')`,
  'RM_WF_INVERSE_CUSTODY_DRIFT');
 sql+=fail("exists(select from pg_namespace where nspname='public' and nspowner='pg_database_owner'::regrole)"+
  " and exists(select from pg_namespace where nspname='ga_private' and nspowner='postgres'::regrole)",
  'RM_WF_INVERSE_SCHEMA_OWNER');
 // Compare every explicit grant to the new role, including grants outside
 // the intended tables/functions; an unexpected dependency is not erased.
 const relationAcl=`select c.oid,a.grantor,a.privilege_type,a.is_grantable from pg_class c cross join lateral ${acl('c.relacl')} a where a.grantee='${writer}'::regrole`;
 const relationCells=[...readTables.map(t=>[t,'SELECT']),[receipt,'SELECT'],[receipt,'INSERT']];
 sql+=sameRows(relationAcl,'values '+relationCells.map(([t,p])=>`(${lit(t)}::regclass::oid,'postgres'::regrole::oid,${lit(p)}::text,false)`).join(','),'RM_WF_INVERSE_RELATION_GRANTS');
 const columnAcl=`select c.oid,v.attname::text,a.grantor,a.privilege_type,a.is_grantable from pg_class c join pg_attribute v on v.attrelid=c.oid cross join lateral ${acl('v.attacl')} a where a.grantee='${writer}'::regrole`;
 sql+=sameRows(columnAcl,'values '+['payload','updated_at'].map(c=>`('public.weekly_focus_entries'::regclass::oid,${lit(c)}::text,'postgres'::regrole::oid,'UPDATE'::text,false)`).join(','),'RM_WF_INVERSE_COLUMN_GRANTS');
 const schemaAcl=`select n.oid,a.grantor,a.privilege_type,a.is_grantable from pg_namespace n cross join lateral ${acl('n.nspacl')} a where a.grantee='${writer}'::regrole`;
 sql+=sameRows(schemaAcl,"values ('public'::regnamespace::oid,'pg_database_owner'::regrole::oid,'USAGE'::text,false),('ga_private'::regnamespace::oid,'postgres'::regrole::oid,'USAGE'::text,false)",'RM_WF_INVERSE_SCHEMA_GRANTS');
 const functionAcl=`select p.oid,a.grantor,a.privilege_type,a.is_grantable from pg_proc p cross join lateral ${acl('p.proacl')} a where a.grantee='${writer}'::regrole`;
 const functionCells=[['ga_private.rm_min_request_actor()','postgres'],['ga_private.rm_min_command_matches(uuid,public.akatsuki_requests,uuid)','postgres'],
  ['ga_private.rm_wf_command_identity(public.akatsuki_requests)','postgres'],['ga_private.rm_wf_flat_plan(jsonb,text,text,jsonb,bigint)','postgres'],
  ['ga_private.rm_wf_apply_command(bigint,text)',writer]];
 sql+=sameRows(functionAcl,'values '+functionCells.map(([s,g])=>`(${lit(s)}::regprocedure::oid,${lit(g)}::regrole::oid,'EXECUTE'::text,false)`).join(','),'RM_WF_INVERSE_FUNCTION_GRANTS');
 sql+=fail(`not exists(select from pg_shdepend d where d.refclassid='pg_authid'::regclass and d.refobjid='${writer}'::regrole and d.deptype='o'`+
  " and not (d.dbid=(select oid from pg_database where datname=current_database()) and d.classid='pg_proc'::regclass"+
  " and d.objid='ga_private.rm_wf_apply_command(bigint,text)'::regprocedure and d.objsubid=0))",'RM_WF_INVERSE_OWNED_DEPENDENCY');
 const classOids=[...new Set(relationCells.map(([t])=>t))].map(t=>lit(t)+'::regclass').join(',');
 const functionOids=functionCells.map(([s])=>lit(s)+'::regprocedure').join(',');
 const policyIds=policies.map(([t,n])=>`(p.polrelid=${lit(t)}::regclass and p.polname=${lit(n)})`).join(' or ');
 sql+=fail(`not exists(select from pg_shdepend d where d.refclassid='pg_authid'::regclass and d.refobjid='${writer}'::regrole and not (`+
  "d.dbid=(select oid from pg_database where datname=current_database()) and ("+
  `(d.classid='pg_class'::regclass and d.deptype='a' and d.objid in (${classOids})) or `+
  `(d.classid='pg_proc'::regclass and d.deptype in ('a','o') and d.objid in (${functionOids})) or `+
  "(d.classid='pg_namespace'::regclass and d.deptype='a' and d.objid in ('public'::regnamespace,'ga_private'::regnamespace)) or "+
  `(d.classid='pg_policy'::regclass and d.deptype='r' and exists(select from pg_policy p where p.oid=d.objid and (${policyIds})))`+
  `) or (d.dbid=0 and d.classid='pg_auth_members'::regclass and exists(select from pg_auth_members m where m.oid=d.objid and m.roleid='${writer}'::regrole and m.member='postgres'::regrole and m.grantor='rm_fixture_admin'::regrole))`+
  '))','RM_WF_INVERSE_UNEXPECTED_DEPENDENCY');
 sql+=fail(`not has_schema_privilege('${writer}','public','CREATE') and not has_schema_privilege('${writer}','ga_private','CREATE')`+
  ` and not has_schema_privilege('${writer}','auth','USAGE')`+
  ` and not has_table_privilege('${writer}','public.weekly_focus_entries','INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES,MAINTAIN')`+
  ` and not has_sequence_privilege('${writer}','public.akatsuki_seq','USAGE,SELECT,UPDATE')`+
  " and not has_any_column_privilege('rm_min_writer','public.weekly_focus_entries','SELECT,INSERT,UPDATE,REFERENCES')",'RM_WF_INVERSE_AUTHORITY_DRIFT');
 return sql;
}
function policyAndTriggerCheck(){
 let sql='';
 for(const [table,name,command,field,using,check] of policies){
  const expr=lit(`(${field}=ga_private.rm_min_request_actor())`);
  sql+=fail(`exists(select from pg_policy where polrelid=${lit(table)}::regclass and polname=${lit(name)}`+
   ` and polcmd=${lit(command)} and polpermissive and polroles=array['${writer}'::regrole::oid]`+
   ` and ${using?`regexp_replace(pg_get_expr(polqual,polrelid),'[[:space:]]','','g')=${expr}`:'polqual is null'}`+
   ` and ${check?`regexp_replace(pg_get_expr(polwithcheck,polrelid),'[[:space:]]','','g')=${expr}`:'polwithcheck is null'})`,'RM_WF_INVERSE_POLICY_DRIFT');
 }
 sql+=fail(`(select count(*)=${policies.length} from pg_policy where '${writer}'::regrole=any(polroles))`+
  ` and (select count(*)=2 from pg_policy where polrelid='${receipt}'::regclass)`,'RM_WF_INVERSE_POLICY_SCOPE');
 for(const [table,name,fn,type] of triggers)sql+=fail(`exists(select from pg_trigger where tgrelid=${lit(table)}::regclass and tgname=${lit(name)}`+
  ` and tgfoid=${lit(fn)}::regprocedure and tgtype=${type} and tgenabled='A' and not tgisinternal`+
  " and tgparentid=0 and tgconstraint=0 and tgconstrrelid=0 and tgconstrindid=0 and not tgdeferrable and not tginitdeferred"+
  " and tgnargs=0 and tgargs=''::bytea and tgattr=''::int2vector and tgqual is null and tgoldtable is null and tgnewtable is null)",
  'RM_WF_INVERSE_TRIGGER_DRIFT');
 sql+=fail(`(select count(*)=2 from pg_trigger where tgrelid='${receipt}'::regclass)`+
  " and (select count(*)=2 from pg_trigger where tgfoid='ga_private.rm_wf_legacy_fence()'::regprocedure)",'RM_WF_INVERSE_TRIGGER_SCOPE');
 return sql;
}
function receiptCheck(){
 let sql=fail(`exists(select from pg_class where oid='${receipt}'::regclass and relowner='postgres'::regrole`+
  " and relkind='r' and relpersistence='p' and relrowsecurity and not relforcerowsecurity and not relispartition"+
  " and reloptions is null and relreplident='d' and relam=(select oid from pg_am where amname='heap'))"+
  ` and not exists(select from pg_inherits where inhrelid='${receipt}'::regclass or inhparent='${receipt}'::regclass)`+
  ` and not exists(select from pg_rewrite where ev_class='${receipt}'::regclass)`,'RM_WF_INVERSE_RECEIPT_SHAPE');
 const columns=[['owner_id','uuid'],['seq','bigint'],['request_id','uuid'],['source_id','uuid'],['request_identity','jsonb'],['reply','jsonb'],['before_sha256','text'],['after_sha256','text']];
 sql+=fail(`(select count(*)=8 from pg_attribute where attrelid='${receipt}'::regclass and attnum>0)`+
  ` and not exists(select from pg_attrdef where adrelid='${receipt}'::regclass)`,'RM_WF_INVERSE_RECEIPT_COLUMNS');
 for(const [index,[name,type]] of columns.entries())sql+=fail(`exists(select from pg_attribute where attrelid='${receipt}'::regclass and attnum=${index+1}`+
  ` and attname=${lit(name)} and atttypid=${lit(type)}::regtype and atttypmod=-1 and attnotnull and not attisdropped`+
  " and attidentity='' and attgenerated='' and not atthasdef and attacl is null)",'RM_WF_INVERSE_RECEIPT_COLUMNS');
 const ownerPrivileges=['INSERT','SELECT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'];
 sql+=sameRows(`select a.grantee,a.grantor,a.privilege_type,a.is_grantable from pg_class c cross join lateral ${acl('c.relacl')} a where c.oid='${receipt}'::regclass`,
  'values '+[...ownerPrivileges.map(p=>`('postgres'::regrole::oid,'postgres'::regrole::oid,${lit(p)}::text,false)`),
   ...['SELECT','INSERT'].map(p=>`('${writer}'::regrole::oid,'postgres'::regrole::oid,${lit(p)}::text,false)`)].join(','),'RM_WF_INVERSE_RECEIPT_ACL');
 for(const [kind,fields] of [['p',['owner_id','seq']],['u',['owner_id','request_id']]])sql+=fail(`exists(select from pg_constraint k join pg_index i on i.indexrelid=k.conindid where k.conrelid='${receipt}'::regclass`+
  ` and k.contype=${lit(kind)} and k.convalidated and not k.condeferrable and not k.condeferred and k.connoinherit and k.conislocal and k.coninhcount=0`+
  " and i.indisunique and i.indisvalid and i.indisready and i.indimmediate and i.indpred is null and i.indexprs is null"+
  " and i.indnkeyatts=2 and i.indnatts=2 and not i.indisreplident and not i.indisclustered"+
  ` and array(select a.attname::text from unnest(k.conkey) with ordinality v(num,pos) join pg_attribute a on a.attrelid=k.conrelid and a.attnum=v.num order by v.pos)=array[${list(fields)}])`,'RM_WF_INVERSE_RECEIPT_IDENTITY');
 sql+=fail(`(select count(*)=4 from pg_constraint where conrelid='${receipt}'::regclass)`+
  ` and (select count(*)=2 from pg_index where indrelid='${receipt}'::regclass)`,'RM_WF_INVERSE_RECEIPT_CONSTRAINTS');
 const checks=[['rm_wf_server_receipts_seq_check','CHECKseq>=1ANDseq<=9007199254740991'],
  ['rm_wf_server_receipts_check',"CHECKbefore_sha256~^[a-f0-9]{64}$ANDafter_sha256~^[a-f0-9]{64}$"]];
 for(const [name,expected] of checks)sql+=fail(`exists(select from pg_constraint k where k.conrelid='${receipt}'::regclass and k.conname=${lit(name)}`+
  " and k.contype='c' and k.convalidated and not k.connoinherit and not k.condeferrable and not k.condeferred"+
  ` and regexp_replace(replace(replace(replace(pg_get_constraintdef(k.oid),'''',''),'::bigint',''),'::text',''),'[[:space:]()]','','g')=${lit(expected)})`,'RM_WF_INVERSE_RECEIPT_CHECKS');
 return sql;
}

// Usable as the composed forward's postcondition. It does not require the
// suggestion extension to have been removed, but always requires empty state.
export function serverJournalInstalledGuardSql(){
 return target()+empty()+"do $rm_wf_inverse_installed$ begin\n"+authorityCheck()+
  routines.map(spec=>routineCheck(spec,bodies.get(spec[0]).body)).join('')+
  policyAndTriggerCheck()+receiptCheck()+"end $rm_wf_inverse_installed$;\n";
}
function predecessorOrder(){
 const spec=['ga_private.rm_min_command_guard(text,public.akatsuki_requests,public.akatsuki_requests)','command_guard','postgres','plpgsql',true,'v',['search_path=""'],['authenticated'],['p_op','p_old','p_new'],'integer'];
 return "do $rm_wf_inverse_order$ begin\n"+
  suggestionFunctions.map(s=>fail(`to_regprocedure(${lit(s)}) is null`,'RM_WF_INVERSE_ORDER')).join('')+
  suggestionTriggers.map(([t,n])=>fail(`not exists(select from pg_trigger where tgrelid='public.${t}'::regclass and tgname=${lit(n)})`,'RM_WF_INVERSE_ORDER')).join('')+
  routineCheck(spec,priorCommandGuard.body)+"end $rm_wf_inverse_order$;\n";
}
function removal(){
 return [
  priorJournal.sql.replace('create function','create or replace function'),
  ...triggers.map(([t,n])=>`drop trigger ${n} on ${t} restrict;`),
  ...policies.map(([t,n])=>`drop policy ${n} on ${t} restrict;`),
  'drop function public.ga_weekly_focus_apply_roadmap_command(bigint,text) restrict;',
  // Match the managed fixture's established custody pattern. Only this
  // transient self-grant is revoked; the checked automatic ADMIN membership
  // disappears with DROP ROLE after all owned/ACL dependencies are gone.
  `grant ${writer} to postgres with set true, inherit false granted by postgres;`,
  `set local role ${writer};`,
  'drop function ga_private.rm_wf_apply_command(bigint,text) restrict;',
  'reset role;',
  `revoke ${writer} from postgres granted by postgres restrict;`,
  'drop function ga_private.rm_wf_flat_plan(jsonb,text,text,jsonb,bigint) restrict;',
  'drop function ga_private.rm_wf_legacy_fence() restrict;',
  'drop function ga_private.rm_wf_command_identity(public.akatsuki_requests) restrict;',
  `revoke select,insert on ${receipt} from ${writer} restrict;`,
  `drop table ${receipt} restrict;`,
  `revoke select on ${readTables.join(',')} from ${writer} restrict;`,
  `revoke update(payload,updated_at) on public.weekly_focus_entries from ${writer} restrict;`,
  `revoke execute on function ga_private.rm_min_request_actor(),ga_private.rm_min_command_matches(uuid,public.akatsuki_requests,uuid) from ${writer} restrict;`,
  `revoke usage on schema public,ga_private from ${writer} restrict;`,
  `drop role ${writer};`
 ].join('\n')+'\n';
}
function removedGuard(){
 return "do $rm_wf_inverse_restored$ begin\n"+
  fail(`to_regrole('${writer}') is null and to_regclass('${receipt}') is null`,'RM_WF_INVERSE_NOT_REMOVED')+
  newRoutines.map(([s])=>fail(`to_regprocedure(${lit(s)}) is null`,'RM_WF_INVERSE_NOT_REMOVED')).join('')+
  policies.filter(([t])=>t!==receipt).map(([t,n])=>fail(`not exists(select from pg_policy where polrelid=${lit(t)}::regclass and polname=${lit(n)})`,'RM_WF_INVERSE_NOT_REMOVED')).join('')+
  triggers.filter(([t])=>t!==receipt).map(([t,n])=>fail(`not exists(select from pg_trigger where tgrelid=${lit(t)}::regclass and tgname=${lit(n)})`,'RM_WF_INVERSE_NOT_REMOVED')).join('')+
  // The writer no longer exists, so the postcondition checks the exact old
  // journal metadata/ACL without querying effective privileges for that role.
  fail(`exists(select from pg_proc where oid=${lit(journal)}::regprocedure and proowner='postgres'::regrole and prosecdef`+
   ` and proconfig=array['search_path=""','TimeZone=UTC']::text[] and encode(sha256(convert_to(prosrc,'UTF8')),'hex')=${lit(sha(priorJournal.body))})`,'RM_WF_INVERSE_PRIOR_JOURNAL')+
  sameRows(`select a.grantee,a.grantor,a.privilege_type,a.is_grantable from pg_proc p cross join lateral ${acl('p.proacl')} a where p.oid=${lit(journal)}::regprocedure`,
   "values ('postgres'::regrole::oid,'postgres'::regrole::oid,'EXECUTE'::text,false),('rm_min_writer'::regrole::oid,'postgres'::regrole::oid,'EXECUTE'::text,false)",'RM_WF_INVERSE_PRIOR_JOURNAL')+
  "end $rm_wf_inverse_restored$;\n";
}
// For a single outer fixture transaction. The target, locks, exact installed
// checks and empty-state refusal remain part of this body; no bare cleanup API.
export function serverJournalInverseBody(){
 return target()+locks+serverJournalInstalledGuardSql()+predecessorOrder()+removal()+removedGuard();
}
export function serverJournalInverse(){
 return "begin;\nset local search_path='';\nset local timezone='UTC';\nset local lock_timeout='3s';\nset local statement_timeout='30s';\n"+
  serverJournalInverseBody()+"commit;\n";
}

// Stable scoped witness for a fixture to take before forward and after inverse.
// Existing relation/column ACLs, helper metadata, policies and triggers remain
// in scope; missing new objects and role are represented by empty arrays.
const witnessRelations=[...readTables,receipt];
const witnessRoutines=[...routines.map(([s])=>s),'ga_private.rm_min_request_actor()',
 'ga_private.rm_min_command_matches(uuid,public.akatsuki_requests,uuid)'];
const rows=query=>`(select coalesce(jsonb_agg(to_jsonb(q) order by to_jsonb(q)::text),'[]'::jsonb) from (${query}) q)`;
const relationOids=witnessRelations.map(t=>`to_regclass(${lit(t)})`).join(',');
export const serverJournalWitnessSql='select jsonb_build_object('+[
 ['roles',`select to_jsonb(r) from pg_roles r where rolname='${writer}'`],
 ['memberships',`select to_jsonb(m) from pg_auth_members m where roleid=to_regrole('${writer}') or member=to_regrole('${writer}')`],
 ['routines',`select to_jsonb(p) from pg_proc p where p.oid in (${witnessRoutines.map(s=>`to_regprocedure(${lit(s)})`).join(',')})`],
 ['relations',`select c.oid,c.relname,c.relnamespace,c.relowner,c.relkind,c.relrowsecurity,c.relforcerowsecurity,c.relacl from pg_class c where c.oid in (${relationOids})`],
 ['columns',`select a.attrelid,a.attnum,a.attname,a.atttypid,a.atttypmod,a.attnotnull,a.attacl,a.attidentity,a.attgenerated from pg_attribute a where a.attrelid in (${relationOids}) and a.attnum>0`],
 ['policies',`select to_jsonb(p) from pg_policy p where p.polrelid in (${relationOids})`],
 ['triggers',`select to_jsonb(t) from pg_trigger t where t.tgrelid in (${relationOids}) and not t.tgisinternal`],
 ['schemas',"select oid,nspname,nspowner,nspacl from pg_namespace where nspname in ('public','ga_private')"]
].map(([name,query])=>lit(name)+','+rows(query)).join(',')+');';
