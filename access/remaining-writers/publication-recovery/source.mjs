// Exact source26 refusal transport candidate on the retained #107 fixture.
// No migration, admission, row repair, permission or generic exception handler.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {loadPublicationSource,commonRevision,sourcePins as publicationPins} from '../suggestion-ui/source.mjs';

const sha=s=>createHash('sha256').update(s).digest('hex');
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const quote=s=>"'"+String(s).replaceAll("'","''")+"'";
const taskSignature='ga_private.roadmap_publication_task(uuid,uuid,jsonb,text,timestamp with time zone,boolean)';
const writerSignature='public.ga_roadmap_publication_write(text,jsonb,uuid)';
const legacySignature='ga_private.roadmap_consumer_event(bigint,text)';
const stateGuardSignature='public.akatsuki_state_guard()';
const sourceFile='26_roadmap_suggestion_publication.sql';

export const retainedPins=Object.freeze({
 '../suggestion-ui/source.mjs':'4e1d745949aba5daf93d0b4912b7ee0393a66c80',
 '../suggestion-ui/read-source.mjs':'d652b8f1f6badb1e1897a29d9e6d58460803ea9c',
 '../../staging/publication-contract.ts':'2c8a0504eccd2b741a5bcfae54bd8ee32981aa8b',
});
export const rejectionSites=Object.freeze([
 {signature:taskSignature,message:'publication task changed',lines:[133]},
 {signature:taskSignature,message:'publication native address changed',lines:[137]},
 {signature:taskSignature,message:'publication mirror changed',lines:[141,144]},
 {signature:writerSignature,message:'existing banner requires reconciliation',lines:[216]},
 {signature:writerSignature,message:'suggestion identity already used',lines:[239]},
 {signature:writerSignature,message:'no live suggestion to synchronize',lines:[242]},
 {signature:writerSignature,message:'original suggestion cannot be replaced',lines:[247]},
 {signature:writerSignature,message:'live suggestion must be retained or explicitly replaced',lines:[254]},
].map(s=>Object.freeze({...s,lines:Object.freeze(s.lines)})));
export const rejectionMessages=Object.freeze(rejectionSites.map(s=>s.message));
const unchangedWriterErrors=Object.freeze([
 'publication request requires receipt reconciliation',
 'replacement was not saved','expired suggestion was not saved','new suggestion was not saved',
 'coupled banner was not saved','coupled publication result changed','publication receipt was not saved',
]);
const unchangedSharedErrors=Object.freeze([
 'shared change was not saved','shared revision was not saved','document result changed',
 'place result changed','shared receipt was not saved',
]);
const marker=(message,code)=>"raise exception '"+message+"' using errcode='"+code+"';";
const count=(text,part)=>text.split(part).length-1;
const once=(text,part)=>{assert.equal(count(text,part),1,'Exact publication refusal source anchor');return text.indexOf(part)};

async function verifyRetainedSources(){
 const retained={};
 for(const [path,pin] of Object.entries(retainedPins)){
  const value=await readFile(new URL(path,import.meta.url),'utf8');
  assert.equal(blob(value),pin,path);retained[path]=value;
 }
 const contract=retained['../../staging/publication-contract.ts'];
 const start=once(contract,'const refusals=new Set(['),end=contract.indexOf('\n])',start);
 assert.ok(end>start);
 const allowed=[...contract.slice(start,end).matchAll(/'40001:([^']+)'/g)].map(m=>m[1]);
 assert.deepEqual(allowed.sort(),rejectionMessages.slice().sort(),'Only existing rejected-draft messages');
}

// The whole parent source files are byte pinned before extracting either body.
// These additional anchors record the receipt-first and pre-mutation boundary;
// the final round-trip assertion proves that no other source byte was changed.
function renderCandidate(source){
 const task=source.routines.find(r=>r.signature===taskSignature);
 const writer=source.routines.find(r=>r.signature===writerSignature);
 assert.ok(task&&writer);assert.equal(task.file,sourceFile);assert.equal(writer.file,sourceFile);
 const receiptStart=once(writer.body,' select * into prior from ga_private.roadmap_publication_receipts where auth_user_id=actor and request_id=p_request_id;');
 const receiptEnd=once(writer.body,"   'applied_revision',prior.applied_revision,'current',before_value);\n end if;");
 assert.ok(receiptEnd>receiptStart);
 const firstWrite=once(writer.body,"   update public.roadmap_suggestions set answer='skip',reason=reason_value,answered_at=instant,answer_app='rm',missed=false");
 for(const site of rejectionSites.filter(s=>s.signature===writerSignature&&s.lines[0]!==254)){
  const at=once(writer.body,marker(site.message,'40001'));
  assert.ok(receiptEnd<at&&at<firstWrite,'Receipt precedes publication refusal and first write');
 }
 once(writer.body,"  elsif live and (op='publish' or prev.task->>'board_id' is distinct from 'rm') then\n   "+
  marker('live suggestion must be retained or explicitly replaced','40001')+'\n  elsif prev.id is not null');
 once(writer.body,"  if reason_value is not null then\n   if not live or prev.answer is not null or prev.answered_at is not null\n    then "+
  marker('original suggestion cannot be replaced','40001')+'end if;\n   update public.roadmap_suggestions');
 assert.equal(/\b(?:insert\s+into|update\s+public\.|delete\s+from)\b/i.test(task.body),false,'Task refusal helper remains read-only');
 for(const message of unchangedWriterErrors)once(writer.body,marker(message,'40001'));
 const shared=source.routines.find(r=>r.name==='ga_private.ga_roadmap_shared_write');
 assert.ok(shared);for(const message of unchangedSharedErrors)once(shared.body,marker(message,'40001'));
 assert.equal(count(shared.body,"errcode='40001'"),5,'Exact untouched source23 invariants');
 const routines=[task,writer].map(prior=>{
  let body=prior.body;
  const sites=rejectionSites.filter(s=>s.signature===prior.signature);
  for(const site of sites){
   const before=marker(site.message,'40001'),after=marker(site.message,'PT409');
   assert.equal(count(body,before),site.lines.length,'Exact refusal raise count: '+site.message);
   assert.equal(count(body,after),0);
   body=body.replaceAll(before,after);
  }
  let restored=body;for(const site of sites)restored=restored.replaceAll(marker(site.message,'PT409'),marker(site.message,'40001'));
  assert.equal(restored,prior.body,'Only exact SQLSTATE markers may change');
  assert.equal(count(prior.sql,prior.body),1);
  const priorSql=prior.sql.replace(/^create function /,'create or replace function ');
  assert.notEqual(priorSql,prior.sql,'Exact source26 CREATE FUNCTION header');
  const sql=priorSql.replace(prior.body,()=>body);
  assert.equal(sql.replace(body,()=>prior.body),priorSql,'Function header and metadata remain unchanged');
  return {signature:prior.signature,priorBody:prior.body,body,priorSql,sql,
   predecessorBodySha256:sha(prior.body),candidateBodySha256:sha(body),
   predecessorDefinitionSha256:sha(prior.sql),candidateDefinitionSha256:sha(sql),
   raiseCount:sites.reduce((sum,s)=>sum+s.lines.length,0)};
 });
 assert.equal(routines.reduce((sum,r)=>sum+r.raiseCount,0),9);
 assert.equal(routines.reduce((sum,r)=>sum+count(r.body,"errcode='PT409'"),0),9);
 assert.equal(routines.reduce((sum,r)=>sum+count(r.body,"errcode='40001'"),0),7);
 const provenance={
  protocol:'rm.publication-rejection-source-fixture.v1',
  repository:'Celeritas7/Commonplace',revision:commonRevision,
  path:'platform/operations/general-apps/'+sourceFile,gitBlob:publicationPins[sourceFile],retainedPins,
  source23GitBlob:publicationPins['23_roadmap_shared_writers.sql'],
  sites:rejectionSites.map(s=>({...s,lines:[...s.lines]})),messageCount:8,raiseCount:9,
  beforeSqlstate:'40001',afterSqlstate:'PT409',
  routines:routines.map(({priorBody,body,priorSql,sql,...r})=>r),
  receiptReplayPrecedesRefusals:true,exactPreMutationBranches:true,onlyRaiseSqlstateChanged:true,
  sharedReceiptReconciliationUnchanged:true,source26PostwriteInvariantsUnchanged:true,
  source23BodiesUnchanged:true,source37CandidateUnchanged:true,postgresSerializationFailuresTranslated:false,
  ownerAndRawRoutineAclPreserved:true,configurationAndRoutineIdentityPreserved:true,
  admissionsChanged:false,rowsRewritten:false,authorityChanged:false,wholeMigrationsInstalled:false,
  syntheticDependencies:true,actualAuthRowLockAuthorityQualified:false,actualPrivateCatalogMatched:false,
  privateSemanticWriterClosureVerified:false,hostedDatabaseConnected:false,productionQualified:false,
  installationAuthorized:false,activationAuthorized:false,
 };
 return {source,routines,provenance};
}

export async function loadPublicationRejectionSource(options={}){
 await verifyRetainedSources();
 return renderCandidate(await loadPublicationSource(options));
}

const fixtureGuard=`if current_database()<>'rm_min_fixture' or current_user<>'postgres' or session_user<>'postgres'
 or current_setting('server_version_num')::integer<>170006
 or exists(select from pg_roles where rolname='postgres' and rolsuper)
 or to_regclass('ga_private.rm_wf_server_receipts') is null
 or to_regclass('ga_private.roadmap_publication_receipts') is null
 then raise exception 'RM_PUBLICATION_REJECTION_DISPOSABLE_ONLY';end if;`;
const rowsExpr=table=>"(select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text),'[]') from "+table+' x)';
const sequenceExpr=table=>'(select jsonb_build_array(last_value,is_called) from '+table+')';
const namespaces="n.nspname in ('public','auth','ga_private')";
const catalogSql=`select jsonb_build_object(
 'defaults',(select coalesce(jsonb_agg(to_jsonb(d) order by d.oid),'[]') from pg_default_acl d),
 'members',(select coalesce(jsonb_agg(to_jsonb(m) order by roleid,member,grantor),'[]') from pg_auth_members m),
 'roles',(select jsonb_agg(to_jsonb(r) order by oid) from pg_roles r),
 'schemas',(select jsonb_agg(to_jsonb(n) order by n.oid) from pg_namespace n where ${namespaces}),
 'routines',(select jsonb_agg(to_jsonb(p) order by p.oid) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where ${namespaces}),
 'tables',(select jsonb_agg(to_jsonb(c) order by c.oid) from pg_class c join pg_namespace n on n.oid=c.relnamespace where ${namespaces}),
 'columns',(select jsonb_agg(to_jsonb(a) order by a.attrelid,a.attnum) from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace where ${namespaces}),
 'triggers',(select coalesce(jsonb_agg(to_jsonb(t) order by t.oid),'[]') from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where ${namespaces}),
 'policies',(select coalesce(jsonb_agg(to_jsonb(p) order by p.oid),'[]') from pg_policy p join pg_class c on c.oid=p.polrelid join pg_namespace n on n.oid=c.relnamespace where ${namespaces}),
 'constraints',(select coalesce(jsonb_agg(to_jsonb(c) order by c.oid),'[]') from pg_constraint c join pg_namespace n on n.oid=c.connamespace where ${namespaces}),
 'indexes',(select coalesce(jsonb_agg(to_jsonb(i) order by i.indexrelid),'[]') from pg_index i join pg_class c on c.oid=i.indrelid join pg_namespace n on n.oid=c.relnamespace where ${namespaces}));`;

export async function preparePublicationRejectionCandidate({op,admin,lit=quote,json=v=>quote(JSON.stringify(v))+'::jsonb'}){
 assert.equal(typeof op,'function');assert.equal(typeof admin,'function');
 op('do $fixture$ begin '+fixtureGuard+' end $fixture$;');
 const candidate=await loadPublicationRejectionSource(),{source,routines,provenance}=candidate;
 const signatures=source.routines.map(r=>r.signature).concat(legacySignature).sort();
 const routineExpr=`(select jsonb_agg(jsonb_build_object('signature',s.signature,'routine',to_jsonb(p)) order by s.signature)
 from (values ${signatures.map(s=>'('+lit(s)+')').join(',')}) s(signature)
 left join pg_proc p on p.oid=to_regprocedure(s.signature))`;
 const metadata=()=>JSON.parse(op('select '+routineExpr+';'));
 const original=metadata();
 // PostgreSQL renders OID fields as JSON strings; keep the catalog type.
 const ownerOid=op("select 'postgres'::regrole::oid;");
 const languages=JSON.parse(op('select jsonb_object_agg(oid,lanname) from pg_language;'));
 for(const expected of source.routines){
  const current=original.find(r=>r.signature===expected.signature)?.routine;
  assert.ok(current,'Retained source routine missing');
  assert.equal(current.prosrc,expected.body,'Retained publication source body');
  assert.equal(current.proowner,ownerOid);assert.equal(current.prosecdef,expected.definer);
  assert.equal(languages[current.prolang],expected.language);assert.deepEqual(current.proconfig,expected.config);
  if(expected.signature!==stateGuardSignature)
   assert.deepEqual(current.proacl?.slice().sort(),['postgres=X/postgres',...(expected.api?['authenticated=X/postgres']:[])].sort(),
    'Exact retained source owner and client EXECUTE cells');
 }
 const legacy=original.find(r=>r.signature===legacySignature)?.routine;
 assert.ok(legacy);assert.equal(legacy.prosrc,source.candidateBody,'Retained source37 reconciliation candidate required');
 assert.equal(legacy.proowner,ownerOid);assert.equal(legacy.prosecdef,source.legacy.definer);
 assert.equal(languages[legacy.prolang],source.legacy.language);assert.deepEqual(legacy.proconfig,source.legacy.config);
 const catalog=()=>JSON.parse(admin(catalogSql));
 const data=()=>{
  const current=JSON.parse(admin("select jsonb_build_object('tables',coalesce(jsonb_agg(quote_ident(n.nspname)||'.'||quote_ident(c.relname) order by c.oid) filter(where c.relkind='r'),'[]'),'sequences',coalesce(jsonb_agg(quote_ident(n.nspname)||'.'||quote_ident(c.relname) order by c.oid) filter(where c.relkind='S'),'[]')) from pg_class c join pg_namespace n on n.oid=c.relnamespace where "+namespaces+';'));
  return {objects:current,values:admin('select jsonb_build_array('+current.tables.map(rowsExpr).concat(current.sequences.map(sequenceExpr)).join(',')+');')};
 };
 let applied=false;
 const expectedMetadata=next=>original.map(record=>{
  const changed=routines.find(r=>r.signature===record.signature);
  return {signature:record.signature,routine:changed&&next?{...record.routine,prosrc:changed.body}:record.routine};
 });
 function change(next){
  assert.equal(applied,!next,'Publication refusal candidate state');
  const before=expectedMetadata(applied),after=expectedMetadata(next);
  assert.deepEqual(metadata(),before,'Exact retained publication metadata before replacement');
  const beforeCatalog=catalog(),beforeData=data();
  op(`begin;set local search_path='';set local lock_timeout='3s';set local statement_timeout='30s';
do $candidate$ begin ${fixtureGuard}
 if ${routineExpr} is distinct from ${json(before)} then raise exception 'RM_PUBLICATION_REJECTION_SOURCE_DRIFT';end if;
end $candidate$;
${routines.map(r=>next?r.sql:r.priorSql).join('\n')}
do $candidate$ begin
 if ${routineExpr} is distinct from ${json(after)} then raise exception 'RM_PUBLICATION_REJECTION_METADATA_DRIFT';end if;
end $candidate$;commit;`);
  const expectedCatalog=structuredClone(beforeCatalog);
  for(const record of after){
   const index=expectedCatalog.routines.findIndex(r=>r.oid===record.routine.oid);
   assert.ok(index>=0);expectedCatalog.routines[index]=record.routine;
  }
  assert.deepEqual(catalog(),expectedCatalog,'Only two source26 function bodies may change');
  assert.deepEqual(data(),beforeData,'Publication refusal candidate changed rows or sequences');
  applied=next;return {...provenance,applied};
 }
 function witness(){return {applied,routines:metadata(),catalog:catalog(),data:data()}}
 return {apply:()=>change(true),restore:()=>change(false),witness,provenance};
}
