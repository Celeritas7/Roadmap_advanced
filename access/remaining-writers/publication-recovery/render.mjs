// Preserve the complete predecessor acceptance, then qualify exact publication
// refusals and the original recovery UI on the same disposable signed stack.
import assert from 'node:assert/strict';
import {renderCallerAcceptance as renderPrior,renderPackageFixture as renderPriorPackage} from '../suggestion-ui/render.mjs';
const exact=(s,a,b)=>{assert.equal(s.split(a).length,2,'Publication recovery anchor: '+a);return s.replace(a,()=>b)};

export async function renderCallerAcceptance(){
 let source=await renderPrior();
 source=exact(source,"import {originalSuggestionUiAcceptance} from '../suggestion-ui/acceptance.mjs';",
  "import {originalSuggestionUiAcceptance} from '../suggestion-ui/acceptance.mjs';\n"+
  "import {preparePublicationRejectionCandidate} from '../publication-recovery/source.mjs';\n"+
  "import {publicationRecoveryAcceptance} from '../publication-recovery/acceptance.mjs';");
 source=exact(source,'  const publicationSupport=await installPublicationSource({op,admin,lit,json});',
  '  let recoverySupport;\n  const publicationSupport=await installPublicationSource({op,admin,lit,json});');
 const report="  console.log(JSON.stringify({status:'PASS_ORIGINAL_SUGGESTION_UI_SIGNED_CONTINUATION'";
 source=exact(source,report,
  '  recoverySupport=await preparePublicationRejectionCandidate({op,admin,lit,json});\n'+
  '  const recoveryTokens=new Map();\n'+
  '  const recovered=await sourceSupport.withSyntheticRowLockAuthority(()=>publicationRecoveryAcceptance({\n'+
  '   op,admin,lit,json,a,b,origin,publication:publicationSupport,candidate:recoverySupport,\n'+
  '   tokenFor:owner=>{if(!recoveryTokens.has(owner))recoveryTokens.set(owner,signed(owner));return recoveryTokens.get(owner)}\n'+
  '  }));\n  Object.assign(cases,recovered.cases);\n'+report);
 source=exact(source,"status:'PASS_ORIGINAL_SUGGESTION_UI_SIGNED_CONTINUATION'","status:'PASS_PUBLICATION_RECOVERY_SIGNED_CONTINUATION'");
 source=exact(source,'reviewedSourcePublicationFixtureTested:true,ordinarySuggestionUiQualified:false,',
  'reviewedSourcePublicationFixtureTested:true,publicationRejectionRecoveryFixtureTested:true,ordinarySuggestionUiQualified:false,');
 source=exact(source,'readWitness:suggestionReads.witness};',
  'readWitness:suggestionReads.witness,recoveryWitness:()=>recoverySupport.witness()};');
 return source;
}

export async function renderPackageFixture(){
 const source=exact(await renderPriorPackage(),
  "ordinaryAnswerPriorSql,suggestionRowPriorSql} from './prepare.mjs';",
  "ordinaryAnswerPriorSql,suggestionRowPriorSql} from '../suggestion-ui/prepare.mjs';");
 return exact(source,"status:'PASS_ORIGINAL_SUGGESTION_UI_ATOMIC_PACKAGE'",
  "status:'PASS_PUBLICATION_RECOVERY_ATOMIC_PACKAGE'");
}
