// Non-deploying actual-App build and source preservation check.
import assert from 'node:assert/strict';
import {readFile,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {build} from 'vite';
import {prepareCheckedActionsUi} from './prepare-client.mjs';
const repo=fileURLToPath(new URL('../../',import.meta.url));
assert.deepEqual(process.argv.slice(2),['--fixture']);
const {workspace,root}=await prepareCheckedActionsUi();
try{
 const manifest=JSON.parse(await readFile(join(root,'CHECKED-ACTIONS-UI.json'),'utf8'));
 assert.equal(manifest.deploymentAllowed,false);assert.equal(manifest.syntheticAuth,true);
 const app=await readFile(join(root,'src/App.tsx'),'utf8');
 assert.equal(app.split('<ActionPanel />').length-1,2);
 assert.doesNotMatch(app,/void bootHub\(/);
 const store=await readFile(join(root,'src/store/useStore.ts'),'utf8');
 assert.match(store,/openMirrorAction\(id\)/);assert.doesNotMatch(store,/await tickMirror\(/);
 execFileSync(process.execPath,[resolve(repo,'node_modules/typescript/bin/tsc'),'--noEmit','--project',join(root,'tsconfig.json')],{stdio:'inherit',timeout:60000});
 await build({root,configFile:join(root,'vite.config.ts'),logLevel:'error'});
 execFileSync('git',['diff','--exit-code','--','src','public','index.html','package.json','package-lock.json','.github/workflows/deploy.yml'],{cwd:repo,stdio:'inherit'});
 console.log(JSON.stringify({status:'PASS_CHECKED_ACTIONS_ACTUAL_APP_BUILD',actualApp:true,checkedController:true,productionQualified:false,deploymentAllowed:false}));
}finally{await rm(workspace,{recursive:true,force:true})}
