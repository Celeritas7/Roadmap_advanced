// Actual before/after catalog observation on the owned signed fixture only.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {verifySourceManifest,parseInstallCatalog,summarizeInstallCatalog,routineReferences,MARKER} from './review.mjs';
const sha=s=>createHash('sha256').update(s).digest('hex');
const signature=r=>r.schema_name+'.'+r.routine_name+'('+r.types.replaceAll(', ', ',')+')';
export async function createInstallReviewWitness(context){
 const {sql,t,owner,other,publicState,protectedState}=context;
 assert.match(context.names,/^rm-min-[0-9a-f]{12}$/);
 assert.equal(context.db,context.names+'-db');
 assert.equal(sql('select current_database();'),'rm_min_fixture');
 const {files,sqlSha256}=await verifySourceManifest();
 const query=await readFile(new URL('./catalog-metadata.sql',import.meta.url),'utf8');
 const refs=await routineReferences(context);
 assert.equal(refs.length,4);
 let first=null,firstSummary=null;
 function capture(){
  const publicBefore=publicState(),protectedBefore=protectedState();
  const raw=sql(query);
  assert.equal(publicState(),publicBefore,'Metadata observation changed public fixture rows');
  assert.equal(protectedState(),protectedBefore);
  for(const sentinel of [owner,other,'Synthetic retained 10','Synthetic confirmed source','Synthetic native owner task'])
   assert.equal(raw.includes(sentinel),false,'Metadata output exposed an application/Auth record');
  const parsed=parseInstallCatalog(raw);
  const summary=summarizeInstallCatalog(parsed,refs);
  assert.equal(summary.metadataComplete,true,'Metadata report incomplete');
  assert.equal(summary.status,'HOLD');assert.equal(summary.installationAuthorized,false);
  assert.equal(parsed.supplement.database,'rm_min_fixture');
  assert.deepEqual(summary.missingRelations,[]);
  assert.ok(parsed.data.columns.some(r=>r.schema_name==='auth'&&r.relation_name==='users'&&r.name==='email_confirmed_at'));
  assert.ok(parsed.data.columns.some(r=>r.schema_name==='public'&&r.relation_name==='weekly_focus_entries'&&r.name==='payload'));
  assert.ok(summary.allRoleTableCells>0&&summary.allRoleRoutineCells>0);
  return {parsed,summary,raw};
 }
 return Object.freeze({
  before(){
   assert.equal(first,null);const {parsed,summary,raw}=capture();
   first=parsed;firstSummary=summary;
   for(const r of summary.routines){assert.equal(r.state,'legacy-body',r.signature);assert.equal(r.fixtureMetadataMatches,true,r.signature);assert.equal(r.overloads,1)}
   // Even a recomputed digest/count cannot hide an omitted effective role cell.
   const lines=raw.trimEnd().split(/\r?\n/),envelope=JSON.parse(lines[1].slice(MARKER.length));
   const data=JSON.parse(envelope.catalogText);data.table_roles.pop();envelope.counts.table_roles--;
   envelope.catalogText=JSON.stringify(data);envelope.catalogDigest=sha(envelope.catalogText);
   const changed=lines[0]+'\n'+MARKER+JSON.stringify(envelope);
   assert.throws(()=>parseInstallCatalog(changed),{code:'RM_A5C_INSTALL_REVIEW_INPUT_INVALID'});
   assert.throws(()=>parseInstallCatalog(raw+'\n'+lines[1]),{code:'RM_A5C_INSTALL_REVIEW_INPUT_INVALID'});
   assert.throws(()=>parseInstallCatalog(raw.replace(/"installationAuthorized": false/,'"installationAuthorized": true')),{code:'RM_A5C_INSTALL_REVIEW_INPUT_INVALID'});
   t.diagnostic(JSON.stringify({installReviewBefore:{sourceFiles:files.length,metadataSqlSha256:sqlSha256,
    exactLegacyBodies:4,allRoleTableCells:summary.allRoleTableCells,allRoleRoutineCells:summary.allRoleRoutineCells,
    metadataOnly:true,productionQualified:false}}));
  },
  after(){
   assert.ok(first&&firstSummary);
   const {parsed,summary}=capture();
   for(const r of summary.routines){assert.equal(r.state,'candidate-body',r.signature);assert.equal(r.fixtureMetadataMatches,true,r.signature);assert.equal(r.overloads,1)}
   for(const ref of refs){
    const a=first.data.routines.find(r=>signature(r)===ref.signature);
    const b=parsed.data.routines.find(r=>signature(r)===ref.signature);
    assert.ok(a&&b);
    const meta=({body_sha256,definition_sha256,...r})=>r;
    assert.deepEqual(meta(b),meta(a),'Routine metadata/ACL changed: '+ref.signature);
    const grants=d=>d.routine_roles.filter(r=>signature(r)===ref.signature);
    assert.deepEqual(grants(parsed.data),grants(first.data),'Routine effective grants changed: '+ref.signature);
   }
   // Only evidence. No inferred GO, no execution of a reviewed routine,
   // no change to the predecessor's tested installation/recovery path.
   t.diagnostic(JSON.stringify({installReviewAfter:{exactSuccessorBodies:4,routineMetadataPreserved:true,
    allRoleRoutineGrantsPreserved:true,metadataOnly:true,metadataSqlSha256:sqlSha256,
    catalogSummary:summary.status,productionQualified:false}}));
  },
 });
}
