import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,chmod,lstat,readdir,symlink,link,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {MAX_INPUT_BYTES,MAX_REPORT_BYTES,MAX_JSON_DEPTH,MAX_JSON_NODES} from '../acceptance/rm-a4d3-reconciliation-cli.mjs';
import {RECONCILIATION_SOURCE_PINS,RECONCILIATION_PLAN_PROTOCOL,RECONCILIATION_EVIDENCE_PROTOCOL} from '../acceptance/rm-a4d3-reconciliation-plan.mjs';

const cli=fileURLToPath(new URL('../acceptance/rm-a4d3-reconciliation-cli.mjs',import.meta.url));
const privateValue='PRIVATE_TEST_ONLY_OWNER_AND_TITLE_9e7d64';
const authority=['authorized','executionAllowed','hostedExecutionAllowed','productionQualified',
 'activationAllowed','sourceIdentityEstablished','pairAdoptionAllowed','receiptSynthesisAllowed',
 'admissionEnabled','checkedPairsEstablished'];
const run=(args,{program=cli,...options}={})=>new Promise((resolve,reject)=>execFile(process.execPath,[program,...args],{timeout:15000,maxBuffer:32768,...options},(error,stdout,stderr)=>{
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
 const base=await mkdtemp(join(tmpdir(),'rm-a4d3-cli-'));await chmod(base,0o700);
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
 const text=await readFile(join(output,'reconciliation-review.json'),'utf8'),report=JSON.parse(text);
 assert.equal(report.protocol,'rm-a4d3-reconciliation-result-v1');assert.equal(report.ready,false);
 assert.equal(Object.hasOwn(report,'operation'),false);assert.ok(report.blockers.length>0);
 assert.equal(report.evidenceReady,false);assert.equal(report.reviewComplete,false);
 assert.deepEqual(report.mappings,[]);assert.deepEqual(report.dispositions,[]);
 for(const field of authority)assert.equal(report[field],false,field);
 assert.equal(text.includes(privateValue),false);
 return {paths,result,report};
}

// Synthetic owner-wide fixture; opaque digests exercise binding only.
// No fixture value claims PostgreSQL provenance or real historical receipts.
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const hash='a'.repeat(64),clone=value=>structuredClone(value);
const image=(table,row)=>({table,columns:Object.keys(row),before_image:JSON.stringify(row),row_digest:hash});
function syntheticReview(at=Date.now()){
 const owner=uuid(1),created=new Date(at-2000).toISOString(),captured=new Date(at-1000).toISOString(),reviewed=new Date(at-500).toISOString();
 const roots=[1001,1002,1003,1004].map(uuid),linked=Array.from({length:241},(_,i)=>uuid(2001+i)),candidates=Array.from({length:69},(_,i)=>uuid(3001+i)),ordinary=Array.from({length:298},(_,i)=>uuid(4001+i));
 const tasks=[...roots,...linked,...candidates,...ordinary].map((id,i)=>image('public.roadmap_tasks',{
  id,user_id:owner,parent_id:i<4?null:roots[i%4],title:'Synthetic task '+i,kind:i<4?'group':'task',position:i,expanded:true,
  tags:i>=4&&i<314?['wf']:[],done:false,streak:0,streak_day:null,created_at:created,updated_at:created,
 }));
 const source_events=linked.map((taskId,i)=>image('public.akatsuki_requests',{
  seq:8000000001+i,user_id:owner,from_app:'wf',to_app:'rm',kind:'task.upsert',src_addr:{board_id:'synthetic',item_key:'study:fixture',sub_id:'item-'+i,opaque:{origin:privateValue}},
  src_clock:'opaque-'+i,payload:{title:'Source '+i,done:false},status:'delivered',reply:null,reply_seq:null,created_at:created,delivered_at:created,idempotency_key:'synthetic-source-'+i,
 }));
 const links=linked.map((taskId,i)=>{const event=JSON.parse(source_events[i].before_image);return image('public.akatsuki_links',{
  id:uuid(5001+i),user_id:owner,a_app:'wf',a_addr:event.src_addr,a_clock:event.src_clock,b_app:'rm',b_addr:{id:taskId},kind:'task.upsert',seq:event.seq,orphaned_at:null,
 })});
 const pins={...RECONCILIATION_SOURCE_PINS,catalog_digest:hash,dependency_digest:hash};
 const evidence={protocol:RECONCILIATION_EVIDENCE_PROTOCOL,captured_at:captured,complete:true,owner_id:owner,pins,witness_digest:hash,
  inventory:{task_ids:tasks.map(t=>JSON.parse(t.before_image).id),link_ids:links.map(t=>JSON.parse(t.before_image).id),candidate_ids:candidates,root_ids:roots,task_set_digest:hash},
  rows:{tasks,links,source_events,completion_events:[],mirror_pairs:[],mirror_receipts:[],hub_received:[],hub_acknowledged:[],done_requests:[],done_aliases:[],done_receipts:[],hold_decisions:[],retained_rows:[]},
  projection:{owner_id:owner,qualified:false,revision:hash,records:[...linked,...candidates].map(task_id=>({task_id,state:'unresolved',row_digest:hash}))},
  admission:{mirror_enabled:false,hub_enabled:false,completion_enabled:false},coverage:{owner_verified:true,catalog_qualified:true,dependency_scope_complete:true,source_history_complete:true,completion_history_complete:true,foreign_references:[],unknown_dependencies:[],source_conflicts:[]},
 };
 const manifest={protocol:RECONCILIATION_PLAN_PROTOCOL,environment:'synthetic-disposable',owner_id:owner,pins:clone(pins),reviewed_revision:hash,reviewed_witness_digest:hash,reviewed_evidence:clone(evidence),
  link_reviews:links.map((l,i)=>({link_id:uuid(5001+i),task_id:linked[i],original_event_seq:String(8000000001+i),latest_event_seq:String(8000000001+i),review_id:uuid(6001+i),review_ref:'synthetic-individual-link-'+i,reviewed_at:reviewed,review_state:'reviewed-for-planning'})),
  dispositions:candidates.map((task_id,i)=>({task_id,state:'unresolved',hold_decision_id:null,review_id:uuid(7001+i),review_ref:'synthetic-individual-candidate-'+i,reviewed_at:reviewed,review_state:'reviewed-for-planning'})),
 };
 return {manifest,evidence,now:at};
}

test('offline CLI writes only a new private blocked report without disclosing input values',async()=>workspace(async base=>{
 const output=join(base,'new-plan');await blockedReport(base,output);
 assert.equal((await lstat(output)).mode&0o7777,0o700);
 const file=await lstat(join(output,'reconciliation-review.json'));
 assert.equal(file.mode&0o7777,0o600);assert.equal(file.nlink,1);
 assert.deepEqual(await readdir(output),['reconciliation-review.json']);
}));

test('a complete synthetic review saves241 private mappings and69 dispositions while every admission gap remains',async()=>workspace(async base=>{
 const example=syntheticReview(),paths=await inputs(base,example),output=join(base,'complete-private-review');
 const result=await run(args(paths,output));assert.equal(result.code,0,result.stderr);assert.equal(result.stderr,'');
 sanitized(result,base,example.manifest.owner_id,example.manifest.link_reviews[0].task_id);
 const text=await readFile(join(output,'reconciliation-review.json'),'utf8'),report=JSON.parse(text);
 assert.equal(report.ready,true);assert.equal(report.evidenceReady,true);assert.equal(report.reviewComplete,true);
 assert.deepEqual(report.blockers,[]);assert.equal(Object.hasOwn(report,'operation'),false);
 assert.equal(report.mappings.length,241);assert.equal(report.dispositions.length,69);
 assert.equal(report.counts.tasks,612);assert.equal(report.counts.legacyLinks,241);assert.equal(report.counts.mappingsPrepared,241);
 assert.equal(report.counts.dispositionReviews,69);assert.equal(report.counts.unresolvedCandidates,69);
 assert.equal(report.counts.existingPairs,0);assert.equal(report.counts.originalReceiveReceipts,0);assert.equal(report.counts.originalAckReceipts,0);
 assert.ok(report.mappings.every(row=>row.mappingPrepared===true&&row.existing_pair===null));
 assert.ok(report.dispositions.every(row=>row.reviewedForPlanning===true&&row.state==='unresolved'&&row.hold_decision_id===null));
 for(const code of ['ADMISSION_DISABLED','CHECKED_PAIR_MISSING','ORIGINAL_RECEIVE_MISSING','ORIGINAL_ACK_MISSING','UNPAIRED_CANDIDATES'])
  assert.ok(report.admissionBlockers.some(blocker=>blocker.code===code),code);
 for(const field of authority)assert.equal(report[field],false,field);
 assert.ok(text.includes(privateValue),'full private source JSON belongs only in the private report');
 assert.equal((await lstat(output)).mode&0o7777,0o700);
 assert.equal((await lstat(join(output,'reconciliation-review.json'))).mode&0o7777,0o600);
 assert.equal(await readFile(paths.manifest,'utf8'),JSON.stringify(example.manifest));
 assert.equal(await readFile(paths.evidence,'utf8'),JSON.stringify(example.evidence));
}));

test('an honest owner-wide draft saves a blocked report with no invented mappings or dispositions',async()=>workspace(async base=>{
 const manifest={protocol:'rm-a4d3-reconciliation-plan-v1',environment:'private-draft',owner_id:null,
  pins:{roadmap_commit:'32db85d710701d9be2d032d19d83eca05dc8db30',
   commonplace_commit:'335f347f43e8e9760ef5bd9bd6528b612a9bbb14',catalog_digest:null,dependency_digest:null},
  reviewed_revision:null,reviewed_witness_digest:null,reviewed_evidence:null,link_reviews:[],dispositions:[]};
 const paths=await inputs(base,{manifest,evidence:null}),output=join(base,'incomplete-review');
 const result=await run(args(paths,output));assert.equal(result.code,2,result.stderr);sanitized(result,base);
 const report=JSON.parse(await readFile(join(output,'reconciliation-review.json'),'utf8'));
 assert.equal(report.ready,false);assert.equal(report.evidenceReady,false);assert.equal(report.reviewComplete,false);
 assert.ok(report.blockers.length>0);assert.deepEqual(report.mappings,[]);assert.deepEqual(report.dispositions,[]);
 assert.equal(Object.hasOwn(report,'operation'),false);for(const field of authority)assert.equal(report[field],false,field);
 assert.equal(await readFile(paths.manifest,'utf8'),JSON.stringify(manifest));
 assert.equal(await readFile(paths.evidence,'utf8'),'null');
}));

test('owner-wide input above the previous 8 MiB ceiling remains bounded and can save a blocked draft',async()=>workspace(async base=>{
 const paths=await inputs(base),output=join(base,'large-incomplete-review');
 const manifest={private_note:privateValue+' '.repeat(8*1024*1024)};
 await writeFile(paths.manifest,JSON.stringify(manifest));
 assert.ok((await lstat(paths.manifest)).size>8*1024*1024);
 const result=await run(args(paths,output));assert.equal(result.code,2,result.stderr);sanitized(result,base);
 const report=JSON.parse(await readFile(join(output,'reconciliation-review.json'),'utf8'));
 assert.equal(report.ready,false);assert.equal(report.evidenceReady,false);assert.deepEqual(report.mappings,[]);
 for(const field of authority)assert.equal(report[field],false,field);
}));

test('duplicate JSON keys, including escaped aliases and nested evidence, are refused before assessment',async()=>workspace(async base=>{
 const paths=await inputs(base),output=join(base,'ambiguous-review');
 for(const text of [
  '{"private_note":"'+privateValue+'","private_note":"overridden"}',
  '{"private_note":"'+privateValue+'","\\u0070rivate_note":"overridden"}',
  '{"reviewed_evidence":{"owner":"'+privateValue+'","owner":null}}'
 ]){
  await writeFile(paths.manifest,text);
  const result=await run(args(paths,output));assert.equal(result.code,1);assert.match(result.stderr,/INPUT_JSON_DUPLICATE_KEY/);
  sanitized(result,base);await absent(output);
 }
}));

test('bounded parsing refuses excessive nesting and token counts without stack errors or private output',async()=>workspace(async base=>{
 const paths=await inputs(base),output=join(base,'over-complex-review');
 for(const text of [
  '['.repeat(MAX_JSON_DEPTH+1)+JSON.stringify(privateValue)+']'.repeat(MAX_JSON_DEPTH+1),
  '['+'null,'.repeat(MAX_JSON_NODES)+JSON.stringify(privateValue)+']'
 ]){
  await writeFile(paths.manifest,text);
  const result=await run(args(paths,output));assert.equal(result.code,1);assert.match(result.stderr,/INPUT_JSON_COMPLEXITY/);
  sanitized(result,base);await absent(output);
 }
}));

test('quoted row JSON and repeated keys in separate objects do not become false duplicate or depth errors',async()=>workspace(async base=>{
 const nestedText='{'.repeat(MAX_JSON_DEPTH+1)+'"same":"'+privateValue+'","same":null'+']'.repeat(MAX_JSON_DEPTH+1);
 const paths=await inputs(base,{manifest:{rows:[{before_image:nestedText},{before_image:nestedText}]}}),output=join(base,'quoted-review');
 const result=await run(args(paths,output));assert.equal(result.code,2,result.stderr);sanitized(result,base);
 assert.equal(JSON.parse(await readFile(join(output,'reconciliation-review.json'),'utf8')).ready,false);
}));

test('private immediate output parent is accepted beneath permissive ancestors',async()=>workspace(async base=>{
 const publicParent=join(base,'workspace-parent'),privateParent=join(publicParent,'private');
 await mkdir(publicParent,{mode:0o755});await chmod(publicParent,0o755);
 await mkdir(privateParent,{mode:0o700});
 await blockedReport(privateParent,join(privateParent,'new-plan'));
}));

test('existing output directory or file is never replaced or cleaned',async()=>workspace(async base=>{
 const paths=await inputs(base),directory=join(base,'existing-directory'),file=join(base,'existing-file');
 await mkdir(directory,{mode:0o700});await writeFile(join(directory,'reconciliation-review.json'),'original private report',{mode:0o600});
 await writeFile(file,'original private file',{mode:0o600});
 for(const output of [directory,file]){
  const result=await run(args(paths,output));assert.equal(result.code,1);assert.match(result.stderr,/OUTPUT_EXISTS/);sanitized(result,base);
 }
 assert.equal(await readFile(join(directory,'reconciliation-review.json'),'utf8'),'original private report');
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
  const result=await run(args(paths,output));assert.equal(result.code,1);assert.match(result.stderr,/PATH_IN_GIT/);sanitized(result,base);
  await absent(output);
 }
 const output=join(dirname(dirname(dirname(cli))),'private-plan-must-not-exist');
 const result=await run(args(paths,output));assert.equal(result.code,1);assert.match(result.stderr,/PATH_IN_GIT/);await absent(output);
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
 assert.equal(result.code,1);assert.match(result.stderr,/PATH_IN_GIT/);await absent(output);
}));

test('private input files inside a Git worktree are refused without creating the external report',async()=>workspace(async base=>{
 const repository=join(base,'repository');await mkdir(repository,{mode:0o700});
 await mkdir(join(repository,'.git'),{mode:0o700});
 const paths=await inputs(repository),output=join(base,'external-review');
 const result=await run(args(paths,output));assert.equal(result.code,1);assert.match(result.stderr,/PATH_IN_GIT/);
 sanitized(result,base);await absent(output);
 assert.equal(await readFile(paths.manifest,'utf8'),JSON.stringify({private_note:privateValue}));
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

test('competing creators cannot overwrite a complete private reconciliation report',async()=>workspace(async base=>{
 const paths=await inputs(base),output=join(base,'one-plan');
 const results=await Promise.all([run(args(paths,output)),run(args(paths,output))]);
 assert.deepEqual(results.map(result=>result.code).sort(),[1,2]);
 for(const result of results)sanitized(result,base);
 const report=JSON.parse(await readFile(join(output,'reconciliation-review.json'),'utf8'));
 assert.equal(report.ready,false);for(const field of authority)assert.equal(report[field],false);
 assert.deepEqual(await readdir(output),['reconciliation-review.json']);assert.equal((await lstat(join(output,'reconciliation-review.json'))).mode&0o7777,0o600);
}));

test('the CLI refuses an assessor contract that permits action, adds operations, or exceeds the report limit',async()=>workspace(async base=>{
 const paths=await inputs(base),program=join(base,'copied-cli.mjs'),output=join(base,'refused-review');
 await writeFile(program,await readFile(cli),{mode:0o600});
 const counts=Object.fromEntries(['tasks','legacyLinks','linkReviews','mappingsPrepared','candidates','dispositionReviews',
  'heldCandidates','unresolvedCandidates','existingPairs','originalReceiveReceipts','originalAckReceipts',
  'pendingSourceEvents','completionEvents','unresolvedCompletions','incompatibleSequences'].map(key=>[key,0]));
 const report={protocol:'rm-a4d3-reconciliation-result-v1',ready:false,evidenceReady:false,reviewComplete:false,
  counts,mappings:[],dispositions:[],blockers:[],admissionBlockers:[],...Object.fromEntries(authority.map(key=>[key,false]))};
 for(const [change,error] of [
  [{authorized:true},'NONAUTHORIZING_REPORT_REQUIRED'],
  [{admissionEnabled:true},'NONAUTHORIZING_REPORT_REQUIRED'],
  [{operation:{kind:'synthetic-forbidden-operation',target:privateValue}},'NONAUTHORIZING_REPORT_REQUIRED'],
  [{ready:true},'NONAUTHORIZING_REPORT_REQUIRED'],
  [{blockers:[{code:'SYNTHETIC',message:'x'.repeat(MAX_REPORT_BYTES)}]},'REPORT_TOO_LARGE']
 ]){
  const fixture={...report,...change};
  await writeFile(join(base,'rm-a4d3-reconciliation-plan.mjs'),
   'export const assessReconciliationPlan=()=>('+JSON.stringify(fixture)+');\n',{mode:0o600});
  const result=await run(args(paths,output),{program});
  assert.equal(result.code,1);assert.ok(result.stderr.includes(error));sanitized(result,base);await absent(output);
 }
}));

test('help remains synthetic and the CLI has no network, SQL client, or command adapter',async()=>{
 const result=await run(['--help']);assert.equal(result.code,0);assert.equal(result.stderr,'');
 assert.match(result.stdout,/No action is authorized or executed/);assert.match(result.stdout,/Exit 2/);
 assert.match(result.stdout,/64 MiB/);assert.match(result.stdout,/64 nested containers/);
 assert.match(result.stdout,/1,000,000/);assert.match(result.stdout,/admission remains disabled/);
 const source=await readFile(cli,'utf8');
 assert.doesNotMatch(source,/(?:from|import\()\s*['"](?:node:)?(?:child_process|http|https|net|tls|dns|pg|postgres|@supabase\/)/);
 assert.doesNotMatch(source,/\bfetch\s*\(|\bexecFile\s*\(|\bspawn\s*\(/);
});
