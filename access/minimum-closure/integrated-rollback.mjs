// One disposable integrated managed-authority transaction. No hosted SQL.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {nativeSafetySql} from '../minimum-native-safety/session-source.mjs';
import {legacyDispatchSql} from '../minimum-callers/legacy-dispatch-fixture.mjs';
import {descriptors} from '../minimum-privilege-scope/acceptance.mjs';

const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const lit=s=>"'"+String(s).replaceAll("'","''")+"'";
const ident=s=>'"'+String(s).replaceAll('"','""')+'"';
const exact=(s,a,b)=>{assert.equal(s.split(a).length,2,'Integrated fixture anchor drift');return s.replace(a,()=>b);};
const signatures=[
 'public.roadmap_start_session(uuid,text,text)',
 'public.roadmap_complete_session(uuid,text,text,integer,jsonb,text)',
 'public.akatsuki_consume(text,integer)',
 'public.akatsuki_replies(text,text,bigint,integer)',
];
export const dependencyTables=['roadmap_comparisons','roadmap_comparison_items','roadmap_daily_logs','roadmap_suggestions','roadmap_task_resources','weekly_focus_entries'];
const recordTables=dependencyTables.slice(0,5);
const nativeInverse=[
 'drop trigger rm_native_session_owner on public.roadmap_study_sessions restrict;',
 'drop policy rm_native_confirmed_actor on public.roadmap_tasks restrict;',
 'drop policy rm_native_confirmed_actor on public.roadmap_study_sessions restrict;',
 'drop function public.ga_roadmap_native_patch(jsonb) restrict;',
 'drop function ga_private.rm_native_session_owner() restrict;',
 'drop function ga_private.rm_native_actor_ok() restrict;',
].join('\n');
const aclStatement=(d,restore)=>restore?
 'grant '+d.privilege+' on '+d.kind+' '+ident(d.schema)+'.'+ident(d.relation)+' to '+ident(d.role)+';':
 'revoke '+d.privilege+' on '+d.kind+' '+ident(d.schema)+'.'+ident(d.relation)+' from '+ident(d.role)+' restrict;';
const grant=descriptors.map(d=>aclStatement(d,true)).join('\n');
const revoke=descriptors.map(d=>aclStatement(d,false)).join('\n');
assert.equal(descriptors.length,30);
function removeCommit(s){
 assert.match(s,/\ncommit;\s*$/);
 return s.replace(/\ncommit;\s*$/,'\n');
}
function inner(s){
 assert.equal((s.match(/(?:^|\n)begin;\n/g)||[]).length,1);
 return removeCommit(s).replace(/(?:^|\n)begin;\n/,'\n');
}
function extractSession(s,name){
 const marker='CREATE OR REPLACE FUNCTION public.'+name+'(';
 const start=s.indexOf(marker);assert.ok(start>=0&&s.indexOf(marker,start+1)<0);
 const open=s.indexOf('AS $function$',start),end=s.indexOf('$function$',open+'AS $function$'.length);
 assert.ok(open>start&&end>open);
 const semicolon=/^\s*;/.exec(s.slice(end+'$function$'.length));
 assert.ok(semicolon);
 return s.slice(start,end+'$function$'.length+semicolon[0].length);
}
function extractRecordShape(s){
 // Exact public-source table/constraint/policy/trigger excerpts for the
 // dependency test. The unrelated Auth-user FK is intentionally not installed:
 // managed authority is not enlarged for a synthetic deletion test.
 const out=[];
 for(const name of recordTables){
  const marker='create table public.'+name+' (';
  const start=s.indexOf(marker);assert.ok(start>=0&&s.indexOf(marker,start+1)<0);
  const end=s.indexOf('\n);',start);assert.ok(end>start);
  out.push(s.slice(start,end+3));
 }
 for(const line of s.split('\n')){
  const lower=line.toLowerCase();
  if(recordTables.some(n=>lower.startsWith('alter table public.'+n+' ')||
    lower.startsWith('grant all on public.'+n+' ')||
    (lower.startsWith('create policy ')&&lower.includes(' on public.'+n+' '))||
    (lower.startsWith('create trigger ')&&lower.includes(' on public.'+n+' ')))){
   if(lower.includes('references auth.users'))continue;
   assert.ok(line.endsWith(';'),'Expected single-statement source excerpt');
   out.push(line);
  }
 }
 return out.join('\n');
}
const captureDefinitionsSql="set search_path='';select jsonb_agg(jsonb_build_array(s,pg_get_functiondef(to_regprocedure(s))) order by s) from (values "+signatures.map(s=>'('+lit(s)+')').join(',')+') v(s);';
function validateDefinitions(rows){
 assert.equal(rows.length,4);
 assert.deepEqual(rows.map(r=>r[0]).sort(),[...signatures].sort());
 for(const r of rows)assert.match(r[1],/^CREATE OR REPLACE FUNCTION public\./);
}
export function aclWitnessSql(before){
 // Direct grantor and no grant option, plus effective privilege. Preserve
 // unrelated sequence usage and all original role relationships.
 return 'select '+descriptors.map(d=>{
  const fn=d.kind==='TABLE'?'has_table_privilege':'has_sequence_privilege';
  const target=d.schema+'.'+d.relation;
  const direct='exists(select from pg_class c cross join lateral aclexplode(c.relacl) a where c.oid='+lit(target)+'::regclass and a.grantee='+lit(d.role)+'::regrole and a.grantor='+lit('postgres')+'::regrole and a.privilege_type='+lit(d.privilege)+' and not a.is_grantable)';
  const effective=fn+'('+lit(d.role)+','+lit(target)+','+lit(d.privilege)+')';
  return '('+(before?'':'not ')+direct+' and '+(before?'':'not ')+effective+')';
 }).join(' and ')+" and has_sequence_privilege('anon','public.akatsuki_seq','USAGE') and has_sequence_privilege('authenticated','public.akatsuki_seq','USAGE') and has_sequence_privilege('anon','public.akatsuki_seq','SELECT') and has_sequence_privilege('authenticated','public.akatsuki_seq','SELECT');";
}
export async function prepareIntegrated(context){
 const session=await readFile(join(context.commonplaceRoot,'platform/tests/shared-access-fixture.sql'),'utf8');
 const records=await readFile(join(context.commonplaceRoot,'platform/tests/roadmap-records-fixture.sql'),'utf8');
 assert.equal(blob(session),'b58d40ed1a0b15c791a9b6c7ecf7fd4e1cc124a1');
 assert.equal(blob(records),'1ab88d83f07de640f30c8eb1b2589935df0dddec');
 const native=await nativeSafetySql(context),dispatch=await legacyDispatchSql(context);
 const setup=[
  "do $$begin if current_database()<>'rm_min_fixture' or current_user<>'postgres' or session_user<>'postgres' or current_setting('server_version_num')::int<>170006 or current_setting('rm_min.fixture',true) is distinct from 'synthetic-only' or to_regnamespace('ga_private') is not null then raise exception 'RM_INTEGRATED_FIXTURE_ONLY';end if;end$$;",
  extractRecordShape(records),
  extractSession(session,'roadmap_start_session'),extractSession(session,'roadmap_complete_session'),
  ...dispatch.plans.map(p=>p.original),
  // Same explicitly synthetic read dependency shape as the signed caller fixture.
  'create table public.weekly_focus_entries(user_id uuid not null,board_id text not null,item_key text not null,payload jsonb not null,updated_at timestamptz not null default now(),primary key(user_id,board_id,item_key));',
  'alter table public.weekly_focus_entries enable row level security;',
  'create policy rm_min_integrated_weekly_read on public.weekly_focus_entries for select to authenticated using(user_id=auth.uid());',
  'grant usage,select on sequence public.akatsuki_seq to anon,authenticated;',
  grant,
 ].join('\n');
 return {
  setup,captureDefinitionsSql,
  forward(receiver){
   // Never strip the existing disposable/managed-authority guard. Only remove
   // transaction boundaries so all reviewed components commit together.
   assert.ok(receiver.includes('RM_MIN_DISPOSABLE_ONLY'));
   assert.ok(native.sql.includes('RM_NATIVE_DISPOSABLE_ONLY'));
   assert.ok(dispatch.sql.includes('RM_MIN_LEGACY_DISPATCH_DISPOSABLE_ONLY'));
   return removeCommit(receiver)+"\nset local rm_native_safety.fixture='synthetic-only';\n"+inner(native.sql)+inner(dispatch.sql)+revoke+'\ncommit;';
  },
  inverse(additive,before,installed){
   validateDefinitions(before);validateDefinitions(installed);
   assert.ok(additive.includes('RM_MANAGED_INVERSE_DISPOSABLE_ONLY')&&additive.includes('RM_MANAGED_INVERSE_NONEMPTY'));
   const guard='do $integrated$ begin\n'+installed.map(([sig,def])=>'if pg_get_functiondef(to_regprocedure('+lit(sig)+')) is distinct from '+lit(def)+" then raise exception 'RM_INTEGRATED_INVERSE_ROUTINE_DRIFT';end if;").join('\n')+'\nend $integrated$;';
   const restore=before.map(([,def])=>def+'\n;').join('\n');
   const anchor='drop trigger rm_min_fence on public.roadmap_tasks restrict;';
   // The existing private-state guard and exclusive locks remain BEFORE any
   // inverse operation. Restore the old routines before dropping their gate.
   const s=exact(additive,anchor,guard+"\nset local search_path=public,pg_catalog;\n"+restore+"\nset local search_path='';\n"+nativeInverse+'\n'+anchor);
   return removeCommit(s)+grant+'\ncommit;';
  },
 };
}
export const fkShapeSql="select count(*)=6 and count(*) filter(where confdeltype='c' and confupdtype='a')=3 and count(*) filter(where confdeltype='n' and confupdtype='a')=3 from pg_constraint where contype='f' and confrelid='public.roadmap_tasks'::regclass;";
export function seedDependencies(owner,id){
 const q=n=>lit(id(n)),u=lit(owner);
 let s='insert into public.roadmap_tasks(id,user_id,title,kind,parent_id,tags) values ('+
 [q(400),u,"'synthetic ordinary ancestor'","'group'",'null',"'{}'"].join(',')+'),('+
 [q(401),u,"'synthetic link-protected child'","'task'",q(400),"'{}'"].join(',')+'),('+
 [q(402),u,"'synthetic ordinary group'","'group'",'null',"'{}'"].join(',')+'),('+
 [q(403),u,"'synthetic ordinary child'","'task'",q(402),"'{}'"].join(',')+');\n';
 s+='insert into public.akatsuki_links(id,user_id,a_app,a_addr,b_app,b_addr,kind,seq) values ('+
 [q(415),u,"'wf'",lit('{"board_id":"synthetic-fk","item_key":"app:old","sub_id":"1"}'),"'rm'",lit(JSON.stringify({id:id(401)})),"'task.upsert'",40].join(',')+');\n';
 for(const [task,n] of [[401,410],[403,420]]){
  s+='insert into public.roadmap_study_sessions(id,user_id,task_id,day_key,source) values('+[q(n),u,q(task),"'2099-01-02'","'synthetic'"].join(',')+');\n';
  s+='insert into public.roadmap_comparisons(id,user_id,task_id,title) values('+[q(n+1),u,q(task),"'synthetic comparison'"].join(',')+');\n';
  s+='insert into public.roadmap_comparison_items(id,user_id,comparison_id,name) values('+[q(n+2),u,q(n+1),"'synthetic item'"].join(',')+');\n';
  s+='insert into public.roadmap_daily_logs(id,user_id,task_id,notes) values('+[q(n+3),u,q(task),"'synthetic log'"].join(',')+');\n';
  s+='insert into public.roadmap_suggestions(id,user_id,rm_task_id,title,task,say,until) values('+[lit('synthetic-fk-'+n),u,q(task),"'synthetic suggestion'","'{}'::jsonb","'synthetic'","'2099-02-01'"].join(',')+');\n';
  s+='insert into public.roadmap_task_resources(id,user_id,task_id,label,url) values('+[q(n+4),u,q(task),"'synthetic resource'","'https://example.invalid/synthetic'"].join(',')+');\n';
 }
 // Unrelated traffic proves the two dispatch filters do not starve later
 // events/replies, while historical protected traffic is retained.
 s+='insert into public.akatsuki_requests(seq,user_id,from_app,to_app,kind,src_addr,payload,idempotency_key,status,reply,reply_seq) values '+
 "(11,"+u+",'study','rm','session.completed','{}','{}','synthetic-dispatch:11','pending',null,null),"+
 "(12,"+u+",'rm','wf','task.done','{}','{}','synthetic-dispatch:12','delivered','{}',12),"+
 "(13,"+u+",'rm','study','note','{}','{}','synthetic-dispatch:13','delivered','{}',13);";
 return s;
}
export function protectedDependenciesSql(id){
 const q=n=>lit(id(n));
 const rows=(table,pred)=>"(select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb) from public."+table+' t where '+pred+')';
 return 'select jsonb_build_array('+[
  rows('roadmap_tasks','id in ('+q(400)+','+q(401)+')'),
  rows('roadmap_study_sessions','id='+q(410)),
  rows('roadmap_comparisons','id='+q(411)),
  rows('roadmap_comparison_items','id='+q(412)),
  rows('roadmap_daily_logs','id='+q(413)),
  rows('roadmap_task_resources','id='+q(414)),
  rows('roadmap_suggestions',"id='synthetic-fk-410'"),
  rows('akatsuki_links','id='+q(415)),
 ].join(',')+');';
}
export function ordinaryDeleteWitnessSql(id){
 const q=n=>lit(id(n));
 return 'select not exists(select from public.roadmap_tasks where id in ('+q(402)+','+q(403)+'))'+
 ' and not exists(select from public.roadmap_study_sessions where id='+q(420)+')'+
 ' and not exists(select from public.roadmap_task_resources where id='+q(424)+')'+
 ' and exists(select from public.roadmap_comparisons where id='+q(421)+' and task_id is null)'+
 ' and exists(select from public.roadmap_comparison_items where id='+q(422)+' and comparison_id='+q(421)+')'+
 ' and exists(select from public.roadmap_daily_logs where id='+q(423)+' and task_id is null)'+
 " and exists(select from public.roadmap_suggestions where id='synthetic-fk-420' and rm_task_id is null);";
}
