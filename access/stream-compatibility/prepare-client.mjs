// Compose a new loopback-only candidate. Never rewrite a predecessor compiler,
// source manifest or deployment path.
import {prepareMirrorVisibilityCandidate} from '../mirror-visibility/prepare.mjs';
import {pinnedSource} from './prepare.mjs';
import {readFile,writeFile,cp,lstat,readdir,rename,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const hash=b=>createHash('sha256').update(b).digest('hex');
function replace(s,a,b,n=1){if(s.split(a).length!==n+1)throw Error('Stream candidate predecessor changed: '+a.slice(0,80));return s.replaceAll(a,b)}
async function hashes(root){
 const out={};
 async function walk(rel){const full=join(root,rel),st=await lstat(full);
  if(st.isSymbolicLink())throw Error('Unexpected link in stream candidate');
  if(st.isDirectory()){for(const name of (await readdir(full)).sort())await walk(rel?rel+'/'+name:name)}
  else{if(!st.isFile())throw Error('Unexpected stream candidate input');out[rel]=hash(await readFile(full))}
 }
 await walk('');return out;
}
export async function prepareStreamCandidate(){
 await Promise.all(['mirror-visibility/prepare.mjs','staging/mirror-contract.ts','client/account-lifecycle.ts'].map(pinnedSource));
 const {workspace,root:prior}=await prepareMirrorVisibilityCandidate(),root=join(workspace,'stream-candidate');
 try{
  await cp(prior,root,{recursive:true,errorOnExist:true,force:false});
  const original=await readFile(join(root,'MIRROR-CANDIDATE.json'));
  await rename(join(root,'MIRROR-CANDIDATE.json'),join(root,'PREDECESSOR-MIRROR-CANDIDATE.json'));
  let adapter=await readFile(new URL('./client.ts',import.meta.url),'utf8');
  // The predecessor's generated mirror controller deliberately blocks opaque
  // prepare. Keep it unchanged; this distinct copy still passes every exact
  // event through the account/current-view and server transport guards.
  await writeFile(join(root,'src/store/reviewed-stream-mirror-contract.ts'),await pinnedSource('staging/mirror-contract.ts'));
  adapter=replace(adapter,"'../staging/mirror-contract.ts'","'./reviewed-stream-mirror-contract.ts'");
  adapter=replace(adapter,"'../client/account-lifecycle.ts'","'../lib/account-lifecycle.ts'");
  await writeFile(join(root,'src/store/reviewed-stream-client.ts'),adapter);
  await cp(new URL('./StreamDelivery.tsx',import.meta.url),join(root,'src/store/StreamDelivery.tsx'));
  const edit=async(file,fn)=>{const path=join(root,file);await writeFile(path,fn(await readFile(path,'utf8')))};
  await edit('src/App.tsx',s=>"import {StreamDelivery} from './store/StreamDelivery.tsx'\n"+replace(s,'<MirrorVisibility />','<MirrorVisibility /><StreamDelivery />',2));
  // No new generic native write route. The exact sequence endpoints retain
  // the account/current-view proof and independently checked server authority.
  await edit('src/store/recovery-hold-contract.mjs',s=>replace(s,
   "    if (name === 'ga_roadmap_mirror_visibility') {request(args, []);return proof();}",
   "    if (name === 'ga_roadmap_mirror_visibility' || name === 'ga_roadmap_stream_next') {request(args, []);return proof();}\n"+
   "    if (name === 'ga_roadmap_receive_task_event' || name === 'ga_roadmap_ack_task_event') {\n"+
   "      request(args, ['p_seq']);requireValue(Number.isSafeInteger(args.p_seq)&&args.p_seq>0, 'RM_HOLD_RPC_UNSUPPORTED');return proof();\n    }"));
  await edit('vite.config.ts',s=>replace(s,'RM-A5B-MIRROR-','RM-A5B-STREAM-'));
  const manifest={phase:'RM-A5B',profile:'synthetic-loopback-only',predecessorManifestSha256:hash(original),
   routes:['ga_roadmap_stream_next','ga_roadmap_receive_task_event','ga_roadmap_ack_task_event'],
   authority:{productionQualified:false,installationAuthorized:false,admissionEnabled:false,deploymentAllowed:false},
   files:await hashes(root)};
  await writeFile(join(root,'STREAM-CANDIDATE.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
  return {workspace,root};
 }catch(error){await rm(workspace,{recursive:true,force:true});throw error}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.slice(2).join(' ')!=='--fixture')throw Error('Use --fixture; no hosted target.');
 console.log((await prepareStreamCandidate()).root);
}
