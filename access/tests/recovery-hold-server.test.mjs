import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {adaptSignedRunner,runSqlQualification} from '../acceptance/rm-a4d2d-server.mjs';

// The dedicated recovery-hold workflow always supplies the pinned checkout.
// Other existing isolated staging jobs keep their original dependency boundary.
const root=process.env.RM_A4D2D_COMMONPLACE_ROOT;
if(process.env.RM_A4D2D_SERVER_REQUIRED==='1')assert.ok(root,'Required D2D server qualification has no pinned checkout');
test('signed D2D adaptation preserves all pinned checks and labels the combined count',{
 skip:root?false:'The dedicated workflow supplies the pinned Commonplace source',
},async()=>{
 const original=await readFile(join(root,'platform/acceptance/full-stack.mjs'),'utf8');
 const url=new URL('../acceptance/rm-a4d2d-server-local.mjs',import.meta.url).href;
 const adapted=adaptSignedRunner(original,url);
 assert.equal(adapted.split('RM-A4D2C3C + RM-A4D2D integrated qualification groups').length,2);
 assert.equal(adapted.split('const d2d=await rmA4d2dServerAcceptance').length,2);
 const restored=adapted
  .replace(/^import \{rmA4d2dServerAcceptance\} from [^\n]+;\n/,'')
  .replace(/    const d2d=await rmA4d2dServerAcceptance[^\n]*\n    requireThat\(d2d\.[^\n]*\n    console\.log\('D2D RESULT '[^\n]*\n/,'')
  .replace('RM-A4D2C3C + RM-A4D2D integrated qualification groups','RM-A4D2C3C integrated qualification groups');
 assert.equal(restored,original,'Only the import, continuation and summary label may change');
 assert.throws(()=>adaptSignedRunner(original+'\n',url),/Unreviewed signed runner/);
});
test('D2D staging clients preserve recovery evidence on the complete pinned C3C PostgreSQL graph',{
 skip:root?false:'Run dedicated recovery-hold-staging workflow or set RM_A4D2D_COMMONPLACE_ROOT to the pinned checkout',
},async t=>{
 const evidence=await runSqlQualification(root,{onGroup:name=>t.diagnostic('PASS '+name)});
 assert.equal(evidence.result.productionQualified,false);assert.equal(evidence.result.projectionQualified,false);
 assert.equal(evidence.result.disposableAccepted,false);assert.equal(evidence.result.groups,10);
 t.diagnostic(JSON.stringify(evidence));
});
