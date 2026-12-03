// Explicit companion preview for the Commonplace-qualified inventory client.
// The default session preview and the merged recovery-hold preview stay intact.
import {prepareStaging} from './prepare-staging.mjs';
import {prepareRecoveryHolds} from './staging/recovery-inventory/prepare-recovery-holds.mjs';
import {prepareRecoveryHoldPresentation} from './staging/recovery-inventory/prepare-recovery-hold-presentation.mjs';
import {cp,lstat,mkdir,mkdtemp,readFile,rename,rm,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const inputs=['src','public','supabase','index.html','package.json','package-lock.json','tsconfig.json','vite.config.ts','tailwind.config.ts','postcss.config.js'];
export async function prepareRecoveryInventory(sourceRoot=root){
  const parent=join(sourceRoot,'.staging'),out=join(parent,'recovery-inventory-fixture');
  for(const path of [parent,out]){
    try{if((await lstat(path)).isSymbolicLink())throw Error('Recovery inventory staging symlink refused');}
    catch(error){if(error.code!=='ENOENT')throw error;}
  }
  await mkdir(parent,{recursive:true});
  const temp=await mkdtemp(join(parent,'inventory-source-'));
  try{
    for(const file of inputs)await cp(join(sourceRoot,file),join(temp,file),{recursive:true});
    // Generate the unchanged unarmed base in a private temporary source root.
    const stage=await prepareStaging(temp);
    for(const file of ['completion-contract.ts','completion-sync.ts','CompletionRecovery.tsx'])
      await cp(new URL('./staging/recovery-inventory/'+file,import.meta.url),join(stage,'src/store',file));
    await prepareRecoveryHolds(stage);
    await prepareRecoveryHoldPresentation(stage);
    const page=await readFile(join(stage,'index.html'),'utf8');
    const banner='Synthetic session preview. No hosted cutover approved.';
    if(page.split(banner).length!==2)throw Error('Recovery inventory banner source drift');
    await writeFile(join(stage,'index.html'),page.replace(banner,'Recovery inventory preview. No hosted cutover approved.'));
    const contract=await readFile(new URL('./staging/recovery-hold-contract.mjs',import.meta.url));
    const baseline=JSON.parse(await readFile(new URL('./source-baseline.json',import.meta.url),'utf8'));
    await writeFile(join(stage,'RECOVERY-INVENTORY-STAGING.json'),JSON.stringify({
      phase:'RM-A4D2D',preview:'recovery-inventory',source:baseline.commit,synthetic:true,deploy:false,
      productionQualified:false,projectionQualified:false,
      contract:{path:'access/staging/recovery-hold-contract.mjs',sha256:createHash('sha256').update(contract).digest('hex')},
    },null,2)+'\n');
    // Failed validation or preparation above leaves the existing output intact.
    await rm(out,{recursive:true,force:true});
    await rename(stage,out);
    return out;
  }finally{await rm(temp,{recursive:true,force:true});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  if(process.argv.slice(2).join(' ')!=='--fixture')throw Error('Use --fixture; hosted configuration is not supported');
  console.log(await prepareRecoveryInventory());
}
