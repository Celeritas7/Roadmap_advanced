// Rehearse the 30 direct privilege cells reported by the offline review.
// Only disposable SQL; this is not a production ACL or installer.
import assert from 'node:assert/strict';
const pairs=[
 ['anon','roadmap_tasks'],
 ['authenticated','akatsuki_cursors'],
 ['authenticated','akatsuki_links'],
 ['authenticated','akatsuki_requests'],
 ['authenticated','roadmap_study_sessions'],
 ['authenticated','roadmap_tasks'],
 ['authenticated','weekly_focus_entries'],
];
const removeTable=['TRUNCATE','TRIGGER','MAINTAIN','REFERENCES'];
const seqRoles=['anon','authenticated'];
const tablePrivileges=['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','TRIGGER','MAINTAIN','REFERENCES'];
const seqPrivileges=['USAGE','SELECT','UPDATE'];
const lit=x=>"'"+String(x).replaceAll("'","''")+"'";
const ident=x=>'"'+String(x).replaceAll('"','""')+'"';
const tables=[...new Set(pairs.map(([,t])=>t))].sort();
export const descriptors=Object.freeze([
 ...pairs.flatMap(([role,relation])=>removeTable.map(privilege=>Object.freeze({role,schema:'public',relation,kind:'TABLE',privilege}))),
 ...seqRoles.map(role=>Object.freeze({role,schema:'public',relation:'akatsuki_seq',kind:'SEQUENCE',privilege:'UPDATE'})),
]);
const key=d=>JSON.stringify([d.role,d.schema,d.relation,d.privilege]);
const delta=new Set(descriptors.map(key));
assert.equal(delta.size,30);
function ddl(d,action){
 const name=ident(d.schema)+'.'+ident(d.relation),role=ident(d.role);
 return action==='grant'?'grant '+d.privilege+' on '+d.kind+' '+name+' to '+role+';':
  'revoke '+d.privilege+' on '+d.kind+' '+name+' from '+role+' restrict;';
}
const grant=descriptors.map(d=>ddl(d,'grant')).join('\n');
const revoke=descriptors.map(d=>ddl(d,'revoke')).join('\n');
const guard="do $fixture$ begin"+
 " if current_database()<>'rm_min_fixture' or current_user<>'postgres' or session_user<>'postgres'"+
 " or current_setting('server_version_num')::int<>170006"+
 " or current_setting('rm_acl.fixture',true) is distinct from 'synthetic-only'"+
 " or to_regprocedure('ga_private.rm_min_fence()') is null"+
 " or to_regprocedure('public.ga_roadmap_receive_task_event(bigint)') is null"+
 " then raise exception 'RM_ACL_DISPOSABLE_ONLY';end if;end $fixture$;";
const transaction=body=>"begin;set local lock_timeout='3s';set local statement_timeout='15s';set local rm_acl.fixture='synthetic-only';"+guard+'\n'+body+'\ncommit;';
const scope="n.nspname='public' and c.relname in ("+[...tables,'akatsuki_seq'].map(lit).join(',')+")";
const aclSql="select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text),'[]'::jsonb)::text from ("+
 "select n.nspname schema,c.relname relation,case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end role,"+
 "pg_get_userbyid(a.grantor) grantor,a.privilege_type privilege,a.is_grantable grant_option"+
 " from pg_class c join pg_namespace n on n.oid=c.relnamespace cross join lateral aclexplode(c.relacl) a"+
 " where n.nspname in ('auth','public','ga_private') and c.relkind in ('r','p','S','v','m','f')) x;";
const vals=names=>names.map(x=>'('+lit(x)+')').join(',');
const effectiveSql="select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text),'[]'::jsonb)::text from ("+
 "select r.rolname role,n.nspname schema,c.relname relation,p.privilege,has_table_privilege(r.oid,c.oid,p.privilege) allowed"+
 " from pg_roles r cross join pg_class c join pg_namespace n on n.oid=c.relnamespace cross join (values "+vals(tablePrivileges)+") p(privilege)"+
 " where "+scope+" and c.relkind='r' union all "+
 "select r.rolname,n.nspname,c.relname,p.privilege,has_sequence_privilege(r.oid,c.oid,p.privilege)"+
 " from pg_roles r cross join pg_class c join pg_namespace n on n.oid=c.relnamespace cross join (values "+vals(seqPrivileges)+") p(privilege)"+
 " where "+scope+" and c.relkind='S') x;";
const unchangedSql="select jsonb_build_object("+
 "'roles',(select jsonb_agg(to_jsonb(r)-array['oid','rolpassword'] order by r.rolname) from pg_roles r),"+
 "'memberships',(select jsonb_agg(to_jsonb(m) order by to_jsonb(m)::text) from pg_auth_members m),"+
 "'defaults',(select jsonb_agg(to_jsonb(a) order by to_jsonb(a)::text) from pg_default_acl a),"+
 "'columns',(select jsonb_agg(jsonb_build_array(n.nspname,c.relname,a.attname,a.attacl::text) order by n.nspname,c.relname,a.attnum)"+
 " from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('auth','public','ga_private') and a.attnum>0 and not a.attisdropped),"+
 "'schemas',(select jsonb_agg(jsonb_build_array(n.nspname,n.nspacl::text) order by n.nspname) from pg_namespace n where n.nspname in ('auth','public','ga_private')),"+
 "'routines',(select jsonb_agg(jsonb_build_array(p.oid,p.proowner,p.proacl::text) order by p.oid) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('auth','public','ga_private'))"+
 ")::text;";
const sort=rows=>[...rows].sort((a,b)=>key(a).localeCompare(key(b)));
export function rehearseScopedPrivileges(context,preparePlan){
 const {sql,t,publicState,protectedState}=context;
 assert.match(context.names,/^rm-min-[0-9a-f]{12}$/);
 assert.equal(context.db,context.names+'-db');assert.match(context.origin,/^http:\/\/127\.0\.0\.1:\d+$/);
 assert.equal(sql("select current_database()='rm_min_fixture' and current_user='postgres' and session_user='postgres' and current_setting('server_version_num')::int=170006;"),'t');
 const data=publicState(),protectedRows=protectedState();
 const owners=JSON.parse(sql("select jsonb_agg(jsonb_build_array(c.relname,pg_get_userbyid(c.relowner),c.relkind::text) order by c.relname)::text from pg_class c join pg_namespace n on n.oid=c.relnamespace where "+scope+";"));
 assert.equal(owners.length,7);assert.ok(owners.every(([name,role,kind])=>role==='postgres'&&kind===(name==='akatsuki_seq'?'S':'r')));
 // The observed grants are direct, but the actual grantor identity was not
 // shared. Reproduce only these cells under the verified fixture owner.
 sql(transaction(grant));
 const direct=()=>JSON.parse(sql(aclSql)),effective=()=>JSON.parse(sql(effectiveSql)),unchanged=()=>sql(unchangedSql);
 const before={direct:direct(),effective:effective(),other:unchanged()};
 const prepared=preparePlan?.();
 const byCode={a:'INSERT',r:'SELECT',w:'UPDATE',d:'DELETE',D:'TRUNCATE',t:'TRIGGER',m:'MAINTAIN',x:'REFERENCES',U:'USAGE'};
 const normalize=rows=>rows.map(r=>JSON.stringify([r.schema,r.relation,r.role,r.grantor,r.privilege,r.grant_option])).sort();
 const checkPrepared=(phase,actual)=>{
  if(!prepared)return;
  const proposed=prepared.relations.flatMap(r=>{
   const [schema,relation]=r.relation.split('.');
   return r[phase].map(c=>({schema,relation,role:c.role,grantor:c.grantor,
    privilege:byCode[c.code],grant_option:c.grantOption}));
  });
  assert.deepEqual(normalize(proposed),normalize(actual.filter(r=>prepared.relations.some(x=>x.relation===r.schema+'.'+r.relation))));
 };
 if(prepared){
  assert.equal(prepared.forward.length,30);assert.equal(prepared.inverse.length,30);
  assert.equal(prepared.directInverseReconstructed,true);assert.equal(prepared.effectiveDeltaVerified,false);
  checkPrepared('before',before.direct);
 }
 for(const d of descriptors){
  const k=key(d);
  const entries=before.direct.filter(x=>key(x)===k);
  assert.equal(entries.length,1,k);assert.equal(entries[0].grantor,'postgres');assert.equal(entries[0].grant_option,false);
  const cells=before.effective.filter(x=>key(x)===k);
  assert.equal(cells.length,1,k);assert.equal(cells[0].allowed,true);
 }
 const expected={direct:before.direct.filter(x=>!delta.has(key(x))),
  effective:before.effective.map(x=>delta.has(key(x))?{...x,allowed:false}:x),other:before.other};
 const verify=(expected,label)=>{
  assert.deepEqual(direct(),expected.direct,label+' direct ACL');
  assert.deepEqual(sort(effective()),sort(expected.effective),label+' all-role effective privileges');
  assert.equal(unchanged(),expected.other,label+' unrelated ACL/role/defaults changed');
  assert.equal(publicState(),data,label+' application rows changed');
  assert.equal(protectedState(),protectedRows,label+' protected records changed');
 };
 // Revoke transaction failure, exact inverse, then reapply. No DROP CASCADE
 // and no blanket role changes. Real hosted inverse still needs grantor review.
 assert.throws(()=>sql(transaction(revoke+"\ndo $$begin raise exception 'RM_ACL_SYNTHETIC_ABORT';end$$;")),/RM_ACL_SYNTHETIC_ABORT/);
 verify(before,'failed transaction');
 sql(transaction(revoke));verify(expected,'forward');checkPrepared('expectedDirectAfter',direct());
 sql(transaction(grant));verify(before,'exact inverse');checkPrepared('before',direct());
 sql(transaction(revoke));verify(expected,'reapplied containment');
 const noReset=sql("select last_value::text||':'||is_called::text from public.akatsuki_seq;");
 for(const role of seqRoles){
  assert.throws(()=>sql("begin;set local role "+ident(role)+";select pg_catalog.setval('public.akatsuki_seq',1);rollback;"),/permission denied for sequence/i);
 }
 assert.equal(sql("select last_value::text||':'||is_called::text from public.akatsuki_seq;"),noReset,'Refused sequence reset changed sequence');
 // Preserve existing USAGE and SELECT. USAGE still permits nextval; no
 // assertion that sequence allocations roll back or that all callers are safe.
 const rows=effective();
 assert.equal(rows.filter(r=>delta.has(key(r))&&r.allowed).length,0);
 const seqUsage=rows.filter(r=>r.relation==='akatsuki_seq'&&r.privilege==='USAGE'&&seqRoles.includes(r.role));
 assert.deepEqual(seqUsage,before.effective.filter(r=>r.relation==='akatsuki_seq'&&r.privilege==='USAGE'&&seqRoles.includes(r.role)));
 t.diagnostic(JSON.stringify({scopedPrivilegeRehearsal:{exactFixtureCells:delta.size,tableCells:28,sequenceCells:2,
  allRoleEffectiveCells:rows.length,directAclEntriesPreserved:true,unrelatedPrivilegeCellsPreserved:true,
  inverseExact:true,failedTransactionRestored:true,sequenceSetvalDenied:true,sequenceUsagePreserved:true,
  fixtureGrantorOnly:true,catalogBoundPreparationVerified:!!prepared,productionQualified:false,installedClosureVerified:false}}));
 // Keep the reduction in place for the original full signed integration suite.
 return Object.freeze({verifyScopedAcl(){
  const filter=rows=>rows.filter(x=>tables.includes(x.relation)||x.relation==='akatsuki_seq');
  assert.deepEqual(filter(direct()),filter(expected.direct),'Scoped ACL changed during subsequent callers');
  assert.deepEqual(sort(effective()),sort(expected.effective),'Scoped effective grants changed during subsequent callers');
 }});
}
