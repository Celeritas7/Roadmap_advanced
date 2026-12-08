// Extend the retained complete package and signed caller suite with the
// original suggestion components and the exact source26 publication writer.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {renderCallerAcceptance as renderOrdinary,renderPackageFixture as renderOrdinaryPackage} from '../suggestion-callers/render.mjs';
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const exact=(s,a,b)=>{assert.equal(s.split(a).length,2,'Original suggestion UI anchor: '+a);return s.replace(a,()=>b)};

export async function renderCallerAcceptance(){
 let source=await renderOrdinary();
 source=exact(source,"import {ordinarySuggestionAcceptance} from '../suggestion-callers/acceptance.mjs';",
  "import {ordinarySuggestionAcceptance} from '../suggestion-callers/acceptance.mjs';\n"+
  "import {installPublicationSource} from '../suggestion-ui/source.mjs';\n"+
  "import {installSuggestionReads} from '../suggestion-ui/read-source.mjs';\n"+
  "import {originalSuggestionUiAcceptance} from '../suggestion-ui/acceptance.mjs';");
 source=exact(source,'  const history=await historySetup({op,admin,lit,json,a,b});',
  '  const history=await historySetup({op,admin,lit,json,a,b});\n'+
  '  const publicationSupport=await installPublicationSource({op,admin,lit,json});\n'+
  '  const suggestionReads=await installSuggestionReads({op,admin,lit,json});');
 source=exact(source,'    Object.assign(cases,ordinary.cases);',
  '    Object.assign(cases,ordinary.cases);\n'+
  '    publicationSupport.applyLegacyReconciliationCandidate();\n'+
  '    const suggestionScope={owner:a,sourceId:source,taskId:task,address:addr};\n'+
  '    publicationSupport.enroll(suggestionScope);\n'+
  '    try{\n'+
  '     const originalUi=await sourceSupport.withSyntheticRowLockAuthority(()=>originalSuggestionUiAcceptance({\n'+
  '      op,admin,lit,json,a,b,origin,source:sourceSupport,publication:publicationSupport,reads:suggestionReads,\n'+
  '      tokenFor:owner=>{assert.ok(owner===a||owner===b);return owner===a?wfToken:otherToken},\n'+
  '      protected:suggestionScope}));\n'+
  '     Object.assign(cases,originalUi.cases);\n'+
  '    }finally{publicationSupport.close()}');
 source=exact(source,"status:'PASS_ORDINARY_SUGGESTION_SIGNED_CONTINUATION'","status:'PASS_ORIGINAL_SUGGESTION_UI_SIGNED_CONTINUATION'");
 source=exact(source,'ordinarySavedControllerTested:true,ordinarySuggestionUiQualified:false,',
  'ordinarySavedControllerTested:true,originalSuggestionUiFixtureTested:true,\n'+
  'reviewedSourcePublicationFixtureTested:true,ordinarySuggestionUiQualified:false,');
 source=exact(source,'return {ordinaryWitness:sourceSupport.witness};',
  'return {ordinaryWitness:sourceSupport.witness,publicationWitness:publicationSupport.witness,readWitness:suggestionReads.witness};');
 return source;
}

export async function renderPackageFixture(){
 let source=await renderOrdinaryPackage();
 source=exact(source,
  'composeSuggestionCallerPackage as composeFixturePackage,ordinaryAnswerPriorSql',
  'composeSuggestionUiPackage as composeFixturePackage,ordinaryAnswerPriorSql,suggestionRowPriorSql');
 source=exact(source," attempt('changed fence function mode refuses inverse',",
  " attempt('reverted exact publication row witness refuses inverse',suggestionRowPriorSql,/RM_CONTAINMENT_FENCE_ROUTINE_SHAPE/);\n"+
  " attempt('changed fence function mode refuses inverse',");
 source=exact(source,"status:'PASS_ORDINARY_SUGGESTION_ATOMIC_PACKAGE'","status:'PASS_ORIGINAL_SUGGESTION_UI_ATOMIC_PACKAGE'");
 return source;
}
