// Exact current native adapters, with a synthetic SDK bootstrap only.
// This produces no App, authentication service, deployment or hosted target.
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,mkdtemp,lstat,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {dirname,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const repository=fileURLToPath(new URL('../../',import.meta.url));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const blob=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
const copiedSources=Object.freeze([
 'src/store/sync.ts','src/store/resourceSync.ts','src/store/compareSync.ts',
 'src/store/studySessions.ts','src/lib/dailyReset.ts','src/types.ts',
]);

export async function verifyNativeCallerPins(){
 const inventory=JSON.parse(await readFile(new URL('./native-caller-pins.json',import.meta.url),'utf8'));
 assert.equal(inventory.protocol,'rm-a5c-native-caller-pins-v1');
 assert.equal(inventory.sourceCommit,'f823e57fa65a0975983260246752f1d3bd8021df');
 assert.equal(inventory.productionQualified,false);
 assert.equal(inventory.fullApplicationQualified,false);
 assert.deepEqual(inventory.copiedSources,copiedSources);
 for(const [path,pin] of Object.entries(inventory.sources)){
  assert.match(path,/^(?:src|public)\/[A-Za-z0-9_./-]+$|^(?:index\.html|package\.json|package-lock\.json)$/);
  assert.ok(!path.split('/').includes('..'),'Unsafe source path');
  const filename=join(repository,path),stat=await lstat(filename);
  assert.ok(stat.isFile()&&!stat.isSymbolicLink(),'Source must be a regular file: '+path);
  const bytes=await readFile(filename);
  assert.equal(blob(bytes),pin.gitBlob,'Native caller source changed: '+path);
  assert.equal(hash(bytes),pin.sha256,'Native caller SHA-256 changed: '+path);
 }
 for(const path of copiedSources)assert.ok(inventory.sources[path],'Missing copied-source pin: '+path);
 const installed=JSON.parse(await readFile(join(repository,'node_modules/@supabase/supabase-js/package.json'),'utf8'));
 assert.equal(installed.version,inventory.sdk.version,'Install the exact locked SDK with npm ci --ignore-scripts');
 return inventory;
}

export async function prepareNativeCallers(){
 const inventory=await verifyNativeCallerPins();
 const parent=join(repository,'.staging');
 await mkdir(parent,{recursive:true});
 const stat=await lstat(parent);
 assert.ok(stat.isDirectory()&&!stat.isSymbolicLink(),'Unsafe fixture directory');
 const root=await mkdtemp(join(parent,'minimum-native-')),files={};
 const put=async(path,bytes)=>{
  await mkdir(dirname(join(root,path)),{recursive:true});
  await writeFile(join(root,path),bytes,{flag:'wx'});files[path]=hash(bytes);
 };
 try{
  for(const path of copiedSources){
   const bytes=await readFile(join(repository,path));
   assert.equal(blob(bytes),inventory.sources[path].gitBlob,'Native caller changed during preparation: '+path);
   await put(path,bytes);
  }
  // No token is saved in a generated file. The test supplies one fixed signed
  // identity in memory, before importing/calling the unchanged adapters.
  await put('src/lib/supabase.ts',`import {createClient,type SupabaseClient} from '@supabase/supabase-js'
export let supabase:SupabaseClient
let configured=false
export function configureFixtureClient(config:{origin:string;token:string;fetch:typeof globalThis.fetch}){
 if(configured)throw Error('Fixture SDK identity is immutable; prepare another instance for another owner.')
 const url=new URL(config.origin)
 if(url.origin!==config.origin||url.protocol!=='http:'||url.hostname!=='127.0.0.1'||!url.port||url.username||url.password)throw Error('Synthetic loopback PostgREST only')
 if(!/^[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+$/.test(config.token))throw Error('A synthetic signed fixture token is required')
 if(typeof config.fetch!=='function')throw Error('A bounded fixture transport is required')
 const token=config.token
 supabase=createClient(config.origin,'synthetic-fixture-anon-key',{
  accessToken:async()=>token,
  auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
  global:{headers:{'x-akatsuki-app':'rm'},fetch:config.fetch}
 })
 configured=true
 return supabase
}
`);
  await put('package.json',JSON.stringify({private:true,type:'module'},null,2)+'\n');
  await put('tsconfig.json',JSON.stringify({compilerOptions:{target:'ES2022',lib:['ES2022','DOM','DOM.Iterable'],module:'ESNext',moduleResolution:'Bundler',allowImportingTsExtensions:true,noEmit:true,skipLibCheck:true,strict:true},include:['src']},null,2)+'\n');
  await put('NATIVE-CALLERS.json',JSON.stringify({protocol:'rm-a5c-native-caller-fixture-v1',sourceCommit:inventory.sourceCommit,sdk:inventory.sdk,
   scope:'Exact native transport adapters against signed loopback PostgreSQL/PostgREST; no full App or Auth service',
   copiedSources,syntheticReplacement:'src/lib/supabase.ts',files,
   productionQualified:false,fullApplicationQualified:false,deploymentAllowed:false,installationAuthorized:false},null,2)+'\n');
  return {root,inventory};
 }catch(error){await rm(root,{recursive:true,force:true});throw error;}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const mode=process.argv.slice(2).join(' ');
 assert.ok(mode==='--fixture'||mode==='--review-only','Use --fixture or --review-only; no hosted configuration.');
 if(mode==='--review-only'){
  const inventory=await verifyNativeCallerPins();
  console.log(JSON.stringify({sourceCommit:inventory.sourceCommit,pinnedSources:Object.keys(inventory.sources).length,copiedSources,sdk:inventory.sdk,productionQualified:false},null,2));
 }else console.log((await prepareNativeCallers()).root);
}
