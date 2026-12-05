// Additional legacy caller dependencies for a disposable comparison only.
// No access-foundation/ownership/native-writer migration is replayed here.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';

const commonRevision='d11e95ea77c42dfb2ef7e83ae17d1e4f3e387e8a';
const akatsukiRevision='902a6670676db8ae1cad282cb81f1ad83373038c';
const hash=s=>createHash('sha256').update(s).digest('hex');
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const sources={
 records:['common','platform/tests/roadmap-records-fixture.sql','1ab88d83f07de640f30c8eb1b2589935df0dddec'],
 sessions:['common','platform/tests/shared-access-fixture.sql','b58d40ed1a0b15c791a9b6c7ecf7fd4e1cc124a1'],
 places:['common','platform/tests/roadmap-shared-writer-fixture.sql','60df2a930fbc33534db1d0e7eebdb64360298da7'],
 visits:['common','platform/tests/place-visit-fixture.sql','ef3cd87b6066be4c8718f9daaf0ee7561b368028'],
 locationViews:['common','platform/acceptance/review-2/read-views.sql','b151f5ed1bc09e9eb6dee3c0791eef05e953bc5d'],
 schema:['akatsuki','sql/akatsuki_schema_R001.sql','00410540d886190ab73540184e6beae329a6badc'],
 routes:['akatsuki','sql/akatsuki_hub_hardening_R017.sql','f4d5ea846b64b7fbd097cd4e1eeda0e29c0cff7b'],
 tags:['akatsuki','sql/akatsuki_places_R023.sql','f4913d1e6ede69ae9203492357b1feccc588cfe4'],
};
const excerpts=[
 ['sessions','routine','CREATE OR REPLACE FUNCTION public.roadmap_start_session(','e520bedabccfbebf11729007c02ee748e631b51d0ecfae625f26ae39e27578d1'],
 ['sessions','routine','CREATE OR REPLACE FUNCTION public.roadmap_complete_session(','917f792dd8d67fbb695c396ad1cb53cf961f7861ab3d35c8313148a15b7c41dd'],
 ['schema','statement','create table if not exists akatsuki_apps (','bcf5d0ed6132c51528a88d45f71006f46ff55428d6636df760a1eb6d1d17553f'],
 ['schema','statement','create table if not exists akatsuki_routes (','9327749ad41fac8f95fc5d148242eb47048ca3bfa877de02cb88295fff60839f'],
 ['schema','statement','create or replace view akatsuki_docs ','750706bf9618fe17d0c025d3eee922b47de8975d4c9a3aa4832a96d2d9431a89'],
 ['routes','routine','create function akatsuki_publish(','654db6082665cd56c380b7a264e12d6b720f9e6372eb3d541aa2184ff7c89dce'],
 ['routes','routine','create function akatsuki_consume(','e9f4b7270f1cd8f59ae4b0220d97340b9deab4a149deedf1e3dcbc4c57897c5e'],
 ['routes','routine','create or replace function akatsuki_replies(','82cfb9b9f9db835b7c25841eec20233c2f7294f02e831ae53e4ed35beb6b11d3'],
 ['routes','routine','create or replace function akatsuki_defer(','1203343708405d8deaf102500d645f846e10368d6078156573ccdf20f979811d'],
 ['places','statement','create table if not exists akatsuki_places (','8f0085bdcf564baa1d886aa2a777d9cbec3749e931367223af3a71a12f3aa85f'],
 ['places','statement','alter table akatsuki_places enable row level security;','1a47f6bcec3ef07dc66b2f117410fe359542150b2f7f525d1a6f0926d5a45648'],
 ['places','statement','create policy akatsuki_places_read ','053af6f5297bb7c6c93698f0e48640e8b3efce7202aadb718d0af2514b2b0d96'],
 ['places','statement','grant select on akatsuki_places to authenticated;','7e5f74c5149c4d89d4896ba49b8f5e282722bdcf48b0ec885c987e18ab7ea14a'],
 ['places','routine','create or replace function akatsuki_place_slug(','b736952399a013b25a18410fe625d2836ea4f6a212148342c131a9d9324994c6'],
 ['tags','statement','create view akatsuki_task_tags ','ab9e255bc131c94c03bf5074f7b4f47fb91cd4a5137d17ee8c379487fc2b0bae'],
];

function extract(source,type,marker){
 const start=source.indexOf(marker);
 assert.ok(start>=0&&source.indexOf(marker,start+marker.length)===-1,'Ambiguous legacy source: '+marker);
 if(type==='statement'){
  // These pinned multiline CREATE TABLE blocks end at a standalone closing
  // parenthesis. A semicolon inside their explanatory comments is not SQL.
  if(marker.startsWith('create table ')){
   const end=source.indexOf('\n);',start);assert.ok(end>start);return source.slice(start,end+3);
  }
  const end=source.indexOf(';',start);assert.ok(end>start);return source.slice(start,end+1);
 }
 const open=/\bas\s+(\$[a-zA-Z_]*\$)/i.exec(source.slice(start));assert.ok(open,marker);
 const delimiter=open[1],end=source.indexOf(delimiter,start+open.index+open[0].length);
 assert.ok(end>start,marker);const semicolon=/^\s*;/.exec(source.slice(end+delimiter.length));assert.ok(semicolon,marker);
 return source.slice(start,end+delimiter.length+semicolon[0].length);
}

// Exported separately so local source validation needs no database or network.
export async function minimumCallerCatalogSql({commonplaceRoot,akatsukiRoot}){
 const roots={common:resolve(commonplaceRoot??process.env.RM_A5C_COMMONPLACE_ROOT??'missing'),
  akatsuki:resolve(akatsukiRoot??process.env.RM_A5C_AKATSUKI_ROOT??'missing')};
 for(const [name,revision] of [['common',commonRevision],['akatsuki',akatsukiRevision]])
  assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:roots[name],encoding:'utf8'}).trim(),revision,name+' revision');
 const text={},provenance=[];
 for(const [name,[repository,path,expected]] of Object.entries(sources)){
  const value=await readFile(join(roots[repository],path),'utf8');assert.equal(blob(value),expected,path);
  text[name]=value;provenance.push({repository,path,gitBlob:expected,sha256:hash(value)});
 }
 const selected=[];
 for(const [source,type,marker,expected] of excerpts){
  const value=extract(text[source],type,marker);assert.equal(hash(value),expected,marker);
  selected.push({source,marker,sha256:expected,sql:value});
 }
 const select=marker=>selected.find(x=>x.marker===marker).sql;
 const section=(source)=>selected.filter(x=>x.source===source).map(x=>x.sql).join('\n');
 // The R001 policy template is restricted to newly added registry relations;
 // no existing table policy, routine, grant or trigger is replaced.
 const registryPolicies=`
alter table public.akatsuki_apps enable row level security;
create policy akatsuki_apps_owner on public.akatsuki_apps for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
alter table public.akatsuki_routes enable row level security;
create policy akatsuki_routes_owner on public.akatsuki_routes for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());`;
 // This table is an explicitly synthetic read dependency, not a copy of the
 // Weekly Focus catalog or evidence of source admission. The exact R023 view
 // below performs its real JSON expansion and owner join against these rows.
 const weeklyReadDependency=`
create table public.weekly_focus_entries(
 user_id uuid not null,board_id text not null,item_key text not null,
 payload jsonb not null,updated_at timestamptz not null default now(),
 primary key(user_id,board_id,item_key));
alter table public.weekly_focus_entries enable row level security;
create policy rm_min_caller_weekly_read on public.weekly_focus_entries for select to authenticated using(user_id=auth.uid());
grant select on public.weekly_focus_entries to authenticated;`;
 const sql=`begin;
set local search_path=public,pg_catalog;
do $guard$ begin
 if current_database()<>'rm_min_fixture' or current_user<>'postgres' or session_user<>'postgres'
 or current_setting('server_version_num')::int<>170006
 or not exists(select from pg_roles where rolname='rm_min_writer' and not rolcanlogin and not rolsuper and not rolbypassrls)
 or to_regclass('ga_private.rm_min_pairs') is null
 or to_regclass('public.roadmap_daily_logs') is not null
 or to_regclass('public.akatsuki_apps') is not null
 or to_regclass('public.akatsuki_places') is not null
 or to_regclass('public.weekly_focus_entries') is not null
 or exists(select from pg_proc where pronamespace='public'::regnamespace and proname=any(array[
  'roadmap_start_session','roadmap_complete_session','roadmap_save_comparison',
  'akatsuki_publish','akatsuki_consume','akatsuki_replies','akatsuki_defer','akatsuki_place_slug']))
 or exists(select from pg_class where relnamespace='public'::regnamespace and relname=any(array[
  'akatsuki_docs','akatsuki_task_tags','akatsuki_where_now','akatsuki_visits_recent']))
 then raise exception 'RM_MIN_CALLER_DISPOSABLE_ONLY';end if;
end $guard$;
${text.records}
${section('sessions')}
${select('create table if not exists akatsuki_apps (')}
${select('create table if not exists akatsuki_routes (')}
${registryPolicies}
${select('create or replace view akatsuki_docs ')}
${section('routes')}
${section('places')}
${text.visits}
${text.locationViews}
${weeklyReadDependency}
${section('tags')}
grant select on public.akatsuki_docs,public.akatsuki_task_tags to authenticated;
commit;`;
 return {sql,provenance,excerpts:selected.map(({sql,...entry})=>entry),
  syntheticDependencies:['weekly_focus_entries read columns and owner-only read policy','review-2 fixture minimal akatsuki_anchors'],
  policyAdaptation:'R001 owner-policy template applied only to the two new registry tables',
  productionQualified:false,fullApplicationQualified:false};
}

export async function installCallerCatalog(context){
 const {sql,owner,other,lit,json,t}=context;
 assert.match(context.names,/^rm-min-[0-9a-f]{12}$/);
 assert.equal(context.db,context.names+'-db');
 assert.match(context.origin,/^http:\/\/127\.0\.0\.1:\d+$/);
 const catalog=await minimumCallerCatalogSql(context);sql(catalog.sql);
 // Synthetic route declarations, not real owner/source evidence. They allow
 // old publication attempts to reach the unchanged minimum writer fence.
 for(const actor of [owner,other]){
  sql(`insert into public.akatsuki_apps(user_id,id,name,pattern,emits,accepts) values
   (${lit(actor)},'rm','Synthetic Roadmap','stream',array['task.done','task.skipped'],array['task.upsert','session.completed']),
   (${lit(actor)},'wf','Synthetic Weekly Focus','stream',array['task.upsert'],array['task.done','task.skipped']);
  insert into public.akatsuki_routes(user_id,from_app,to_app,kind,state) values
   (${lit(actor)},'wf','rm','task.upsert','live'),(${lit(actor)},'rm','wf','task.done','live'),(${lit(actor)},'rm','wf','task.skipped','live');
  insert into public.akatsuki_vocab(user_id,ns,id,schema,meta) values
   (${lit(actor)},'kind','task.upsert',${json({required:['title']})},'{}'),
   (${lit(actor)},'kind','task.done',${json({required:['board_id','item_key','sub_id','at']})},'{}'),
   (${lit(actor)},'kind','task.skipped',${json({required:['board_id','item_key','sub_id','at']})},'{}');
  insert into public.weekly_focus_entries(user_id,board_id,item_key,payload) values
   (${lit(actor)},'synthetic-read','app:catalog',${json({subtasks:[{id:'tag-read',t:'Synthetic tag view',done:false,ctx:['fixture'],loc:'fixture-place'}]})});
  insert into public.akatsuki_places(user_id,id,label,class,added_by) values
   (${lit(actor)},'fixture-place','Synthetic place','out','rm');`);
 }
 // Sequence state is not rolled back by PostgreSQL. Reserve synthetic IDs
 // above manually assigned event fixtures so real publisher negative tests
 // reach the fence instead of failing on an unrelated primary-key collision.
 sql("select setval('public.akatsuki_seq',greatest(10000,(select coalesce(max(seq),0) from public.akatsuki_requests)),true);notify pgrst,'reload schema';");
 t?.diagnostic(JSON.stringify({minimumCallerCatalog:{sources:catalog.provenance,excerpts:catalog.excerpts,
  syntheticDependencies:catalog.syntheticDependencies,policyAdaptation:catalog.policyAdaptation,
  productionQualified:false,fullApplicationQualified:false}}));
 return catalog;
}
