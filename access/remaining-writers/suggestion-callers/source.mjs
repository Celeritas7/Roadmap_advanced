// Exact published suggestion routines on a bounded synthetic dependency set.
// Historical migration guards are not bypassed or claimed to have passed:
// those migrations require a catalog without the later containment triggers.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {join,resolve} from 'node:path';

export const commonRevision='d11e95ea77c42dfb2ef7e83ae17d1e4f3e387e8a';
export const sourcePins=Object.freeze({
 '17_roadmap_suggestion_delivery.sql':'9a6362112b9d000fe7b7aa940d6372a5c3999042',
 '20_roadmap_study_reports.sql':'10aecbca5944d5049ed82dd6fa9295194698f969',
 '21_roadmap_hub_acknowledgements.sql':'bf55b37caa914928981e80ad927397743f032012',
 '22_roadmap_consumer_acknowledgements.sql':'6078d5916603f34d5ca6c0903a339982e17447d9',
 '37_roadmap_exact_no_reply.sql':'50dff0aa13d92296cdde9be5ed528ec9286bdd6a'
});
const sha=s=>createHash('sha256').update(s).digest('hex');
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const quote=s=>"'"+String(s).replaceAll("'","''")+"'";
const files=Object.keys(sourcePins);
const specs=[
 [files[0],'public.ga_roadmap_answer_suggestion','jsonb,uuid',false],
 [files[2],'ga_private.roadmap_hub_evidence','public.akatsuki_requests',false],
 [files[3],'public.ga_roadmap_answer_local_suggestion','jsonb,uuid',true],
 [files[4],'ga_private.roadmap_consumer_event','bigint,text',false],
 [files[4],'public.ga_roadmap_receive_suggestion_event','bigint,uuid,text',true],
 [files[4],'public.ga_roadmap_ack_consumer_event','bigint',true],
 [files[4],'public.ga_roadmap_consumer_status','bigint',true]
];
export const privateTables=Object.freeze([
 'roadmap_control','roadmap_answer_receipts','roadmap_study_sources','roadmap_study_report_receipts',
 'roadmap_consumer_access','roadmap_consumer_received','roadmap_consumer_acknowledged'
]);
const existingTables=['public.roadmap_tasks','public.roadmap_study_sessions','public.roadmap_suggestions',
 'public.roadmap_suggestion_answers','public.akatsuki_requests','public.akatsuki_cursors',
 'public.akatsuki_links','public.akatsuki_vocab','public.weekly_focus_entries'];
const noClientRoles='public,anon,authenticated,service_role,authenticator,cp_excel_owner,rm_min_writer,rm_wf_command_writer';

function routine(source,name){
 const escaped=name.replaceAll('.','\\.');
 const starts=[...source.matchAll(new RegExp('^create (?:or replace )?function '+escaped+'\\(','gm'))];
 assert.equal(starts.length,1,'Exact source routine: '+name);
 const start=starts[0].index,open=/\bas\s+(\$[a-zA-Z_]*\$)/i.exec(source.slice(start));
 assert.ok(open,'Source delimiter: '+name);
 const bodyStart=start+open.index+open[0].length,close=source.indexOf(open[1],bodyStart);
 assert.ok(close>bodyStart&&source[close+open[1].length]===';','Source terminator: '+name);
 return {sql:source.slice(start,close+open[1].length+1),body:source.slice(bodyStart,close)};
}
function table(source,name){
 const starts=[...source.matchAll(new RegExp('^create table ga_private\\.'+name+'\\s*\\(','gm'))];
 assert.equal(starts.length,1,'Exact source table: '+name);
 const start=starts[0].index,end=source.indexOf('\n);',start);
 assert.ok(end>start);return source.slice(start,end+3);
}

// A source-only entrypoint lets CI verify byte pins and extraction without SQL.
export async function loadSource({commonplaceRoot}={}){
 const root=resolve(commonplaceRoot??process.env.RM_A5C_COMMONPLACE_ROOT??'missing');
 assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),commonRevision);
 const sources={};
 for(const [name,pin] of Object.entries(sourcePins)){
  const value=await readFile(join(root,'platform/operations/general-apps',name),'utf8');
  assert.equal(blob(value),pin,name);sources[name]=value;
 }
 return renderSource(sources);
}

export function renderSource(sources){
 assert.deepEqual(Object.keys(sources).sort(),files.slice().sort());
 for(const [name,pin] of Object.entries(sourcePins))assert.equal(blob(sources[name]),pin,name);
 const routines=specs.map(([file,name,args,api])=>{
  const extracted=routine(sources[file],name);
  return {file,name,signature:name+'('+args+')',api,...extracted,
   definer:/\bsecurity definer\b/i.test(extracted.sql),
   bodySha256:sha(extracted.body.replaceAll('\r','')),definitionSha256:sha(extracted.sql)};
 });
 const tables=[table(sources[files[0]],'roadmap_answer_receipts'),
  ...['roadmap_study_sources','roadmap_study_report_receipts'].map(n=>table(sources[files[1]],n)),
  ...['roadmap_consumer_access','roadmap_consumer_received','roadmap_consumer_acknowledged'].map(n=>table(sources[files[3]],n))];
 const normalized='alter table ga_private.roadmap_consumer_received add column normalized jsonb;';
 assert.equal(sources[files[4]].split(normalized).length,2);
 const trim=[...sources[files[4]].matchAll(/reason_value:=(nullif\(btrim\(payload->>'reason',[^\n]+\));/g)];
 assert.equal(trim.length,1,'Source reason normalization');
 const provenance={repository:'Celeritas7/Commonplace',revision:commonRevision,
  files:files.map(file=>({path:'platform/operations/general-apps/'+file,gitBlob:sourcePins[file],sha256:sha(sources[file])})),
  routines:routines.map(({sql,body,...r})=>r),
  exactRoutineBodies:true,wholeMigrationsInstalled:false,syntheticDependencies:true,
  originalSessionDependencyReplaced:false,studyDeliveryQualified:false,
  syntheticAuthJwt:true,actualAuthRowLockAuthorityQualified:false,
  currentConsumerFullBrowserNormalizationParity:false,
  actualPrivateCatalogMatched:false,actualDependencyClosure:false,productionQualified:false,
  installationAuthorized:false,activationAuthorized:false};
 return {routines,tables,normalized,reasonTrim:trim[0][1],provenance};
}

// Includes all introduced evidence and current exact routine metadata. The
// ordinary answer ID sequence can advance on rejected inserts and is reported
// separately; a rolled-back statement must still preserve its committed rows.
export const witnessSql="select jsonb_build_object('private',jsonb_build_object("+
 privateTables.map(n=>quote(n)+",(select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text),'[]') from ga_private."+n+' x)').join(',')+
 "),'routines',(select jsonb_agg(jsonb_build_array(p.oid,pg_get_functiondef(p.oid),p.proowner,p.proacl) order by p.oid) from pg_proc p where p.oid in ("+
 specs.map(([,n,a])=>quote(n+'('+a+')')+'::regprocedure').join(',')+
 ")),'answer_rows',(select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]') from public.roadmap_suggestion_answers x),"+
 "'answer_sequence',(select jsonb_build_array(last_value,is_called) from public.roadmap_suggestion_answers_id_seq),"+
 "'hub_sequence',(select jsonb_build_array(last_value,is_called) from public.akatsuki_seq));";

export async function installSource({op,admin,lit=quote,json=v=>quote(JSON.stringify(v))+'::jsonb'}){
 const source=await loadSource();
 const existingRows=()=>op('select jsonb_build_array('+existingTables.map(n=>
  "(select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text),'[]') from "+n+' x)').join(',')+
  ",(select jsonb_build_array(last_value,is_called) from public.akatsuki_seq),"+
  '(select jsonb_build_array(last_value,is_called) from public.roadmap_suggestion_answers_id_seq));');
 const baseline=existingRows();
 const metadata=()=>JSON.parse(op(`select jsonb_build_object(
 'defaults',(select coalesce(jsonb_agg(to_jsonb(d) order by d.oid),'[]') from pg_default_acl d),
 'members',(select coalesce(jsonb_agg(to_jsonb(m) order by roleid,member,grantor),'[]') from pg_auth_members m),
 'schemas',(select jsonb_agg(to_jsonb(n) order by n.oid) from pg_namespace n where n.nspname in ('public','auth','ga_private')),
 'routines',(select jsonb_agg(to_jsonb(p) order by p.oid) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','auth','ga_private')),
 'tables',(select jsonb_agg(to_jsonb(c) order by c.oid) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','auth','ga_private')),
 'columns',(select jsonb_agg(to_jsonb(a) order by a.attrelid,a.attnum) from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','auth','ga_private')),
 'triggers',(select coalesce(jsonb_agg(to_jsonb(t) order by t.oid),'[]') from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','auth','ga_private')),
 'policies',(select coalesce(jsonb_agg(to_jsonb(p) order by p.oid),'[]') from pg_policy p join pg_class c on c.oid=p.polrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','auth','ga_private')));`));
 const before=metadata();
 const checks=source.routines.map(r=>`if to_regprocedure(${lit(r.signature)}) is not null then raise exception 'RM_SUGGESTION_CALLER_OBJECT_COLLISION';end if;`).join('\n');
 const exactChecks=source.routines.map(r=>`if not exists(select from pg_proc where oid=${lit(r.signature)}::regprocedure
 and prosrc=${lit(r.body)} and proowner='postgres'::regrole and prosecdef=${r.definer}
 and proconfig=${r.definer?"array['search_path=\"\"','TimeZone=UTC']":"array['search_path=\"\"']"}::text[])
 then raise exception 'RM_SUGGESTION_CALLER_SOURCE_DRIFT';end if;
 if exists(select from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x
 where p.oid=${lit(r.signature)}::regprocedure and (x.grantor<>p.proowner or x.is_grantable or
 (x.grantee<>p.proowner and not (${r.api} and x.grantee='authenticated'::regrole))))
 or has_function_privilege('authenticated',${lit(r.signature)},'EXECUTE') is distinct from ${r.api}
 then raise exception 'RM_SUGGESTION_CALLER_ACL_DRIFT';end if;`).join('\n');
 // The fixture administrator owns Auth and creates only the missing synthetic
 // JWT reader. All retained application functions/tables are created as the
 // existing non-superuser postgres owner in the same transaction.
 admin(`begin;
set local search_path='';
set local lock_timeout='3s';
set local statement_timeout='30s';
do $fixture$ begin
 if current_database()<>'rm_min_fixture' or current_user<>'rm_fixture_admin' or session_user<>'rm_fixture_admin'
 or current_setting('server_version_num')::integer<>170006
 or to_regclass('ga_private.rm_wf_server_receipts') is null
 or to_regprocedure('ga_private.rm_min_ordinary_answer_event(uuid,text,bigint,text,text,text,text)') is null
 or to_regprocedure('public.roadmap_start_session(uuid,text,text)') is null
 or to_regprocedure('auth.jwt()') is not null
 or exists(select from pg_roles where rolname='postgres' and rolsuper)
 then raise exception 'RM_SUGGESTION_CALLER_DISPOSABLE_ONLY';end if;
 ${privateTables.map(n=>"if to_regclass('ga_private."+n+"') is not null then raise exception 'RM_SUGGESTION_CALLER_OBJECT_COLLISION';end if;").join('\n')}
 ${checks}
end $fixture$;
set local role rm_fixture_auth;
create function auth.jwt() returns jsonb language sql stable set search_path='' as $fixture_jwt$
 select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb)
$fixture_jwt$;
revoke all on function auth.jwt() from ${noClientRoles},postgres;
grant execute on function auth.jwt() to postgres;
set local role postgres;
create table ga_private.roadmap_control(id boolean primary key check(id),paused boolean not null);
${source.tables.join('\n')}
${source.normalized}
${privateTables.map(n=>'alter table ga_private.'+n+' enable row level security;\nrevoke all on ga_private.'+n+' from '+noClientRoles+';').join('\n')}
insert into ga_private.roadmap_control(id,paused) values(true,false);
${source.routines.map(r=>r.sql+'\nrevoke all on function '+r.signature+' from '+noClientRoles+';'+(r.api?'\ngrant execute on function '+r.signature+' to authenticated;':'')).join('\n')}
do $exact$ begin
 ${exactChecks}
end $exact$;
commit;`);
 assert.equal(existingRows(),baseline,'Source fixture must preserve existing rows and sequences');
 const after=metadata();
 for(const key of ['defaults','members','schemas'])assert.deepEqual(after[key],before[key],key);
 for(const key of ['routines','tables','columns','triggers','policies']){
  const identity=r=>key==='columns'?r.attrelid+':'+r.attnum:r.oid;
  const current=new Map((after[key]??[]).map(r=>[identity(r),r]));
  for(const prior of before[key]??[])assert.deepEqual(current.get(identity(prior)),prior,'Existing '+key+' metadata changed');
 }
 const enroll=(owner,from='wf')=>{
  assert.match(owner,/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
  assert.ok(['wf','cost','sukkiri','cal','scriptura','jlpt','cc'].includes(from));
  // No app registry or route changes. Original events remain explicit
  // synthetic fixtures; this helper enrolls only their ordinary consumer.
  op('begin;insert into public.akatsuki_vocab(user_id,ns,id,schema,meta) values '+
   '('+[lit(owner),"'kind'","'suggestion.answered'",json({required:['suggestion_id','action','at','app'],optional:['reason']}),"'{}'::jsonb"].join(',')+'),'+
   '('+[lit(owner),"'enum'","'answer_action'",json({values:['start','skip','dismiss']}),"'{}'::jsonb"].join(',')+');'+
   'insert into ga_private.roadmap_consumer_access(auth_user_id,from_app,kind,enabled,review_ref) values ('+
   [lit(owner),lit(from),"'suggestion.answered'",'true',"'Synthetic retained suggestion caller qualification'"].join(',')+');commit;');
 };
 const authAcl=()=>admin(`select jsonb_build_object(
  'table',(select jsonb_build_array(relowner,relacl) from pg_class where oid='auth.users'::regclass),
  'columns',(select jsonb_agg(jsonb_build_array(attnum,attname,attacl) order by attnum)
   from pg_attribute where attrelid='auth.users'::regclass and attnum>0 and not attisdropped));`);
 let leasing=false;
 async function withSyntheticRowLockAuthority(work){
  assert.equal(typeof work,'function');assert.equal(leasing,false,'Nested synthetic Auth lease refused');
  assert.equal(op("select has_any_column_privilege('postgres','auth.users','UPDATE');"),'f',
   'The existing managed-profile Auth row-lock hold must be retained outside the lease');
  const original=authAcl();leasing=true;let granted=false;
  try{
   admin(`begin;
do $fixture$ begin
 if current_database()<>'rm_min_fixture' or current_user<>'rm_fixture_admin' or session_user<>'rm_fixture_admin'
 or current_setting('server_version_num')::integer<>170006
 or (select pg_get_userbyid(relowner) from pg_class where oid='auth.users'::regclass)<>'rm_fixture_auth'
 then raise exception 'RM_SUGGESTION_CALLER_AUTH_LEASE_DISPOSABLE_ONLY';end if;
end $fixture$;
set local role rm_fixture_auth;
grant update(id) on auth.users to postgres;
commit;`);
   granted=true;
   assert.equal(op("select has_column_privilege('postgres','auth.users','id','UPDATE') and not has_table_privilege('postgres','auth.users','UPDATE');"),'t');
   return await work();
  }finally{
   try{
    if(granted)admin('begin;set local role rm_fixture_auth;revoke update(id) on auth.users from postgres restrict;commit;');
    assert.equal(authAcl(),original,'Exact original Auth ACL must be restored after the synthetic lease');
    assert.equal(op("select has_any_column_privilege('postgres','auth.users','UPDATE');"),'f');
   }finally{leasing=false;}
  }
 }
 return {provenance:source.provenance,reasonTrim:source.reasonTrim,enroll,
  withSyntheticRowLockAuthority,witness:()=>JSON.parse(op(witnessSql))};
}
