import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {descriptors} from '../minimum-privilege-scope/acceptance.mjs';
import {assertCaptureManifest,parseSimpleAcl,prepareAcl,browserRoots,bindPrivateEvidence,collectExactEvidence,registryWitness,registryRoutes} from './prepare.mjs';
const sha=s=>createHash('sha256').update(s).digest('hex');
const codes={TRUNCATE:'D',TRIGGER:'t',MAINTAIN:'m',REFERENCES:'x',UPDATE:'w'};
function fixture(){
 const roles=['postgres','anon','authenticated','service_role'].map(name=>({name}));
 const relations=[...new Set(descriptors.map(d=>d.relation))].map(name=>{
  const ds=descriptors.filter(d=>d.relation===name),seq=ds[0].kind==='SEQUENCE';
  const items=['postgres='+(seq?'rwU':'arwdDxtm')+'/postgres','service_role='+(seq?'rwU':'arwdDxtm')+'/postgres'];
  for(const role of ['anon','authenticated']){
   const grants=ds.filter(x=>x.role===role);
   if(grants.length)items.push(role+'='+(seq?'rU':'arwd')+grants.map(d=>codes[d.privilege]).join('')+'/postgres');
  }
  return {schema_name:'public',relation_name:name,owner:'postgres',kind:seq?'S':'r',is_partition:false,acl:'{'+items.join(',')+'}'};
 });
 const cells=relations.flatMap(r=>roles.map(({name})=>{
  const row={role:name,schema_name:r.schema_name,relation_name:r.relation_name,grant_option:false,
   can_set_owner:name==='postgres',inherits_owner:name==='postgres',column_grant_option:false};
  for(const p of Object.keys(codes))row[p.toLowerCase()+'_allowed']=name==='postgres'||name==='service_role'||
    descriptors.some(d=>d.role===name&&d.relation===r.relation_name&&d.privilege===p);
  return row;
 }));
 const byName=new Map(relations.map(r=>[r.relation_name,r]));
 const broad={relations:relations.filter(r=>r.relation_name!=='weekly_focus_entries').map(r=>({
  schema:r.schema_name,name:r.relation_name,owner:r.owner,kind:r.kind,acl:r.acl
 }))};
 return {broad:{complete:true,catalogText:JSON.stringify(broad)},supplement:{complete:true},
  data:{relations,roles,table_roles:cells.filter(x=>byName.get(x.relation_name).kind==='r'),
   sequence_roles:cells.filter(x=>byName.get(x.relation_name).kind==='S')}};
}
test('direct ACL reduction and exact inverse preserve unrelated direct grants',()=>{
 const f=fixture(),before=JSON.stringify(f);
 const plan=prepareAcl(f);
 assert.equal(JSON.stringify(f),before);
 assert.equal(plan.forward.length,30);assert.equal(plan.inverse.length,30);
 assert.equal(plan.relations.length,7);
 assert.equal(plan.directInverseReconstructed,true);
 assert.equal(plan.effectiveDeltaVerified,false);assert.equal(plan.sqlEmitted,false);
 for(const r of plan.relations){
  assert.deepEqual(r.expectedDirectAfter.filter(x=>x.role==='service_role'),r.before.filter(x=>x.role==='service_role'));
  assert.deepEqual(r.expectedDirectAfter.filter(x=>x.role==='postgres'),r.before.filter(x=>x.role==='postgres'));
 }
 const seq=plan.relations.find(r=>r.relation==='public.akatsuki_seq');
 for(const role of ['anon','authenticated']){
  assert.deepEqual(seq.expectedDirectAfter.filter(x=>x.role===role).map(x=>x.code).sort(),['U','r']);
 }
});
test('fail closed on unknown, ambiguous, changed, inherited-owner, grant-option or incomplete evidence',()=>{
 for(const change of [
  f=>{f.data.relations[0].acl='{postgres=arwdDxtm/postgres,anon=arwdDxtm/other}';},
  f=>{f.data.relations[0].acl='{postgres=arwdDxtm/postgres,anon=arwdDxtm*/postgres}';},
  f=>{f.data.relations[0].acl=null;},
  f=>{f.data.relations[0].owner='other';},
  f=>{f.data.table_roles.find(x=>x.role==='anon'&&x.relation_name==='roadmap_tasks').can_set_owner=true;},
  f=>{f.data.table_roles.find(x=>x.role==='anon'&&x.relation_name==='roadmap_tasks').grant_option=true;},
  f=>{f.data.table_roles.find(x=>x.role==='anon'&&x.relation_name==='roadmap_tasks').truncate_allowed=false;},
  f=>{f.data.table_roles.pop();},
  f=>{f.data.relations.pop();},
  f=>{f.supplement.complete=false;}
 ]){
  const f=fixture();change(f);assert.throws(()=>prepareAcl(f));
 }
 // Explicit PUBLIC grant is not masked by a direct revoke. Modify both
 // projections so the test exercises the alternate-path check itself.
 const f=fixture(),r=f.data.relations.find(x=>x.relation_name==='roadmap_tasks');
 r.acl=r.acl.slice(0,-1)+',=D/postgres}';
 const b=JSON.parse(f.broad.catalogText);b.relations.find(x=>x.name==='roadmap_tasks').acl=r.acl;
 f.broad.catalogText=JSON.stringify(b);assert.throws(()=>prepareAcl(f));
 for(const acl of ['{}','{anon=DD/postgres}','{anon=D/postgres,anon=D/postgres}',
  '{"a,b"=D/postgres}','{anon=*D/postgres}','{anon=Z/postgres}'])assert.throws(()=>parseSimpleAcl(acl));
});
test('source body evidence and exact full definition are independent, never a closure decision',()=>{
 const body='\nBEGIN RETURN 1; END;\n',definition='CREATE FUNCTION synthetic exact definition\n';
 const a={identity:['public','one','integer'],bodySha256:sha(body),definitionSha256:sha(definition)};
 const b={identity:['public','two','text'],bodySha256:sha(body),definitionSha256:sha('different')};
 const c={identity:['public','three',''],bodySha256:sha('absent'),definitionSha256:sha('absent definition')};
 const roots=[a,b,c];
 const recovered=collectExactEvidence(roots,[JSON.stringify({recovered:[{source:body.replaceAll('\n','\r\n')},{definition}]}),
   'create function something() as $body$'+body+'$body$;']);
 const results=bindPrivateEvidence(roots,recovered);
 assert.equal(recovered.length,2);
 assert.deepEqual(results.map(r=>[r.bodyMatched,r.definitionMatched,r.disposition,r.indirectClosureVerified]),[
  [true,true,'REVIEW_REQUIRED',false],[true,false,'REVIEW_REQUIRED',false],[false,false,'REVIEW_REQUIRED',false]
 ]);
 assert.equal(JSON.stringify(results).includes(body),false);
 assert.equal(JSON.stringify(results).includes(definition),false);
 assert.throws(()=>bindPrivateEvidence(roots,[{identity:a.identity,body:'wrong'}]));
 assert.throws(()=>bindPrivateEvidence(roots,[{identity:a.identity,body,definition:'wrong'}]));
 assert.throws(()=>bindPrivateEvidence(roots,[recovered[0],recovered[0]]));
 assert.throws(()=>bindPrivateEvidence(roots,[{identity:['public','unknown',''],body}]));
});
test('browser roots are selected by exact identity, effective EXECUTE and definer, not by name',()=>{
 const make=(oid,name,types,security_definer,schema='public')=>({oid,name,types,security_definer,schema,
  body_sha256:sha(name),definition_sha256:sha(name+types)});
 const routines=[make(1,'arbitrary','text',true),make(2,'arbitrary','integer',true),make(3,'roadmap_other','',false),
  make(4,'private','',true,'ga_private'),make(5,'admin_only','',true)];
 const routine_privileges=routines.flatMap(r=>['anon','authenticated','service_role'].map(role=>({
  schema:r.schema,name:r.name,types:r.types,role,execute_allowed:role==='service_role'||(r.oid!==5&&r.oid!==2&&role==='authenticated')
 })));
 const dependencies=[{class:'pg_catalog.pg_proc',object_oid:1,referenced_class:'pg_catalog.pg_class',referenced_oid:9}];
 const triggers=[{function_schema:'public',function_name:'arbitrary',function_types:'text',schema:'public',relation:'other',
  definition_sha256:sha('trigger'),function_body_sha256:sha('arbitrary')}];
 const roots=browserRoots({broad:{catalogText:JSON.stringify({routines,routine_privileges,dependencies,triggers})}});
 assert.equal(roots.length,1);assert.deepEqual(roots[0].identity,['public','arbitrary','text']);
 assert.deepEqual(roots[0].browserExecuteRoles,['authenticated']);
 assert.equal(roots[0].catalogDependencies.length,1);assert.equal(roots[0].triggerAssociations.length,1);
});
test('pinned Akatsuki source: five roots, lifecycle callee and immutable trigger',async()=>{
 const root=process.env.RM_A5C_AKATSUKI_REGISTRY_EVIDENCE_ROOT;
 assert.ok(root,'CI must supply the separately pinned registry source');
 const registration=await readFile(join(root,'sql/akatsuki_contract_registry_sec2_f1.sql'));
 const release=await readFile(join(root,'sql/release/akatsuki-contract-registry-b6a.sql'));
 // Independently extract function bodies from the pinned files as a synthetic
 // catalog witness. This does NOT pretend to be an installed catalog.
 const bodies=new Map();
 for(const sql of [release,registration]){
  let name=null,inside=false,lines=[];
  for(const line of sql.toString('utf8').replaceAll('\r','').split('\n')){
   const m=/^create(?: or replace)? function public\.(\w+)\(/i.exec(line);
   if(m&&!inside)name=m[1];
   if(name&&!inside&&/\bas \$\$$/i.test(line)){inside=true;lines=[];continue;}
   if(inside&&line==='$$;'){bodies.set(name,'\n'+lines.join('\n')+'\n');inside=false;name=null;continue;}
   if(inside)lines.push(line);
  }
 }
 const routines=registryRoutes.map(r=>({schema:'public',name:r.name,types:r.types,language:'plpgsql',
  security_definer:!r.name.endsWith('_immutable'),body_sha256:sha(bodies.get(r.name))}));
 const relations=[...new Set(registryRoutes.flatMap(r=>r.writes))].map(name=>({schema:'public',name}));
 const triggers=[{schema:'public',relation:'akatsuki_contract_versions',name:'immutable',
  definition_sha256:sha('trigger'),function_body_sha256:sha(bodies.get('akatsuki_contract_version_immutable'))}];
 const constraints=[{type:'f',schema:'public',relation:'akatsuki_contract_version_events',name:'fk',target_schema:'public',
  target_relation:'akatsuki_contract_versions',delete_action:'r',update_action:'r',definition_sha256:sha('fk')}];
 const broad={catalogText:JSON.stringify({routines,relations,triggers,constraints})};
 const reviewed=registryWitness(broad,registration,release);
 assert.equal(reviewed.length,7);assert.equal(reviewed.filter(r=>r.root).length,5);
 assert.deepEqual(reviewed.find(r=>r.name.endsWith('_change_text')).calls,['akatsuki_contract_version_change']);
 const writer=reviewed.find(r=>r.name==='akatsuki_contract_version_change');
 assert.deepEqual(writer.writes,['akatsuki_contract_versions','akatsuki_contract_version_events']);
 assert.equal(writer.triggerFingerprints.length,1);assert.equal(writer.foreignKeyFingerprints.length,1);
 assert.ok(reviewed.every(r=>r.bodyMatched&&!r.installedClosureVerified&&r.missingRelations.length===0));
 assert.throws(()=>registryWitness(broad,Buffer.concat([registration,Buffer.from('\n')]),release));
 const altered=JSON.parse(broad.catalogText);altered.routines[0].body_sha256=sha('changed');
 assert.throws(()=>registryWitness({catalogText:JSON.stringify(altered)},registration,release));
});

test('retained broad capture pin agrees with independent reviewed source manifest',async()=>{
 const manifest=JSON.parse(await readFile(new URL('../minimum-install-review/source-manifest.json',import.meta.url),'utf8'));
 assert.doesNotThrow(()=>assertCaptureManifest(manifest));
 const changed=structuredClone(manifest);
 changed.priorObservation.catalogDigest='493'+manifest.priorObservation.catalogDigest.slice(3);
 assert.throws(()=>assertCaptureManifest(changed),/Broad capture pin differs/);
});
