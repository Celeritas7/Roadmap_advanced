import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,readdir,cp,rm,symlink} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {prepareClientCandidate} from '../prepare-client-candidate.mjs';
import {inspectWriterInventory,scanWriterSource,WRITER_REVIEW_PINS} from '../readiness/writer-inventory.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const require=createRequire(import.meta.url);
let temporary,roadmapRoot,candidateRoot;
const sourceFiles=['src','public','index.html','handoff'];
async function copyScope(from,to,paths){
  await mkdir(to,{recursive:true});
  for(const path of paths)await cp(join(from,path),join(to,path),{recursive:true,errorOnExist:true,force:false});
}
before(async()=>{
  temporary=await mkdtemp(join(tmpdir(),'rm-a5b-writer-review-'));
  roadmapRoot=join(temporary,'production');
  await copyScope(root,roadmapRoot,sourceFiles);
  // The independently generated candidate lives outside the production root.
  // This exercises the same unchanged A5A builder used by the parent package.
  const source=join(temporary,'candidate-source');
  const baseline=JSON.parse(await readFile(join(root,'access/client/source-baseline.json'),'utf8'));
  for(const path of Object.keys(baseline.runtime)){
    await mkdir(dirname(join(source,path)),{recursive:true});
    await cp(join(root,path),join(source,path));
  }
  candidateRoot=await prepareClientCandidate(source);
});
after(async()=>{if(temporary)await rm(temporary,{recursive:true,force:true})});
async function changed(surface){
  const path=await mkdtemp(join(temporary,'case-'));
  if(surface==='candidate'){
    await copyScope(candidateRoot,path,await readdir(candidateRoot));
    return {roadmapRoot,candidateRoot:path,path};
  }
  await copyScope(roadmapRoot,path,sourceFiles);
  return {roadmapRoot:path,candidateRoot,path};
}
function blocked(report,code){
  assert.equal(report.sourceReviewComplete,false);
  assert.ok(report.reviewBlockers.some(blocker=>blocker.code===code),JSON.stringify(report.reviewBlockers));
  assert.equal(report.installedClosureVerified,false);
  assert.ok(Object.values(report.authority).every(value=>value===false));
}
async function reviewWithManifest(value,roots={roadmapRoot,candidateRoot}){
  // An isolated module/sidecar pair tests malformed review data without ever
  // modifying the shared reviewed manifest or its source inputs.
  const directory=await mkdtemp(join(temporary,'review-module-'));
  await mkdir(join(directory,'node_modules'));
  await symlink(dirname(require.resolve('typescript/package.json')),join(directory,'node_modules/typescript'),'dir');
  await cp(join(root,'access/readiness/writer-inventory.mjs'),join(directory,'writer-inventory.mjs'));
  if(value!==undefined)await writeFile(join(directory,'writer-review.json'),JSON.stringify(value));
  const module=await import(pathToFileURL(join(directory,'writer-inventory.mjs')).href);
  return module.inspectWriterInventory(roots);
}

test('exact production, historical and independent generated source is reviewed without cutover authority',async()=>{
  const result=await inspectWriterInventory({roadmapRoot,candidateRoot});
  assert.equal(result.sourceReviewComplete,true);
  assert.deepEqual(result.sourcePins,WRITER_REVIEW_PINS);
  assert.deepEqual(result.reviewBlockers,[]);
  assert.deepEqual(result.counts,{productionFiles:78,handoffFiles:49,candidateFiles:157,
    productionSites:230,handoffSites:100,candidateSites:308,externalScriptSites:2,reviewedFiles:284,unreviewedFiles:0});
  assert.equal(result.installedClosureVerified,false);
  assert.ok(Object.values(result.authority).every(value=>value===false));
  assert.ok(result.cutoverBlockers.some(b=>b.code==='INSTALLED_WRITER_CLOSURE_UNVERIFIED'));
  assert.ok(result.cutoverBlockers.some(b=>b.code==='EXTERNAL_SCRIPT_BYTES_UNINSPECTED'));
  assert.ok(result.cutoverBlockers.some(b=>b.code==='FOLDER_SELECTION_SEPARATE'));
  const production=result.files.find(f=>f.surface==='production'&&f.path==='src/store/sync.ts');
  const residual=result.files.find(f=>f.surface==='candidate'&&f.path==='src/store/sync.ts');
  const mirror=result.files.find(f=>f.surface==='candidate'&&f.path==='src/store/mirror-contract.ts');
  assert.equal(production.disposition,'production-native-direct');
  assert.equal(residual.disposition,'candidate-guarded-legacy-source');
  assert.ok(residual.sites.some(s=>s.kind==='table-mutation'));
  assert.equal(mirror.disposition,'candidate-disabled-hub');
  assert.ok(mirror.sites.some(s=>s.target==='ga_roadmap_receive_task_event'));
  // Presence of a checked mirror implementation is not reachable delivery,
  // admission, pair adoption, or installed closure.
  assert.equal(result.authority.admissionEnabled,false);
  assert.equal(result.authority.pairAdoptionAllowed,false);
});

test('AST census ignores comments and string examples, retains dynamic targets and brackets, and does not execute subjects',()=>{
  delete globalThis.__rm_a5b_subject_executed;
  const source=`
// client.from('ignored-comment').delete();
const example="client.rpc('ignored-string')";
globalThis.__rm_a5b_subject_executed=true;
client['from']('roadmap_tasks').update({title:'private body'}).eq('id',unknown);
client.rpc(name,args);
client['rpc']('ga_roadmap_structure',args);
Array.from(items); new Map().delete('local');
toggleTask(id); capture(text); startSession(id);
`;
  const sites=scanWriterSource({path:'src/review.ts',source});
  assert.equal(globalThis.__rm_a5b_subject_executed,undefined);
  assert.equal(sites.filter(s=>s.kind==='table-builder').length,1);
  assert.equal(sites.filter(s=>s.kind==='table-mutation').length,1);
  assert.equal(sites.find(s=>s.kind==='table-mutation').target,'roadmap_tasks');
  assert.deepEqual(sites.filter(s=>s.kind==='rpc').map(s=>s.target),[null,'ga_roadmap_structure']);
  assert.deepEqual(sites.filter(s=>s.kind==='delegated-writer').map(s=>s.operation),['toggleTask','capture','startSession']);
  assert.equal(JSON.stringify(sites).includes('private body'),false);
  assert.equal(new Set(sites.map(s=>s.id)).size,sites.length);
  assert.ok(sites.every(s=>/^[a-f0-9]{64}$/.test(s.sha256)));
});

test('dynamic imports, executable factories and external HTML references are recorded without fetching',()=>{
  const sites=scanWriterSource({path:'src/dynamic.ts',source:`import('./local-module'); import(computed); new Worker(url); new Function(body); eval(body); document.createElement('script')`});
  assert.deepEqual(sites.map(s=>[s.kind,s.operation,s.target]),[
    ['dynamic-code','import','./local-module'],['dynamic-code','import',null],['dynamic-code','Worker',null],
    ['dynamic-code','Function',null],['dynamic-code','eval',null],['dynamic-code','create-script',null],
  ]);
  const html=scanWriterSource({path:'index.html',source:`<script src="https://fixture.invalid/R085-SEC1.js"></script><script type="module" src="/src/main.tsx"></script><script>client.rpc('reviewed', {});</script>`});
  assert.deepEqual(html.map(s=>[s.kind,s.target]),[['external-script','https://fixture.invalid/R085-SEC1.js'],['entry-script','/src/main.tsx'],['rpc','reviewed']]);
});

test('malformed executable syntax and bounded invalid subjects refuse, while historical fragments remain unexecuted text',()=>{
  for(const input of [{path:'src/broken.ts',source:'const a = ('},{path:'../escape.ts',source:''},
    {path:'src/large.ts',source:' '.repeat(2*1024*1024+1)}])
    assert.throws(()=>scanWriterSource(input),error=>/^WRITER_SOURCE_/.test(error.code));
  assert.deepEqual(scanWriterSource({path:'handoff/partial.PATCH.txt',source:'@@ broken fragment'}).map(s=>s.kind),['historical-template']);
  assert.deepEqual(scanWriterSource({path:'handoff/rollback.sql.txt',source:'-- never executed\nDROP TABLE example;'}).map(s=>s.kind),['sql-template']);
});

test('a missing previously non-writer asset is incomplete, rather than silently omitted',async()=>{
  const roots=await changed('production');
  await rm(join(roots.path,'src/lib/tree.ts'));
  blocked(await inspectWriterInventory(roots),'WRITER_MISSING_FILE');
});

test('an extra source file refuses even if it contains no known writer syntax',async()=>{
  const roots=await changed('production');
  await writeFile(join(roots.path,'src/unreviewed-helper.ts'),'export const harmless = true;\n');
  const result=await inspectWriterInventory(roots);
  blocked(result,'WRITER_EXTRA_FILE');
  assert.equal(result.counts.unreviewedFiles,1);
});

test('new aliased invocation in a formerly non-writer file is caught by whole-file binding',async()=>{
  const roots=await changed('production'),path=join(roots.path,'src/lib/tree.ts');
  const before=await readFile(path,'utf8');
  const addition='\nconst opaqueWriter = globalThis["fixtureAlias"]; opaqueWriter();\n';
  assert.equal(scanWriterSource({path:'src/lib/tree.ts',source:before+addition}).length,scanWriterSource({path:'src/lib/tree.ts',source:before}).length);
  await writeFile(path,before+addition);
  blocked(await inspectWriterInventory(roots),'WRITER_SOURCE_DRIFT');
});

test('new direct site is reported as unreviewed without executing code or leaking its argument',async()=>{
  const roots=await changed('production'),path=join(roots.path,'src/lib/tree.ts');
  const marker='PRIVATE_WRITER_ARGUMENT_FIXTURE';
  await writeFile(path,(await readFile(path,'utf8'))+`\nglobalThis.__rm_a5b_subject_executed=true; client.from('roadmap_tasks').insert({title:'${marker}'});\n`);
  delete globalThis.__rm_a5b_subject_executed;
  const result=await inspectWriterInventory(roots);
  blocked(result,'WRITER_SOURCE_DRIFT');
  assert.ok(result.files.find(f=>f.surface==='production'&&f.path==='src/lib/tree.ts').sites.some(s=>s.kind==='table-mutation'&&s.operation==='insert'));
  assert.equal(JSON.stringify(result).includes(marker),false);
  assert.equal(globalThis.__rm_a5b_subject_executed,undefined);
});

test('historical SQL and source copies remain independently pinned',async()=>{
  const roots=await changed('production'),path=join(roots.path,'handoff/v2o-real-gate/0003_rollback.sql');
  await writeFile(path,(await readFile(path,'utf8'))+'\n-- unreviewed rollback change\n');
  const result=await inspectWriterInventory(roots);
  blocked(result,'WRITER_SOURCE_DRIFT');
  assert.ok(result.reviewBlockers.some(b=>b.surface==='handoff'&&b.path.endsWith('0003_rollback.sql')));
});

test('candidate guard drift and a self-updated generated hash cannot bless changed source',async()=>{
  const roots=await changed('candidate'),path=join(roots.path,'src/lib/client-fixture-boundary.ts');
  await writeFile(path,(await readFile(path,'utf8'))+'\n// unreviewed transport change\n');
  const first=await inspectWriterInventory(roots);
  blocked(first,'WRITER_SOURCE_DRIFT');
  assert.ok(first.reviewBlockers.some(b=>b.code==='WRITER_CANDIDATE_PROVENANCE_UNAVAILABLE'));
  const manifestPath=join(roots.path,'CLIENT-CANDIDATE.json'),manifest=JSON.parse(await readFile(manifestPath,'utf8'));
  manifest.files['src/lib/client-fixture-boundary.ts']=first.files.find(f=>f.surface==='candidate'&&f.path==='src/lib/client-fixture-boundary.ts').sha256;
  await writeFile(manifestPath,JSON.stringify(manifest));
  blocked(await inspectWriterInventory(roots),'WRITER_SOURCE_DRIFT');
});

test('candidate build config and extra top-level execution files are inside the exact source boundary',async()=>{
  const roots=await changed('candidate'),path=join(roots.path,'vite.config.ts');
  await writeFile(path,(await readFile(path,'utf8'))+'\n// unreviewed build alteration\n');
  const changedConfig=await inspectWriterInventory(roots);
  blocked(changedConfig,'WRITER_SOURCE_DRIFT');
  assert.ok(changedConfig.reviewBlockers.some(b=>b.surface==='candidate'&&b.path==='vite.config.ts'));
  await writeFile(path,await readFile(join(candidateRoot,'vite.config.ts')));
  await writeFile(join(roots.path,'extra-entry.mjs'),'globalThis.__rm_a5b_subject_executed=true;\n');
  delete globalThis.__rm_a5b_subject_executed;
  blocked(await inspectWriterInventory(roots),'WRITER_EXTRA_FILE');
  assert.equal(globalThis.__rm_a5b_subject_executed,undefined);
});

test('declared candidate authority, absent provenance and invalid roots fail closed',async()=>{
  const roots=await changed('candidate'),path=join(roots.path,'CLIENT-CANDIDATE.json');
  const manifest=JSON.parse(await readFile(path,'utf8'));manifest.authority.deploymentAllowed=true;
  await writeFile(path,JSON.stringify(manifest));
  blocked(await inspectWriterInventory(roots),'WRITER_CANDIDATE_PROVENANCE_UNAVAILABLE');
  await rm(path);
  blocked(await inspectWriterInventory(roots),'WRITER_CANDIDATE_PROVENANCE_UNAVAILABLE');
  blocked(await inspectWriterInventory({roadmapRoot:null,candidateRoot:false}),'WRITER_ROOT_UNSAFE');
});

test('symlink files and root aliases do not become reviewed source',async()=>{
  const roots=await changed('production'),path=join(roots.path,'src/lib/tree.ts');
  await rm(path);await symlink(join(roadmapRoot,'src/lib/tree.ts'),path);
  blocked(await inspectWriterInventory(roots),'WRITER_SOURCE_UNSAFE');
  const alias=join(temporary,'root-alias');await symlink(roadmapRoot,alias,'dir');
  blocked(await inspectWriterInventory({roadmapRoot:alias,candidateRoot}),'WRITER_ROOT_UNSAFE');
});

test('invalid UTF-8 and oversized executable sources are bounded refusals',async()=>{
  const roots=await changed('production'),path=join(roots.path,'src/lib/tree.ts');
  await writeFile(path,Buffer.from([0xff,0xfe,0x00]));
  blocked(await inspectWriterInventory(roots),'WRITER_SOURCE_ENCODING_INVALID');
  await writeFile(path,Buffer.alloc(2*1024*1024+1,0x20));
  blocked(await inspectWriterInventory(roots),'WRITER_SOURCE_LIMIT');
});

test('missing or malformed review metadata cannot certify present files',async()=>{
  const review=JSON.parse(await readFile(join(root,'access/readiness/writer-review.json'),'utf8'));
  blocked(await reviewWithManifest(undefined),'WRITER_REVIEW_UNAVAILABLE');
  const badPins=structuredClone(review);badPins.sourcePins.roadmap='0'.repeat(40);
  blocked(await reviewWithManifest(badPins),'WRITER_REVIEW_UNAVAILABLE');
  const badDisposition=structuredClone(review);badDisposition.files[0].disposition='candidate-boundary';
  blocked(await reviewWithManifest(badDisposition),'WRITER_REVIEW_UNAVAILABLE');
});

test('exact file bytes cannot hide a changed or missing reviewed call-site disposition',async()=>{
  const review=JSON.parse(await readFile(join(root,'access/readiness/writer-review.json'),'utf8'));
  const changedSite=structuredClone(review),file=changedSite.files.find(f=>f.surface==='production'&&f.path==='src/store/sync.ts');
  file.sites.find(s=>s.kind==='table-mutation').target='unreviewed_target';
  blocked(await reviewWithManifest(changedSite),'WRITER_SITE_DRIFT');
  const missingSite=structuredClone(review);
  missingSite.files.find(f=>f.surface==='production'&&f.path==='src/store/sync.ts').sites.pop();
  blocked(await reviewWithManifest(missingSite),'WRITER_SITE_DRIFT');
});
