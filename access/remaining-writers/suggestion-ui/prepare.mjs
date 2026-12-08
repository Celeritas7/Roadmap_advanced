// One bounded compatibility change in the complete disposable package:
// candidate26 attributes an ordinary no-fit replacement to the Roadmap app.
// All retained owner, source, transition, answer-log and privilege checks stay.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {
 composeSuggestionCallerPackage,
 ordinaryAnswerPriorSql,
 ordinaryAnswerCandidateSql,
} from '../suggestion-callers/prepare.mjs';
import {fenceForward} from '../suggestion-containment/prepare.mjs';
import {lit} from '../successor/witness.mjs';

export {ordinaryAnswerPriorSql,ordinaryAnswerCandidateSql};
const sha=s=>createHash('sha256').update(s).digest('hex');
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const once=(source,before,after)=>{
 assert.equal(source.split(before).length,2,'Suggestion UI package source anchor drift');
 return source.replace(before,()=>after);
};
export const sourcePins=Object.freeze({
 '../suggestion-callers/prepare.mjs':'492a30752e40b83fd265f94fe3cbee7050e6e8cd',
 '../successor/compose.mjs':'4440354111872d47f6d38f27096c39934b8d6525',
 '../successor/witness.mjs':'cbc8c927362a2a2046bddd8bbe0d9ef7b51f7820',
 '../suggestion-containment/prepare.mjs':'cc52051d6acff2adcc7e92f45a01f704ddf8cd64',
 '../suggestion-containment/component.sql':'427872eb42a88f8a3b2c1690883a7f0042a79964',
 '../suggestion-containment/acl.mjs':'f74bb9a50874ea0b6111ba436c7f9d61e3c8ac10',
});
export const publicationSource=Object.freeze({
 repository:'Celeritas7/Commonplace',
 revision:'d11e95ea77c42dfb2ef7e83ae17d1e4f3e387e8a',
 path:'platform/operations/general-apps/26_roadmap_suggestion_publication.sql',
 blob:'d1e0a9bcb2529ae4b713a512e4da412239205473',
});
export async function verifySources(){
 for(const [path,pin] of Object.entries(sourcePins))
  assert.equal(blob(await readFile(new URL(path,import.meta.url),'utf8')),pin,path);
}
await verifySources();
const component=await readFile(new URL('../suggestion-containment/component.sql',import.meta.url),'utf8');
const signature='ga_private.rm_min_suggestion_row_fence()';
const matches=[...component.matchAll(/^create function ga_private\.rm_min_suggestion_row_fence\(\) returns trigger\nlanguage plpgsql security invoker set search_path='' as \$fence\$([\s\S]*?)\$fence\$;/gm)];
assert.equal(matches.length,1,'Exact suggestion row fence');
const priorDefinition=matches[0][0],priorBody=matches[0][1];
const priorBranch="   if new.answer='skip' and old.answer_app is null and new.answer_app is null and new.missed=false\n"+
 "    and new.reason in ('not doable here','not enough time') then return null;end if;";
const candidateBranch="   if new.answer='skip' and old.answer_app is null and (new.answer_app is null or new.answer_app='rm') and new.missed=false\n"+
 "    and new.reason in ('not doable here','not enough time') then return null;end if;";
const candidateBody=once(priorBody,priorBranch,candidateBranch);
const candidateDefinition=once(priorDefinition,priorBody,candidateBody);
// Fixture controls only: these preserve the existing function identity, owner,
// configuration and ACL, and never disable or replace the answer-log fence.
export const suggestionRowPriorSql=priorDefinition.replace('create function','create or replace function');
export const suggestionRowCandidateSql=candidateDefinition.replace('create function','create or replace function');

function replaceWitnesses(sql){
 sql=once(sql,'p.prosrc='+lit(priorBody)+')','p.prosrc='+lit(candidateBody)+')');
 return once(sql,'prosrc=$pin$'+priorBody+'$pin$','prosrc=$pin$'+candidateBody+'$pin$');
}
export function renderSuggestionUiPackage(prior){
 assert.equal(prior.manifest.protocol,'rm.a5c.suggestion-callers-fixture.v1');
 assert.equal(prior.manifest.singleTransaction,true);
 assert.equal(prior.manifest.emptyStateInverseOnly,true);
 assert.equal(prior.manifest.hostedProfileAvailable,false);
 const f=replaceWitnesses(once(prior.f,priorDefinition,candidateDefinition));
 const i=replaceWitnesses(prior.i);
 for(const sql of [f,i]){
  assert.equal((sql.match(/^begin;$/gm)||[]).length,1);
  assert.equal((sql.match(/^commit;$/gm)||[]).length,1);
  assert.equal(sql.split("raise exception 'RM_A5C_REVIEW_ONLY_NOT_APPROVED'").length,2);
  assert.ok(sql.includes("current_database()='rm_min_fixture'"));
  assert.ok(!sql.includes('p.prosrc='+lit(priorBody)+')'));
  assert.ok(!sql.includes('prosrc=$pin$'+priorBody+'$pin$'));
 }
 assert.ok(i.indexOf('RM_CONTAINMENT_INVERSE_NONEMPTY')<i.indexOf('-- Containment inverse: ten-privilege-cells'));
 // Retain #106's reason normalization when identifying the complete fence
 // component. Verify its old digest before recording the one-branch successor.
 const priorFence=once(fenceForward(),
  ordinaryAnswerPriorSql.replace('create or replace function','create function'),
  ordinaryAnswerCandidateSql.replace('create or replace function','create function'));
 const fenceComponents=prior.manifest.components.filter(c=>c.name==='suggestion-fences');
 assert.equal(fenceComponents.length,1);
 assert.equal(fenceComponents[0].sha256,sha(priorFence));
 const candidateFence=once(priorFence,priorDefinition,candidateDefinition);
 return {f,i,manifest:{...prior.manifest,
  protocol:'rm.a5c.suggestion-ui-fixture.v1',sourcePins,
  suggestionCallerPredecessor:{forward:sha(prior.f),inverse:sha(prior.i)},
  components:prior.manifest.components.map(c=>c.name==='suggestion-fences'?{...c,sha256:sha(candidateFence)}:c),
  ordinaryNoFitReplacement:{signature,publicationSource,
   previousAnswerApp:null,permittedAnswerApps:[null,'rm'],
   reasons:['not doable here','not enough time'],missed:false,
   exactSingleBranchDelta:true,otherTransitionsUnchanged:true,answerLogFenceUnchanged:true,
   predecessorBody:sha(priorBody),candidateBody:sha(candidateBody)},
  forward:sha(f),inverse:sha(i),privilegeCellsUnchanged:true,
  privateBytesBound:false,privateSemanticWriterClosureVerified:false,productionQualified:false,
  installationAuthorized:false,activationAuthorized:false,hostedProfileAvailable:false,
 }};
}
export async function composeSuggestionUiPackage(base){
 await verifySources();
 return renderSuggestionUiPackage(await composeSuggestionCallerPackage(base));
}
