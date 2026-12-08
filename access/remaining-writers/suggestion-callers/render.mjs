// Preserve the complete saved-work acceptance and add the existing ordinary
// suggestion controller on the same isolated signed database transport.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {renderCallerAcceptance as renderSavedWork} from '../caller-continuation/render.mjs';
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const exact=(s,a,b)=>{assert.equal(s.split(a).length,2,'Ordinary suggestion fixture anchor: '+a);return s.replace(a,()=>b)};

export async function renderCallerAcceptance(){
 assert.equal(blob(await readFile(new URL('../caller-continuation/render.mjs',import.meta.url),'utf8')),
  '0f88e183ac4457870da5e7f54c1ae231c2d3fc7d');
 let source=await renderSavedWork();
 source=exact(source,"import {historySetup} from '../caller-continuation/history.mjs';",
  "import {historySetup} from '../caller-continuation/history.mjs';\n"+
  "import {installSource} from '../suggestion-callers/source.mjs';\n"+
  "import {ordinarySuggestionAcceptance} from '../suggestion-callers/acceptance.mjs';");
 source=exact(source,'  const history=await historySetup({op,admin,lit,json,a,b});',
  '  const sourceSupport=await installSource({op,admin,lit,json});\n'+
  '  const history=await historySetup({op,admin,lit,json,a,b});');
 source=exact(source,"   assert.equal(Number(pair()[0].ack_seq),Number(first.seq));\n   op('insert into public.roadmap_suggestions",
  '   assert.equal(Number(pair()[0].ack_seq),Number(first.seq));\n'+
  '   if(i===0){\n'+
  '    const ordinary=await ordinarySuggestionAcceptance({op,lit,json,a,b,origin,\n'+
  '     tokenFor:owner=>{assert.ok(owner===a||owner===b);return owner===a?wfToken:otherToken},\n'+
  '     source:sourceSupport,protected:{owner:a,sourceId:source,taskId:task,address:addr}});\n'+
  '    Object.assign(cases,ordinary.cases);\n'+
  "   }\n   op('insert into public.roadmap_suggestions");
 source=exact(source,"status:'PASS_SAVED_WORK_SIGNED_CONTINUATION'","status:'PASS_ORDINARY_SUGGESTION_SIGNED_CONTINUATION'");
 source=exact(source,'physicalBrowserLifecycleTested:false,oldClientQuiescenceVerified:false,productionQualified:false,',
  'physicalBrowserLifecycleTested:false,oldClientQuiescenceVerified:false,\n'+
  'ordinarySavedControllerTested:true,ordinarySuggestionUiQualified:false,\n'+
  'actualAuthRowLockAuthorityQualified:false,consumerDependenciesSynthetic:true,\n'+
  'fullConsumerNormalizationParity:false,productionQualified:false,');
 source=exact(source,'installationAuthorized:false,deploymentAllowed:false}));\n }catch(e){',
  'installationAuthorized:false,deploymentAllowed:false}));\n'+
  '  return {ordinaryWitness:sourceSupport.witness};\n }catch(e){');
 return source;
}

export async function renderPackageFixture(){
 let source=await readFile(new URL('../successor/fixture.mjs',import.meta.url),'utf8');
 assert.equal(blob(source),'0dc6dfbd806153f68948731164982ec758dc0e9f');
 source=exact(source,"import {composeFixturePackage} from './compose.mjs';",
  "import {composeSuggestionCallerPackage as composeFixturePackage,ordinaryAnswerPriorSql} from './prepare.mjs';");
 source=exact(source,"from './witness.mjs';","from '../successor/witness.mjs';");
 source=exact(source," attempt('changed fence function mode refuses inverse',",
  " attempt('reverted ordinary reason witness refuses inverse',ordinaryAnswerPriorSql,/RM_CONTAINMENT_FENCE_ROUTINE_SHAPE/);\n"+
  " attempt('changed fence function mode refuses inverse',");
 source=exact(source,"status:'PASS_ATOMIC_CONTAINMENT_PACKAGE'","status:'PASS_ORDINARY_SUGGESTION_ATOMIC_PACKAGE'");
 return source;
}
