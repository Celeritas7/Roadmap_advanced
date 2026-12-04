// Generate a distinct disposable successor; never edit the A5A compiler,
// original runtime, original generated candidate or deployment workflow.
import {prepareClientCandidate} from '../prepare-client-candidate.mjs';
import {readFile,writeFile,cp,mkdir,mkdtemp,lstat,rename,readdir,rm} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const repo=fileURLToPath(new URL('../../',import.meta.url));
const digest=b=>createHash('sha256').update(b).digest('hex');
const replace=(s,a,b,n=1)=>{if(s.split(a).length!==n+1)throw Error('Mirror candidate predecessor changed: '+a.slice(0,80));return s.replaceAll(a,b)};
const here=name=>new URL('./'+name,import.meta.url);
async function hashes(root){
 const out={};
 async function walk(rel){
  const full=join(root,rel),st=await lstat(full);
  if(st.isSymbolicLink())throw Error('Unexpected link in candidate');
  if(st.isDirectory()){for(const name of (await readdir(full)).sort())await walk(rel?rel+'/'+name:name)}
  else{if(!st.isFile())throw Error('Unexpected candidate input');out[rel]=digest(await readFile(full))}
 }
 await walk('');return out;
}
export async function prepareMirrorVisibilityCandidate(){
 const parent=join(repo,'.staging');
 await mkdir(parent,{recursive:true});
 const st=await lstat(parent);if(!st.isDirectory()||st.isSymbolicLink())throw Error('Unsafe staging parent');
 const workspace=await mkdtemp(join(parent,'mirror-visibility-'));
 try{
  const baseline=JSON.parse(await readFile(new URL('../client/source-baseline.json',import.meta.url),'utf8'));
  for(const file of Object.keys(baseline.runtime)){
   const dest=join(workspace,file);await mkdir(dirname(dest),{recursive:true});
   await cp(join(repo,file),dest);
  }
  const predecessor=await prepareClientCandidate(workspace),root=join(workspace,'mirror-candidate');
  await cp(predecessor,root,{recursive:true,errorOnExist:true,force:false});
  const manifestPath=join(root,'CLIENT-CANDIDATE.json');
  const original=await readFile(manifestPath);
  await rename(manifestPath,join(root,'PREDECESSOR-CLIENT-CANDIDATE.json'));
  const edit=async(file,fn)=>{const path=join(root,file);await writeFile(path,fn(await readFile(path,'utf8')))};
  for(const [from,to] of [['contract.mjs','mirror-visibility-contract.mjs'],['contract.d.mts','mirror-visibility-contract.d.mts'],['MirrorVisibility.tsx','MirrorVisibility.tsx']])
   await cp(here(from),join(root,'src/store',to));
  await edit('src/App.tsx',s=>"import {MirrorVisibility} from './store/MirrorVisibility.tsx'\n"+
   replace(s,'<ClientCandidateStatus />','<ClientCandidateStatus /><MirrorVisibility />',2));
  // Add exactly one no-argument read route. The original current account,
  // transport and recovery proof remain required. No write route is relaxed.
  await edit('src/store/recovery-hold-contract.mjs',s=>replace(s,"    ready();\n    if (name === 'ga_roadmap_edit_tasks') {",
   "    ready();\n    if (name === 'ga_roadmap_mirror_visibility') {request(args, []);return proof();}\n    if (name === 'ga_roadmap_edit_tasks') {"));
  await edit('vite.config.ts',s=>replace(s,'RM-A5A-','RM-A5B-MIRROR-'));
  const manifest={phase:'RM-A5B',profile:'synthetic-loopback-only',predecessorManifestSha256:digest(original),
   companion:'d11e95ea77c42dfb2ef7e83ae17d1e4f3e387e8a',route:'ga_roadmap_mirror_visibility',authority:{
    productionQualified:false,installationAuthorized:false,admissionEnabled:false,mutationAllowed:false,deploymentAllowed:false},
   files:await hashes(root)};
  await writeFile(join(root,'MIRROR-CANDIDATE.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
  return {workspace,root};
 }catch(e){await rm(workspace,{recursive:true,force:true});throw e}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.slice(2).join(' ')!=='--fixture')throw Error('Use --fixture; no hosted target.');
 console.log((await prepareMirrorVisibilityCandidate()).root);
}
