// Match the retained browser caller's reason normalization inside the existing
// event witness. No authority, event scope, or transition changes.
// This renderer exposes only the same disposable complete-package profile.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {composeFixturePackage} from '../successor/compose.mjs';
import {fenceForward} from '../suggestion-containment/prepare.mjs';
import {lit} from '../successor/witness.mjs';

const sha=s=>createHash('sha256').update(s).digest('hex');
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const once=(source,before,after)=>{
 assert.equal(source.split(before).length,2,'Suggestion caller source anchor drift');
 return source.replace(before,()=>after);
};
export const sourcePins=Object.freeze({
 '../successor/compose.mjs':'4440354111872d47f6d38f27096c39934b8d6525',
 '../successor/witness.mjs':'cbc8c927362a2a2046bddd8bbe0d9ef7b51f7820',
 '../suggestion-containment/prepare.mjs':'cc52051d6acff2adcc7e92f45a01f704ddf8cd64',
 '../suggestion-containment/component.sql':'427872eb42a88f8a3b2c1690883a7f0042a79964',
 '../suggestion-containment/acl.mjs':'f74bb9a50874ea0b6111ba436c7f9d61e3c8ac10',
 '../../staging/suggestion-contract.ts':'9e8f8eba4a5bf156c44c1efa0bb24b4327e93175'
});
export const normalizationSource=Object.freeze({
 repository:'Celeritas7/Commonplace',
 revision:'d11e95ea77c42dfb2ef7e83ae17d1e4f3e387e8a',
 path:'platform/operations/general-apps/37_roadmap_exact_no_reply.sql',
 blob:'50dff0aa13d92296cdde9be5ed528ec9286bdd6a'
});
export async function verifySources(){
 for(const [path,pin] of Object.entries(sourcePins))
  assert.equal(blob(await readFile(new URL(path,import.meta.url),'utf8')),pin,path);
}
await verifySources();
const component=await readFile(new URL('../suggestion-containment/component.sql',import.meta.url),'utf8');
const signature='ga_private.rm_min_ordinary_answer_event(uuid,text,bigint,text,text,text,text)';
const matches=[...component.matchAll(/^create function ga_private\.rm_min_ordinary_answer_event\([^\n]*\) returns boolean\nlanguage plpgsql security definer set search_path='' as \$event\$([\s\S]*?)\$event\$;/gm)];
assert.equal(matches.length,1,'Exact ordinary answer event helper');
const priorDefinition=matches[0][0],priorBody=matches[0][1];
const priorTrim="nullif(btrim(q.payload->>'reason'),'')";
// The browser uses String.trim(). Spell vertical tab as a Unicode escape:
// current source37 uses E'\\v', which PostgreSQL interprets as literal v.
// That consumer remains unchanged. Its edge-v/vertical-tab disagreement must
// remain held, rather than turning a nonblank reason into an ordinary miss.
const currentTrim=String.raw`nullif(btrim(q.payload->>'reason',E' \t\n\r\f\u000b\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff'),'')`;
const candidateBody=once(priorBody,priorTrim,currentTrim);
const candidateDefinition=once(priorDefinition,priorBody,candidateBody);
// These two definitions are used only by the synthetic acceptance's explicit
// predecessor/candidate comparison. They retain the existing owner and ACL.
export const ordinaryAnswerPriorSql=priorDefinition.replace('create function','create or replace function');
export const ordinaryAnswerCandidateSql=candidateDefinition.replace('create function','create or replace function');

function replaceWitnesses(sql){
 // The complete composer pins helpers twice: full catalog shape and the older
 // component's exact body guard. Both must recognize only the candidate body.
 sql=once(sql,'p.prosrc='+lit(priorBody)+')','p.prosrc='+lit(candidateBody)+')');
 return once(sql,'prosrc=$pin$'+priorBody+'$pin$','prosrc=$pin$'+candidateBody+'$pin$');
}
export function renderSuggestionCallerPackage(prior){
 assert.equal(prior.manifest.protocol,'rm.a5c.containment-package-fixture.v1');
 assert.equal(prior.manifest.singleTransaction,true);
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
 const fence=once(fenceForward(),priorDefinition,candidateDefinition);
 return {f,i,manifest:{...prior.manifest,
  protocol:'rm.a5c.suggestion-callers-fixture.v1',sourcePins,
  containmentPredecessor:{forward:sha(prior.f),inverse:sha(prior.i)},
  components:prior.manifest.components.map(c=>c.name==='suggestion-fences'?{...c,sha256:sha(fence)}:c),
  ordinaryAnswerEvent:{signature,normalizationSource,browserNormalization:'ECMAScript String.trim',
   currentConsumerUnchanged:true,currentConsumerFullNormalizationParity:false,currentConsumerEdgeVAndVerticalTabHeld:true,
   predecessorBody:sha(priorBody),candidateBody:sha(candidateBody)},
  forward:sha(f),inverse:sha(i),
  privateBytesBound:false,privateSemanticWriterClosureVerified:false,productionQualified:false,
  installationAuthorized:false,activationAuthorized:false,hostedProfileAvailable:false
 }};
}
export async function composeSuggestionCallerPackage(base){
 await verifySources();
 return renderSuggestionCallerPackage(await composeFixturePackage(base));
}
