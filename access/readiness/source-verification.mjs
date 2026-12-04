// Repository evidence only. No database connection, install or activation path.
import {constants} from 'node:fs';
import {lstat,open,readdir,readFile,realpath} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {join,resolve} from 'node:path';

export const CUTOVER_SOURCE_PINS=Object.freeze({
  roadmap:'27545b2930e46184e784d6e94a34f5f146c22c99',
  commonplace:'335f347f43e8e9760ef5bd9bd6528b612a9bbb14',
});
export const sha256=value=>createHash('sha256').update(value).digest('hex');
const exec=promisify(execFile);
const rootFiles=['index.html','package.json','package-lock.json','tsconfig.json','vite.config.ts','tailwind.config.ts','postcss.config.js'];
const compilerFiles=['access/prepare-staging.mjs','access/prepare-recovery-holds.mjs','access/prepare-recovery-inventory.mjs','access/prepare-client-candidate.mjs','access/source-baseline.json'];
const reviewFiles=['access/SHARED-WRITER-CUTOVER.md','access/acceptance/RM-A4D2E-PILOT-READINESS.md',
  'access/acceptance/RM-A4D3-RECONCILIATION-READINESS.md','access/acceptance/RM-A5A-CLIENT-READINESS.md',
  'access/acceptance/reconciliation-json.mjs'];
const roadmapDirectories=['src','public','supabase','access/client','access/staging','handoff'];
const commonplaceDirectories=['platform/operations/general-apps','platform/acceptance','platform/tests'];
const fail=code=>{throw Object.assign(new Error('Cutover source review refused ('+code+').'),{cutoverCode:code})};
const safePath=path=>typeof path==='string'&&path.length<1024&&!path.startsWith('/')&&!path.includes('\\')&&path.split('/').every(part=>part&&part!=='.'&&part!=='..');

function selectedCommonplace(path){
  if(path.startsWith('platform/operations/general-apps/'))return true;
  if(['platform/package.json','platform/package-lock.json'].includes(path))return true;
  if(path.startsWith('platform/acceptance/')){
    const part=path.slice('platform/acceptance/'.length);
    return /^(rm-a|roadmap|legacy-writer)/i.test(part)||['full-stack.mjs','local-stack-support.mjs','local-stack-cleanup.mjs','GENERAL-APPS-TARGET.md'].includes(part);
  }
  if(path.startsWith('platform/tests/')){
    const part=path.slice('platform/tests/'.length);
    return /^(roadmap-|rm-a)/.test(part)||['acceptance-fixture.mjs','shared-access-fixture.mjs'].includes(part);
  }
  return false;
}

export async function regularBytes(path){
  let handle;
  try{
    if(await realpath(path)!==resolve(path))fail('SYMLINK_SOURCE');
    handle=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    const before=await handle.stat({bigint:true});
    if(!before.isFile()||before.size>16n*1024n*1024n)fail('UNSAFE_SOURCE');
    const bytes=await handle.readFile(),after=await handle.stat({bigint:true});
    if(before.size!==after.size||before.mtimeNs!==after.mtimeNs||before.ctimeNs!==after.ctimeNs||BigInt(bytes.length)!==before.size)fail('SOURCE_CHANGED_DURING_READ');
    return bytes;
  }finally{await handle?.close()}
}

async function fileInventory(base,directories,files,select=()=>true){
  const paths=[...files];
  async function walk(relative){
    const path=join(base,relative),stat=await lstat(path);
    if(stat.isSymbolicLink())fail('SYMLINK_SOURCE');
    if(stat.isFile()){if(select(relative))paths.push(relative);return}
    if(!stat.isDirectory())fail('UNSAFE_SOURCE');
    for(const entry of (await readdir(path)).sort())await walk(relative+'/'+entry);
  }
  for(const directory of directories)await walk(directory);
  return paths.sort();
}

async function verifyFiles(base,paths,expected){
  if(!expected||Object.getPrototypeOf(expected)!==Object.prototype||
    Object.keys(expected).some(path=>!safePath(path)||!/^[a-f0-9]{64}$/.test(expected[path]))||
    JSON.stringify(paths)!==JSON.stringify(Object.keys(expected).sort()))fail('SOURCE_INVENTORY_DRIFT');
  const bytes=new Map();
  for(const path of paths){
    const value=await regularBytes(join(base,path));
    if(sha256(value)!==expected[path])fail('SOURCE_CONTENT_DRIFT');
    bytes.set(path,value);
  }
  return bytes;
}

export async function verifyCutoverSources({roadmapRoot,commonplaceRoot}){
  if(typeof roadmapRoot!=='string'||typeof commonplaceRoot!=='string'||!roadmapRoot.trim()||!commonplaceRoot.trim())fail('SOURCE_ROOT_REQUIRED');
  if(['GIT_DIR','GIT_WORK_TREE','GIT_COMMON_DIR'].some(key=>process.env[key]))fail('GIT_ENVIRONMENT_UNREVIEWED');
  const roadmap=resolve(roadmapRoot),commonplace=resolve(commonplaceRoot);
  for(const base of [roadmap,commonplace]){
    if(await realpath(base)!==base||(await lstat(base)).isSymbolicLink()||!(await lstat(base)).isDirectory())fail('UNSAFE_SOURCE_ROOT');
  }
  const baselineBytes=await readFile(new URL('./source-contract.json',import.meta.url));
  const baseline=JSON.parse(baselineBytes);
  if(baseline.schemaVersion!==1||baseline.purpose!=='review-inputs-only'||baseline.roadmapCommit!==CUTOVER_SOURCE_PINS.roadmap||baseline.commonplaceCommit!==CUTOVER_SOURCE_PINS.commonplace)fail('SOURCE_PIN_UNREVIEWED');
  if((await exec('git',['rev-parse','HEAD'],{cwd:commonplace})).stdout.trim()!==CUTOVER_SOURCE_PINS.commonplace)fail('COMMONPLACE_PIN_UNREVIEWED');
  try{await exec('git',['diff','--quiet',CUTOVER_SOURCE_PINS.commonplace,'--','platform'],{cwd:commonplace})}
  catch{fail('COMMONPLACE_SOURCE_CHANGED')}
  const roadmapInputs=await verifyFiles(roadmap,await fileInventory(roadmap,roadmapDirectories,[...rootFiles,...compilerFiles,...reviewFiles]),baseline.roadmap);
  const commonplaceInputs=await verifyFiles(commonplace,await fileInventory(commonplace,commonplaceDirectories,['platform/package.json','platform/package-lock.json'],selectedCommonplace),baseline.commonplace);
  return {roadmap,commonplace,roadmapInputs,commonplaceInputs,evidence:Object.freeze({
    schemaVersion:1,sourcePins:CUTOVER_SOURCE_PINS,sourceContractSha256:sha256(baselineBytes),
    roadmapInputCount:roadmapInputs.size,commonplaceInputCount:commonplaceInputs.size,
    sourceFilesVerified:true,hostedCatalogVerified:false,installedClosureVerified:false,
  })};
}
