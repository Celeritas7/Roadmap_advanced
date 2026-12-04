// Extend only the terminal hook of the unchanged source-pinned runner.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {writeFile,unlink} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {pinned,reviewInputs} from '../focused-cutover/pins.mjs';
assert.deepEqual(process.argv.slice(2),['--fixture']);
assert.equal(process.env.RM_A5B_PROSPECTIVE_REQUIRED,'1');
assert.ok(process.env.RM_A5B_PROSPECTIVE_COMMONPLACE_ROOT);
const evidence=await reviewInputs(),original=await pinned('tests/prospective-mirror-compatibility.test.mjs');
const anchor='  assert.deepEqual(await verifyNativeCompletionSources(),sources);\n  t.diagnostic(JSON.stringify({priorGroups:groups,';
assert.equal(original.split(anchor).length,2);
const addition="  await cohortAcceptance({t,repo,sql,client,ok,denied,sourceEvent,legacy,fresh,unapproved,priorTables:allTables,snapshot,catalog,predecessor,row});\n";
const source="import {cohortAcceptance} from '../multi-source-cutover/acceptance.mjs';\n"+original.replace(anchor,()=>addition+anchor);
const path=fileURLToPath(new URL('../tests/cohort-runtime-'+randomUUID()+'.mjs',import.meta.url));
await writeFile(path,source,{flag:'wx',mode:0o600});
try{
 const code=await new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,['--experimental-strip-types','--test',path],{stdio:'inherit'});
  child.on('error',reject);child.on('exit',(code,signal)=>resolve(signal?1:code??1));
 });
 assert.equal(code,0,'Cohort fixture qualification failed');
 assert.deepEqual(await reviewInputs(),evidence);
}finally{await unlink(path)}
