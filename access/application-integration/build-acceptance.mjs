// Build the actual App source overlay without any production environment or
// network target. No deploy/artifact upload, no hosted credentials.
import assert from 'node:assert/strict';
import {readFile,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {build} from 'vite';
import {prepareApplicationIntegration} from './prepare-client.mjs';
const repo=fileURLToPath(new URL('../../',import.meta.url));
assert.deepEqual(process.argv.slice(2),['--fixture']);
const {workspace,root}=await prepareApplicationIntegration();
try{
 const report=JSON.parse(await readFile(join(root,'APPLICATION-INTEGRATION.json'),'utf8'));
 assert.equal(report.deploymentAllowed,false);assert.equal(report.syntheticAuth,true);
 assert.equal(report.fullApplicationQualified,false);
 const app=await readFile(join(root,'src/App.tsx'),'utf8');
 assert.match(app,/<NormalPlanFilter \/>/);assert.match(app,/<MirrorReviewPlan><PlanWindow/);
 assert.doesNotMatch(app,/void bootHub\(/);
 const hub=await readFile(join(root,'src/lib/rmHub.ts'),'utf8');
 assert.equal(hub.split('assertLegacyHeld()').length-1,6);
 const filter=await readFile(join(root,'access/application-integration/plan-runtime.ts'),'utf8');
 assert.doesNotMatch(filter,/localStorage\.|\.setState\(/);
 for(const path of ['src/features/tree/PlanWindow.tsx','src/features/plan/JourneyView.tsx','src/features/plan/LanguageRoads.tsx','src/features/plan/PlanFolders.tsx']){
  assert.match(await readFile(join(root,path),'utf8'),/const tree = useIntegratedPlanRows\(\)/);
 }
 execFileSync(process.execPath,[resolve(repo,'node_modules/typescript/bin/tsc'),'--noEmit','--project',join(root,'tsconfig.json')],{stdio:'inherit',timeout:60000});
 await build({root,configFile:join(root,'vite.config.ts'),logLevel:'error'});
 execFileSync('git',['diff','--exit-code','--','src','public','index.html','package.json','package-lock.json','.github/workflows/deploy.yml'],{cwd:repo,stdio:'inherit'});
 console.log(JSON.stringify({status:'DISPOSABLE_NORMAL_APP_BUILD_PASS',normalPlan:true,checkedReceiverReused:true,legacyLaneGuards:5,
  ordinaryAppSourceRetained:true,productionQualified:false,hostedAccess:false,installationAuthorized:false,deploymentAllowed:false}));
}finally{await rm(workspace,{recursive:true,force:true})}
