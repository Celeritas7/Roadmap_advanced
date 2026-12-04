// RM-A5B repository-only preparation. No database, hosted input or executor.
import {prepareClientCandidate} from './prepare-client-candidate.mjs';
import {inspectWriterInventory} from './readiness/writer-inventory.mjs';
import {createPendingFolderSelection} from './readiness/folder-selection.mjs';
import {NATIVE_GAPS,NATIVE_INSTALLATION_ORDER} from './readiness/native-gaps.mjs';
import {assessCutoverReadiness,CUTOVER_AUTHORITY,CUTOVER_REVIEW_STAGES} from './readiness/cutover-plan.mjs';
import {verifyCutoverSources,CUTOVER_SOURCE_PINS,regularBytes,sha256} from './readiness/source-verification.mjs';
import {readFile,writeFile,lstat,readdir,mkdir,mkdtemp,rename,rm} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join,dirname,resolve} from 'node:path';

const root=fileURLToPath(new URL('../',import.meta.url));
const refuse=code=>{throw Object.assign(new Error('Cutover preparation refused ('+code+').'),{cutoverCode:code})};
const json=value=>JSON.stringify(value,null,2)+'\n';
async function directory(path,{optional=false}={}){
  try{const stat=await lstat(path);if(!stat.isDirectory()||stat.isSymbolicLink())refuse('UNSAFE_OUTPUT')}
  catch(error){if(!optional||error.code!=='ENOENT')throw error}
}
async function sourceCompilerHashes(){
  const values={};
  async function walk(relative){
    const path=join(root,relative),stat=await lstat(path);
    if(stat.isSymbolicLink())refuse('UNSAFE_COMPILER');
    if(stat.isDirectory()){for(const item of (await readdir(path)).sort())await walk(relative+'/'+item);return}
    if(!stat.isFile())refuse('UNSAFE_COMPILER');
    values[relative]=sha256(await regularBytes(path));
  }
  await walk('access/readiness');
  await walk('access/acceptance/RM-A5B-CUTOVER-REVIEW.md');
  await walk('access/acceptance/RM-A5B-NATIVE-CONTRACTS.md');
  values['access/prepare-cutover-review.mjs']=sha256(await regularBytes(fileURLToPath(import.meta.url)));
  return values;
}

/** Verified repository sources produce a non-executable, always NO_GO packet.
 * The only accepted companion is the pinned local Commonplace checkout.
 * Candidate compilation is isolated; the existing A5A output is not replaced.
 */
export async function prepareCutoverReview(commonplaceRoot,{roadmapRoot=root}={}){
  const verified=await verifyCutoverSources({roadmapRoot,commonplaceRoot});
  const compilerBefore=await sourceCompilerHashes();
  const references=[...NATIVE_GAPS.flatMap(gap=>gap.evidenceSources),...NATIVE_INSTALLATION_ORDER.flatMap(stage=>stage.files)];
  if(references.some(path=>!verified.roadmapInputs.has(path)&&!verified.commonplaceInputs.has(path)))refuse('UNPINNED_REVIEW_REFERENCE');
  const parent=join(verified.roadmap,'.staging'),output=join(parent,'cutover-review');
  await directory(parent,{optional:true});await directory(output,{optional:true});
  await mkdir(parent,{recursive:true});
  const work=await mkdtemp(join(parent,'cutover-work-'));
  let previous=null,published=false;
  try{
    const source=join(work,'client-source'),packet=join(work,'review');
    await mkdir(source);await mkdir(packet);
    const baseline=JSON.parse(verified.roadmapInputs.get('access/client/source-baseline.json').toString('utf8'));
    for(const path of Object.keys(baseline.runtime)){
      const bytes=verified.roadmapInputs.get(path);if(!bytes)refuse('CLIENT_SOURCE_MISSING');
      await mkdir(dirname(join(source,path)),{recursive:true});await writeFile(join(source,path),bytes,{flag:'wx'});
    }
    const candidate=await prepareClientCandidate(source);
    const writers=await inspectWriterInventory({roadmapRoot:verified.roadmap,candidateRoot:candidate});
    const pendingFolders=createPendingFolderSelection();
    const review=assessCutoverReadiness({sourceEvidence:verified.evidence,writerReview:writers,
      folderManifest:pendingFolders.manifest,folderEvidence:pendingFolders.currentEvidence});
    if(!review.packageReadyForReview||review.status!=='NO_GO'||review.readyForCutover!==false||
      Object.values(review.authority).some(value=>value!==false))refuse('REVIEW_INCOMPLETE');
    const files=new Map([
      ['CUTOVER-REVIEW.json',json(review)],
      ['WRITER-INVENTORY.json',json(writers)],
      ['FOLDER-SELECTION-PENDING.json',json(pendingFolders)],
      ['NATIVE-CONTRACT-GAPS.json',json({phase:'RM-A5B',sourcePins:CUTOVER_SOURCE_PINS,gaps:NATIVE_GAPS,authority:CUTOVER_AUTHORITY})],
      ['DEPENDENCY-REVIEW.json',json({phase:'RM-A5B',kind:'review-dependencies-only',referenceStages:NATIVE_INSTALLATION_ORDER,
        reviewStages:CUTOVER_REVIEW_STAGES,executable:false,authority:CUTOVER_AUTHORITY})],
      ['SOURCE-PINS.json',json({evidence:verified.evidence,inputs:JSON.parse(await readFile(new URL('./readiness/source-contract.json',import.meta.url))),compiler:compilerBefore})],
      ['CATALOG-PREFLIGHT.sql',await regularBytes(join(root,'access/readiness/catalog-preflight.sql'))],
      ['REVIEW-INSTRUCTIONS.md',await regularBytes(join(root,'access/acceptance/RM-A5B-CUTOVER-REVIEW.md'))],
      ['RM-A5B-NATIVE-CONTRACTS.md',await regularBytes(join(root,'access/acceptance/RM-A5B-NATIVE-CONTRACTS.md'))],
    ]);
    const hashes={};
    for(const [name,bytes]of files){await writeFile(join(packet,name),bytes,{flag:'wx'});hashes[name]=sha256(bytes)}
    const manifest={schemaVersion:1,phase:'RM-A5B',profile:'repository-prerequisite-review',sourcePins:CUTOVER_SOURCE_PINS,
      packageReadyForReview:true,readyForCutover:false,status:'NO_GO',authority:CUTOVER_AUTHORITY,
      files:hashes,catalogInput:'missing-separate-read-only-approval',folderInput:'pending-private-evidence',
      installedClosureVerified:false,executable:false};
    await writeFile(join(packet,'MANIFEST.json'),json(manifest),{flag:'wx'});
    // Refuse source/compiler edits made while the review was being built.
    const after=await verifyCutoverSources({roadmapRoot:verified.roadmap,commonplaceRoot:verified.commonplace});
    if(json(after.evidence)!==json(verified.evidence)||json(await sourceCompilerHashes())!==json(compilerBefore))refuse('SOURCE_CHANGED_DURING_PREPARATION');
    try{await lstat(output);previous=join(work,'previous-review');await rename(output,previous)}
    catch(error){if(error.code!=='ENOENT')throw error}
    try{await rename(packet,output);published=true}
    catch(error){if(previous)await rename(previous,output);throw error}
    return output;
  }finally{
    if(!previous||published||!(await lstat(previous).catch(()=>null)))await rm(work,{recursive:true,force:true});
  }
}

export async function runCutoverPreparation(args,{stdout=process.stdout,stderr=process.stderr}={}){
  if(args.length===1&&args[0]==='--help'){
    stdout.write('Repository-only prerequisite review. No database operation or activation.\n'+
      'Usage: node access/prepare-cutover-review.mjs --commonplace /path/to/pinned/Commonplace --fixture\n'+
      'Output: .staging/cutover-review (always NO_GO). No hosted URLs, credentials, apply option or private evidence inputs.\n');return 0;
  }
  try{
    if(args.length!==3||args[0]!=='--commonplace'||args[2]!=='--fixture'||typeof args[1]!=='string'||!args[1].trim()||
      /^[a-z][a-z0-9+.-]*:/i.test(args[1])||/[\x00-\x1f\x7f]/.test(args[1]))refuse('ARGUMENTS');
    await prepareCutoverReview(args[1]);
    stdout.write('A5B repository review prepared in .staging/cutover-review. Cutover remains NO_GO; no action is authorized.\n');return 0;
  }catch(error){
    const code=typeof error?.cutoverCode==='string'&&/^[A-Z_]+$/.test(error.cutoverCode)?error.cutoverCode:'PREPARATION_FAILED';
    stderr.write('No review package was published ('+code+'). Use --help for the bounded preparation command.\n');return 1;
  }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)
  process.exitCode=await runCutoverPreparation(process.argv.slice(2));
