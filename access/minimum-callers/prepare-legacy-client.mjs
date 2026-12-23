// Exact old caller bytes, used only in a synthetic loopback browser fixture.
// The original store and hub are not rewritten or replaced with test handlers.
import {readFile,writeFile,mkdir,mkdtemp,lstat,rm,cp} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {prepareMinimumClient} from '../minimum-enabled/prepare-client.mjs';

const repo=fileURLToPath(new URL('../../',import.meta.url));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const blob=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
const pins=Object.freeze({
 'public/akatsuki/akatsuki-banner.js':'e0aa3ac4011c7b37cc2466e1b6a12b0ab407e795',
 'public/akatsuki/akatsuki-client.js':'9d1b41d6fd49fcf15bcb944cacb40925b6650b9a',
 'public/akatsuki/rm-adapter.js':'72989d345fd2349b231d1bb7015918c701f029a8',
 'src/features/home/roadViews.ts':'756a9b4befee908e2290b7e5771049af42e34572',
 'src/lib/capture.ts':'14132427d007adf5f87632afbe4c5578dceb41a2',
 'src/lib/category.ts':'3bd4de60214d4f99aaea0d5d480528898f690d01',
 'src/lib/crossing.ts':'57b80f1c8b3e6beb71c66280ecb8d8b572d47de4',
 'src/lib/dailyReset.ts':'9ec1c6727c367cb62c3d28ff400df60b62fc2c37',
 'src/lib/finishedTick.ts':'aa2ecdcb53801fa19bc33115d621224a9a275815',
 'src/lib/focus.ts':'f8cd649a133256d07fbc780aaa62f17a34ba67e3',
 'src/lib/mirrorGuard.ts':'c25437fc167e5ce27abc054ed8c8f40285a0498c',
 'src/lib/rmHub.ts':'858aa379c3f1a70fc47fc0901d53b7ef559cb06f',
 'src/lib/rotation.ts':'5a845948ee53737b933ec5edfadc0aeb27a6998e',
 'src/lib/stale.ts':'a2aab5e7644d9ffa45fc1800403c0f5576c2a16d',
 'src/lib/suggester.ts':'9469f389589769f01cbd1d9d9df024011459f6d9',
 'src/lib/tree.ts':'466e42f92eda0c91987f924081971a1b487cbd4a',
 'src/seed.ts':'b926d9fbd8cf215bcbd46febae4eda2f9a150bfd',
 'src/store/compareSync.ts':'b85ac217fe2690e0b5402eb31475063bc65d8195',
 'src/store/resourceSync.ts':'10e034c3429789635cd49c4c155611b11ceb0dfa',
 'src/store/selectors.ts':'18a6f3e45899cac1dde3aa2043671f2271842a5b',
 'src/store/studySessions.ts':'29aa8cdb2f9bdf7ff39a9437f0b48b4ce7854c2b',
 'src/store/sync.ts':'9113002bc382943cb82883ab27173ae8580b345a',
 'src/store/useStore.ts':'240f55eed01699e19cdbfb9ddba0ee4c4f0d68f2',
 'src/types.ts':'5e8f1ef23e5582679b449058e46084dfa63ea97a',
 'src/vite-env.d.ts':'69d2e559c1c5e3c15c333dee3eb2bd1a6080a770',
});

export async function prepareLegacyClient(){
 const parent=join(repo,'.staging');await mkdir(parent,{recursive:true});
 const st=await lstat(parent);if(!st.isDirectory()||st.isSymbolicLink())throw Error('Unsafe fixture directory');
 const root=await mkdtemp(join(parent,'minimum-legacy-')),files={};
 const put=async(path,content)=>{await mkdir(dirname(join(root,path)),{recursive:true});await writeFile(join(root,path),content,{flag:'wx'});files[path]=sha(content);};
 let reviewed;
 try{
  for(const [path,expected] of Object.entries(pins)){
   const stat=await lstat(join(repo,path));if(!stat.isFile()||stat.isSymbolicLink())throw Error('Unsafe legacy caller input');
   const bytes=await readFile(join(repo,path));if(blob(bytes)!==expected)throw Error('Legacy caller source changed: '+path);
   await put(path,bytes);
  }
  await put('access/minimum-callers/LegacyCaller.ts',await readFile(new URL('./LegacyCaller.ts',import.meta.url)));
  // This is connection plumbing, not a replacement SDK, Auth endpoint or SQL
  // implementation. The real locked SDK issues each signed HTTP request.
  await put('src/lib/supabase.ts',`import {createClient} from '@supabase/supabase-js'
const raw=JSON.parse(sessionStorage.getItem('rm-a5c-legacy-caller-session')??'null')
if(!raw||typeof raw.origin!=='string'||typeof raw.owner!=='string'||typeof raw.token!=='string')throw Error('Missing synthetic caller session')
const url=new URL(raw.origin)
if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||!url.port||url.pathname!=='/'||url.username||url.password||url.search||url.hash||
 !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(raw.owner)||!raw.token.length||raw.token.length>16384)throw Error('Only a synthetic loopback caller session is accepted')
const origin=url.origin,token:string=raw.token
export const legacyOwner:string=raw.owner
const transport:typeof fetch=async(input,init)=>{
 const source=new URL(input instanceof Request?input.url:String(input))
 if(source.origin!==origin||source.username||source.password||source.hash||!source.pathname.startsWith('/rest/v1/'))throw Error('Caller transport is loopback PostgREST only')
 const headers=new Headers(input instanceof Request?input.headers:undefined)
 new Headers(init?.headers).forEach((value,key)=>headers.set(key,value))
 if(headers.get('authorization')!=='Bearer '+token)throw Error('Caller token changed')
 const target=new URL(source);target.pathname=source.pathname.slice('/rest/v1'.length)
 return fetch(target,{
  ...(input instanceof Request?{method:input.method,body:input.body,signal:input.signal}:{}),...init,headers,
  credentials:'omit',redirect:'error',cache:'no-store',
  signal:AbortSignal.any([...(init?.signal?[init.signal]:[]),AbortSignal.timeout(15000)]),
 })
}
export const supabase=createClient(origin,'synthetic-loopback-only',{
 accessToken:async()=>token,auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
 global:{headers:{'x-akatsuki-app':'rm'},fetch:transport},
})
`);
  await put('index.html','<!doctype html><html lang="en"><meta charset="utf-8"><title>Legacy caller fixture</title><body><main><h1>Legacy caller qualification</h1><p id="caller-status" role="status">Loading the signed fixture.</p></main><script src="/akatsuki/akatsuki-client.js"></script><script src="/akatsuki/rm-adapter.js"></script><script src="/akatsuki/akatsuki-banner.js"></script><script type="module" src="/access/minimum-callers/LegacyCaller.ts"></script></body></html>\n');
  await put('lock.html','<!doctype html><meta charset="utf-8"><title>Fixture stream leader lock</title><p>Holding the existing browser leader lock for this isolated caller slice.</p>\n');
  // The unchanged minimum client gets its own modules but the same browser
  // origin. Its new outbox therefore coexists with the actual old saved work.
  reviewed=await prepareMinimumClient();await cp(reviewed.root,join(root,'reviewed'),{recursive:true,errorOnExist:true});
  await put('reviewed.html','<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Reviewed delivery fixture</title><div id="root"></div><script type="module" src="/reviewed/access/minimum-enabled/Client.tsx"></script></html>\n');
  await put('tsconfig.json',JSON.stringify({compilerOptions:{target:'ES2022',lib:['ES2022','DOM','DOM.Iterable'],module:'ESNext',moduleResolution:'Bundler',allowImportingTsExtensions:true,allowJs:true,checkJs:false,noEmit:true,skipLibCheck:true,strict:true,jsx:'react-jsx'},include:['src','access']},null,2)+'\n');
  await put('vite.config.ts',"import {defineConfig} from 'vite'\nimport react from '@vitejs/plugin-react'\nimport {resolve} from 'node:path'\nexport default defineConfig({base:'./',plugins:[react()],envDir:false,define:{__BUILD_ID__:JSON.stringify('rm-a5c-legacy-caller-fixture')},server:{host:'127.0.0.1',port:0,hmr:false},preview:{host:'127.0.0.1'},build:{rollupOptions:{input:{legacy:resolve(__dirname,'index.html'),reviewed:resolve(__dirname,'reviewed.html'),lock:resolve(__dirname,'lock.html')}}}})\n");
  await put('LEGACY-CALLER.json',JSON.stringify({phase:'RM-A5C',profile:'synthetic-loopback-only',scope:'unchanged old stream caller and SDK; reviewed signed client alongside it',
   sourcePins:pins,files,reviewedClient:JSON.parse(await readFile(join(root,'reviewed/MINIMUM-CLIENT.json'),'utf8')),
   exclusions:['full App initialization','suggester scheduler','hosted Auth','deployment'],
   authority:{productionQualified:false,fullApplicationCompatible:false,installationAuthorized:false,deploymentAllowed:false}},null,2)+'\n');
  return {workspace:root,root};
 }catch(error){await rm(root,{recursive:true,force:true});throw error;}
 finally{if(reviewed)await rm(reviewed.workspace,{recursive:true,force:true});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.slice(2).join(' ')!=='--fixture')throw Error('Use --fixture; no hosted configuration.');
 console.log((await prepareLegacyClient()).root);
}
