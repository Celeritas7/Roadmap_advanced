// Exact original read definitions on the existing disposable fixture. No
// alternate HTTP responses, location inference, source admission or writer API.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {join,resolve} from 'node:path';

export const readRevisions=Object.freeze({common:'d11e95ea77c42dfb2ef7e83ae17d1e4f3e387e8a',akatsuki:'902a6670676db8ae1cad282cb81f1ad83373038c'});
export const readSourcePins=Object.freeze({
 places:['common','platform/tests/roadmap-shared-writer-fixture.sql','60df2a930fbc33534db1d0e7eebdb64360298da7'],
 visits:['common','platform/tests/place-visit-fixture.sql','ef3cd87b6066be4c8718f9daaf0ee7561b368028'],
 locations:['common','platform/acceptance/review-2/read-views.sql','b151f5ed1bc09e9eb6dee3c0791eef05e953bc5d'],
 tags:['akatsuki','sql/akatsuki_places_R023.sql','f4913d1e6ede69ae9203492357b1feccc588cfe4']
});
const sha=s=>createHash('sha256').update(s).digest('hex');
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const quote=s=>"'"+String(s).replaceAll("'","''")+"'";
const noClients='public,anon,authenticated,service_role,authenticator,cp_excel_owner,rm_min_writer,rm_wf_command_writer';
const dependencies=['public.weekly_focus_entries','public.akatsuki_state','public.akatsuki_places','public.akatsuki_vocab'];
const addedTables=['public.akatsuki_visits','public.akatsuki_anchors'];
const views=['public.akatsuki_task_tags','public.akatsuki_where_now','public.akatsuki_visits_recent'];
const fixtureGuard=`if current_database()<>'rm_min_fixture' or current_user<>'postgres' or session_user<>'postgres'
 or current_setting('server_version_num')::integer<>170006
 or exists(select from pg_roles where rolname='postgres' and rolsuper)
 or to_regclass('ga_private.rm_wf_server_receipts') is null
 or to_regprocedure('public.ga_roadmap_publication_read()') is null
 then raise exception 'RM_SUGGESTION_READS_DISPOSABLE_ONLY';end if;`;
function extract(source,marker,routine=false){
 const start=source.indexOf(marker);assert.ok(start>=0&&source.indexOf(marker,start+marker.length)===-1,'Exact read source: '+marker);
 if(!routine){const end=source.indexOf(';',start);assert.ok(end>start);return source.slice(start,end+1);}
 const open=/\bas\s+(\$[a-zA-Z_]*\$)/i.exec(source.slice(start));assert.ok(open);
 const end=source.indexOf(open[1],start+open.index+open[0].length);assert.ok(end>start);
 const terminator=/^\s*;/.exec(source.slice(end+open[1].length));assert.ok(terminator);
 return source.slice(start,end+open[1].length+terminator[0].length);
}
export async function loadSuggestionReadSource({commonplaceRoot,akatsukiRoot}={}){
 const roots={common:resolve(commonplaceRoot??process.env.RM_A5C_COMMONPLACE_ROOT??'missing'),
  akatsuki:resolve(akatsukiRoot??process.env.RM_A5C_AKATSUKI_ROOT??'missing')};
 for(const [repo,revision] of Object.entries(readRevisions))assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:roots[repo],encoding:'utf8'}).trim(),revision);
 const sources={};for(const [name,[repo,path,pin]] of Object.entries(readSourcePins)){
  const text=await readFile(join(roots[repo],path),'utf8');assert.equal(blob(text),pin,path);sources[name]=text;
 }
 return renderSuggestionReadSource(sources);
}
export function renderSuggestionReadSource(sources){
 assert.deepEqual(Object.keys(sources).sort(),Object.keys(readSourcePins).sort());
 for(const [name,[,path,pin]] of Object.entries(readSourcePins))assert.equal(blob(sources[name]),pin,path);
 const slug=extract(sources.places,'create or replace function akatsuki_place_slug(',true);
 assert.equal(sha(slug),'b736952399a013b25a18410fe625d2836ea4f6a212148342c131a9d9324994c6');
 const tags=extract(sources.tags,'create view akatsuki_task_tags ');
 assert.equal(sha(tags),'ab9e255bc131c94c03bf5074f7b4f47fb91cd4a5137d17ee8c379487fc2b0bae');
 const anchors=extract(sources.locations,'create table public.akatsuki_anchors(');
 const anchorRls=extract(sources.locations,'alter table public.akatsuki_anchors enable row level security;');
 const anchorPolicy=extract(sources.locations,'create policy review2_anchor_owner ');
 const whereNow=extract(sources.locations,'create or replace view akatsuki_where_now ');
 const recent=extract(sources.locations,'create or replace view akatsuki_visits_recent ');
 const slugOpen=/\bas\s+(\$[a-zA-Z_]*\$)/i.exec(slug),start=slugOpen.index+slugOpen[0].length;
 const slugBody=slug.slice(start,slug.indexOf(slugOpen[1],start));
 const excerpts={slug,tags,anchors,anchorRls,anchorPolicy,whereNow,recent};
 return {visits:sources.visits,...excerpts,slugBody,provenance:{
  revisions:readRevisions,sources:Object.entries(readSourcePins).map(([name,[repository,path,gitBlob]])=>({repository,path,gitBlob,sha256:sha(sources[name])})),
  excerpts:Object.fromEntries(Object.entries(excerpts).map(([name,sql])=>[name,sha(sql)])),
  exactTaskTagsView:true,exactLocationViews:true,exactSlugBody:true,
  existingWeeklyFocusDependency:true,weeklyFocusCatalogSynthetic:true,visitsAndAnchorsSynthetic:true,
  seedRowsAdded:false,httpReadStubs:false,priorReadPrivilegesWidened:false,
  locationWriterInstalled:false,actualPrivateCatalogMatched:false,actualDependencyClosure:false,
  privateSemanticWriterClosureVerified:false,hostedDatabaseConnected:false,productionQualified:false,
  installationAuthorized:false,activationAuthorized:false}};
}
const rowsExpr=table=>"(select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text),'[]') from "+table+' x)';
const sequenceExpr=table=>'(select jsonb_build_array(last_value,is_called) from '+table+')';
export async function installSuggestionReads({op,admin,lit=quote}){
 assert.equal(typeof op,'function');assert.equal(typeof admin,'function');
 op('do $fixture$ begin '+fixtureGuard+' end $fixture$;');
 const source=await loadSuggestionReadSource();
 const catalog=()=>JSON.parse(admin(`select jsonb_build_object(
 'defaults',(select coalesce(jsonb_agg(to_jsonb(d) order by d.oid),'[]') from pg_default_acl d),
 'members',(select coalesce(jsonb_agg(to_jsonb(m) order by roleid,member,grantor),'[]') from pg_auth_members m),
 'roles',(select jsonb_agg(to_jsonb(r) order by oid) from pg_roles r),
 'schemas',(select jsonb_agg(to_jsonb(n) order by n.oid) from pg_namespace n where n.nspname in ('public','auth','ga_private')),
 'routines',(select jsonb_agg(to_jsonb(p) order by p.oid) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','auth','ga_private')),
 'tables',(select jsonb_agg(to_jsonb(c) order by c.oid) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','auth','ga_private')),
 'columns',(select jsonb_agg(to_jsonb(a) order by a.attrelid,a.attnum) from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','auth','ga_private')),
 'triggers',(select coalesce(jsonb_agg(to_jsonb(t) order by t.oid),'[]') from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','auth','ga_private')),
 'policies',(select coalesce(jsonb_agg(to_jsonb(p) order by p.oid),'[]') from pg_policy p join pg_class c on c.oid=p.polrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','auth','ga_private')),
 'constraints',(select coalesce(jsonb_agg(to_jsonb(c) order by c.oid),'[]') from pg_constraint c join pg_namespace n on n.oid=c.connamespace where n.nspname in ('public','auth','ga_private')),
 'indexes',(select coalesce(jsonb_agg(to_jsonb(i) order by i.indexrelid),'[]') from pg_index i join pg_class c on c.oid=i.indrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','auth','ga_private')));`));
 const before=catalog();
 const existing=JSON.parse(admin("select jsonb_build_object('tables',coalesce(jsonb_agg(quote_ident(n.nspname)||'.'||quote_ident(c.relname) order by c.oid) filter(where c.relkind='r'),'[]'),'sequences',coalesce(jsonb_agg(quote_ident(n.nspname)||'.'||quote_ident(c.relname) order by c.oid) filter(where c.relkind='S'),'[]')) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','auth','ga_private');"));
 const existingRows=()=>admin('select jsonb_build_array('+existing.tables.map(rowsExpr).concat(existing.sequences.map(sequenceExpr)).join(',')+');');
 const saved=existingRows();
 op(`begin;set local search_path=public,pg_catalog;set local lock_timeout='3s';set local statement_timeout='30s';
do $fixture$ declare t text;begin ${fixtureGuard}
 ${[...addedTables,...views,'public.akatsuki_visits_open','public.akatsuki_visits_time'].map(n=>`if to_regclass(${lit(n)}) is not null then raise exception 'RM_SUGGESTION_READS_OBJECT_COLLISION';end if;`).join('\n')}
 if to_regprocedure('public.akatsuki_place_slug(text)') is not null then raise exception 'RM_SUGGESTION_READS_OBJECT_COLLISION';end if;
 foreach t in array array[${dependencies.map(lit).join(',')}] loop
  if not exists(select from pg_class where oid=t::regclass and relrowsecurity and relowner='postgres'::regrole)
  or not has_table_privilege('authenticated',t,'SELECT')
  or not exists(select from pg_policy where polrelid=t::regclass and polcmd in ('*','r') and polpermissive
   and 'authenticated'::regrole=any(polroles) and pg_get_expr(polqual,polrelid) in ('(user_id = auth.uid())','(auth.uid() = user_id)'))
  then raise exception 'RM_SUGGESTION_READS_OWNER_DEPENDENCY_REQUIRED';end if;
 end loop;
 if (select count(*) from pg_attribute where attrelid='public.akatsuki_places'::regclass and not attisdropped
 and attname=any(array['id','label','class','aliases','ord','lat','lng','radius_m','retired_at','seq']))<>10
 then raise exception 'RM_SUGGESTION_READS_PLACE_COLUMNS_REQUIRED';end if;
end $fixture$;
${source.visits}
${source.anchors}
${source.anchorRls}
${source.anchorPolicy}
${source.slug}
revoke all on function public.akatsuki_place_slug(text) from ${noClients};
grant execute on function public.akatsuki_place_slug(text) to authenticated;
${source.tags}
${source.whereNow}
${source.recent}
${[...addedTables,...views].map(n=>'revoke all on '+n+' from '+noClients+';\ngrant select on '+n+' to authenticated;').join('\n')}
do $exact$ begin
 if not exists(select from pg_proc p join pg_language l on l.oid=p.prolang
 where p.oid='public.akatsuki_place_slug(text)'::regprocedure and p.prosrc=${lit(source.slugBody)}
 and p.proowner='postgres'::regrole and not p.prosecdef and p.provolatile='i' and p.proconfig is null and l.lanname='sql')
 or exists(select from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x
 where p.oid='public.akatsuki_place_slug(text)'::regprocedure and (x.grantor<>p.proowner or x.is_grantable
 or x.grantee not in (p.proowner,'authenticated'::regrole)))
 or not has_function_privilege('authenticated','public.akatsuki_place_slug(text)','EXECUTE')
 then raise exception 'RM_SUGGESTION_READS_SLUG_DRIFT';end if;
 if exists(select from pg_class c where c.oid in (${views.map(n=>lit(n)+'::regclass').join(',')})
 and (c.relkind<>'v' or c.relowner<>'postgres'::regrole or not exists(select from pg_options_to_table(c.reloptions)
 where option_name='security_invoker' and option_value in ('on','true'))))
 then raise exception 'RM_SUGGESTION_READS_VIEW_DRIFT';end if;
 if exists(select from pg_class c cross join lateral aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) x
 where c.oid in (${[...addedTables,...views].map(n=>lit(n)+'::regclass').join(',')})
 and (c.relowner<>'postgres'::regrole or x.grantor<>c.relowner or x.is_grantable
 or (x.grantee<>c.relowner and not (x.grantee='authenticated'::regrole and x.privilege_type='SELECT'))))
 then raise exception 'RM_SUGGESTION_READS_ACL_DRIFT';end if;
end $exact$;commit;`);
 assert.equal(existingRows(),saved,'Original read source installation changed existing rows or sequences');
 const after=catalog();
 for(const key of ['defaults','members','roles','schemas'])assert.deepEqual(after[key],before[key],key);
 for(const key of ['routines','tables','columns','triggers','policies','constraints','indexes']){
  const id=r=>key==='columns'?r.attrelid+':'+r.attnum:key==='indexes'?r.indexrelid:r.oid;
  const current=new Map((after[key]??[]).map(r=>[id(r),r]));
  for(const prior of before[key]??[])assert.deepEqual(current.get(id(prior)),prior,'Existing '+key+' metadata changed');
 }
 const witness=()=>JSON.parse(admin("select jsonb_build_object('rows',jsonb_build_object("+
  [...dependencies,...addedTables].map(n=>lit(n)+','+rowsExpr(n)).join(',')+
  "),'views',(select jsonb_agg(jsonb_build_array(c.oid,pg_get_viewdef(c.oid),c.relowner,c.relacl,c.reloptions) order by c.oid) from pg_class c where c.oid in ("+
  views.map(n=>lit(n)+'::regclass').join(',')+
  ")),'slug',(select jsonb_build_array(p.oid,pg_get_functiondef(p.oid),p.proowner,p.proacl) from pg_proc p where p.oid='public.akatsuki_place_slug(text)'::regprocedure),"+
  "'hub_sequence',"+sequenceExpr('public.akatsuki_seq')+');'));
 return {provenance:source.provenance,witness};
}
