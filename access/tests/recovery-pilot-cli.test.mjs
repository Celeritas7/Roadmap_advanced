import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,chmod,lstat,readdir,symlink,link,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {MAX_INPUT_BYTES} from '../acceptance/rm-a4d2e-pilot-cli.mjs';
import {PILOT_SOURCE_PINS,PILOT_PLAN_PROTOCOL,PILOT_EVIDENCE_PROTOCOL} from '../acceptance/rm-a4d2e-pilot-plan.mjs';

const cli=fileURLToPath(new URL('../acceptance/rm-a4d2e-pilot-cli.mjs',import.meta.url));
const privateValue='PRIVATE_TEST_ONLY_OWNER_AND_TITLE_9e7d64';
const authority=['authorized','executionAllowed','hostedExecutionAllowed','productionQualified',
 'activationAllowed','sourceIdentityEstablished','independentCreationProof'];
const run=(args,options={})=>new Promise((resolve,reject)=>execFile(process.execPath,[cli,...args],{timeout:15000,maxBuffer:32768,...options},(error,stdout,stderr)=>{
 if(error&&(typeof error.code!=='number'||error.signal))return reject(error);
 resolve({code:error?.code??0,stdout,stderr});
}));
const args=(paths,output)=>['--manifest',paths.manifest,'--evidence',paths.evidence,'--output-dir',output];
async function inputs(base,{manifest={private_note:privateValue},evidence=null}={}){
 const paths={manifest:join(base,'manifest.json'),evidence:join(base,'current-evidence.json')};
 await writeFile(paths.manifest,JSON.stringify(manifest),{mode:0o600});
 await writeFile(paths.evidence,JSON.stringify(evidence),{mode:0o600});return paths;
}
async function workspace(work){
 const base=await mkdtemp(join(tmpdir(),'rm-a4d2e-cli-'));await chmod(base,0o700);
 try{return await work(base)}finally{await rm(base,{recursive:true,force:true})}
}
async function absent(path){await assert.rejects(lstat(path),error=>error.code==='ENOENT')}
function sanitized(result,...values){
 for(const value of [privateValue,...values])assert.equal((result.stdout+result.stderr).includes(value),false,'CLI leaked a private value or path');
 assert.doesNotMatch(result.stderr,/\n\s+at |SyntaxError|file:\/\//);
}
async function blockedReport(base,output){
 const paths=await inputs(base),result=await run(args(paths,output));
 assert.equal(result.code,2,result.stderr);assert.equal(result.stderr,'');sanitized(result,base);
 const text=await readFile(join(output,'pilot-plan.json'),'utf8'),report=JSON.parse(text);
 assert.equal(report.protocol,'rm-a4d2e-pilot-result-v1');assert.equal(report.ready,false);
 assert.equal(report.operation,null);assert.ok(report.blockers.length>0);
 for(const field of authority)assert.equal(report[field],false,field);
 assert.equal(text.includes(privateValue),false);
 return {paths,result,report};
}

// Complete synthetic envelopes exercise the CLI boundary only. Opaque fixture
// digests do not claim provenance, source identity, or database qualification.
function syntheticPlan(){
 const id=n=>'ae2e0000-0000-4000-8000-'+String(n).padStart(12,'0'),stamp=new Date(Date.now()-1000).toISOString();
 const owner=id(1),candidate=id(2),anchor=id(3),roots=[10,11,12,13].map(id),others=Array.from({length:68},(_,i)=>id(100+i));
 const address={board_id:'synthetic-board',item_key:'synthetic:item',sub_id:'original',opaque:{version:1}};
 const scope={owner_id:owner,candidate_id:candidate,anchor_id:anchor,link_id:id(4),source_seq:'1',source_address:JSON.stringify(address)};
 const pins={...PILOT_SOURCE_PINS,catalog_digest:'a'.repeat(64),dependency_digest:'b'.repeat(64)};
 const row=(table,value,digest='c'.repeat(64))=>({table,columns:Object.keys(value),before_image:JSON.stringify(value),row_digest:digest});
 const task=(taskId,parent,kind='task')=>row('public.roadmap_tasks',{id:taskId,user_id:owner,parent_id:parent,title:privateValue,
  kind,position:0,expanded:true,tags:kind==='task'?['wf']:[],done:false,streak:0,streak_day:null,created_at:stamp,updated_at:stamp});
 const evidence={protocol:PILOT_EVIDENCE_PROTOCOL,captured_at:stamp,complete:true,scope,pins,witness_digest:'d'.repeat(64),
  candidate:task(candidate,roots[0]),anchor:task(anchor,roots[0]),roots:roots.map(root=>task(root,null,'group')),ancestors:[],retained_rows:[],
  link:row('public.akatsuki_links',{id:id(4),user_id:owner,a_app:'wf',a_addr:address,a_clock:'synthetic-clock',b_app:'rm',b_addr:{id:anchor},
   kind:'task.upsert',seq:1,orphaned_at:null}),
  source_event:row('public.akatsuki_requests',{seq:1,user_id:owner,from_app:'wf',to_app:'rm',kind:'task.upsert',src_addr:address,
   src_clock:'synthetic-clock',payload:{title:privateValue},status:'delivered',reply:null,reply_seq:null,created_at:stamp,delivered_at:stamp}),
  hold:null,projection:{owner_id:owner,qualified:false,revision:'e'.repeat(64),records:[
   {task_id:candidate,state:'unresolved',row_digest:'c'.repeat(64)},
   {task_id:anchor,state:'unresolved',row_digest:'c'.repeat(64)},
   ...others.map(task_id=>({task_id,state:'unresolved',row_digest:'f'.repeat(64)}))]},
  inventory:{task_count:612,authoritative_link_count:241,unlinked_candidate_count:69,root_ids:roots,other_candidate_ids:others,task_set_digest:'1'.repeat(64)},
  coverage:{owner_verified:true,catalog_qualified:true,dependency_scope_complete:true,candidate_references:[],foreign_references:[],unknown_dependencies:[],source_conflicts:[]}};
 const manifest={protocol:PILOT_PLAN_PROTOCOL,environment:'synthetic-disposable',scope,pins,
  origin:{status:'unresolved',independent_creation_receipt:null},reviewed_revision:evidence.projection.revision,
  reviewed_witness_digest:evidence.witness_digest,reviewed_evidence:structuredClone(evidence),
  decision:{kind:'preserve-only',decision_id:id(5),hold_decision_id:null,review_ref:privateValue,reviewed_at:stamp,review_state:'reviewed-for-planning'}};
 return {manifest,evidence};
}

test('offline CLI writes only a new private blocked report without disclosing input values',async()=>workspace(async base=>{
 const output=join(base,'new-plan');await blockedReport(base,output);
 assert.equal((await lstat(output)).mode&0o7777,0o700);
 const file=await lstat(join(output,'pilot-plan.json'));
 assert.equal(file.mode&0o7777,0o600);assert.equal(file.nlink,1);
 assert.deepEqual(await readdir(output),['pilot-plan.json']);
}));

test('a consistent synthetic plan stays non-authorizing and keeps its inert descriptor inside the private report',async()=>workspace(async base=>{
 const example=syntheticPlan(),paths=await inputs(base,example),output=join(base,'review-only-plan');
 const result=await run(args(paths,output));assert.equal(result.code,0,result.stderr);
 assert.equal(result.stderr,'');sanitized(result,base,example.manifest.scope.owner_id,example.manifest.scope.candidate_id);
 const report=JSON.parse(await readFile(join(output,'pilot-plan.json'),'utf8'));
 assert.equal(report.ready,true);assert.deepEqual(report.blockers,[]);
 for(const field of authority)assert.equal(report[field],false,field);
 assert.deepEqual(report.operation,{kind:'preserve-only',routine:'ga_private.rm_hold_preserve',args:[
  example.manifest.scope.owner_id,example.manifest.scope.candidate_id,example.manifest.decision.decision_id,
  example.evidence.candidate.row_digest,privateValue]});
 assert.equal((await lstat(output)).mode&0o7777,0o700);
 assert.equal((await lstat(join(output,'pilot-plan.json'))).mode&0o7777,0o600);
}));

test('private immediate output parent is accepted beneath permissive ancestors',async()=>workspace(async base=>{
 const publicParent=join(base,'workspace-parent'),privateParent=join(publicParent,'private');
 await mkdir(publicParent,{mode:0o755});await chmod(publicParent,0o755);
 await mkdir(privateParent,{mode:0o700});
 await blockedReport(privateParent,join(privateParent,'new-plan'));
}));

test('existing output directory or file is never replaced or cleaned',async()=>workspace(async base=>{
 const paths=await inputs(base),directory=join(base,'existing-directory'),file=join(base,'existing-file');
 await mkdir(directory,{mode:0o700});await writeFile(join(directory,'pilot-plan.json'),'original private report',{mode:0o600});
 await writeFile(file,'original private file',{mode:0o600});
 for(const output of [directory,file]){
  const result=await run(args(paths,output));assert.equal(result.code,1);assert.match(result.stderr,/OUTPUT_EXISTS/);sanitized(result,base);
 }
 assert.equal(await readFile(join(directory,'pilot-plan.json'),'utf8'),'original private report');
 assert.equal(await readFile(file,'utf8'),'original private file');
}));

test('symlink output and every symlink parent are refused without touching their targets',async()=>workspace(async base=>{
 const paths=await inputs(base),target=join(base,'target'),alias=join(base,'alias');
 await mkdir(target,{mode:0o700});await writeFile(join(target,'sentinel'),'retained',{mode:0o600});await symlink(target,alias);
 for(const output of [alias,join(alias,'new-plan')]){
  const result=await run(args(paths,output));assert.equal(result.code,1);sanitized(result,base);
 }
 assert.deepEqual(await readdir(target),['sentinel']);assert.equal(await readFile(join(target,'sentinel'),'utf8'),'retained');
 assert.equal((await lstat(alias)).isSymbolicLink(),true);
}));

test('ordinary and linked Git worktree ancestors reject even ignored private output locations',async()=>workspace(async base=>{
 const paths=await inputs(base);
 for(const kind of ['ordinary','linked']){
  const repository=join(base,kind),nested=join(repository,'ignored-private');await mkdir(repository,{mode:0o700});
  if(kind==='ordinary')await mkdir(join(repository,'.git'),{mode:0o700});
  else await writeFile(join(repository,'.git'),'gitdir: /synthetic/private/worktrees/linked\n',{mode:0o600});
  await mkdir(nested,{mode:0o700});const output=join(nested,'new-plan');
  const result=await run(args(paths,output));assert.equal(result.code,1);assert.match(result.stderr,/OUTPUT_IN_GIT/);sanitized(result,base);
  await absent(output);
 }
 const output=join(dirname(dirname(dirname(cli))),'private-plan-must-not-exist');
 const result=await run(args(paths,output));assert.equal(result.code,1);assert.match(result.stderr,/OUTPUT_IN_GIT/);await absent(output);
}));

test('a symlink alias into a Git worktree cannot create a report',async()=>workspace(async base=>{
 const paths=await inputs(base),repository=join(base,'repository'),nested=join(repository,'private'),alias=join(base,'outside-alias');
 await mkdir(repository,{mode:0o700});await mkdir(join(repository,'.git'),{mode:0o700});await mkdir(nested,{mode:0o700});
 await symlink(nested,alias);
 const result=await run(args(paths,join(alias,'new-plan')));assert.equal(result.code,1);sanitized(result,base);
 await absent(join(nested,'new-plan'));
}));

test('bare Git metadata ancestry is refused',async()=>workspace(async base=>{
 const paths=await inputs(base),repository=join(base,'bare');await mkdir(repository,{mode:0o700});
 await writeFile(join(repository,'HEAD'),'ref: refs/heads/main\n',{mode:0o600});
 await mkdir(join(repository,'objects'),{mode:0o700});await mkdir(join(repository,'refs'),{mode:0o700});
 const output=join(repository,'new-plan'),result=await run(args(paths,output));
 assert.equal(result.code,1);assert.match(result.stderr,/OUTPUT_IN_GIT/);await absent(output);
}));

test('custom Git environments cannot conceal a worktree without a marker',async()=>workspace(async base=>{
 const paths=await inputs(base),output=join(base,'new-plan');
 for(const key of ['GIT_WORK_TREE','GIT_DIR','GIT_COMMON_DIR']){
  const result=await run(args(paths,output),{env:{...process.env,[key]:base}});
  assert.equal(result.code,1);assert.match(result.stderr,/GIT_ENVIRONMENT_UNSUPPORTED/);sanitized(result,base);await absent(output);
 }
}));

test('permissive existing output parents and missing parents are refused',async()=>workspace(async base=>{
 const paths=await inputs(base),parent=join(base,'permissive');await mkdir(parent,{mode:0o755});await chmod(parent,0o755);
 const output=join(parent,'new-plan'),result=await run(args(paths,output));
 assert.equal(result.code,1);assert.match(result.stderr,/OUTPUT_PARENT_NOT_PRIVATE/);await absent(output);sanitized(result,base);
 const missing=join(base,'missing-parent'),second=await run(args(paths,join(missing,'new-plan')));
 assert.equal(second.code,1);await absent(missing);sanitized(second,base);
}));

test('relative paths, traversal, duplicate flags and executable options fail with sanitized usage errors',async()=>workspace(async base=>{
 const paths=await inputs(base),output=join(base,'new-plan');
 const invalid=[
  args(paths,'relative-output'),args(paths,base+'/hidden/../new-plan'),args(paths,base+'//new-plan'),
  args(paths,base+'/new-plan/'),args(paths,base+'/new\nprivate-plan'),
  ['--manifest',paths.manifest,'--manifest',paths.evidence,'--output-dir',output],
  [...args(paths,output),'--apply',privateValue],['--execute',privateValue],['--help',privateValue]
 ];
 for(const input of invalid){const result=await run(input);assert.equal(result.code,1);sanitized(result,base)}
 await absent(output);await absent(join(base,'hidden'));
}));

test('unreadable shapes, nonprivate inputs and symlink inputs never create an output',async()=>workspace(async base=>{
 const paths=await inputs(base),output=join(base,'new-plan');
 await chmod(paths.manifest,0o644);
 let result=await run(args(paths,output));assert.equal(result.code,1);assert.match(result.stderr,/INPUT_NOT_PRIVATE/);await absent(output);
 await chmod(paths.manifest,0o600);
 const alias=join(base,'manifest-alias.json');await symlink(paths.manifest,alias);
 result=await run(args({...paths,manifest:alias},output));assert.equal(result.code,1);await absent(output);sanitized(result,base);
 result=await run(args({...paths,evidence:base},output));assert.equal(result.code,1);assert.match(result.stderr,/INPUT_NOT_PRIVATE/);await absent(output);
 const parentAlias=join(base,'parent-alias');await symlink(base,parentAlias);
 result=await run(args({...paths,manifest:join(parentAlias,'manifest.json')},output));assert.equal(result.code,1);await absent(output);
}));

test('hard-linked, malformed and oversized private inputs fail without echoing their contents',async()=>workspace(async base=>{
 const paths=await inputs(base),output=join(base,'new-plan'),alias=join(base,'hardlink.json');
 await link(paths.manifest,alias);
 let result=await run(args(paths,output));assert.equal(result.code,1);assert.match(result.stderr,/INPUT_NOT_PRIVATE/);await absent(output);
 await rm(alias);await writeFile(paths.manifest,'{"private":"'+privateValue+'"', {mode:0o600});
 result=await run(args(paths,output));assert.equal(result.code,1);assert.match(result.stderr,/INPUT_INVALID_JSON/);sanitized(result,base);await absent(output);
 await writeFile(paths.manifest,Buffer.from([0xff,0xfe,0xfd]));
 result=await run(args(paths,output));assert.equal(result.code,1);assert.match(result.stderr,/INPUT_INVALID_JSON/);await absent(output);
 await writeFile(paths.manifest,Buffer.alloc(MAX_INPUT_BYTES+1,0x20));
 result=await run(args(paths,output));assert.equal(result.code,1);assert.match(result.stderr,/INPUT_TOO_LARGE/);sanitized(result,base);await absent(output);
}));

test('competing creators cannot overwrite a complete planning report',async()=>workspace(async base=>{
 const paths=await inputs(base),output=join(base,'one-plan');
 const results=await Promise.all([run(args(paths,output)),run(args(paths,output))]);
 assert.deepEqual(results.map(result=>result.code).sort(),[1,2]);
 for(const result of results)sanitized(result,base);
 const report=JSON.parse(await readFile(join(output,'pilot-plan.json'),'utf8'));
 assert.equal(report.ready,false);for(const field of authority)assert.equal(report[field],false);
 assert.deepEqual(await readdir(output),['pilot-plan.json']);assert.equal((await lstat(join(output,'pilot-plan.json'))).mode&0o7777,0o600);
}));

test('help remains synthetic and the CLI has no network, SQL client, or command adapter',async()=>{
 const result=await run(['--help']);assert.equal(result.code,0);assert.equal(result.stderr,'');
 assert.match(result.stdout,/No action is authorized or executed/);assert.match(result.stdout,/Exit 2/);
 const source=await readFile(cli,'utf8');
 assert.doesNotMatch(source,/(?:from|import\()\s*['"](?:node:)?(?:child_process|http|https|net|tls|dns|pg|postgres|@supabase\/)/);
 assert.doesNotMatch(source,/\bfetch\s*\(|\bexecFile\s*\(|\bspawn\s*\(/);
});
