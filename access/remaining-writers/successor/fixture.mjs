// Qualify the complete synthetic recovery unit on the original managed fixture.
import assert from 'node:assert/strict';
import {composeFixturePackage} from './compose.mjs';
import {fixtureExecutable} from '../../minimum-closure/final-qualification.mjs';
import {qualifyPackage} from '../../private-package-successor/fixture.mjs';
import {fullCatalogSql,rowsSql,privateTables} from './witness.mjs';
const exact=(s,a,b)=>{assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b)};
export async function qualifyContainmentPackage(ctx){
 const {draft,op,denied,marker,catalog,data,expectedCatalog,expectedData}=ctx;
 // Preserve the complete preceding package qualification unchanged.
 await qualifyPackage(ctx);
 const baseline=op(fullCatalogSql),rows=op(rowsSql);
 const unchanged=()=>{
  assert.equal(catalog(),expectedCatalog);assert.equal(data(),expectedData);
  assert.equal(op(fullCatalogSql),baseline,'Complete catalog not restored');
  assert.equal(op(rowsSql),rows,'Historical rows or sequence changed');
 };
 const composed=await composeFixturePackage(draft),executable=fixtureExecutable(composed);
 assert.equal(composed.manifest.singleTransaction,true);
 assert.equal(composed.manifest.hostedProfileAvailable,false);
 denied('containment review entry refuses forward','postgres',marker+composed.f,/RM_A5C_REVIEW_ONLY_NOT_APPROVED/);unchanged();
 op(marker+exact(executable.f,'\ncommit;\n','\nrollback;\n'));unchanged();
 const late=exact(executable.f,'-- Containment stage: suggestion-fences\n','select 1/0;\n-- Containment stage: suggestion-fences\n');
 denied('complete package failure after journal leaves no partial installation','postgres',marker+late,/division by zero/);unchanged();
 const extraAcl=exact(executable.f,'do $rm_containment_after$ declare actual jsonb;',
  'grant truncate on public.roadmap_study_sessions to cp_excel_owner;\ndo $rm_containment_after$ declare actual jsonb;');
 denied('complete package rejects unrelated grant changes','postgres',marker+extraAcl,/RM_CONTAINMENT_UNRELATED_METADATA_DRIFT: relations/);unchanged();
 const unsafeHelper=exact(executable.f,'do $rm_containment_fence_shape$ begin\n',
  'grant execute on function ga_private.rm_min_suggestion_statement_lock() to cp_excel_owner;\ndo $rm_containment_fence_shape$ begin\n');
 denied('new helper ACL is checked before package commit','postgres',marker+unsafeHelper,/RM_CONTAINMENT_FENCE_ACL/);unchanged();
 op(marker+executable.f);
 assert.equal(data(),expectedData);assert.equal(op(rowsSql),rows);
 for(const table of privateTables)assert.equal(op('select count(*) from ga_private.'+table+';'),'0');
 const installed=op(fullCatalogSql);
 const installedUnchanged=()=>{assert.equal(op(fullCatalogSql),installed);assert.equal(op(rowsSql),rows);assert.equal(data(),expectedData)};
 denied('containment review entry refuses inverse','postgres',marker+composed.i,/RM_A5C_REVIEW_ONLY_NOT_APPROVED/);installedUnchanged();
 const attempt=(name,mutation,reason)=>{
  const query=exact(executable.i,'do $rm_containment_empty$ begin\n',mutation+'\ndo $rm_containment_empty$ begin\n');
  denied(name,'postgres',marker+query,reason);installedUnchanged();
 };
 // The server receipt has no dependency on source admission. A retained
 // receipt alone must block the whole inverse before its first ACL change.
 attempt('a server receipt alone refuses the entire inverse',
  "insert into ga_private.rm_wf_server_receipts values('a5c90000-0000-4000-8000-000000000001',900001,'a5c90000-0000-4000-8000-000000000002','a5c90000-0000-4000-8000-000000000003','{}','{}',repeat('a',64),repeat('b',64));",
  /RM_CONTAINMENT_INVERSE_NONEMPTY/);
 attempt('previous reviewed root state refuses the entire inverse',
  "insert into ga_private.rm_min_roots(owner_id,root_id,before_image) select user_id,id,to_jsonb(t) from public.roadmap_tasks t where parent_id is null and kind='group' limit 1;",
  /RM_CONTAINMENT_INVERSE_NONEMPTY/);
 attempt('changed journal configuration refuses inverse',
  "alter function ga_private.rm_wf_command_identity(public.akatsuki_requests) set search_path='public';",/RM_WF_INVERSE_ROUTINE_DRIFT/);
 attempt('additional writer column grant refuses inverse',
  'grant update(item_key) on public.weekly_focus_entries to rm_wf_command_writer;',/RM_WF_INVERSE_COLUMN_GRANTS/);
 attempt('changed writer custody refuses inverse',
  'grant rm_wf_command_writer to postgres with set true, inherit false granted by postgres;',/RM_WF_INVERSE_CUSTODY_DRIFT/);
 attempt('changed fence function mode refuses inverse',
  'alter function ga_private.rm_min_suggestion_class(uuid,text,uuid,jsonb) security invoker;',/RM_CONTAINMENT_FENCE_ROUTINE_SHAPE/);
 attempt('changed fence helper ACL refuses inverse',
  'grant execute on function ga_private.rm_min_suggestion_statement_lock() to cp_excel_owner;',/RM_CONTAINMENT_FENCE_ACL/);
 attempt('missing owner helper privilege refuses inverse',
  'revoke execute on function ga_private.rm_min_suggestion_statement_lock() from postgres;',/RM_CONTAINMENT_FENCE_ACL/);
 attempt('disabled fence trigger refuses inverse',
  'alter table public.roadmap_suggestions disable trigger rm_min_suggestion_rows;',/RM_CONTAINMENT_FENCE_TRIGGER_SHAPE/);
 attempt('unexpected caller dependency refuses restrictive removal',
  "create view public.rm_fixture_unexpected_journal_dependency as select public.ga_weekly_focus_apply_roadmap_command(1,'fixture') as value;",
  /cannot drop function .* because other objects depend on it/);
 op(marker+executable.i);unchanged();
 console.log(JSON.stringify({status:'PASS_ATOMIC_CONTAINMENT_PACKAGE',singleForwardCommit:true,
  exactEmptyInverse:true,entryRefusalRetained:true,partialInstallationRolledBack:true,
  newAndPriorEvidenceBlockInverse:true,unexpectedDependenciesHeld:true,oldRowsAndSequencesPreserved:true,
  legacyReplacements:4,privilegeRemovals:40,privateBytesBound:false,productionQualified:false,
  installationAuthorized:false,activationAuthorized:false}));
 return executable;
}
