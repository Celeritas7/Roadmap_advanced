// A bounded read-only Plan rendering slice plus the exact existing delivery
// controllers. This is not the full application or a deployable candidate.
import {readFile,writeFile,mkdir,mkdtemp,lstat,rm} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const repo=fileURLToPath(new URL('../../',import.meta.url));
const sha=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const pins={
 'access/client/account-lifecycle.ts':'3b4c32c2ac0aada59374ce6befb2c5ff22afad08',
 'access/stream-compatibility/client.ts':'c49365b38713a5d4edc065f1e3e70a47c72943f2',
 'access/staging/mirror-contract.ts':'0800368cb001fc27a79422d76a9c5b1e44864fdf',
 'access/staging/session-contract.ts':'7b02b1c0d0f33517ed3085a54d9a4fc133705662',
 'access/staging/task-edit-contract.ts':'59393cc5af466b10dde6026b6ebdfd88f17ddefc',
 'access/mirror-visibility/contract.mjs':'56fe7a268f89ed5e4c11467f24607bc03469ed46',
 'src/features/plan/JourneyView.tsx':'bb5e7e629a6b96e10246c3e6add3d28ebb90f818',
 'src/features/plan/PlanFolders.tsx':'41378babf8fce6b84475e0515c12a0e8181fd72a',
 'src/store/selectors.ts':'18a6f3e45899cac1dde3aa2043671f2271842a5b',
 'src/lib/tree.ts':'466e42f92eda0c91987f924081971a1b487cbd4a',
 'src/lib/category.ts':'3bd4de60214d4f99aaea0d5d480528898f690d01',
 'src/seed.ts':'b926d9fbd8cf215bcbd46febae4eda2f9a150bfd',
 'src/types.ts':'5e8f1ef23e5582679b449058e46084dfa63ea97a',
};
export async function prepareMinimumClient(){
 const parent=join(repo,'.staging');await mkdir(parent,{recursive:true});
 const st=await lstat(parent);if(!st.isDirectory()||st.isSymbolicLink())throw Error('Unsafe fixture directory');
 const root=await mkdtemp(join(parent,'minimum-client-')),files={};
 const put=async(path,content)=>{await mkdir(dirname(join(root,path)),{recursive:true});await writeFile(join(root,path),content,{flag:'wx'});files[path]=sha(content);};
 try{
  for(const [path,expected] of Object.entries(pins)){
   const bytes=await readFile(join(repo,path));if(blob(bytes)!==expected)throw Error('Minimum client source changed: '+path);
   await put(path,bytes);
  }
  for(const path of ['access/minimum-enabled/Client.tsx','access/minimum-enabled/task-view.mjs'])await put(path,await readFile(join(repo,path)));
  await put('src/store/useStore.ts',`import {create} from 'zustand'
import type {TaskRow} from '../types.ts'
type State={tree:TaskRow[];message:string;busy:boolean;mode:'all'|'linked';ready:boolean;total:number;owner:string|null;status:string;toggleTask:(id:string)=>Promise<void>}
// Display state only. The complete owner snapshot stays in the controller.
// No native writer or resource/session initialization is imported here.
export const useStore=create<State>(()=>({tree:[],message:'Refresh the current task view.',busy:false,mode:'all',ready:false,total:0,owner:null,status:'loading',
 toggleTask:async()=>{throw Error('Task editing is paused in this recovery preview.')}}))
`);
  await put('index.html','<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Roadmap recovery preview</title><div id="root"></div><script type="module" src="/access/minimum-enabled/Client.tsx"></script></html>\n');
  await put('tsconfig.json',JSON.stringify({compilerOptions:{target:'ES2022',lib:['ES2022','DOM','DOM.Iterable'],module:'ESNext',moduleResolution:'Bundler',allowImportingTsExtensions:true,allowJs:true,checkJs:false,noEmit:true,skipLibCheck:true,strict:true,jsx:'react-jsx'},include:['src','access']},null,2)+'\n');
  await put('vite.config.ts',"import {defineConfig} from 'vite'\nimport react from '@vitejs/plugin-react'\nexport default defineConfig({base:'./',plugins:[react()],envDir:false,publicDir:false,server:{host:'127.0.0.1',port:0},preview:{host:'127.0.0.1'}})\n");
  await put('MINIMUM-CLIENT.json',JSON.stringify({phase:'RM-A5C',profile:'synthetic-loopback-only',scope:'signed delivery controllers and read-only Plan rendering slice',sourcePins:pins,
   authority:{productionQualified:false,fullApplicationCompatible:false,installationAuthorized:false,deploymentAllowed:false},files},null,2)+'\n');
  return {workspace:root,root};
 }catch(error){await rm(root,{recursive:true,force:true});throw error;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.slice(2).join(' ')!=='--fixture')throw Error('Use --fixture; no hosted configuration.');
 console.log((await prepareMinimumClient()).root);
}
