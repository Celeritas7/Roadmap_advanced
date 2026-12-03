// Synthetic, connection-bound witness used only by the disposable D2E runner.
// This broad-lock/full-database test mechanism is not a hosted collector or SQL
// deployment artifact. The offline plan is never execution authority.
import assert from 'node:assert/strict';

export const sqlLiteral=value=>"'"+String(value).replaceAll("'","''")+"'";
export const sqlIdentifier=value=>'"'+String(value).replaceAll('"','""')+'"';
const lit=sqlLiteral;
const json=value=>lit(JSON.stringify(value))+'::jsonb';
const hash=expression=>`encode(sha256(convert_to((${expression})::text,'UTF8')),'hex')`;
const empty="'[]'::jsonb";
const relName=table=>table.split('.').map(sqlIdentifier).join('.');

// Capture definitions and effective authority, excluding physical/statistical
// counters that VACUUM may change. The expected digest is frozen only after the
// pinned complete C3C + both D2D qualifications, before seeding this pilot.
export const pilotCatalogExpression=`(with
 schemas as (select * from pg_namespace where nspname in ('public','ga_private')),
 rels as (select c.*,n.nspname from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname in ('public','ga_private') or n.nspname='auth' and c.relname='users'),
 funcs as (select p.*,n.nspname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname in ('public','ga_private') or n.nspname='auth' and p.proname in ('uid','jwt')),
 client_roles as (select * from pg_roles where rolname in ('anon','authenticated','service_role'))
 select jsonb_build_object(
 'schemas',(select jsonb_agg(to_jsonb(s) order by nspname) from schemas s),
 'relations',(select jsonb_agg(jsonb_build_object('oid',oid,'schema',nspname,'name',relname,'kind',relkind,
  'owner',relowner,'acl',relacl,'rls',relrowsecurity,'force_rls',relforcerowsecurity,'persistence',relpersistence,
  'options',reloptions,'replica_identity',relreplident,'partition',relispartition,'access',case when relkind in ('r','p','v','m','f') then
  (select jsonb_agg(jsonb_build_object('role',r.rolname,'table',has_table_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN'),
  'column',has_any_column_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')) order by r.rolname) from client_roles r) else '[]'::jsonb end)
  order by nspname,relname) from rels c),
 'columns',(select coalesce(jsonb_agg(to_jsonb(a) order by a.attrelid,a.attnum),'[]') from pg_attribute a join rels c on c.oid=a.attrelid where a.attnum>0),
 'defaults',(select coalesce(jsonb_agg(jsonb_build_object('relation',d.adrelid,'number',d.adnum,'definition',pg_get_expr(d.adbin,d.adrelid)) order by d.adrelid,d.adnum),'[]') from pg_attrdef d join rels c on c.oid=d.adrelid),
 'constraints',(select coalesce(jsonb_agg(to_jsonb(c)||jsonb_build_object('definition',pg_get_constraintdef(c.oid)) order by c.oid),'[]') from pg_constraint c where c.conrelid in(select oid from rels) or c.confrelid in(select oid from rels)),
 'indexes',(select coalesce(jsonb_agg(to_jsonb(i)||jsonb_build_object('definition',pg_get_indexdef(i.indexrelid)) order by i.indexrelid),'[]') from pg_index i where i.indrelid in(select oid from rels)),
 'triggers',(select coalesce(jsonb_agg(to_jsonb(t)||jsonb_build_object('definition',pg_get_triggerdef(t.oid)) order by t.oid),'[]') from pg_trigger t where t.tgrelid in(select oid from rels)),
 'policies',(select coalesce(jsonb_agg(to_jsonb(p) order by p.oid),'[]') from pg_policy p where p.polrelid in(select oid from rels)),
 'functions',(select jsonb_agg((to_jsonb(p)-'prosrc'-'probin')||jsonb_build_object('body_hash',encode(sha256(convert_to(replace(p.prosrc,chr(13),''),'UTF8')),'hex'),
  'binary_hash',md5(p.probin),'definition',case when p.prokind='a' then null else pg_get_functiondef(p.oid) end,'access',(select jsonb_agg(jsonb_build_object('role',r.rolname,'execute',has_function_privilege(r.oid,p.oid,'EXECUTE')) order by r.rolname) from client_roles r)) order by p.oid) from funcs p),
 'aggregates',(select coalesce(jsonb_agg(to_jsonb(a) order by a.aggfnoid),'[]') from pg_aggregate a where a.aggfnoid in(select oid from funcs)),
 'roles',(select jsonb_agg(to_jsonb(r) order by r.rolname) from pg_roles r),
 'memberships',(select coalesce(jsonb_agg(to_jsonb(m) order by roleid,member,grantor),'[]') from pg_auth_members m),
 'default_acls',(select coalesce(jsonb_agg(to_jsonb(a) order by a.oid),'[]') from pg_default_acl a),
 'inheritance',(select coalesce(jsonb_agg(to_jsonb(i) order by inhrelid,inhseqno),'[]') from pg_inherits i where i.inhrelid in(select oid from rels) or i.inhparent in(select oid from rels)),
 'rules',(select coalesce(jsonb_agg(to_jsonb(r) order by r.oid),'[]') from pg_rewrite r where r.ev_class in(select oid from rels))
 ))`;
export const pilotCatalogDigestExpression=hash(pilotCatalogExpression);

export async function readPilotCatalogDigest(sql){
 const marker='D2E_CATALOG:';
 const output=await sql("begin;set local timezone='UTC';set local search_path='';select '"+marker+"'||"+pilotCatalogDigestExpression+';rollback;');
 assert.equal(typeof output,'string','The catalog adapter must return SQL output text');
 // psql emits transaction/SET command tags; the SQL-only adapter emits only
 // result rows. Accept exactly one marked digest without normalizing either
 // adapter's general output or changing the catalog being qualified.
 const lines=output.split(/\r?\n/).filter(line=>line.startsWith(marker));
 assert.equal(lines.length,1,'Exactly one D2E catalog digest result is required');
 const digest=lines[0].slice(marker.length);
 assert.match(digest,/^[0-9a-f]{64}$/,'Malformed D2E catalog digest result');
 return digest;
}

export async function pilotTableInventory(sql){
 const tables=JSON.parse(await sql("select coalesce(jsonb_agg(n.nspname||'.'||c.relname order by n.nspname,c.relname),'[]') from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','ga_private') and c.relkind in ('r','p');"));
 assert.ok(tables.length>50&&tables.length<500,'A complete bounded qualified catalog is required');
 assert.ok(tables.includes('ga_private.rm_recovery_hold_decisions'));
 return Object.freeze(tables);
}

export function pilotRowsExpression(tables,{includeLedger=true}={}){
 return `(select jsonb_object_agg(name,rows) from (values ${tables.filter(t=>includeLedger||t!=='ga_private.rm_recovery_hold_decisions').map(t=>
  '('+lit(t)+",(select coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text),'[]') from "+relName(t)+' r))'
 ).join(',')}) s(name,rows))`;
}
export const pilotClockExpression="(select jsonb_build_object('last_value',last_value,'is_called',is_called) from public.akatsuki_seq)";
export const pilotLedgerExpression="(select coalesce(jsonb_agg(to_jsonb(h) order by h.decision_id),'[]') from ga_private.rm_recovery_hold_decisions h)";
export const pilotDependencyExpression=tables=>`jsonb_build_object('rows',${pilotRowsExpression(tables,{includeLedger:false})},'clock',${pilotClockExpression})`;
export const pilotDependencyDigestExpression=tables=>hash(pilotDependencyExpression(tables));

function rowObject(table,alias){
 return `jsonb_build_object('table',${lit(table)},'columns',(select jsonb_agg(attname order by attnum) from pg_attribute where attrelid=${lit(table)}::regclass and attnum>0 and not attisdropped),
 'before_image',to_jsonb(${alias})::text,'row_digest',${hash('to_jsonb('+alias+')')})`;
}
const row=(table,where)=>`(select ${rowObject(table,'r')} from ${relName(table)} r where ${where})`;
const rows=(table,where,order='r.id')=>`(select coalesce(jsonb_agg(${rowObject(table,'r')} order by ${order}),${empty}) from ${relName(table)} r where ${where})`;

function sourcePredicates(scope){
 const owner=lit(scope.owner_id),anchor=lit(scope.anchor_id),eventSeq=lit(scope.source_seq)+'::bigint',address=lit(scope.source_address)+'::jsonb';
 return {exact:`exists(select from public.akatsuki_links l join public.akatsuki_requests q on q.user_id=l.user_id and q.seq=l.seq
   where l.id=${lit(scope.link_id)} and l.user_id=${owner} and l.a_app='wf' and l.b_app='rm' and l.kind='task.upsert'
    and l.a_addr=${address} and l.b_addr=jsonb_build_object('id',${anchor}::uuid) and l.seq=${eventSeq} and l.orphaned_at is null
    and q.from_app='wf' and q.to_app='rm' and q.kind='task.upsert' and q.src_addr=${address} and q.src_clock is not distinct from l.a_clock
    and q.status='delivered' and q.reply is null and q.reply_seq is null and q.delivered_at>=q.created_at
    and not(q.payload?'deleted') and coalesce(q.payload->'del','false'::jsonb)='false'::jsonb
    and (jsonb_typeof(q.payload->'title')='string' or jsonb_typeof(q.payload->'t')='string'))`,
  ambiguous:`((select count(*) from public.akatsuki_links where a_app='wf' and b_app='rm' and a_addr=${address})<>1
   or (select count(*) from public.akatsuki_links where b_app='rm' and ga_private.rm_hold_c2_uuid(b_addr->>'id')=${anchor})<>1
   or exists(select from public.akatsuki_links l where l.a_app='wf' and l.b_app='rm' and l.a_addr<>${address}
    and l.a_addr->'board_id'=${address}->'board_id' and l.a_addr->'item_key'=${address}->'item_key' and l.a_addr->'sub_id'=${address}->'sub_id')
   or exists(select from public.akatsuki_requests q where q.user_id=${owner} and q.from_app='wf' and q.to_app='rm' and q.kind='task.upsert'
    and ((q.src_addr=${address} and (q.seq>${eventSeq} or q.status='pending' or q.payload?'deleted' or q.payload->'del'='true'::jsonb))
     or (q.src_addr<>${address} and q.src_addr->'board_id'=${address}->'board_id' and q.src_addr->'item_key'=${address}->'item_key' and q.src_addr->'sub_id'=${address}->'sub_id'))))`};
}

export function pilotEvidenceExpression({scope,tables,pins,catalogDigest}){
 assert.match(catalogDigest,/^[0-9a-f]{64}$/,'A frozen catalog from the qualified predecessor is required');
 const source=sourcePredicates(scope);
 const owner=lit(scope.owner_id),candidate=lit(scope.candidate_id),anchor=lit(scope.anchor_id),link=lit(scope.link_id),seq=lit(scope.source_seq)+'::bigint';
 const taskWhere='r.user_id='+owner;
 const unlinked=`r.user_id=${owner} and r.kind='task' and r.tags&&array['wf','orphaned','wf-orphan'] and not exists(select from public.akatsuki_links l where (l.a_app='rm' and ga_private.rm_hold_c2_uuid(l.a_addr->>'id')=r.id) or (l.b_app='rm' and ga_private.rm_hold_c2_uuid(l.b_addr->>'id')=r.id))`;
 const sourceKey=lit(scope.source_key);
 const core=`jsonb_build_object(
 'protocol','rm-a4d2e-pilot-evidence-v1','captured_at',to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'complete',true,
 'scope',${json(Object.fromEntries(Object.entries(scope).filter(([key])=>key!=='source_key')))},
 'pins',jsonb_build_object('roadmap_commit',${lit(pins.roadmap_commit)},'commonplace_commit',${lit(pins.commonplace_commit)},'catalog_digest',${pilotCatalogDigestExpression},'dependency_digest',${pilotDependencyDigestExpression(tables)}),
 'candidate',${row('public.roadmap_tasks',`r.id=${candidate} and ${taskWhere}`)},
 'anchor',${row('public.roadmap_tasks',`r.id=${anchor} and ${taskWhere}`)},
 'roots',${rows('public.roadmap_tasks',`${taskWhere} and r.kind='group' and r.parent_id is null`)},
 'ancestors','[]'::jsonb,
 'retained_rows',${rows('public.akatsuki_state',`r.user_id=${owner} and r.doc='task_tags' and r.path='rm' and r.item_key=${sourceKey}`,'r.doc,r.path,r.item_key')},
 'link',${row('public.akatsuki_links',`r.id=${link} and r.user_id=${owner}`)},
 'source_event',${row('public.akatsuki_requests',`r.seq=${seq} and r.user_id=${owner}`)},
 'hold',${row('ga_private.rm_recovery_hold_decisions',`r.task_id=${candidate} and r.owner_id=${owner} and r.release_id is null`)},
 'projection',public.ga_roadmap_recovery_hold_projection(),
 'inventory',jsonb_build_object('task_count',(select count(*) from public.roadmap_tasks r where ${taskWhere}),
  'task_set_digest',${hash(`(select coalesce(jsonb_agg(to_jsonb(r) order by r.id),'[]') from public.roadmap_tasks r where ${taskWhere})`)},
  'authoritative_link_count',(select count(*) from public.akatsuki_links where user_id=${owner} and a_app='wf' and b_app='rm' and kind='task.upsert' and orphaned_at is null),
  'unlinked_candidate_count',(select count(*) from public.roadmap_tasks r where ${unlinked}),
  'root_ids',(select jsonb_agg(r.id order by r.id) from public.roadmap_tasks r where ${taskWhere} and r.kind='group' and r.parent_id is null),
  'other_candidate_ids',(select jsonb_agg(r.id order by r.id) from public.roadmap_tasks r where ${unlinked} and r.id<>${candidate})),
 'coverage',jsonb_build_object('owner_verified',exists(select from auth.users where id=${owner} and email_confirmed_at is not null and is_anonymous is false),
  'catalog_qualified',not ga_private.rm_hold_c2_unknown_fk() and ${pilotCatalogDigestExpression}=${lit(catalogDigest)},'dependency_scope_complete',true,
  'candidate_references',case when ga_private.rm_hold_direct_evidence_clear(${candidate}) then '[]'::jsonb else '["server-dependency-check"]'::jsonb end,
  'foreign_references','[]'::jsonb,'unknown_dependencies','[]'::jsonb,
  'source_conflicts',case when not(${source.exact}) then '["exact-source-changed"]'::jsonb when ${source.ambiguous} then '["source-ambiguous"]'::jsonb else '[]'::jsonb end))`;
 // The opaque witness also binds every original private decision, without
 // exporting other owners' ledger rows into the planning evidence document.
 return `(select value||jsonb_build_object('witness_digest',${hash("jsonb_build_object('evidence',value-'captured_at','ledger',"+pilotLedgerExpression+")")}) from (select ${core} value) captured)`;
}

export function pilotLockSql({scope,tables}){
 return `set local timezone='UTC';set local search_path='';set local lock_timeout='5s';set local statement_timeout='45s';
 do $d2e_identity$ begin
  if current_user<>'postgres' or current_setting('transaction_isolation')<>'read committed' then raise exception 'D2E_DISPOSABLE_OPERATOR_REQUIRED' using errcode='42501';end if;
  perform from auth.users where id=${lit(scope.owner_id)} and email_confirmed_at is not null and is_anonymous is false for share;
  if not found then raise exception 'D2E_CURRENT_IDENTITY_REQUIRED' using errcode='42501';end if;
  perform from ga_private.roadmap_control where id for share;
  if not found then raise exception 'D2E_CONTROL_REQUIRED' using errcode='40001';end if;
  perform ga_private.rm_hold_lock(${lit(scope.owner_id)});
 end $d2e_identity$;
 lock table ${tables.map(relName).join(',')} in share row exclusive mode;
 set local request.jwt.claim.sub=${lit(scope.owner_id)};
 set local request.jwt.claims=${lit(JSON.stringify({sub:scope.owner_id,role:'authenticated',is_anonymous:false}))};`;
}

export async function readPilotEvidence(sql,context,{prefix=''}={}){
 const output=await sql('begin;'+pilotLockSql(context)+prefix+"select 'D2E_EVIDENCE:'||"+pilotEvidenceExpression(context)+'::text;rollback;');
 const lines=output.split('\n').filter(line=>line.startsWith('D2E_EVIDENCE:'));
 assert.equal(lines.length,1,'Exactly one complete transaction-bound witness is required');
 return JSON.parse(lines[0].slice('D2E_EVIDENCE:'.length));
}

export function pilotActionSql(context,{manifest,expectedEvidence,kind,afterValidation='',afterHold=''}){
 const owner=lit(context.scope.owner_id),candidate=lit(context.scope.candidate_id),anchor=lit(context.scope.anchor_id);
 const source=sourcePredicates(context.scope);
 const operation=manifest.decision;
 assert.ok(['preserve-only','release-only'].includes(kind));
 const actualCall=kind==='preserve-only'?
  `perform ga_private.rm_hold_preserve(${owner},${candidate},${lit(operation.decision_id)},${lit(expectedEvidence.candidate.row_digest)},${lit(operation.review_ref)});`:
  `perform ga_private.rm_hold_release(${owner},${candidate},${lit(operation.hold_decision_id)},${lit(operation.decision_id)},${lit(expectedEvidence.candidate.row_digest)},${lit(operation.review_ref)});`;
 const requiredDecisionKeys=['kind','decision_id','hold_decision_id','review_ref','reviewed_at','review_state'].sort();
 const uuidPattern='^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
 const expectedLedger=kind==='preserve-only'?
  `before_ledger||jsonb_build_array(jsonb_build_object('decision_id',${lit(operation.decision_id)}::uuid,'owner_id',${owner}::uuid,'task_id',${candidate}::uuid,
   'row_digest',${lit(expectedEvidence.candidate.row_digest)},'before_image',${lit(expectedEvidence.candidate.before_image)}::jsonb,'review_ref',${lit(operation.review_ref)},
   'held_at',transaction_timestamp(),'release_id',null,'release_ref',null,'released_at',null))`:
  `(select jsonb_agg(case when value->>'decision_id'=${lit(operation.hold_decision_id)} then value||jsonb_build_object(
   'release_id',${lit(operation.decision_id)}::uuid,'release_ref',${lit(operation.review_ref)},'released_at',transaction_timestamp()) else value end) from jsonb_array_elements(before_ledger))`;
 return `do $d2e_action$ declare reviewed jsonb:=${json(manifest)}; current_evidence jsonb; before_rows text; before_catalog text; after_rows text; captured_at timestamptz; reviewed_at timestamptz; before_ledger jsonb; expected_ledger jsonb; begin
  if jsonb_typeof(reviewed->'decision') is distinct from 'object'
   or (select coalesce(array_agg(key order by key collate "C"),'{}'::text[]) from jsonb_object_keys(case when jsonb_typeof(reviewed->'decision')='object' then reviewed->'decision' else '{}'::jsonb end) entries(key))
    is distinct from array[${requiredDecisionKeys.map(lit).join(',')}]
   or jsonb_typeof(reviewed->'decision'->'decision_id') is distinct from 'string'
   or not coalesce(reviewed->'decision'->>'decision_id' ~ ${lit(uuidPattern)},false)
   or jsonb_typeof(reviewed->'decision'->'review_ref') is distinct from 'string'
   or length(coalesce(reviewed->'decision'->>'review_ref','')) not between 1 and 512
   or btrim(reviewed->'decision'->>'review_ref') is distinct from reviewed->'decision'->>'review_ref'
   or not coalesce(reviewed->'decision'->>'review_ref' ~ '[^[:space:]]',false)
   or reviewed->'decision'->>'review_ref' ~ '^[[:space:]]|[[:space:]]$'
   or (${lit(kind)}='preserve-only' and reviewed->'decision'->'hold_decision_id' is distinct from 'null'::jsonb)
   or (${lit(kind)}='release-only' and (jsonb_typeof(reviewed->'decision'->'hold_decision_id') is distinct from 'string'
    or not coalesce(reviewed->'decision'->>'hold_decision_id' ~ ${lit(uuidPattern)},false)
    or reviewed->'decision'->>'hold_decision_id' is not distinct from reviewed->'decision'->>'decision_id'))
  then raise exception 'D2E_EXACT_REVIEW_REQUIRED' using errcode='42501';end if;
  if reviewed->>'environment' is distinct from 'synthetic-disposable' or reviewed->>'protocol' is distinct from 'rm-a4d2e-pilot-plan-v1'
   or reviewed->'decision'->>'kind' is distinct from ${lit(kind)} or reviewed->'scope' is distinct from ${json(expectedEvidence.scope)}
   or reviewed->'pins' is distinct from ${json(expectedEvidence.pins)}
   or reviewed->'origin' is distinct from '{"status":"unresolved","independent_creation_receipt":null}'::jsonb
   or reviewed->'decision'->>'review_state' is distinct from 'reviewed-for-planning'
  then raise exception 'D2E_EXACT_REVIEW_REQUIRED' using errcode='42501';end if;
  if jsonb_typeof(reviewed->'reviewed_evidence'->'captured_at') is distinct from 'string'
   or jsonb_typeof(reviewed->'decision'->'reviewed_at') is distinct from 'string'
   or not coalesce(reviewed->'reviewed_evidence'->>'captured_at' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}',false)
   or not coalesce(reviewed->'decision'->>'reviewed_at' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}',false)
  then raise exception 'D2E_REVIEW_TIMESTAMP_INVALID' using errcode='42501';end if;
  begin captured_at:=(reviewed->'reviewed_evidence'->>'captured_at')::timestamptz;reviewed_at:=(reviewed->'decision'->>'reviewed_at')::timestamptz;
  exception when invalid_datetime_format or datetime_field_overflow then raise exception 'D2E_REVIEW_TIMESTAMP_INVALID' using errcode='42501';end;
  if captured_at<clock_timestamp()-interval '5 minutes' or captured_at>clock_timestamp()+interval '1 second'
  then raise exception 'D2E_REVIEW_EXPIRED' using errcode='40001';end if;
  if reviewed_at<captured_at or reviewed_at>clock_timestamp()+interval '1 second' then raise exception 'D2E_REVIEW_TIMESTAMP_INVALID' using errcode='42501';end if;
  before_catalog:=${pilotCatalogDigestExpression};
  if before_catalog is distinct from ${lit(expectedEvidence.pins.catalog_digest)} then raise exception 'D2E_CATALOG_DRIFT' using errcode='40001';end if;
  if not ga_private.rm_hold_direct_evidence_clear(${candidate}) then raise exception 'D2E_DEPENDENCY_BLOCKED' using errcode='40001';end if;
  if exists(select from ga_private.roadmap_mirror_access where auth_user_id=${owner} and enabled)
   or exists(select from ga_private.roadmap_completion_access where auth_user_id=${owner} and enabled)
   or exists(select from ga_private.roadmap_mirror_pairs where task_id in (${candidate},${anchor}))
  then raise exception 'D2E_ADMISSION_MUST_REMAIN_CLOSED' using errcode='42501';end if;
  if not(${source.exact})
  then raise exception 'D2E_EXACT_SOURCE_CHANGED' using errcode='40001';end if;
  if ${source.ambiguous}
  then raise exception 'D2E_SOURCE_AMBIGUOUS' using errcode='40001';end if;
  current_evidence:=${pilotEvidenceExpression(context)};
  if current_evidence->>'witness_digest' is distinct from ${lit(expectedEvidence.witness_digest)}
   or current_evidence->'pins' is distinct from ${json(expectedEvidence.pins)}
   or current_evidence-'captured_at' is distinct from ${json(expectedEvidence)}-'captured_at'
   or reviewed->>'reviewed_witness_digest' is distinct from ${lit(expectedEvidence.witness_digest)}
   or reviewed->>'reviewed_revision' is distinct from ${lit(expectedEvidence.projection.revision)}
   or reviewed->'reviewed_evidence' is distinct from ${json(expectedEvidence)}
  then raise exception 'D2E_WITNESS_STALE' using errcode='40001';end if;
  before_rows:=${pilotDependencyDigestExpression(context.tables)};
  before_ledger:=${pilotLedgerExpression};
  ${afterValidation}
  ${actualCall}
  ${afterHold}
  after_rows:=${pilotDependencyDigestExpression(context.tables)};
  if after_rows is distinct from before_rows then raise exception 'D2E_UNEXPECTED_DATA_CHANGE' using errcode='40001';end if;
  expected_ledger:=${expectedLedger};
  select jsonb_agg(value order by value->>'decision_id') into expected_ledger from jsonb_array_elements(expected_ledger);
  if ${pilotLedgerExpression} is distinct from expected_ledger then raise exception 'D2E_UNEXPECTED_LEDGER_CHANGE' using errcode='40001';end if;
  if ${pilotCatalogDigestExpression} is distinct from before_catalog then raise exception 'D2E_CATALOG_DRIFT' using errcode='40001';end if;
 end $d2e_action$;`;
}

export function pilotTransactionSql(context,action,{prefix='',commit=true}={}){
 return 'begin;'+pilotLockSql(context)+prefix+action+(commit?'commit;':'rollback;');
}

export async function expectPilotRefusal(sql,context,action,{prefix='',code='40001',message}){
 assert.match(code,/^[0-9A-Z]{5}$/);assert.ok(message);
 // Catch only the precise expected denial. The inner block rolls any attempted
 // helper writes back; the outer rollback also restores the injected drift.
 const probe=`do $d2e_negative$ declare denied boolean:=false;begin
  begin execute ${lit(action)};
  exception when others then
   if sqlstate is distinct from ${lit(code)} or sqlerrm is distinct from ${lit(message)} then
    raise exception 'D2E wrong refusal: % %',sqlstate,sqlerrm;end if;denied:=true;
  end;
  if not denied then raise exception 'D2E negative unexpectedly accepted';end if;
 end $d2e_negative$;`;
 await sql(pilotTransactionSql(context,probe,{prefix,commit:false}));
}
