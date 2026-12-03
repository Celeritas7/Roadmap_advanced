// Offline RM-A4D3 reconciliation review only. No execution or network adapter.
// D2E keeps its reviewed implementation; this phase has a separate entry point.
import {constants} from 'node:fs';
import {lstat,open,mkdir,link,unlink,rmdir,realpath} from 'node:fs/promises';
import {dirname,basename,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomBytes} from 'node:crypto';

export const MAX_INPUT_BYTES=64*1024*1024;
export const MAX_JSON_DEPTH=64;
export const MAX_JSON_NODES=1000000;
export const MAX_REPORT_BYTES=16*1024*1024;
const reportName='reconciliation-review.json';
const noAuthority=['authorized','executionAllowed','hostedExecutionAllowed','productionQualified',
 'activationAllowed','sourceIdentityEstablished','pairAdoptionAllowed','receiptSynthesisAllowed',
 'admissionEnabled','checkedPairsEstablished'];
const usage=`Offline reconciliation review only. No action is authorized or executed.

Usage:
  node access/acceptance/rm-a4d3-reconciliation-cli.mjs --manifest /private/manifest.json --evidence /private/current-evidence.json --output-dir /private/new-review

Use absolute paths without symlinks or traversal components. Input files must
be private regular files, each no larger than 64 MiB. JSON must have no duplicate
keys, at most 64 nested containers, and at most 1,000,000 containers, keys or
values. Unknown evidence and reviews may remain null for a blocked draft.
The output directory must not exist; its parent must already be owned by this
user with mode 0700. The new directory has mode 0700; reconciliation-review.json
has mode 0600 and is limited to 16 MiB. Input and output paths in Git worktrees
and repository metadata directories are refused. This command requires Linux descriptor paths for safe
local file creation. Custom GIT_DIR, GIT_WORK_TREE, or GIT_COMMON_DIR environments
are refused rather than guessing their scope.

Exit 0: offline evidence and review checks passed; admission remains disabled.
Exit 2: a blocked review report was saved. Exit 1: safety or private I/O checks failed.
All reports retain false authorization, execution, adoption, receipt-synthesis
and activation flags. Private mappings are facts for review, never instructions.
`;

class PrivatePlanError extends Error {
 constructor(code){super(code);this.code=code}
}
const refuse=code=>{throw new PrivatePlanError(code)};
const descriptor=handle=>'/proc/self/fd/'+handle.fd;
const flags=constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW;
const own=stat=>stat.uid===process.geteuid();
const sameFile=(a,b)=>a.dev===b.dev&&a.ino===b.ino;

function absolutePath(value){
 if(typeof value!=='string'||!value.startsWith('/')||value.length>4096||value==='/'||
  /[\x00-\x1f\x7f]/.test(value)||resolve(value)!==value||
  value.split('/').slice(1).some(part=>!part||part==='.'||part==='..'||part.length>255||part==='.git'))
  refuse('PATH_UNSAFE');
 return value;
}
async function optionalStat(path){
 try{return await lstat(path)}catch(error){if(error?.code==='ENOENT')return null;throw error}
}
async function rejectRepository(handle){
 const base=descriptor(handle);
 if(await optionalStat(base+'/.git'))refuse('PATH_IN_GIT');
 const [head,objects,refs]=await Promise.all([optionalStat(base+'/HEAD'),optionalStat(base+'/objects'),optionalStat(base+'/refs')]);
 if(head&&objects&&refs)refuse('PATH_IN_GIT');
}

// Walk pinned directory descriptors. O_NOFOLLOW protects every component,
// including a parent replaced between the original path check and its open.
async function directory(path,{repository=false}={}){
 const names=path==='/'?[]:absolutePath(path).split('/').slice(1);
 let handle;
 try{
  handle=await open('/',flags);
  for(const name of names){
   if(repository)await rejectRepository(handle);
   const next=await open(descriptor(handle)+'/'+name,flags);
   await handle.close();handle=next;
  }
  if(repository)await rejectRepository(handle);
  if(await realpath(descriptor(handle))!==path)refuse('PATH_UNSAFE');
  return handle;
 }catch(error){await handle?.close().catch(()=>{});throw error}
}

// Scan before JSON.parse so hostile nesting and millions of small values cannot
// reach the assessor. Decode object keys to catch escaped duplicate spellings.
// JSON.parse still performs the full grammar check; this pass adds finite bounds.
function boundedJson(text){
 const stack=[];let nodes=0,stringStart=-1,escaped=false,key=false,primitive=false;
 const node=()=>{if(++nodes>MAX_JSON_NODES)refuse('INPUT_JSON_COMPLEXITY')};
 for(let at=0;at<text.length;at++){
  const ch=text[at];
  if(stringStart!==-1){
   if(escaped){escaped=false;continue}
   if(ch==='\\'){escaped=true;continue}
   if(ch==='"'){
    if(key){
     let name;try{name=JSON.parse(text.slice(stringStart,at+1))}catch{refuse('INPUT_INVALID_JSON')}
     const current=stack[stack.length-1];
     if(current.keys.has(name))refuse('INPUT_JSON_DUPLICATE_KEY');
     current.keys.add(name);current.key=false;
    }
    stringStart=-1;key=false;
   }
   continue;
  }
  if(ch==='"'){
   node();stringStart=at;primitive=false;key=stack[stack.length-1]?.key===true;
  }else if(ch==='{'||ch==='['){
   node();primitive=false;stack.push(ch==='{'?{kind:ch,key:true,keys:new Set()}:{kind:ch});
   if(stack.length>MAX_JSON_DEPTH)refuse('INPUT_JSON_COMPLEXITY');
  }else if(ch==='}'||ch===']'){
   const current=stack.pop();
   if(!current||current.kind!==(ch==='}'?'{':'['))refuse('INPUT_INVALID_JSON');
   primitive=false;
  }else if(ch===','||ch===':'||ch===' '||ch==='\t'||ch==='\r'||ch==='\n'){
   if(ch===','&&stack[stack.length-1]?.kind==='{')stack[stack.length-1].key=true;
   primitive=false;
  }else if(!primitive){node();primitive=true}
 }
 try{return JSON.parse(text)}catch{refuse('INPUT_INVALID_JSON')}
}

async function readPrivateJson(path){
 absolutePath(path);
 let parent,file;
 try{
  parent=await directory(dirname(path),{repository:true});
  file=await open(descriptor(parent)+'/'+basename(path),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  const before=await file.stat({bigint:true});
  if(!before.isFile()||before.uid!==BigInt(process.geteuid())||(before.mode&0o077n)!==0n||before.nlink!==1n)
   refuse('INPUT_NOT_PRIVATE');
  if(before.size>BigInt(MAX_INPUT_BYTES))refuse('INPUT_TOO_LARGE');
  const bytes=Buffer.alloc(Number(before.size)+1);let length=0;
  while(length<bytes.length){
   const result=await file.read(bytes,length,bytes.length-length,null);
   if(result.bytesRead===0)break;
   length+=result.bytesRead;
  }
  const after=await file.stat({bigint:true});
  if(!sameFile(before,after)||before.size!==after.size||BigInt(length)!==before.size||
   before.mtimeNs!==after.mtimeNs||before.ctimeNs!==after.ctimeNs||before.mode!==after.mode||
   before.uid!==after.uid||after.nlink!==1n)refuse('INPUT_CHANGED');
  let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,length))}
  catch{refuse('INPUT_INVALID_JSON')}
  return boundedJson(text);
 }finally{await file?.close();await parent?.close()}
}

async function savePrivateReport(path,bytes){
 absolutePath(path);
 let parent,destination,tempFile,tempName,created=false,published=false,identity;
 try{
  parent=await directory(dirname(path),{repository:true});
  const parentStat=await parent.stat();
  if(!own(parentStat)||(parentStat.mode&0o7777)!==0o700)refuse('OUTPUT_PARENT_NOT_PRIVATE');
  const target=descriptor(parent)+'/'+basename(path);
  if(await optionalStat(target))refuse('OUTPUT_EXISTS');
  // mkdir is exclusive: a concurrent creator or substituted symlink wins no
  // overwrite. Only the directory successfully created here is ever cleaned.
  await mkdir(target,{mode:0o700});created=true;
  destination=await open(target,flags);identity=await destination.stat();
  if(!own(identity)||!identity.isDirectory())refuse('OUTPUT_UNSAFE');
  await destination.chmod(0o700);
  if(await realpath(descriptor(destination))!==path)refuse('OUTPUT_UNSAFE');
  tempName='.planning-'+randomBytes(16).toString('hex');
  const temporary=descriptor(destination)+'/'+tempName;
  tempFile=await open(temporary,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
  await tempFile.chmod(0o600);await tempFile.writeFile(bytes);await tempFile.sync();
  // link publishes a fully written file atomically and refuses an existing
  // filename. rename would replace an existing file on POSIX.
  await link(temporary,descriptor(destination)+'/'+reportName);published=true;
  await unlink(temporary);tempName=null;await destination.sync();
 }catch(error){
  if(tempName&&destination)await unlink(descriptor(destination)+'/'+tempName).catch(()=>{});
  if(created&&!published&&parent&&identity){
   const target=descriptor(parent)+'/'+basename(path),current=await optionalStat(target).catch(()=>null);
   if(current&&sameFile(current,identity))await rmdir(target).catch(()=>{});
  }
  if(error?.code==='EEXIST')refuse('OUTPUT_EXISTS');
  throw error;
 }finally{await tempFile?.close();await destination?.close();await parent?.close()}
}

function parseArguments(args){
 if(args.length===1&&args[0]==='--help')return null;
 const names=new Map([['--manifest','manifest'],['--evidence','evidence'],['--output-dir','output']]),values={};
 if(args.length!==6)refuse('ARGUMENTS');
 for(let i=0;i<args.length;i+=2){
  const name=names.get(args[i]);if(!name||Object.hasOwn(values,name))refuse('ARGUMENTS');
  values[name]=absolutePath(args[i+1]);
 }
 if(Object.keys(values).length!==3)refuse('ARGUMENTS');
 return values;
}

export async function runReconciliationCli(args,{stdout=process.stdout,stderr=process.stderr}={}){
 try{
  const inputs=parseArguments(args);
  if(!inputs){stdout.write(usage);return 0}
  if(process.platform!=='linux'||typeof process.geteuid!=='function'||!constants.O_NOFOLLOW||!constants.O_DIRECTORY)
   refuse('FILESYSTEM_UNSUPPORTED');
  if(['GIT_DIR','GIT_WORK_TREE','GIT_COMMON_DIR'].some(key=>process.env[key]))refuse('GIT_ENVIRONMENT_UNSUPPORTED');
  const manifest=await readPrivateJson(inputs.manifest),evidence=await readPrivateJson(inputs.evidence);
  let assessment;
  try{
   const {assessReconciliationPlan}=await import('./rm-a4d3-reconciliation-plan.mjs');
   assessment=assessReconciliationPlan(manifest,evidence);
  }catch{refuse('ASSESSMENT_UNAVAILABLE')}
  const keys=['protocol','ready','evidenceReady','reviewComplete','counts','mappings','dispositions',
   'blockers','admissionBlockers',...noAuthority];
  const countKeys=['tasks','legacyLinks','linkReviews','mappingsPrepared','candidates','dispositionReviews',
   'heldCandidates','unresolvedCandidates','existingPairs','originalReceiveReceipts','originalAckReceipts',
   'pendingSourceEvents','completionEvents','unresolvedCompletions','incompatibleSequences'];
  if(!assessment||assessment.protocol!=='rm-a4d3-reconciliation-result-v1'||
   ['ready','evidenceReady','reviewComplete'].some(key=>typeof assessment[key]!=='boolean')||
   !Array.isArray(assessment.blockers)||!Array.isArray(assessment.admissionBlockers)||
   !Array.isArray(assessment.mappings)||assessment.mappings.length>241||
   !Array.isArray(assessment.dispositions)||assessment.dispositions.length>69||
   !assessment.counts||typeof assessment.counts!=='object'||Array.isArray(assessment.counts)||
   Object.keys(assessment.counts).length!==countKeys.length||
   Object.keys(assessment.counts).some(key=>!countKeys.includes(key))||
   countKeys.some(key=>!Number.isSafeInteger(assessment.counts[key])||assessment.counts[key]<0||assessment.counts[key]>20000)||
   noAuthority.some(key=>assessment[key]!==false)||Object.keys(assessment).length!==keys.length||
   Object.keys(assessment).some(key=>!keys.includes(key))||
   (assessment.ready&&(!assessment.evidenceReady||!assessment.reviewComplete||assessment.blockers.length!==0)))
   refuse('NONAUTHORIZING_REPORT_REQUIRED');
  const bytes=Buffer.from(JSON.stringify(assessment,null,2)+'\n');
  if(bytes.length>MAX_REPORT_BYTES)refuse('REPORT_TOO_LARGE');
  await savePrivateReport(inputs.output,bytes);
  stdout.write('Private offline reconciliation review created. Admission remains disabled; no action is authorized.\n');
  return assessment.ready?0:2;
 }catch(error){
  const code=error instanceof PrivatePlanError?error.code:'PRIVATE_FILE_ACCESS_FAILED';
  stderr.write('No safe reconciliation result was issued ('+code+'). Use --help for private file requirements.\n');
  return 1;
 }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)
 process.exitCode=await runReconciliationCli(process.argv.slice(2));
