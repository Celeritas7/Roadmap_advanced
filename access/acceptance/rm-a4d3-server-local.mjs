// Disposable read-only reconciliation assessment. This collector is a bounded
// synthetic qualification fixture, not a hosted operator or pair installer.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {assessReconciliationPlan} from './rm-a4d3-reconciliation-plan.mjs';
import {parseReconciliationJson} from './reconciliation-json.mjs';
import {sqlLiteral as lit,sqlIdentifier as ident,pilotTableInventory,pilotRowsExpression,
 pilotClockExpression,pilotCatalogDigestExpression,readPilotCatalogDigest} from './rm-a4d2e-server-witness.mjs';

const json=value=>lit(JSON.stringify(value))+'::jsonb';
const uid=n=>'a4d30000-0000-4000-8000-'+String(n).padStart(12,'0');
const seq=n=>String(8_000_000_000n+BigInt(n));
const address=n=>({board_id:'d3-synthetic',item_key:n<=229?'fixture:dx':'study:fixture:lang',sub_id:String(n),opaque:{version:1,retained:'entire source tuple'}});
const hash=expression=>`encode(sha256(convert_to((${expression})::text,'UTF8')),'hex')`;
const rel=table=>table.split('.').map(ident).join('.');
const freeze=value=>{if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value)}return value};
export const MAX_RECONCILIATION_EVIDENCE_BYTES=64*1024*1024;
const tableBuckets=Object.freeze({
 tasks:['public.roadmap_tasks','user_id','true'],
 links:['public.akatsuki_links','user_id',"r.a_app='wf' and r.b_app='rm'"],
 source_events:['public.akatsuki_requests','user_id',"r.from_app='wf' and r.to_app='rm' and r.kind='task.upsert'"],
 completion_events:['public.akatsuki_requests','user_id',"r.from_app='rm' and r.to_app='wf' and r.kind='task.done'"],
 mirror_pairs:['ga_private.roadmap_mirror_pairs','auth_user_id','true'],
 mirror_receipts:['ga_private.roadmap_mirror_receipts','auth_user_id','true'],
 hub_received:['ga_private.roadmap_hub_received','auth_user_id','true'],
 hub_acknowledged:['ga_private.roadmap_hub_acknowledged','auth_user_id','true'],
 done_requests:['ga_private.roadmap_done_requests','auth_user_id','true'],
 done_aliases:['ga_private.roadmap_done_aliases','auth_user_id','true'],
 done_receipts:['ga_private.roadmap_done_receipts','auth_user_id','true'],
 hold_decisions:['ga_private.rm_recovery_hold_decisions','owner_id','true'],
});
const defaultLimits=Object.freeze({tasks:1000,links:500,source_events:5000,completion_events:5000,
 mirror_pairs:1000,mirror_receipts:5000,hub_received:5000,hub_acknowledged:5000,
 done_requests:5000,done_aliases:5000,done_receipts:5000,hold_decisions:1000,retained_rows:5000});

function rowEnvelope(table,alias='r'){
 return `jsonb_build_object('table',${lit(table)},'columns',(select jsonb_agg(attname order by attnum) from pg_attribute where attrelid=${lit(table)}::regclass and attnum>0 and not attisdropped),
 'before_image',to_jsonb(${alias})::text,'row_digest',${hash('to_jsonb('+alias+')')})`;
}

export function parseReconciliationEvidence(output){
 assert.equal(typeof output,'string','D3 evidence adapter must return SQL output text');
 assert.ok(Buffer.byteLength(output,'utf8')<=MAX_RECONCILIATION_EVIDENCE_BYTES,'D3 evidence byte limit exceeded');
 assert.ok(!output.split(/\r?\n/).includes('D3_EVIDENCE_LIMIT:bytes'),'D3 evidence byte limit exceeded');
 const marker='D3_EVIDENCE:',lines=output.split(/\r?\n/).filter(line=>line.startsWith(marker));
 assert.equal(lines.length,1,'Exactly one D3 evidence result is required');
 let value;try{value=JSON.parse(lines[0].slice(marker.length));}catch{assert.fail('Malformed D3 evidence result');}
 assert.ok(value&&typeof value==='object'&&!Array.isArray(value),'Malformed D3 evidence result');
 return value;
}

async function ownerTableMetadata(sql,tables){
 const metadata=JSON.parse(await sql("select jsonb_agg(jsonb_build_object('table',n.nspname||'.'||c.relname,'owner_column',"+
  "case when exists(select from pg_attribute a where a.attrelid=c.oid and a.attname='user_id' and not a.attisdropped) then 'user_id' "+
  "when exists(select from pg_attribute a where a.attrelid=c.oid and a.attname='auth_user_id' and not a.attisdropped) then 'auth_user_id' "+
  "when exists(select from pg_attribute a where a.attrelid=c.oid and a.attname='owner_id' and not a.attisdropped) then 'owner_id' else null end) order by n.nspname,c.relname) "+
  "from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','ga_private') and c.relkind in ('r','p');"));
 assert.deepEqual(metadata.map(row=>row.table),[...tables]);return metadata;
}

function retainedSelects(context){
 const owner=lit(context.owner),explicit=new Set(Object.values(tableBuckets).map(([table])=>table));
 return context.metadata.filter(row=>row.owner_column).flatMap(({table,owner_column})=>{
  let extra='true';
  if(table==='public.akatsuki_links')extra="not(r.a_app='wf' and r.b_app='rm')";
  else if(table==='public.akatsuki_requests')extra="not(r.from_app='wf' and r.to_app='rm' and r.kind='task.upsert' or r.from_app='rm' and r.to_app='wf' and r.kind='task.done')";
  else if(explicit.has(table))return [];
  return [`select ${rowEnvelope(table)} row from ${rel(table)} r where r.${ident(owner_column)}=${owner} and (${extra})`];
 });
}

function dependencyReferences(context,foreign){
 const owner=lit(context.owner);
 const entries=context.metadata.filter(row=>foreign?row.owner_column:!row.owner_column).map(({table,owner_column})=>
  `select 1 from ${rel(table)} r cross join lateral ga_private.rm_hold_c3b3_refs(to_jsonb(r)) x
   where ${foreign?`r.${ident(owner_column)} is distinct from ${owner}`:'true'}
    and exists(select from public.roadmap_tasks t where t.user_id=${owner} and t.id=x.ref)`);
 return entries.length?`exists(${entries.join(' union all ')})`:'false';
}

function evidenceExpression(context){
 const owner=lit(context.owner),retained=retainedSelects(context);
 const bucketEntries=Object.entries(tableBuckets).flatMap(([name,[table,key,extra]])=>[lit(name),
  `(select coalesce(jsonb_agg(${rowEnvelope(table)} order by to_jsonb(r)::text),'[]') from ${rel(table)} r where r.${ident(key)}=${owner} and (${extra}))`]);
 bucketEntries.push("'retained_rows'",retained.length?`(select coalesce(jsonb_agg(row order by row::text),'[]') from (${retained.join(' union all ')}) retained)`:"'[]'::jsonb");
 const tasks=`(select coalesce(jsonb_agg(to_jsonb(t) order by t.id),'[]') from public.roadmap_tasks t where t.user_id=${owner})`;
 const dependency=hash(`jsonb_build_object('rows',${pilotRowsExpression(context.tables)},'clock',${pilotClockExpression})`);
 const body=`jsonb_build_object(
 'protocol','rm-a4d3-reconciliation-evidence-v1','captured_at',to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'complete',true,
 'owner_id',${owner},'pins',jsonb_build_object('roadmap_commit',${lit(context.pins.roadmap_commit)},'commonplace_commit',${lit(context.pins.commonplace_commit)},'catalog_digest',${pilotCatalogDigestExpression},'dependency_digest',${dependency}),
 'inventory',jsonb_build_object(
  'task_ids',(select coalesce(jsonb_agg(id order by id),'[]') from public.roadmap_tasks where user_id=${owner}),
  'link_ids',(select coalesce(jsonb_agg(id order by id),'[]') from public.akatsuki_links where user_id=${owner} and a_app='wf' and b_app='rm'),
  'candidate_ids',(select coalesce(jsonb_agg(t.id order by t.id),'[]') from public.roadmap_tasks t where t.user_id=${owner} and coalesce(t.tags,'{}')&&array['wf','orphaned','wf-orphan']
    and not exists(select from public.akatsuki_links l where l.user_id=${owner} and l.b_app='rm' and l.b_addr=jsonb_build_object('id',t.id))),
  'root_ids',(select coalesce(jsonb_agg(id order by id),'[]') from public.roadmap_tasks where user_id=${owner} and kind='group' and parent_id is null),'task_set_digest',${hash(tasks)}),
 'rows',jsonb_build_object(${bucketEntries.join(',')}),'projection',public.ga_roadmap_recovery_hold_projection(),
 'admission',jsonb_build_object('mirror_enabled',exists(select from ga_private.roadmap_mirror_access where auth_user_id=${owner} and enabled),
  'hub_enabled',exists(select from ga_private.roadmap_hub_access where auth_user_id=${owner} and enabled),
  'completion_enabled',exists(select from ga_private.roadmap_completion_access where auth_user_id=${owner} and enabled)),
 'coverage',jsonb_build_object('owner_verified',exists(select from auth.users where id=${owner} and email_confirmed_at is not null and is_anonymous is false),
  'catalog_qualified',${pilotCatalogDigestExpression}=${lit(context.catalogDigest)} and not ga_private.rm_hold_c2_unknown_fk(),
  'dependency_scope_complete',true,'source_history_complete',true,'completion_history_complete',true,
  'foreign_references',case when ${dependencyReferences(context,true)} then '["FOREIGN_TASK_REFERENCE"]'::jsonb else '[]'::jsonb end,
  'unknown_dependencies',case when ${dependencyReferences(context,false)} then '["UNSCOPED_TASK_REFERENCE"]'::jsonb else '[]'::jsonb end,
  'source_conflicts',case when exists(select from public.akatsuki_links l join public.akatsuki_links other on other.id<>l.id and other.user_id=l.user_id and other.a_app='wf' and other.b_app='rm'
   and (other.b_addr=l.b_addr or other.a_addr->'board_id'=l.a_addr->'board_id' and other.a_addr->'item_key'=l.a_addr->'item_key' and other.a_addr->'sub_id'=l.a_addr->'sub_id')
   where l.user_id=${owner} and l.a_app='wf' and l.b_app='rm')
   or exists(select from public.akatsuki_requests q join public.akatsuki_links l on l.user_id=q.user_id and l.a_app='wf' and l.b_app='rm'
    and q.src_addr->'board_id'=l.a_addr->'board_id' and q.src_addr->'item_key'=l.a_addr->'item_key' and q.src_addr->'sub_id'=l.a_addr->'sub_id'
    and q.src_addr is distinct from l.a_addr where q.user_id=${owner} and q.from_app='wf' and q.to_app='rm' and q.kind='task.upsert')
   then '["AMBIGUOUS_SOURCE_IDENTITY"]'::jsonb else '[]'::jsonb end))`;
 return `(select evidence||jsonb_build_object('witness_digest',${hash("evidence-'captured_at'")}) from (select ${body} evidence) captured)`;
}

function limitStatements(context,limits={}){
 const owner=lit(context.owner),selected={...defaultLimits,...limits};
 for(const [name,value] of Object.entries(selected))assert.ok(Object.hasOwn(defaultLimits,name)&&Number.isSafeInteger(value)&&value>=0&&value<=defaultLimits[name],'Invalid D3 capture limit');
 const checks=Object.entries(tableBuckets).map(([name,[table,key,extra]])=>
  `if (select count(*) from(select 1 from ${rel(table)} r where r.${ident(key)}=${owner} and (${extra}) limit ${selected[name]+1}) bounded)>${selected[name]} then raise exception 'D3_EVIDENCE_LIMIT' using errcode='54000';end if;`);
 const retained=retainedSelects(context);
 if(retained.length)checks.push(`if(select count(*) from(${retained.join(' union all ')} limit ${selected.retained_rows+1}) bounded)>${selected.retained_rows} then raise exception 'D3_EVIDENCE_LIMIT' using errcode='54000';end if;`);
 return checks.join('\n');
}

const limitChecks=(context,limits)=>'do $d3_limit$ begin '+limitStatements(context,limits)+' end $d3_limit$;';

function captureSql(context,{limits={},injected=''}={}){
 assert.match(context.owner,/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
 assert.match(context.catalogDigest,/^[0-9a-f]{64}$/);
 // Actual capture is read-only/RR. Rollback-only counterexamples must obey the
 // unchanged C1 requirement that every attempted write uses READ COMMITTED.
 return `begin isolation level ${injected?'read committed':'repeatable read read only'};set local timezone='UTC';set local search_path='';
 set local request.jwt.claim.sub=${lit(context.owner)};set local request.jwt.claims=${lit(JSON.stringify({sub:context.owner,role:'authenticated',is_anonymous:false}))};
 ${injected}${limitChecks(context,limits)}with captured as materialized(select (${evidenceExpression(context)})::text payload)
 select case when octet_length(payload)<=${MAX_RECONCILIATION_EVIDENCE_BYTES} then 'D3_EVIDENCE:'||payload else 'D3_EVIDENCE_LIMIT:bytes' end from captured;rollback;`;
}

export async function readReconciliationEvidence(sql,context,{limits={}}={}){
 return parseReconciliationEvidence(await sql(captureSql(context,{limits})));
}

function syntheticManifest(evidence){
 const reviewed_at=new Date().toISOString(),review={review_ref:'D3 synthetic read-only reconciliation review',reviewed_at,review_state:'reviewed-for-planning'};
 return {protocol:'rm-a4d3-reconciliation-plan-v1',environment:'synthetic-disposable',owner_id:evidence.owner_id,pins:evidence.pins,
  reviewed_revision:evidence.projection.revision,reviewed_witness_digest:evidence.witness_digest,reviewed_evidence:structuredClone(evidence),
  link_reviews:Array.from({length:241},(_,i)=>({link_id:uid(4001+i),task_id:uid(1001+i),original_event_seq:seq(i+1),latest_event_seq:seq(i+1),review_id:uid(5001+i),...review})),
  dispositions:evidence.inventory.candidate_ids.map((task_id,i)=>({task_id,state:'unresolved',hold_decision_id:null,review_id:uid(6001+i),...review}))};
}

async function seedReconciliation(sql,actor){
 assert.equal(await sql('select count(*) from public.roadmap_tasks where user_id='+lit(actor.id)+';'),'0','D3 owner must be a fresh unused synthetic actor');
 const taskRows=[];
 for(const [n,title,tags] of [[10,'D3 DX source',['dx']],[11,'D3 DX other',[]],[12,'D3 Languages source',['lang']],[13,'D3 Languages other',[]]])
  taskRows.push([uid(n),actor.id,null,title,'group',n-10,tags]);
 for(let n=1;n<=241;n++)taskRows.push([uid(1000+n),actor.id,uid(n<=229?10:12),'D3 linked '+n,'task',n,['wf',n<=229?'dx':'lang']]);
 for(let n=1;n<=69;n++)taskRows.push([uid(2000+n),actor.id,uid(n<=54?10:11),'D3 individually unresolved '+n,'task',n+300,['wf','dx']]);
 for(let n=1;n<=298;n++)taskRows.push([uid(3000+n),actor.id,uid(n%2===0?11:13),'D3 personal '+n,'task',n,['personal']]);
 const values=taskRows.map(row=>'('+row.map((v,i)=>v===null?'null':i===6?'array['+v.map(lit).join(',')+']::text[]':lit(v)).join(',')+
  ",'2026-01-02T00:00:00Z','2026-01-02T00:00:00Z')");
 await sql('insert into public.roadmap_tasks(id,user_id,parent_id,title,kind,position,tags,created_at,updated_at) values '+values.slice(0,4).join(',')+';');
 await sql('insert into public.roadmap_tasks(id,user_id,parent_id,title,kind,position,tags,created_at,updated_at) values '+values.slice(4).join(',')+';');
 const events=[],links=[];
 for(let n=1;n<=241;n++){
  events.push('('+[seq(n),lit(actor.id),"'wf'","'rm'","'task.upsert'",json(address(n)),lit('d3-clock-'+n),json({title:'D3 linked '+n,done:false}),lit('d3-synthetic:'+n),"'delivered'","'2026-01-01T23:59:59Z'","'2026-01-02T00:00:01Z'"].join(',')+')');
  links.push('('+[lit(uid(4000+n)),lit(actor.id),"'wf'",json(address(n)),lit('d3-clock-'+n),"'rm'",json({id:uid(1000+n)}),"'task.upsert'",seq(n),"'wf'","'2026-01-02T00:00:01Z'"].join(',')+')');
 }
 await sql('insert into public.akatsuki_requests(seq,user_id,from_app,to_app,kind,src_addr,src_clock,payload,idempotency_key,status,created_at,delivered_at) values '+events.join(',')+';');
 await sql('insert into public.akatsuki_links(id,user_id,a_app,a_addr,a_clock,b_app,b_addr,kind,seq,source,last_synced_at) values '+links.join(',')+';');
 // Unrelated owned application history is retained in full, outside the 241
 // WF-to-RM links. The opaque JSON number deliberately exceeds JS precision.
 await sql("insert into public.akatsuki_requests(seq,user_id,from_app,to_app,kind,src_addr,src_clock,payload,idempotency_key,status,created_at,delivered_at) values("+
  [seq(700),lit(actor.id),"'fixture-source'","'fixture-target'","'fixture.retained'","'{\"opaque\":\"d3-unrelated-source\"}'::jsonb","'d3-retained-clock'",
   "'{\"opaque\":{\"n\":9007199254740993,\"retained\":\"unrelated owner history\"}}'::jsonb","'d3-unrelated-retained'","'delivered'","'2026-01-01T23:59:59Z'","'2026-01-02T00:00:01Z'"].join(',')+');');
 await sql('insert into public.akatsuki_links(id,user_id,a_app,a_addr,a_clock,b_app,b_addr,kind,seq,source,last_synced_at) values('+
  [lit(uid(4700)),lit(actor.id),"'fixture-source'","'{\"opaque\":\"d3-unrelated-source\"}'::jsonb","'d3-retained-clock'","'fixture-target'",
   "'{\"opaque\":\"d3-unrelated-target\"}'::jsonb","'fixture.retained'",seq(700),"'fixture-source'","'2026-01-02T00:00:01Z'"].join(',')+');');
 // Access rows, holds, private pairs and all receipts remain absent. Missing
 // admission is closed; a reviewed mapping does not create any of these rows.
}

async function exactSqlRefusal(sql,statement,code,message){
 await sql(`begin;do $d3_deny$ declare refused boolean:=false;actual_code text;actual_message text;begin
  begin ${statement} exception when others then get stacked diagnostics actual_code=returned_sqlstate,actual_message=message_text;
   if actual_code<>${lit(code)} or actual_message<>${lit(message)} then raise;end if;refused:=true;end;
  if not refused then raise exception 'D3_EXPECTED_REFUSAL_MISSING';end if;end $d3_deny$;rollback;`);
}

function originalRowsSql(tables){
 return 'select jsonb_object_agg(name,rows) from(values '+tables.map(table=>'('+lit(table)+
  ',(select coalesce(jsonb_agg(to_jsonb(r)::text order by to_jsonb(r)::text),\'[]\') from '+rel(table)+' r))').join(',')+') retained(name,rows);';
}

export async function rmA4d3ServerAcceptance({mode,actors,reconciliationActor,sql,check,data,companionResult,d2dResult,pilotResult,companionD3,pins}){
 assert.ok(['sql-only','signed-local'].includes(mode));
 assert.equal(companionResult?.phase,'RM-A4D2E');assert.equal(companionResult.server?.phase,'RM-A4D2D');
 assert.equal(companionResult.server.server?.phase,'RM-A4D2C3C');assert.equal(companionResult.pilot?.status,'passed');
 for(const prior of [companionResult,d2dResult,pilotResult]){assert.equal(prior.productionQualified,false);assert.equal(prior.projectionQualified,false);assert.equal(prior.disposableAccepted,mode==='signed-local');}
 assert.equal(d2dResult.groups,10);assert.equal(pilotResult.groups,13);assert.equal(pilotResult.admissionEnabled,false);
 assert.ok(reconciliationActor?.client&&actors.every(actor=>actor.id!==reconciliationActor.id));
 assert.equal(typeof companionD3?.renderD3Report,'function');assert.equal(typeof companionD3?.parseD3Output,'function');
 assert.deepEqual(companionD3.baseline,{commonplace:'5ec5e894614b1676b7943f4b1436e96a4c4b15ad',roadmap:'99f2464347106028f64924a24d7c18aa07f7eea3'},'Keep the companion renderer historical declaration intact');
 const tables=await pilotTableInventory(sql),metadata=await ownerTableMetadata(sql,tables),catalogDigest=await readPilotCatalogDigest(sql);
 const context=freeze({owner:reconciliationActor.id,tables,metadata,catalogDigest,pins});
 const originalRows=JSON.parse(await sql(originalRowsSql(tables)));
 const identity=await sql("select coalesce(jsonb_agg(jsonb_build_object('id',id,'confirmed',email_confirmed_at,'anonymous',is_anonymous) order by id),'[]') from auth.users;");
 const snapshot=async()=>({rows:await sql('select '+hash(pilotRowsExpression(tables))+';'),clock:await sql('select '+pilotClockExpression+';'),catalog:await readPilotCatalogDigest(sql)});
 const stable=async(before,label)=>assert.deepEqual(await snapshot(),before,label);
 let groups=0,reviewed,manifest,assessment,afterSeed,reportSummary;
 const group=(name,run)=>check('D3 '+name,async()=>{await run();groups++;});
 const blocked=value=>assert.equal(assessReconciliationPlan(value,reviewed).ready,false,'Malformed review must not prepare a mapping');
 const changedEvidence=async injected=>{
  const before=await snapshot(),changed=parseReconciliationEvidence(await sql(captureSql(context,{injected})));
  await stable(before,'Rollback of a D3 evidence counterexample changed retained data');return changed;
 };

 await group('seeds 241 exact legacy links, 69 unresolved candidates, 612 tasks and four roots with admission absent',async()=>{
  await seedReconciliation(sql,reconciliationActor);assert.equal(await readPilotCatalogDigest(sql),catalogDigest);
  afterSeed=await snapshot();reviewed=freeze(await readReconciliationEvidence(sql,context));
  assert.equal(reviewed.inventory.task_ids.length,612);assert.equal(reviewed.inventory.link_ids.length,241);
  assert.equal(reviewed.inventory.candidate_ids.length,69);assert.equal(reviewed.inventory.root_ids.length,4);
  assert.deepEqual(reviewed.admission,{mirror_enabled:false,hub_enabled:false,completion_enabled:false});
  for(const name of ['mirror_pairs','mirror_receipts','hub_received','hub_acknowledged','done_requests','done_aliases','done_receipts','hold_decisions'])assert.deepEqual(reviewed.rows[name],[]);
 });
 await group('captures full PostgreSQL beforeimages and a complete witness without changing any row or sequence',async()=>{
  await stable(afterSeed,'Read-only D3 capture changed data');
  assert.equal(reviewed.coverage.owner_verified,true);assert.equal(reviewed.coverage.catalog_qualified,true);
  for(const name of ['foreign_references','unknown_dependencies','source_conflicts'])assert.deepEqual(reviewed.coverage[name],[]);
  assert.match(reviewed.witness_digest,/^[0-9a-f]{64}$/);assert.match(reviewed.inventory.task_set_digest,/^[0-9a-f]{64}$/);
  assert.equal(reviewed.rows.source_events.length,241);assert.equal(reviewed.rows.completion_events.length,0);
  assert.equal(reviewed.rows.retained_rows.length,2,'Unrelated owned event/link history must not disappear from capture');
  assert.deepEqual(reviewed.rows.retained_rows.map(row=>row.table).sort(),['public.akatsuki_links','public.akatsuki_requests']);
  assert.match(reviewed.rows.retained_rows.find(row=>row.table==='public.akatsuki_requests').before_image,/"n": 9007199254740993/);
  for(const rows of Object.values(reviewed.rows))for(const row of rows){assert.equal(typeof row.before_image,'string');assert.match(row.row_digest,/^[0-9a-f]{64}$/);assert.ok(row.columns.length>0);}
  assert.ok(reviewed.rows.source_events.every(row=>row.before_image.includes('entire source tuple')));
 });
 await group('prepares 241 reviewed mappings and 69 individual unresolved dispositions without execution authority',async()=>{
  manifest=freeze(syntheticManifest(reviewed));
  const current=await readReconciliationEvidence(sql,context);
  assert.notStrictEqual(current,reviewed,'Current evidence must come from an independent read-only capture');
  assessment=assessReconciliationPlan(manifest,current);
  assert.equal(assessment.ready,true,JSON.stringify({ready:assessment.ready,evidenceReady:assessment.evidenceReady,reviewComplete:assessment.reviewComplete,
   counts:assessment.counts,blockers:assessment.blockers.map(entry=>entry.code),admissionBlockers:assessment.admissionBlockers.map(entry=>entry.code)}));
  assert.equal(assessment.counts.mappingsPrepared,241);assert.equal(assessment.counts.dispositionReviews,69);
  assert.equal(assessment.counts.unresolvedCandidates,69);assert.equal(assessment.counts.existingPairs,0);
  assert.equal(assessment.counts.originalReceiveReceipts,0);assert.equal(assessment.counts.originalAckReceipts,0);
  for(const flag of ['authorized','executionAllowed','hostedExecutionAllowed','productionQualified','activationAllowed','sourceIdentityEstablished',
   'pairAdoptionAllowed','receiptSynthesisAllowed','admissionEnabled','checkedPairsEstablished'])assert.equal(assessment[flag],false);
  assert.ok(assessment.admissionBlockers.length>0,'A prepared mapping cannot resolve the admission blockers');
  assert.ok(!Object.hasOwn(assessment,'operation'),'D3 must not emit an executable operation');
  await stable(afterSeed,'Offline D3 assessment changed the database');
 });
 await group('matches the pinned companion checked-mode report to every captured legacy link, task, sequence and digest',async()=>{
  const input={owner_id:context.owner,mode:'checked',link_ids:reviewed.inventory.link_ids,candidate_ids:reviewed.inventory.candidate_ids,folder_ids:reviewed.inventory.root_ids};
  const report=companionD3.parseD3Output(await sql(companionD3.renderD3Report(input)));
  assert.equal(report.protocol,'rm.a4d3.reconciliation.v1');assert.equal(report.status,'HOLD_REVIEW_ONLY');assert.equal(report.mode,'checked');
  for(const flag of ['productionQualified','pairAdmissionAuthorized','receiptCreationAuthorized'])assert.equal(report[flag],false);
  assert.deepEqual(report.counts,{links:241,unlinked:69,reviewed_roots:4});assert.equal(report.unmatched_private_pairs,0);
  assert.equal(report.links.length,241);assert.deepEqual(report.links.map(entry=>entry.link_id).sort(),[...reviewed.inventory.link_ids].sort());
  const capturedMap=(rows,key)=>new Map(rows.map(envelope=>{
   const node=parseReconciliationJson(envelope.before_image),field=node.fields.get(key);
   assert.ok(field&&['string','number'].includes(field.kind));return [field.kind==='string'?field.value:field.raw,envelope];
  }));
  const links=capturedMap(reviewed.rows.links,'id'),tasks=capturedMap(reviewed.rows.tasks,'id'),events=capturedMap(reviewed.rows.source_events,'seq');
  const mappings=new Map(assessment.mappings.map(mapping=>[mapping.link_id,mapping]));
  // Hash the full captured address in PostgreSQL. No JavaScript numeric parse,
  // reconstructed object or JS digest stands in for the database's JSONB text.
  const addressHashes=JSON.parse(await sql('select jsonb_object_agg(link_id,'+hash("captured.row->'a_addr'")+') from(values '+
   [...links].map(([linkId,envelope])=>'('+lit(linkId)+','+lit(envelope.before_image)+'::jsonb)').join(',')+') captured(link_id,row);'));
  for(const entry of report.links){
   const mapping=mappings.get(entry.link_id);assert.ok(mapping);
   assert.equal(entry.task_id,mapping.task_id);assert.equal(entry.source_seq,mapping.original_event_seq);
   assert.equal(entry.link_sha256,links.get(entry.link_id).row_digest);assert.equal(entry.task_sha256,tasks.get(entry.task_id).row_digest);
   assert.equal(entry.event_sha256,events.get(entry.source_seq).row_digest);assert.equal(entry.event_sha256,mapping.original_event_digest);
   assert.equal(entry.address_sha256,addressHashes[entry.link_id]);assert.equal(entry.label,'MISSING_CHECKED_PAIR_REVIEW');
   for(const field of ['source_shape','owned_target','active_route','exact_event'])assert.equal(entry[field],true);
   for(const field of ['source_links','all_target_links'])assert.equal(entry[field],1);
   for(const field of ['newer_events','pending_events','tuple_variants','completion_events','completion_incomplete','pair_count','completion_requests','unverified_completion_events','holds'])assert.equal(entry[field],0);
   for(const field of ['exact_pair','mirror_receipt_matches','receive_matches','ack_matches','effect_evidence'])assert.equal(entry[field],false);
   for(const field of ['last_seq','effect_seq','observed_max_reply_seq'])assert.equal(entry[field],null);
  }
  reportSummary={status:report.status,mode:report.mode,links:241,unlinkedCandidates:69,roots:4,missingCheckedPairs:241,
   sourceBaseline:pins.commonplace_commit,declaredBaselines:{...companionD3.baseline},productionQualified:false,pairAdmissionAuthorized:false,receiptCreationAuthorized:false};
  await stable(afterSeed,'The companion read-only report changed rows, receipts, admission, sequences or catalog');
 });
 await group('rejects missing, duplicate, foreign or falsely held individual dispositions',async()=>{
  for(const mutate of [m=>m.dispositions.pop(),m=>m.dispositions[1]=structuredClone(m.dispositions[0]),
   m=>m.dispositions[0].task_id=uid(3001),m=>{m.dispositions[0].state='held';m.dispositions[0].hold_decision_id=randomUUID();},
   m=>m.dispositions[0].review_state='pending']){const changed=structuredClone(manifest);mutate(changed);blocked(changed);}
 });
 await group('rejects missing, duplicate, retargeted and incomplete original link reviews',async()=>{
  for(const mutate of [m=>m.link_reviews.pop(),m=>m.link_reviews[1]=structuredClone(m.link_reviews[0]),
   m=>m.link_reviews[0].task_id=uid(2001),m=>m.link_reviews[0].original_event_seq=seq(2),
   m=>m.link_reviews[0].latest_event_seq=seq(2),m=>m.link_reviews[0].review_state='pending']){const changed=structuredClone(manifest);mutate(changed);blocked(changed);}
 });
 await group('rejects same-count full-row and task-set substitutions against the reviewed witness',async()=>{
  for(const injected of ["update public.roadmap_tasks set title='D3 changed personal row' where id="+lit(uid(3001))+';',
   `do $d3_replace$ declare saved jsonb;begin select to_jsonb(t) into saved from public.roadmap_tasks t where id=${lit(uid(3001))};
    delete from public.roadmap_tasks where id=${lit(uid(3001))};
    insert into public.roadmap_tasks select(jsonb_populate_record(null::public.roadmap_tasks,saved||jsonb_build_object('id',${lit(uid(9001))}))).*;end $d3_replace$;`]){
   const changed=await changedEvidence(injected);assert.equal(changed.inventory.task_ids.length,612);
   assert.notEqual(changed.inventory.task_set_digest,reviewed.inventory.task_set_digest);
   assert.equal(assessReconciliationPlan(manifest,changed).ready,false);
  }
 });
 await group('retains full opaque addresses, source clocks and later event history in drift decisions',async()=>{
  const injectedCases=[
   "update public.akatsuki_requests set src_addr=src_addr||'{\"opaque_extra\":true}'::jsonb where user_id="+lit(context.owner)+' and seq='+seq(1)+';',
   "update public.akatsuki_requests set src_clock='D3 changed clock' where user_id="+lit(context.owner)+' and seq='+seq(1)+';',
   'insert into public.akatsuki_requests(seq,user_id,from_app,to_app,kind,src_addr,src_clock,payload,idempotency_key,status) select '+seq(500)+",user_id,from_app,to_app,kind,src_addr,src_clock,payload,'d3-newer-pending','pending' from public.akatsuki_requests where user_id="+lit(context.owner)+' and seq='+seq(1)+';'];
  for(const injected of injectedCases){const changed=await changedEvidence(injected);assert.notEqual(changed.witness_digest,reviewed.witness_digest);assert.equal(assessReconciliationPlan(manifest,changed).ready,false);}
 });
 await group('refuses unqualified catalog drift, truncated captures and unknown history buckets',async()=>{
  const changed=await changedEvidence('create procedure public.d3_unreviewed_procedure() language plpgsql as $$begin null;end$$;');
  assert.equal(changed.coverage.catalog_qualified,false);assert.equal(assessReconciliationPlan(manifest,changed).ready,false);
  // The unchanged signed psql adapter intentionally sanitizes errors without
  // exposing SQLSTATE. Inspect this exact bound's refusal inside PostgreSQL.
  await exactSqlRefusal(sql,limitStatements(context,{tasks:611}),'54000','D3_EVIDENCE_LIMIT');
  for(const bucket of ['source_events','completion_events','done_receipts','retained_rows']){
   const incomplete=structuredClone(reviewed);incomplete.rows[bucket]=null;assert.equal(assessReconciliationPlan(manifest,incomplete).ready,false);
  }
  await stable(afterSeed,'Refused D3 capture changed data');
 });
 await group('actual signed or SQL-role receive, ACK and completion remain denied with no new receipts',async()=>{
  for(const [name,args,message] of [
   ['ga_roadmap_receive_task_event',{p_seq:seq(1)},'mirror reconciliation required'],
   ['ga_roadmap_ack_task_event',{p_seq:seq(1)},'mirror reconciliation required'],
   ['ga_roadmap_prepare_done',{p_task_id:uid(1001),p_request_id:randomUUID(),p_suggestion_id:null},'RM_HOLD_REPLAY_TARGET_PROTECTED'],
  ]){const result=await reconciliationActor.client.rpc(name,args);assert.equal(result.data,null);assert.equal(result.error?.code,'42501',JSON.stringify(result.error));assert.equal(result.error.message,message);}
  const projection=data(await reconciliationActor.client.rpc('ga_roadmap_recovery_hold_projection'),'D3 signed projection');
  assert.equal(projection.qualified,false);assert.equal(projection.records.length,310);assert.ok(projection.records.every(row=>row.state==='unresolved'));
  await stable(afterSeed,'Refused D3 protocol work changed data');
 });
 await group('unchanged actual 21B validator rejects every legacy link lacking an exact private pair',async()=>{
  assert.equal(await sql('select count(*) from public.roadmap_tasks t where t.user_id='+lit(context.owner)+
   " and coalesce(t.tags,'{}')&&array['wf','orphaned','wf-orphan'] and not exists(select from ga_private.roadmap_mirror_pairs p where p.auth_user_id=t.user_id and p.task_id=t.id);"),'310',
   'The unchanged candidate19 owner-wide predicate still sees all tagged unpaired rows after planning');
  await sql(`begin;do $d3_pairs$ declare entry record;denied integer:=0;actual_code text;actual_message text;begin
   for entry in select a_addr from public.akatsuki_links where user_id=${lit(context.owner)} and a_app='wf' and b_app='rm' loop
    begin perform ga_private.rm_a3b_require_existing_pair(${lit(context.owner)},entry.a_addr);
     exception when others then get stacked diagnostics actual_code=returned_sqlstate,actual_message=message_text;
      if actual_code<>'40001' or actual_message<>'RM-A3B existing mirror link requires exact pair reconciliation' then raise;end if;denied:=denied+1;end;
   end loop;if denied<>241 then raise exception 'D3_EXPECTED_PAIR_REFUSAL_MISSING';end if;end $d3_pairs$;rollback;`);
  const privileges=JSON.parse(await sql("select jsonb_agg(jsonb_build_object('role',role,'table',tbl,'allowed',has_table_privilege(role,tbl,'INSERT,UPDATE,DELETE')) order by role,tbl) from "+
   "(values('anon'),('authenticated'),('service_role')) roles(role) cross join (values('ga_private.roadmap_mirror_pairs'),('ga_private.roadmap_mirror_receipts'),('ga_private.roadmap_hub_received'),('ga_private.roadmap_hub_acknowledged')) tables(tbl);"));
  assert.equal(privileges.length,12);assert.ok(privileges.every(entry=>entry.allowed===false));await stable(afterSeed,'Pair refusal altered retained evidence');
 });
 await group('keeps the original D2E bigint sequence exact and rejects it at the actual checked sequence boundary',async()=>{
  const control=JSON.parse(await sql("select jsonb_build_object('owner',user_id,'seq',seq::text,'row',to_jsonb(r)::text) from public.akatsuki_requests r where seq=9100000000000001;"));
  assert.equal(control.seq,'9100000000000001');assert.match(control.row,/"seq": 9100000000000001/);
  await exactSqlRefusal(sql,"perform set_config('request.jwt.claim.sub',"+lit(control.owner)+",true);perform set_config('request.jwt.claims',"+
   lit(JSON.stringify({sub:control.owner,role:'authenticated',is_anonymous:false}))+',true);'+
   'perform ga_private.roadmap_hub_event('+lit(control.owner)+','+lit(control.seq)+'::bigint);','22023','invalid hub sequence');
  assert.equal(assessment.counts.incompatibleSequences,0,'The separate safe-sequence D3 fixture does not relabel D2E sequences');
  await stable(afterSeed,'Bigint boundary control changed the preservation fixture');
 });
 await group('retains actual predecessor completion ordering and original receipt outcomes without inventing D3 history',async()=>{
  const evidence=JSON.parse(await sql("select coalesce(jsonb_agg(jsonb_build_object('request',to_jsonb(d)::text,'receipt',to_jsonb(r)::text,'pair',to_jsonb(p)::text,'event',to_jsonb(q)::text,"+
   "'last_seq',p.last_seq::text,'effect_seq',p.effect_seq::text,'receipt_reply_seq',r.reply_seq::text,'event_seq',q.seq::text,'event_reply_seq',q.reply_seq::text,"+
   "'bindings_match',r.request_id=d.request_id and r.hub_seq=q.seq and r.reply_seq=q.reply_seq and r.reply is not distinct from q.reply "+
   "and q.idempotency_key=d.effect->>'idempotency_key' and p.address is not distinct from q.src_addr and p.address is not distinct from d.effect->'src_addr' "+
   "and p.effect_seq>=r.reply_seq)),'[]') "+
   "from ga_private.roadmap_done_receipts r join ga_private.roadmap_done_requests d on d.auth_user_id=r.auth_user_id and d.request_id=r.request_id "+
   "join ga_private.roadmap_mirror_pairs p on p.auth_user_id=d.auth_user_id and p.task_id=d.task_id "+
   "join public.akatsuki_requests q on q.user_id=r.auth_user_id and q.seq=r.hub_seq where r.outcome='applied' and r.reply_seq=q.reply_seq;"));
  assert.ok(evidence.length>=1,'The full predecessor must retain actual applied completion evidence');
  for(const entry of evidence){
   for(const field of ['request','receipt','pair','event'])assert.equal(typeof entry[field],'string','Full predecessor rows remain opaque PostgreSQL text');
   for(const field of ['last_seq','effect_seq','receipt_reply_seq','event_seq','event_reply_seq'])assert.match(entry[field],/^[1-9][0-9]*$/);
   assert.equal(entry.bindings_match,true);assert.equal(entry.receipt_reply_seq,entry.event_reply_seq);
   assert.ok(BigInt(entry.effect_seq)>=BigInt(entry.receipt_reply_seq));
  }
  // Older receipts may legitimately describe an earlier reply of the same
  // request. The complete before/after witness retains those separately; this
  // exact-current-reply control never substitutes a later display for history.
  assert.equal(reviewed.rows.done_receipts.length,0);assert.equal(reviewed.rows.done_requests.length,0);assert.equal(reviewed.rows.completion_events.length,0);
  await stable(afterSeed,'Ordering evidence read changed original receipts');
 });
 await group('preserves every original row, all private ledgers, current identities and the complete catalog',async()=>{
  await stable(afterSeed,'D3 rehearsal changed seeded rows, receipts, admission or sequence');
  const finalRows=JSON.parse(await sql(originalRowsSql(tables)));
  for(const [table,rows] of Object.entries(originalRows)){const retained=new Set(finalRows[table]);for(const row of rows)assert.ok(retained.has(row),'D3 changed a predecessor row: '+table);}
  assert.equal(await sql("select coalesce(jsonb_agg(jsonb_build_object('id',id,'confirmed',email_confirmed_at,'anonymous',is_anonymous) order by id),'[]') from auth.users;"),identity);
  const final=await readReconciliationEvidence(sql,context);assert.equal(final.witness_digest,reviewed.witness_digest);
  assert.deepEqual(final.admission,{mirror_enabled:false,hub_enabled:false,completion_enabled:false});
 });
 return {phase:'RM-A4D3',scope:'synthetic-disposable',mode,groups,actualServerBaseline:pins.commonplace_commit,
  declaredPredecessorBaselines:{roadmapD2D:d2dResult.serverBaseline,roadmapD2E:pilotResult.actualServerBaseline},
  priorQualification:'complete Commonplace C3C/D2D/D2E and unchanged Roadmap D2D/D2E',companionD3Report:reportSummary,
  inventory:{tasks:612,legacyLinks:241,unlinkedCandidates:69,roots:4,ownerWideUnpaired:310,retainedUnrelatedRows:2},mappingsPrepared:241,individualDispositions:69,
  newPairs:0,newReceipts:0,newHolds:0,activeAdmissionRows:0,originalRowsPreserved:true,catalogUnchanged:true,
  completionHistory:'original server evidence retained; absent legacy receipts remain absent',
  productionQualified:false,projectionQualified:false,hostedAuthorized:false,executionAuthorized:false,pairInstallationAuthorized:false,
  admissionEnabled:false,disposableAccepted:mode==='signed-local'};
}
