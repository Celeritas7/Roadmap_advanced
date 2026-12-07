import assert from 'node:assert/strict';
import {readFile,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {build} from 'vite';
import {prepareAkatsukiCompatibility} from './prepare-client.mjs';
const repo=fileURLToPath(new URL('../../',import.meta.url));
assert.deepEqual(process.argv.slice(2),['--fixture']);
const {workspace,root}=await prepareAkatsukiCompatibility();
try{
 const manifest=JSON.parse(await readFile(join(root,'AKATSUKI-COMPATIBILITY.json'),'utf8'));
 assert.equal(manifest.deploymentAllowed,false);assert.equal(manifest.fullReminderEditor,false);assert.equal(manifest.checkedSuggestionHistory,true);
 const source=await readFile(join(root,'src/lib/taskReminders.ts'),'utf8');assert.doesNotMatch(source,/\.auth|startTaskBroadcasts|publish/);
 const client=await readFile(join(root,'access/checked-actions/client.ts'),'utf8');assert.match(client,/await confirmHistory\(result,p.suggestionId\)/);
 execFileSync(process.execPath,[resolve(repo,'node_modules/typescript/bin/tsc'),'--noEmit','--project',join(root,'tsconfig.json')],{stdio:'inherit',timeout:60000});
 await build({root,configFile:join(root,'vite.config.ts'),logLevel:'error'});
 execFileSync('git',['diff','--exit-code','--','src','public','index.html','package.json','package-lock.json','.github/workflows/deploy.yml'],{cwd:repo,stdio:'inherit'});
 console.log(JSON.stringify({status:'PASS_AKATSUKI_COMPATIBILITY_APP_BUILD',actualApp:true,productionQualified:false,deploymentAllowed:false}));
}finally{await rm(workspace,{recursive:true,force:true})}
