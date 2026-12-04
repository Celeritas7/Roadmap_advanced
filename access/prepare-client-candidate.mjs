// RM-A5A composes the reviewed client in a separate, non-deployable output.
import {prepareRecoveryInventory} from './prepare-recovery-inventory.mjs';
import {prepareClientRuntime} from './client/prepare-client-runtime.mjs';
import {prepareClientPresentation} from './client/prepare-client-presentation.mjs';
import {CLIENT_ROUTE_CONTRACT} from './client/client-route-contract.mjs';
import {readFile,writeFile,mkdir,mkdtemp,lstat,readdir,rename,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join,dirname,resolve,relative,sep} from 'node:path';

const root=fileURLToPath(new URL('../',import.meta.url));
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const runtimeDirectories=['src','public','supabase'];
const runtimeFiles=['index.html','package.json','package-lock.json','tsconfig.json','vite.config.ts','tailwind.config.ts','postcss.config.js'];
const predecessorDirectories=['access/staging'];
const predecessorFiles=['access/prepare-staging.mjs','access/prepare-recovery-inventory.mjs','access/source-baseline.json'];
const replace=(s,a,b)=>{
  if(s.split(a).length!==2)throw Error('Client candidate source changed: '+a.slice(0,80));
  return s.replace(a,b);
};
async function ordinary(path){
  const info=await lstat(path);
  if(info.isSymbolicLink()||(!info.isFile()&&!info.isDirectory()))throw Error('Client candidate input must be a regular file or directory.');
  return info;
}
async function inventory(base,directories,files){
  const all=[...files];
  async function walk(path){
    const info=await ordinary(join(base,path));
    if(info.isFile()){all.push(path);return;}
    for(const entry of (await readdir(join(base,path))).sort())await walk(path+'/'+entry);
  }
  for(const dir of directories)await walk(dir);
  for(const file of files)if(!(await ordinary(join(base,file))).isFile())throw Error('Client candidate source file is unavailable.');
  return all.sort();
}
async function verified(base,paths,expected){
  if(JSON.stringify(paths)!==JSON.stringify(Object.keys(expected).sort()))throw Error('Client candidate input inventory changed.');
  const copies=new Map();
  for(const path of paths){
    if(path.startsWith('/')||path.split('/').some(part=>!part||part==='.'||part==='..'))throw Error('Invalid client candidate input path.');
    const bytes=await readFile(join(base,path));
    if(digest(bytes)!==expected[path])throw Error('Client candidate source drift: '+path);
    copies.set(path,bytes);
  }
  return copies;
}
async function outputParent(sourceRoot){
  if((await ordinary(sourceRoot)).isFile())throw Error('Client candidate source must be a directory.');
  const parent=join(sourceRoot,'.staging'),out=join(parent,'client-candidate');
  for(const path of [parent,out]){
    try{if(!(await ordinary(path)).isDirectory())throw Error('Client candidate output must be a directory.');}
    catch(error){if(error.code!=='ENOENT')throw error;}
  }
  if(relative(sourceRoot,out).split(sep)[0]!=='.staging')throw Error('Invalid client candidate output.');
  await mkdir(parent,{recursive:true});
  return {parent,out};
}
async function hashes(base){
  const result={};
  async function walk(path){
    const full=join(base,path),info=await ordinary(full);
    if(info.isDirectory()){for(const entry of (await readdir(full)).sort())await walk(path?path+'/'+entry:entry);}
    else result[path]=digest(await readFile(full));
  }
  await walk('');
  return result;
}
export async function prepareClientCandidate(sourceRoot=root){
  const baseline=JSON.parse(await readFile(new URL('./client/source-baseline.json',import.meta.url),'utf8'));
  if(baseline.version!==1||baseline.roadmap!==CLIENT_ROUTE_CONTRACT.sourcePins.roadmap)throw Error('Client candidate baseline needs review.');
  const source=resolve(sourceRoot);
  // Read all verified bytes before producing output. Unknown files, symlinks
  // and changed predecessor compilers are rejected rather than copied.
  const runtime=await verified(source,await inventory(source,runtimeDirectories,runtimeFiles),baseline.runtime);
  await verified(root,await inventory(root,predecessorDirectories,predecessorFiles),baseline.predecessorCompiler);
  const {parent,out}=await outputParent(source),temporary=await mkdtemp(join(parent,'client-source-'));
  let previous=null,published=false;
  try{
    for(const [path,bytes] of runtime){
      await mkdir(dirname(join(temporary,path)),{recursive:true});
      await writeFile(join(temporary,path),bytes,{flag:'wx'});
    }
    const stage=await prepareRecoveryInventory(temporary);
    await prepareClientRuntime(stage);
    await prepareClientPresentation(stage);
    await writeFile(join(stage,'src/lib/client-fixture-boundary.ts'),await readFile(new URL('./client/fixture-boundary.ts',import.meta.url)));
    let auth=await readFile(join(stage,'src/lib/supabase.ts'),'utf8');
    auth=replace(auth,"import {recoveryHoldFetch} from '../store/recovery-hold-gateway.ts'",
      "import {assertClientFixture,clientFixtureFetch} from './client-fixture-boundary.ts'\nassertClientFixture()");
    auth=auth.replaceAll('recoveryHoldFetch','clientFixtureFetch');
    auth=replace(auth,"storageKey: 'rm_session_fixture_auth'","storageKey: 'rm_client_candidate_fixture_auth'");
    auth=replace(auth,'detectSessionInUrl: true','detectSessionInUrl: false');
    await writeFile(join(stage,'src/lib/supabase.ts'),auth);
    let page=await readFile(join(stage,'index.html'),'utf8');
    page=replace(page,'Recovery inventory preview. No hosted cutover approved.',
      'Roadmap client review · RM-A5A · Local test data only');
    // The reviewed page's web fonts are optional presentation assets. A local
    // candidate uses its existing fallback fonts without contacting a CDN.
    page=page.replace(/\s*<link\b(?=[^>]*\bhref=["']https?:\/\/)[^>]*>/g,'');
    if(/<(?:link|script)\b[^>]*(?:href|src)=["'](?:https?:)?\/\//i.test(page))
      throw Error('Client candidate contains an unreviewed external startup asset.');
    await writeFile(join(stage,'index.html'),page);
    // Stable build ID and relative assets make equivalent source produce
    // equivalent review bundles. Environment files are never copied or loaded.
    const build='RM-A5A-'+digest(JSON.stringify(await hashes(join(stage,'src')))).slice(0,12);
    await writeFile(join(stage,'vite.config.ts'),[
      "import {defineConfig} from 'vite'",
      "import react from '@vitejs/plugin-react'",
      'export default defineConfig({',
      "  base:'./',plugins:[react()],envDir:false,",
      '  define:{__BUILD_ID__:JSON.stringify('+JSON.stringify(build)+')},',
      "  server:{host:'127.0.0.1',port:5173},preview:{host:'127.0.0.1'},",
      '})','',
    ].join('\n'));
    const compilerInputs=await hashes(fileURLToPath(new URL('./client/',import.meta.url)));
    delete compilerInputs['source-baseline.json'];
    compilerInputs['../prepare-client-candidate.mjs']=digest(await readFile(fileURLToPath(import.meta.url)));
    const manifest={
      version:1,phase:'RM-A5A',build,profile:'synthetic-loopback-only',
      sourcePins:CLIENT_ROUTE_CONTRACT.sourcePins,
      authority:CLIENT_ROUTE_CONTRACT.authority,
      inputs:{runtime:baseline.runtime,predecessorCompiler:baseline.predecessorCompiler,clientCompiler:compilerInputs},
      files:await hashes(stage),routes:CLIENT_ROUTE_CONTRACT,
      requiredGates:['D2E real pilot','D3 real reconciliation','A5B catalog, writer, native-operation and folder review',
        'Explicit A5C installation/deployment authorization','A6 device acceptance','A7 completion/reminder acceptance'],
    };
    await writeFile(join(stage,'CLIENT-CANDIDATE.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
    // Preserve a previous candidate until every validation and transform above
    // succeeds. Rename the known output itself; never write through its children.
    try{await ordinary(out);previous=join(temporary,'previous-client');await rename(out,previous);}
    catch(error){if(error.code!=='ENOENT')throw error;}
    try{await rename(stage,out);published=true;}
    catch(error){if(previous)await rename(previous,out);throw error;}
    return out;
  }finally{
    // A failed replacement restored the old output before temporary cleanup.
    if(!previous||published||!(await lstat(previous).catch(()=>null)))await rm(temporary,{recursive:true,force:true});
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  if(process.argv.slice(2).join(' ')!=='--fixture')throw Error('Use --fixture; this phase accepts no hosted configuration.');
  console.log(await prepareClientCandidate());
}
