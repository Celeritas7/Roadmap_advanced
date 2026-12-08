// Published publication bodies on explicit synthetic dependencies. Historical
// migration guards and the actual private catalog are not qualified here.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {join,resolve} from 'node:path';

export const commonRevision='d11e95ea77c42dfb2ef7e83ae17d1e4f3e387e8a';
export const sourcePins=Object.freeze({
 '18_roadmap_mirror_delivery.sql':'ec834d1ced81136630c3f268ccde63b9c870ce3b',
 '23_roadmap_shared_writers.sql':'54a5f7f71dca6f3537f04c09cbbd00401f11619e',
 '26_roadmap_suggestion_publication.sql':'d1e0a9bcb2529ae4b713a512e4da412239205473',
 '37_roadmap_exact_no_reply.sql':'50dff0aa13d92296cdde9be5ed528ec9286bdd6a',
 'roadmap-shared-writer-fixture.sql':'60df2a930fbc33534db1d0e7eebdb64360298da7',
 'roadmap-hub-protocol-fixture.sql':'c0d55ba8c96932965da52db8589af00529b003a4'
});
const files=Object.keys(sourcePins),sha=s=>createHash('sha256').update(s).digest('hex');
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const quote=s=>"'"+String(s).replaceAll("'","''")+"'";
const noClients='public,anon,authenticated,service_role,authenticator,cp_excel_owner,rm_min_writer,rm_wf_command_writer';
const specs=[
 [files[1],'public.akatsuki_state_guard','',false],
 [files[1],'ga_private.roadmap_shared_snapshot','jsonb,boolean',false],
 // Source26 moves this exact source23 routine into the private schema.
 [files[1],'public.ga_roadmap_shared_write','jsonb,text,jsonb,uuid',false,'ga_private.ga_roadmap_shared_write'],
 [files[2],'public.ga_roadmap_shared_write','jsonb,text,jsonb,uuid',true],
 [files[2],'ga_private.roadmap_publication_snapshot','boolean',false],
 [files[2],'ga_private.roadmap_publication_live','public.roadmap_suggestions,timestamp with time zone',false],
 [files[2],'ga_private.roadmap_publication_task','uuid,uuid,jsonb,text,timestamp with time zone,boolean',false],
 [files[2],'public.ga_roadmap_publication_read','',true],
 [files[2],'public.ga_roadmap_publication_write','text,jsonb,uuid',true]
];
export const privateTables=Object.freeze(['roadmap_mirror_access','roadmap_mirror_pairs',
 'roadmap_shared_access','roadmap_shared_receipts','roadmap_publication_access','roadmap_publication_receipts']);
const legacyName='ga_private.roadmap_consumer_event',legacySignature=legacyName+'(bigint,text)';
const stateGuardSignature='public.akatsuki_state_guard()';
const legacyBefore="raise exception 'legacy normalized answer requires reconciliation' using errcode='40001';";
const legacyAfter="raise exception 'legacy normalized answer requires reconciliation' using errcode='PT409';";
const reviewRef='Synthetic source26 publication caller qualification';
const fixtureGuard=`if current_database()<>'rm_min_fixture' or current_user<>'postgres' or session_user<>'postgres'
 or current_setting('server_version_num')::integer<>170006
 or exists(select from pg_roles where rolname='postgres' and rolsuper)
 then raise exception 'RM_PUBLICATION_SOURCE_DISPOSABLE_ONLY';end if;`;

function extractRoutine(source,name,configured=true){
 const starts=[...source.matchAll(new RegExp('^create (?:or replace )?function '+name.replaceAll('.','\\.')+'\\(','gm'))];
 assert.equal(starts.length,1,'Exact publication source routine: '+name);
 const start=starts[0].index,open=/\bas\s+(\$[a-zA-Z_]*\$)/i.exec(source.slice(start));
 assert.ok(open,'Source routine delimiter');
 const bodyStart=start+open.index+open[0].length,end=source.indexOf(open[1],bodyStart);
 assert.ok(end>bodyStart&&source[end+open[1].length]===';','Source routine terminator');
 const sql=source.slice(start,end+open[1].length+1),header=source.slice(start,bodyStart);
 const config=[...header.matchAll(/\bset\s+([a-z_]+)\s*=\s*'([^']*)'/gi)].map(([,key,value])=>
  (key.toLowerCase()==='timezone'?'TimeZone':key.toLowerCase())+'='+(key.toLowerCase()==='search_path'&&value===''?'""':value));
 if(configured)assert.ok(config.length,'Source routine configuration');
 return {sql,body:source.slice(bodyStart,end),definer:/\bsecurity definer\b/i.test(header),
  language:/\blanguage\s+(plpgsql|sql)\b/i.exec(header)?.[1].toLowerCase(),config};
}
function extractTable(source,name){
 const starts=[...source.matchAll(new RegExp('^create table ga_private\\.'+name+'\\s*\\(','gm'))];
 assert.equal(starts.length,1,'Exact publication source table: '+name);
 const start=starts[0].index,end=source.indexOf('\n);',start);assert.ok(end>start);
 return source.slice(start,end+3);
}
export async function loadPublicationSource({commonplaceRoot}={}){
 const root=resolve(commonplaceRoot??process.env.RM_A5C_COMMONPLACE_ROOT??'missing');
 assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),commonRevision);
 const sources={};for(const [file,pin] of Object.entries(sourcePins)){
  const value=await readFile(join(root,file.endsWith('-fixture.sql')?'platform/tests':'platform/operations/general-apps',file),'utf8');
  assert.equal(blob(value),pin,file);sources[file]=value;
 }
 return renderPublicationSource(sources);
}
export function renderPublicationSource(sources){
 assert.deepEqual(Object.keys(sources).sort(),files.slice().sort());
 for(const [file,pin] of Object.entries(sourcePins))assert.equal(blob(sources[file]),pin,file);
 const routines=specs.map(([file,sourceName,args,api,movedName])=>{
  const extracted=extractRoutine(sources[file],sourceName),name=movedName??sourceName;
  return {file,sourceName,name,signature:name+'('+args+')',sourceSignature:sourceName+'('+args+')',
   api,moved:!!movedName,...extracted,sourceBodySha256:sha(extracted.body),sourceDefinitionSha256:sha(extracted.sql)};
 });
 const tables=privateTables.map((name,i)=>({name,sql:extractTable(sources[files[i<2?0:i<4?1:2]],name)}));
 const placeMarker='create table if not exists akatsuki_places (',placeStart=sources[files[4]].indexOf(placeMarker);
 assert.ok(placeStart>=0&&sources[files[4]].indexOf(placeMarker,placeStart+1)===-1);
 const placeEnd=sources[files[4]].indexOf('\n);',placeStart);assert.ok(placeEnd>placeStart);
 const placesTable=sources[files[4]].slice(placeStart,placeEnd+3);
 assert.equal(sha(placesTable),'8f0085bdcf564baa1d886aa2a777d9cbec3749e931367223af3a71a12f3aa85f');
 const stateGuardBefore=extractRoutine(sources[files[5]],'akatsuki_state_guard',false);
 assert.equal(createHash('md5').update(stateGuardBefore.body).digest('hex'),'ad74bb809b996347e3f19d422a9ae082');
 assert.deepEqual(stateGuardBefore.config,[]);
 const stateGuardAfter=routines.find(r=>r.signature===stateGuardSignature);
 const stateGuardCandidate={signature:stateGuardSignature,
  predecessorPath:'platform/tests/'+files[5],predecessorGitBlob:sourcePins[files[5]],
  predecessorBodySha256:sha(stateGuardBefore.body),predecessorConfiguration:null,
  candidatePath:'platform/operations/general-apps/'+files[1],candidateGitBlob:sourcePins[files[1]],
  candidateBodySha256:stateGuardAfter.sourceBodySha256,candidateConfiguration:stateGuardAfter.config,
  exactPublishedCandidateBody:true,existingTableAclPolicyTriggerPreserved:true,
  ownerAndRawRoutineAclPreserved:true,actualPrivateCatalogMatched:false,
  privateSemanticWriterClosureVerified:false,installationAuthorized:false,activationAuthorized:false};
 const legacy=extractRoutine(sources[files[3]],legacyName);
 assert.equal(legacy.body.split(legacyBefore).length,2,'One exact legacy reconciliation marker');
 const candidateBody=legacy.body.replace(legacyBefore,legacyAfter);
 const candidateSql=legacy.sql.replace(legacy.body,()=>candidateBody).replace(/^create function /,'create or replace function ');
 const candidate={repository:'Celeritas7/Commonplace',revision:commonRevision,
  path:'platform/operations/general-apps/'+files[3],gitBlob:sourcePins[files[3]],signature:legacySignature,
  marker:'legacy normalized answer requires reconciliation',beforeSqlstate:'40001',afterSqlstate:'PT409',
  predecessorBodySha256:sha(legacy.body),candidateBodySha256:sha(candidateBody),
  otherApplicationErrorsChanged:false,postgresSerializationFailuresTranslated:false,
  authorityChanged:false,oldReceiptsRewritten:false,actualPrivateCatalogMatched:false,
  privateSemanticWriterClosureVerified:false,installationAuthorized:false,activationAuthorized:false};
 const provenance={repository:'Celeritas7/Commonplace',revision:commonRevision,
  files:files.map(file=>({path:(file.endsWith('-fixture.sql')?'platform/tests/':'platform/operations/general-apps/')+file,gitBlob:sourcePins[file],sha256:sha(sources[file])})),
  routines:routines.map(({sql,body,...r})=>r),exactPublicationRoutineBodies:true,
  wholeMigrationsInstalled:false,existingSyntheticStateReused:true,newSyntheticPlaces:true,
  stateGuardCandidate,existingStatePrivilegesPreserved:true,syntheticPublicOwnerReads:true,placeBranchQualified:false,
  mirrorAdmissionSynthetic:true,actualAuthRowLockAuthorityQualified:false,
  actualPrivateCatalogMatched:false,actualDependencyClosure:false,privateSemanticWriterClosureVerified:false,
  hostedDatabaseConnected:false,productionQualified:false,installationAuthorized:false,activationAuthorized:false};
 return {routines,tables,placesTable,stateGuardBefore,stateGuardAfter,stateGuardCandidate,legacy,candidateBody,candidateSql,candidate,provenance};
}

// State already belongs to the pinned managed fixture. Only the missing places
// table is introduced here; no existing state privilege or policy is changed.
const syntheticTables=placesTable=>`set local search_path=public,pg_catalog;
${placesTable}
set local search_path='';
alter table public.akatsuki_places enable row level security;
create policy rm_publication_places_owner on public.akatsuki_places for select to authenticated using(user_id=auth.uid());`;
const rowsExpr=table=>"(select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text),'[]') from "+table+' x)';
const sequenceExpr=table=>'(select jsonb_build_array(last_value,is_called) from '+table+')';
const sourceMeta=signature=>`select to_jsonb(p) from pg_proc p where p.oid=${quote(signature)}::regprocedure;`;
function assertPreservedMetadata(before,after,guardBefore,guardAfter){
 for(const key of ['defaults','members','schemas','roles'])assert.deepEqual(after[key],before[key],key);
 for(const key of ['routines','tables','columns','triggers','policies','constraints','indexes']){
  const identity=r=>key==='columns'?r.attrelid+':'+r.attnum:key==='indexes'?r.indexrelid:r.oid;
  const current=new Map((after[key]??[]).map(r=>[identity(r),r]));
  for(const prior of before[key]??[]){
   const expected=key==='routines'&&prior.oid===guardBefore.oid
    ?{...prior,prosrc:guardAfter.body,proconfig:guardAfter.config}:prior;
   assert.deepEqual(current.get(identity(prior)),expected,'Existing '+key+' metadata changed');
  }
 }
}
export async function installPublicationSource({op,admin,lit=quote,json=v=>quote(JSON.stringify(v))+'::jsonb'}){
 assert.equal(typeof op,'function');assert.equal(typeof admin,'function');
 op('do $fixture$ begin '+fixtureGuard+' end $fixture$;');
 const source=await loadPublicationSource();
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
 const existing=JSON.parse(admin("select jsonb_build_object('tables',coalesce(jsonb_agg(quote_ident(n.nspname)||'.'||quote_ident(c.relname) order by c.oid) filter(where c.relkind='r'),'[]'),'sequences',coalesce(jsonb_agg(quote_ident(n.nspname)||'.'||quote_ident(c.relname) order by c.oid) filter(where c.relkind='S'),'[]')) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','auth','ga_private');"));
 const existingRows=()=>admin('select jsonb_build_array('+existing.tables.map(rowsExpr).concat(existing.sequences.map(sequenceExpr)).join(',')+');');
 const beforeRows=existingRows(),beforeCatalog=catalog();
 const guardBefore=JSON.parse(op(sourceMeta(stateGuardSignature)));
 assert.equal(guardBefore.prosrc,source.stateGuardBefore.body,'Exact existing state guard body');
 assert.equal(guardBefore.proconfig,null,'Exact existing state guard configuration');
 assert.equal(guardBefore.prosecdef,false,'Existing state guard remains invoker');
 assert.equal(op('select pg_get_userbyid(proowner) from pg_proc where oid='+lit(stateGuardSignature)+'::regprocedure;'),'postgres');
 const addedTables=['public.akatsuki_places',...privateTables.map(n=>'ga_private.'+n)];
 const allTables=['public.akatsuki_state',...addedTables];
 const newRoutines=source.routines.filter(r=>r.signature!==stateGuardSignature);
 const collisions=[...new Set(newRoutines.map(r=>r.signature))].map(s=>
  `if to_regprocedure(${lit(s)}) is not null then raise exception 'RM_PUBLICATION_SOURCE_OBJECT_COLLISION';end if;`).join('\n');
 const exactChecks=source.routines.map(r=>`if not exists(select from pg_proc p join pg_language l on l.oid=p.prolang
 where p.oid=${lit(r.signature)}::regprocedure and p.prosrc=${lit(r.body)} and p.proowner='postgres'::regrole
 and p.prosecdef=${r.definer} and l.lanname=${lit(r.language)} and p.proconfig=array[${r.config.map(lit).join(',')}]::text[])
 then raise exception 'RM_PUBLICATION_SOURCE_BODY_DRIFT';end if;
 ${r.signature===stateGuardSignature?`if (select to_jsonb(p)-'prosrc'-'proconfig' from pg_proc p where p.oid=${lit(stateGuardSignature)}::regprocedure)
 is distinct from (${json(guardBefore)}-'prosrc'-'proconfig')
 then raise exception 'RM_PUBLICATION_STATE_GUARD_METADATA_DRIFT';end if;`:`
 if exists(select from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x
 where p.oid=${lit(r.signature)}::regprocedure and (x.grantor<>p.proowner or x.is_grantable
 or (x.grantee<>p.proowner and not (${r.api} and x.grantee='authenticated'::regrole))))
 or has_function_privilege('authenticated',${lit(r.signature)},'EXECUTE') is distinct from ${r.api}
 then raise exception 'RM_PUBLICATION_SOURCE_ACL_DRIFT';end if;`}`).join('\n');
 admin(`begin;set local search_path='';set local lock_timeout='3s';set local statement_timeout='30s';
do $fixture$ begin
 if current_database()<>'rm_min_fixture' or current_user<>'rm_fixture_admin' or session_user<>'rm_fixture_admin'
 or current_setting('server_version_num')::integer<>170006
 or exists(select from pg_roles where rolname='postgres' and rolsuper)
 or to_regprocedure('auth.jwt()') is null or to_regclass('ga_private.roadmap_control') is null
 or to_regclass('ga_private.rm_min_sources') is null or to_regclass('ga_private.rm_wf_server_receipts') is null
 or to_regprocedure(${lit(legacySignature)}) is null
 then raise exception 'RM_PUBLICATION_SOURCE_DISPOSABLE_ONLY';end if;
 ${addedTables.map(n=>`if to_regclass(${lit(n)}) is not null then raise exception 'RM_PUBLICATION_SOURCE_OBJECT_COLLISION';end if;`).join('\n')}
 ${collisions}
 if (select to_jsonb(p) from pg_proc p where oid=${lit(stateGuardSignature)}::regprocedure) is distinct from ${json(guardBefore)}
 or not exists(select from pg_class where oid='public.akatsuki_state'::regclass and relkind='r'
 and relowner='postgres'::regrole and relrowsecurity)
 or (select count(*) from pg_trigger where tgrelid='public.akatsuki_state'::regclass and not tgisinternal)<>1
 or not exists(select from pg_trigger where tgrelid='public.akatsuki_state'::regclass and tgname='akatsuki_state_guard'
 and tgfoid=${lit(stateGuardSignature)}::regprocedure and tgtype=23 and tgenabled='O' and tgqual is null)
 then raise exception 'RM_PUBLICATION_STATE_GUARD_PREDECESSOR_DRIFT';end if;
 if (select prosrc from pg_proc where oid=${lit(legacySignature)}::regprocedure) is distinct from ${lit(source.legacy.body)}
 then raise exception 'RM_PUBLICATION_LEGACY_SOURCE_DRIFT';end if;
end $fixture$;
set local role postgres;
${syntheticTables(source.placesTable)}
${source.tables.map(t=>t.sql+'\nalter table ga_private.'+t.name+' enable row level security;').join('\n')}
${addedTables.map(n=>'revoke all on '+n+' from '+noClients+';').join('\n')}
grant select on public.akatsuki_places to authenticated;
${source.stateGuardAfter.sql}
${newRoutines.map(r=>r.sql+(r.moved?'\nalter function '+r.sourceSignature+' set schema ga_private;':'')+
 '\nrevoke all on function '+r.signature+' from '+noClients+';'+(r.api?'\ngrant execute on function '+r.signature+' to authenticated;':'')).join('\n')}
do $exact$ begin
 ${exactChecks}
 if exists(select from pg_class c cross join lateral aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) x
 where c.oid in (${addedTables.map(n=>lit(n)+'::regclass').join(',')})
 and (c.relowner<>'postgres'::regrole or not c.relrowsecurity or x.grantor<>c.relowner or x.is_grantable
 or (x.grantee<>c.relowner and not (c.oid='public.akatsuki_places'::regclass
 and x.grantee='authenticated'::regrole and x.privilege_type='SELECT'))))
 then raise exception 'RM_PUBLICATION_SOURCE_TABLE_ACL_DRIFT';end if;
 if not exists(select from pg_trigger where tgrelid='public.akatsuki_state'::regclass and tgname='akatsuki_state_guard'
 and tgfoid='public.akatsuki_state_guard()'::regprocedure and tgtype=23 and tgenabled='O' and tgqual is null)
 then raise exception 'RM_PUBLICATION_SOURCE_STATE_TRIGGER_DRIFT';end if;
end $exact$;
commit;`);
 assert.equal(existingRows(),beforeRows,'Publication source setup changed existing rows or sequences');
 assertPreservedMetadata(beforeCatalog,catalog(),guardBefore,source.stateGuardAfter);
 const enrolled=new Map();
 function enroll({owner,sourceId,taskId,address}){
  for(const value of [owner,sourceId,taskId])assert.match(value,/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
  assert.ok(address&&typeof address==='object'&&!Array.isArray(address));assert.equal(enrolled.has(owner),false,'Owner already enrolled');
  const before=existingRows();
  const pair=JSON.parse(op(`begin;do $fixture$ begin ${fixtureGuard}
 if not exists(select from ga_private.rm_min_sources s join ga_private.rm_min_pairs p on p.source_id=s.id and p.owner_id=s.owner_id
 join public.roadmap_tasks t on t.id=p.task_id and t.user_id=p.owner_id
 where s.id=${lit(sourceId)}::uuid and s.owner_id=${lit(owner)}::uuid and s.enabled and not p.source_deleted
 and p.task_id=${lit(taskId)}::uuid and s.address=${json(address)} and p.last_seq between 1 and 9007199254740991
 and p.ack_seq=p.last_seq and t.kind='task' and not t.done and 'wf'=any(t.tags)
 and not (t.tags&&array['parked','orphaned']))
 then raise exception 'RM_PUBLICATION_SOURCE_PAIR_REQUIRED';end if;
 if exists(select from ga_private.roadmap_publication_access where auth_user_id=${lit(owner)}::uuid)
 or exists(select from ga_private.roadmap_shared_access where auth_user_id=${lit(owner)}::uuid)
 or exists(select from ga_private.roadmap_mirror_access where auth_user_id=${lit(owner)}::uuid)
 or exists(select from ga_private.roadmap_mirror_pairs where auth_user_id=${lit(owner)}::uuid or task_id=${lit(taskId)}::uuid)
 then raise exception 'RM_PUBLICATION_SOURCE_ENROLLMENT_COLLISION';end if;
end $fixture$;
insert into ga_private.roadmap_publication_access values(${lit(owner)},true,${lit(reviewRef)});
insert into ga_private.roadmap_shared_access values(${lit(owner)},'document','roadmap_now','suggestion',true,${lit(reviewRef)});
insert into ga_private.roadmap_mirror_access values(${lit(owner)},true,${lit(reviewRef)});
insert into ga_private.roadmap_mirror_pairs(auth_user_id,address_hash,address,task_id,project,last_seq,last_payload,suppressed,source_deleted)
 select p.owner_id,md5(s.address::text),s.address,p.task_id,'dx',p.last_seq,'{}'::jsonb,false,false
 from ga_private.rm_min_sources s join ga_private.rm_min_pairs p on p.source_id=s.id and p.owner_id=s.owner_id where s.id=${lit(sourceId)}::uuid;
select to_jsonb(p) from ga_private.roadmap_mirror_pairs p where auth_user_id=${lit(owner)}::uuid and task_id=${lit(taskId)}::uuid;
commit;`));
  assert.equal(existingRows(),before,'Synthetic enrollment changed preexisting rows or sequences');
  const result={owner,sourceId,taskId,address:JSON.parse(JSON.stringify(address)),pair};enrolled.set(owner,result);return structuredClone(result);
 }
 function close(){
  for(const [owner,{pair}] of enrolled){
   const before=existingRows();
   op(`begin;do $fixture$ begin ${fixtureGuard}
 if (select to_jsonb(p) from ga_private.roadmap_mirror_pairs p where auth_user_id=${lit(owner)}::uuid and task_id=${lit(pair.task_id)}::uuid) is distinct from ${json(pair)}
 or not exists(select from ga_private.roadmap_publication_access where auth_user_id=${lit(owner)}::uuid and review_ref=${lit(reviewRef)})
 or not exists(select from ga_private.roadmap_shared_access where auth_user_id=${lit(owner)}::uuid and kind='document' and doc='roadmap_now' and path='suggestion' and review_ref=${lit(reviewRef)})
 or not exists(select from ga_private.roadmap_mirror_access where auth_user_id=${lit(owner)}::uuid and review_ref=${lit(reviewRef)})
 then raise exception 'RM_PUBLICATION_SOURCE_CLOSE_DRIFT';end if;
end $fixture$;
update ga_private.roadmap_publication_access set enabled=false where auth_user_id=${lit(owner)}::uuid and review_ref=${lit(reviewRef)};
update ga_private.roadmap_shared_access set enabled=false where auth_user_id=${lit(owner)}::uuid and kind='document' and doc='roadmap_now' and path='suggestion' and review_ref=${lit(reviewRef)};
update ga_private.roadmap_mirror_access set enabled=false where auth_user_id=${lit(owner)}::uuid and review_ref=${lit(reviewRef)};
commit;`);
   assert.equal(existingRows(),before,'Closing synthetic publication admissions changed preexisting rows or sequences');
  }
  const owners=[...enrolled.keys()];
  if(owners.length)assert.equal(op('select count(*) from ('+[
   'select auth_user_id from ga_private.roadmap_publication_access where enabled',
   "select auth_user_id from ga_private.roadmap_shared_access where enabled and kind='document' and doc='roadmap_now' and path='suggestion'",
   'select auth_user_id from ga_private.roadmap_mirror_access where enabled'
  ].join(' union all ')+') g where auth_user_id in ('+owners.map(lit).join(',')+');'),'0');
 }
 let candidateApplied=false;
 function changeLegacy(apply){
  assert.equal(candidateApplied,!apply,'Legacy candidate state');
  const before=JSON.parse(op(sourceMeta(legacySignature))),rows=existingRows();
  const from=apply?source.legacy.body:source.candidateBody,to=apply?source.candidateBody:source.legacy.body;
  assert.equal(before.prosrc,from,'Exact legacy source body');
  assert.equal(before.prosecdef,source.legacy.definer);assert.deepEqual(before.proconfig,source.legacy.config);
  assert.equal(op('select pg_get_userbyid(proowner) from pg_proc where oid='+lit(legacySignature)+'::regprocedure;'),'postgres');
  const definition=apply?source.candidateSql:source.legacy.sql.replace(/^create function /,'create or replace function ');
  op(`begin;do $fixture$ begin ${fixtureGuard}
 if (select to_jsonb(p) from pg_proc p where oid=${lit(legacySignature)}::regprocedure) is distinct from ${json(before)}
 then raise exception 'RM_PUBLICATION_LEGACY_SOURCE_DRIFT';end if;
end $fixture$;
${definition}
do $exact$ begin
 if (select prosrc from pg_proc where oid=${lit(legacySignature)}::regprocedure) is distinct from ${lit(to)}
 or (select to_jsonb(p)-'prosrc' from pg_proc p where oid=${lit(legacySignature)}::regprocedure) is distinct from (${json(before)}-'prosrc')
 then raise exception 'RM_PUBLICATION_LEGACY_METADATA_DRIFT';end if;
end $exact$;commit;`);
  assert.equal(existingRows(),rows,'Legacy error candidate changed rows or sequences');
  candidateApplied=apply;return {...source.candidate,applied:apply};
 }
 function witness(){
  return JSON.parse(op("select jsonb_build_object('tables',jsonb_build_object("+
   allTables.map(n=>lit(n)+','+rowsExpr(n)).join(',')+
   "),'routines',(select jsonb_agg(jsonb_build_array(p.oid,pg_get_functiondef(p.oid),p.proowner,p.proacl) order by p.oid) from pg_proc p where p.oid in ("+
   source.routines.map(r=>lit(r.signature)+'::regprocedure').concat(lit(legacySignature)+'::regprocedure').join(',')+
   ")),'hub_sequence',"+sequenceExpr('public.akatsuki_seq')+",'legacy_candidate_applied',"+candidateApplied+');'));
 }
 return {provenance:source.provenance,stateGuardCandidate:source.stateGuardCandidate,
  legacyReconciliationCandidate:source.candidate,witness,enroll,close,
  applyLegacyReconciliationCandidate:()=>changeLegacy(true),restoreLegacyReconciliationCandidate:()=>changeLegacy(false)};
}
