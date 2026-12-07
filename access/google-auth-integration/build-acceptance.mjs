import assert from 'node:assert/strict';
import {readFile,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {build} from 'vite';
import {prepareGoogleAccount} from './prepare-client.mjs';
const repo=fileURLToPath(new URL('../../',import.meta.url));
assert.deepEqual(process.argv.slice(2),['--fixture']);
const {workspace,root}=await prepareGoogleAccount();
try{
 const manifest=JSON.parse(await readFile(join(root,'GOOGLE-ACCOUNT.json'),'utf8'));
 assert.equal(manifest.realSdkAuth,true);assert.equal(manifest.syntheticSessionInjection,false);assert.equal(manifest.deploymentAllowed,false);
 const boot=await readFile(join(root,'access/google-auth-integration/bootstrap.tsx'),'utf8');
 assert.match(boot,/import\('\.\.\/\.\.\/src\/App\.tsx'\)/);assert.doesNotMatch(boot,/documentFixture|observeFixtureSession/);
 const auth=await readFile(join(root,'src/lib/auth-client.ts'),'utf8');
 assert.match(auth,/getUser\(token\)/);assert.match(auth,/rm_sb_auth/);assert.match(auth,/onAuthStateChange/);
 execFileSync(process.execPath,[resolve(repo,'node_modules/typescript/bin/tsc'),'--noEmit','--project',join(root,'tsconfig.json')],{stdio:'inherit',timeout:60000});
 await build({root,configFile:join(root,'vite.config.ts'),logLevel:'error'});
 execFileSync('git',['diff','--exit-code','--','src','public','index.html','package.json','package-lock.json','.github/workflows/deploy.yml'],{cwd:repo,stdio:'inherit'});
 console.log(JSON.stringify({status:'PASS_REAL_SDK_ACCOUNT_APP_BUILD',actualApp:true,loopbackOnly:true,hostedGoogleAccepted:false,deploymentAllowed:false}));
}finally{await rm(workspace,{recursive:true,force:true})}
