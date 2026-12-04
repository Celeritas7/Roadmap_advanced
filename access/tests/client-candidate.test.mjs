import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,cp,rm,symlink,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {prepareClientCandidate} from '../prepare-client-candidate.mjs';
import {CLIENT_ROUTE_CONTRACT} from '../client/client-route-contract.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const baseline=JSON.parse(await readFile(new URL('../client/source-baseline.json',import.meta.url),'utf8'));
async function workspace(work){
  const temp=await mkdtemp(join(tmpdir(),'roadmap-client-'));
  try{
    for(const file of Object.keys(baseline.runtime)){
      await mkdir(dirname(join(temp,file)),{recursive:true});
      await cp(join(root,file),join(temp,file));
    }
    return await work(temp);
  }finally{await rm(temp,{recursive:true,force:true});}
}
test('candidate generation is reproducible, complete and leaves original runtime bytes intact',()=>workspace(async temp=>{
  const out=await prepareClientCandidate(temp);
  const first=await readFile(join(out,'CLIENT-CANDIDATE.json'),'utf8'),manifest=JSON.parse(first);
  assert.equal(manifest.phase,'RM-A5A');
  assert.equal(manifest.profile,'synthetic-loopback-only');
  assert.deepEqual(manifest.sourcePins,CLIENT_ROUTE_CONTRACT.sourcePins);
  assert.ok(Object.values(manifest.authority).every(value=>value===false));
  for(const [file,expected] of Object.entries(baseline.runtime)){
    assert.equal(hash(await readFile(join(temp,file))),expected,'Original runtime changed: '+file);
  }
  for(const [file,expected] of Object.entries(manifest.files)){
    assert.equal(hash(await readFile(join(out,file))),expected,'Output does not match its manifest: '+file);
  }
  assert.equal(await prepareClientCandidate(temp),out);
  assert.equal(await readFile(join(out,'CLIENT-CANDIDATE.json'),'utf8'),first);
  assert.deepEqual((await readdir(join(temp,'.staging'))).sort(),['client-candidate']);
}));
test('source drift and new runtime inputs fail before replacing a previous candidate',()=>workspace(async temp=>{
  const out=await prepareClientCandidate(temp),old=await readFile(join(out,'CLIENT-CANDIDATE.json'),'utf8');
  await writeFile(join(temp,'src/client-unreviewed.ts'),'export const unreviewed = true;\n');
  await assert.rejects(()=>prepareClientCandidate(temp),/inventory changed/);
  assert.equal(await readFile(join(out,'CLIENT-CANDIDATE.json'),'utf8'),old);
  await rm(join(temp,'src/client-unreviewed.ts'));
  await writeFile(join(temp,'src/App.tsx'),'// changed runtime\n');
  await assert.rejects(()=>prepareClientCandidate(temp),/source drift/);
  assert.equal(await readFile(join(out,'CLIENT-CANDIDATE.json'),'utf8'),old);
}));
test('symlinked runtime or output cannot redirect candidate writes',()=>workspace(async temp=>{
  const outside=await mkdtemp(join(tmpdir(),'roadmap-client-outside-'));
  try{
    await writeFile(join(outside,'sentinel'),'keep');
    await symlink(outside,join(temp,'.staging'),'dir');
    await assert.rejects(()=>prepareClientCandidate(temp),/regular file or directory/);
    assert.deepEqual(await readdir(outside),['sentinel']);
    await rm(join(temp,'.staging'));
    await mkdir(join(temp,'.staging'));
    await symlink(outside,join(temp,'.staging','client-candidate'),'dir');
    await assert.rejects(()=>prepareClientCandidate(temp),/regular file or directory/);
    assert.equal(await readFile(join(outside,'sentinel'),'utf8'),'keep');
    await rm(join(temp,'.staging','client-candidate'));
    await rm(join(temp,'src/main.tsx'));
    await symlink(join(outside,'sentinel'),join(temp,'src/main.tsx'));
    await assert.rejects(()=>prepareClientCandidate(temp),/regular file or directory/);
    assert.equal(await readFile(join(outside,'sentinel'),'utf8'),'keep');
  }finally{await rm(outside,{recursive:true,force:true});}
}));
test('environment files are excluded and fixture transport refuses hosted or credential-bearing requests',()=>workspace(async temp=>{
  await writeFile(join(temp,'.env.local'),'VITE_SUPABASE_URL=https://hosted.invalid\nVITE_SUPABASE_ANON_KEY=must-not-copy\n');
  const out=await prepareClientCandidate(temp);
  await assert.rejects(()=>readFile(join(out,'.env.local')),error=>error.code==='ENOENT');
  const config=await readFile(join(out,'vite.config.ts'),'utf8');
  assert.match(config,/envDir:false/);
  const page=await readFile(join(out,'index.html'),'utf8');
  assert.doesNotMatch(page,/<(?:link|script)\b[^>]*(?:href|src)=["'](?:https?:)?\/\//i);
  const auth=await readFile(join(out,'src/lib/supabase.ts'),'utf8');
  assert.match(auth,/rm_client_candidate_fixture_auth/);
  assert.doesNotMatch(auth,/storageKey:\s*['"]rm_sb_auth['"]|must-not-copy|import\.meta\.env/);
  assert.match(auth,/detectSessionInUrl: false/);
  const module=await import(pathToFileURL(join(out,'src/lib/client-fixture-boundary.ts')).href);
  const locationDescriptor=Object.getOwnPropertyDescriptor(globalThis,'location'),fetch=globalThis.fetch;
  let sent=0;
  try{
    Object.defineProperty(globalThis,'location',{configurable:true,writable:true,value:new URL('http://127.0.0.1:5173/')});
    globalThis.fetch=async()=>{sent++;return new Response('[]',{headers:{'content-type':'application/json'}});};
    for(const url of [
      'https://production.invalid/rest/v1/roadmap_tasks',
      'http://127.0.0.1.evil.invalid:54321/rest/v1/roadmap_tasks',
      'http://user:secret@127.0.0.1:54321/rest/v1/roadmap_tasks',
      'http://127.0.0.1:54321/storage/v1/object',
      'http://127.0.0.1:54322/rest/v1/roadmap_tasks',
    ])await assert.rejects(()=>module.clientFixtureFetch(url),/disposable local/);
    assert.equal(sent,0);
    await module.clientFixtureFetch('http://127.0.0.1:54321/auth/v1/user');
    assert.equal(sent,1);
    // Exercise real fetch redirect semantics, including a caller requesting
    // follow. No action body may leave the one reviewed local service.
    let targetHits=0,sourceHits=0;
    const target=createServer((_request,response)=>{targetHits++;response.end('unexpected');});
    await new Promise((resolve,reject)=>{target.once('error',reject);target.listen(0,'127.0.0.1',resolve);});
    const source=createServer((_request,response)=>{
      sourceHits++;
      response.writeHead(307,{location:'http://127.0.0.1:'+target.address().port+'/capture'});
      response.end();
    });
    try{
      await new Promise((resolve,reject)=>{source.once('error',reject);source.listen(54321,'127.0.0.1',resolve);});
      globalThis.fetch=fetch;
      await assert.rejects(()=>module.clientFixtureFetch('http://127.0.0.1:54321/auth/v1/token',{
        method:'POST',body:'synthetic action body',redirect:'follow',
      }),/fetch failed/);
      assert.equal(sourceHits,1);assert.equal(targetHits,0);
    }finally{
      source.closeAllConnections();target.closeAllConnections();
      await Promise.all([source,target].map(server=>new Promise(resolve=>server.close(()=>resolve()))));
    }
    globalThis.fetch=async()=>{sent++;return new Response('[]');};
    globalThis.location=new URL('https://review.example.invalid/');
    assert.throws(()=>module.assertClientFixture(),/local test server/);
    await assert.rejects(()=>module.clientFixtureFetch('http://127.0.0.1:54321/rest/v1/roadmap_tasks'),/local test server/);
    assert.equal(sent,1);
  }finally{
    globalThis.fetch=fetch;
    if(locationDescriptor)Object.defineProperty(globalThis,'location',locationDescriptor);else delete globalThis.location;
  }
}));
