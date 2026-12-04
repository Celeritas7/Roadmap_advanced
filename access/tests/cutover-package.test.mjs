import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,writeFile,readdir,rename,symlink,rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join,dirname} from 'node:path';
import {prepareCutoverReview,runCutoverPreparation} from '../prepare-cutover-review.mjs';
import {verifyCutoverSources,sha256} from '../readiness/source-verification.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const companion=process.env.RM_A5B_COMMONPLACE_ROOT;
if(process.env.RM_A5B_SERVER_REQUIRED==='1')assert.ok(companion,'RM_A5B_COMMONPLACE_ROOT is required for the cutover package qualification');
async function packetBytes(path){
  const result={};for(const name of (await readdir(path)).sort())result[name]=await readFile(join(path,name),'utf8');return result;
}

test('preparation refuses hosted URLs, apply options, extra arguments and unsafe diagnostics without network work',async()=>{
  for(const args of [[],['--apply'],['--commonplace','https://hosted.example.invalid/PRIVATE','--fixture'],
    ['--commonplace','postgresql://user:PRIVATE@host/db','--fixture'],['--commonplace','/tmp/path','--fixture','--activate'],
    ['--commonplace','/tmp/line\nPRIVATE','--fixture']]){
    let text='';const sink={write:value=>{text+=value}};
    assert.equal(await runCutoverPreparation(args,{stdout:sink,stderr:sink}),1);
    assert.match(text,/ARGUMENTS/);assert.ok(!text.includes('PRIVATE'));
  }
  let help='';assert.equal(await runCutoverPreparation(['--help'],{stdout:{write:value=>{help+=value}}}),0);
  assert.match(help,/always NO_GO/);
});

test('pinned source package is reproducible, preserves existing client output and survives refused replacement',
  {skip:!companion,timeout:180_000},async()=>{
  const verified=await verifyCutoverSources({roadmapRoot:root,commonplaceRoot:companion});
  assert.equal(verified.evidence.roadmapInputCount,246);assert.equal(verified.evidence.commonplaceInputCount,234);
  await mkdir(join(root,'.staging'),{recursive:true});
  const source=await mkdtemp(join(root,'.staging','cutover-package-test-'));
  try{
    for(const [path,bytes]of verified.roadmapInputs){await mkdir(dirname(join(source,path)),{recursive:true});await writeFile(join(source,path),bytes)}
    const existingClient=join(source,'.staging/client-candidate');await mkdir(existingClient,{recursive:true});
    await writeFile(join(existingClient,'RETAIN.txt'),'existing candidate remains unchanged');
    const output=await prepareCutoverReview(companion,{roadmapRoot:source}),first=await packetBytes(output);
    const manifest=JSON.parse(first['MANIFEST.json']);
    assert.equal(manifest.status,'NO_GO');assert.equal(manifest.executable,false);assert.equal(manifest.packageReadyForReview,true);
    assert.equal(manifest.readyForCutover,false);assert.ok(Object.values(manifest.authority).every(value=>value===false));
    assert.deepEqual(Object.keys(first).sort(),[...Object.keys(manifest.files),'MANIFEST.json'].sort());
    for(const [name,digest]of Object.entries(manifest.files))assert.equal(sha256(first[name]),digest,name);
    const compiler=JSON.parse(first['SOURCE-PINS.json']).compiler;
    assert.equal(compiler['access/acceptance/RM-A5B-CUTOVER-REVIEW.md'],sha256(first['REVIEW-INSTRUCTIONS.md']));
    assert.equal(compiler['access/acceptance/RM-A5B-NATIVE-CONTRACTS.md'],sha256(first['RM-A5B-NATIVE-CONTRACTS.md']));
    assert.equal(JSON.parse(first['FOLDER-SELECTION-PENDING.json']).currentEvidence,null);
    assert.ok(!Object.keys(first).some(name=>name.includes('.env')||/execute|migration|install[.]sql/i.test(name)));
    await prepareCutoverReview(companion,{roadmapRoot:source});assert.deepEqual(await packetBytes(output),first);
    assert.equal(await readFile(join(existingClient,'RETAIN.txt'),'utf8'),'existing candidate remains unchanged');

    for(const file of ['src/store/sync.ts','access/acceptance/reconciliation-json.mjs']){
      const target=join(source,file),original=await readFile(target);
      await writeFile(target,Buffer.concat([original,Buffer.from('\n// changed upstream writer or retained parser\n')]));
      await assert.rejects(prepareCutoverReview(companion,{roadmapRoot:source}),/SOURCE_CONTENT_DRIFT/);
      assert.deepEqual(await packetBytes(output),first);await writeFile(target,original);
    }

    const extra=join(source,'src/unreviewed-writer.ts');await writeFile(extra,"client.from('roadmap_tasks').delete();\n");
    await assert.rejects(prepareCutoverReview(companion,{roadmapRoot:source}),/SOURCE_INVENTORY_DRIFT/);
    assert.deepEqual(await packetBytes(output),first);await rm(extra);

    const saved=output+'-saved',outside=join(source,'outside');await mkdir(outside);await writeFile(join(outside,'RETAIN.txt'),'untouched');
    await rename(output,saved);await symlink(outside,output,'dir');
    await assert.rejects(prepareCutoverReview(companion,{roadmapRoot:source}),/UNSAFE_OUTPUT/);
    assert.equal(await readFile(join(outside,'RETAIN.txt'),'utf8'),'untouched');
    await rm(output);await rename(saved,output);assert.deepEqual(await packetBytes(output),first);
  }finally{await rm(source,{recursive:true,force:true})}
});
