import test from 'node:test';
import assert from 'node:assert/strict';
import {cp,lstat,mkdir,mkdtemp,readFile,readdir,readlink,rm,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';
import {prepareStaging} from '../prepare-staging.mjs';
import {prepareRecoveryHolds} from '../prepare-recovery-holds.mjs';
import {prepareRecoveryInventory} from '../prepare-recovery-inventory.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const inputs=['src','public','supabase','index.html','package.json','package-lock.json','tsconfig.json','vite.config.ts','tailwind.config.ts','postcss.config.js'];
const digest=value=>createHash('sha256').update(value).digest('hex');
const qualifiedClientSha='a920a1a63df63b0d08eb4ea52b9bdba648309522bcaf06c906210eef0c8e52d0';

async function snapshot(base,{exclude=[]}={}){
  const entries=[];
  async function visit(path){
    const name=relative(base,path).split('\\').join('/');
    if(exclude.includes(name))return;
    const stat=await lstat(path);
    if(stat.isSymbolicLink()){entries.push([name,'symlink',await readlink(path)]);return;}
    if(stat.isDirectory()){
      entries.push([name,'directory']);
      for(const child of (await readdir(path)).sort())await visit(join(path,child));
    }else if(stat.isFile())entries.push([name,'file',digest(await readFile(path))]);
    else throw Error('Unexpected isolation fixture entry: '+name);
  }
  await visit(base);return entries;
}
function calls(source,name){
  const parsed=ts.createSourceFile('fixture.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  let count=0;
  function visit(node){
    if(ts.isCallExpression(node)&&ts.isIdentifier(node.expression)&&node.expression.text===name)count++;
    ts.forEachChild(node,visit);
  }
  visit(parsed);return count;
}

test('actual default, merged protection and inventory builders remain independent in both build orders',async t=>{
  // Never prepare or delete the repository's shared preview directories.
  const workspace=await mkdtemp(join(tmpdir(),'roadmap-inventory-isolation-')),source=join(workspace,'source');
  try{
    await mkdir(source);
    for(const file of inputs)await cp(join(root,file),join(source,file),{recursive:true});
    const hosted='https://synthetic-inventory-isolation.supabase.co',marker='synthetic-inventory-hosted-env-not-a-credential';
    for(const file of ['.env','.env.local','.env.production','.env.production.local'])
      await writeFile(join(source,file),`VITE_SUPABASE_URL=${hosted}\nVITE_SUPABASE_ANON_KEY=${marker}\nSUPABASE_SERVICE_ROLE_KEY=${marker}-service-role\n`);
    const original=await snapshot(source,{exclude:['.staging']});

    const session=await prepareStaging(source),protection=await prepareRecoveryHolds(source);
    assert.equal(session,join(source,'.staging/session-fixture'));
    assert.equal(protection,join(source,'.staging/recovery-hold-fixture'));
    const sessionBefore=await snapshot(session),protectionBefore=await snapshot(protection);
    const inventory=await prepareRecoveryInventory(source);
    assert.equal(inventory,join(source,'.staging/recovery-inventory-fixture'));

    await t.test('building inventory preserves both real preceding builds and all source inputs',async()=>{
      assert.deepEqual(await snapshot(session),sessionBefore,'default session output changed');
      assert.deepEqual(await snapshot(protection),protectionBefore,'merged recovery-hold output changed');
      assert.deepEqual(await snapshot(source,{exclude:['.staging']}),original,'production source or inherited input environment changed');
      assert.deepEqual((await readdir(join(source,'.staging'))).sort(),['recovery-hold-fixture','recovery-inventory-fixture','session-fixture']);
    });

    await t.test('generated runtime namespaces and exact qualified controller cannot be mixed',async()=>{
      for(const name of ['recovery-hold-sync.ts','recovery-hold-view.ts']){
        assert.deepEqual(await readFile(join(protection,'src/store',name)),await readFile(join(root,'access/staging',name)),
          'merged preview must use its unchanged TypeScript runtime: '+name);
        assert.deepEqual(await readFile(join(inventory,'src/store',name)),await readFile(join(root,'access/staging/recovery-inventory',name)),
          'inventory preview must use its relocated runtime: '+name);
      }
      const bytes=await readFile(join(inventory,'src/store/recovery-hold-contract.mjs'));
      assert.equal(digest(bytes),qualifiedClientSha,'Commonplace-qualified pure client bytes changed');
      assert.deepEqual(bytes,await readFile(join(root,'access/staging/recovery-hold-contract.mjs')));
      assert.deepEqual(await readFile(join(inventory,'src/store/recovery-hold-contract.d.mts')),
        await readFile(join(root,'access/staging/recovery-hold-contract.d.mts')));
      const manifest=JSON.parse(await readFile(join(inventory,'RECOVERY-INVENTORY-STAGING.json'),'utf8'));
      assert.equal(manifest.contract.sha256,qualifiedClientSha);
      assert.equal(manifest.synthetic,true);assert.equal(manifest.deploy,false);
      assert.equal(manifest.productionQualified,false);assert.equal(manifest.projectionQualified,false);

      // Inspect actual executable call sites, not comments or builder strings.
      for(const [stage,activation,wrappers,preparations] of [[session,0,0,0],[protection,0,1,0],[inventory,1,0,1]]){
        const read=path=>readFile(join(stage,'src',path),'utf8');
        assert.equal(calls(await read('App.tsx'),'activateRecoveryHolds'),activation,'wrong App activation layer in '+stage);
        assert.equal(calls(await read('store/task-edit-sync.ts'),'protectRecoveryContract'),wrappers,'duplicate or missing contract wrapper in '+stage);
        assert.equal(calls(await read('store/task-edit-contract.ts'),'guardHoldPreparation'),preparations,'wrong before-queue layer in '+stage);
      }
      for(const stage of [session,protection])assert.deepEqual(await readFile(join(stage,'src/store/completion-contract.ts')),
        await readFile(join(root,'access/staging/completion-contract.ts')),'shared completion contract was replaced');
      const mirror=await readFile(join(inventory,'src/store/mirror-contract.ts'),'utf8');
      assert.match(mirror,/export function createMirrors\(/,'the generated runtime needs the real mirror controller');
      assert.doesNotMatch(mirror,/export\s*\{mirrorAddressKey\}\s*from\s*'\.\.\/mirror-contract\.ts'/,'source-test shim must never replace the runtime module');
    });

    await t.test('inventory inherits no hosted environment and rebuilding merged protection preserves it',async()=>{
      const inventoryBefore=await snapshot(inventory);
      for(const [path,type] of inventoryBefore){
        assert.notEqual(type,'symlink','generated inventory must not escape its output: '+path);
        assert.ok(!path.split('/').some(part=>part==='.env'||part.startsWith('.env.')),'inherited environment file: '+path);
        if(type!=='file')continue;
        const content=await readFile(join(inventory,path),'utf8');
        assert.ok(!content.includes(hosted)&&!content.includes(marker),'inherited hosted environment value: '+path);
      }
      const auth=await readFile(join(inventory,'src/lib/supabase.ts'),'utf8');
      const parsed=ts.createSourceFile('supabase.ts',auth,ts.ScriptTarget.Latest,true),config=new Map();
      for(const statement of parsed.statements)if(ts.isVariableStatement(statement))
        for(const declaration of statement.declarationList.declarations)
          if(ts.isIdentifier(declaration.name)&&declaration.initializer&&ts.isStringLiteralLike(declaration.initializer))
            config.set(declaration.name.text,declaration.initializer.text);
      assert.equal(config.get('url'),'http://127.0.0.1:54321');
      assert.equal(config.get('anonKey'),'synthetic-publishable-key-not-a-credential');
      assert.doesNotMatch(auth,/import[.]meta[.]env/);
      await prepareRecoveryHolds(source);
      assert.deepEqual(await snapshot(inventory),inventoryBefore,'merged builder changed independent inventory output');
      assert.deepEqual(await snapshot(session),sessionBefore,'merged builder changed independent default session output');
      assert.deepEqual(await snapshot(protection),protectionBefore,'merged builder output stopped being deterministic');
      assert.deepEqual(await snapshot(source,{exclude:['.staging']}),original);
      assert.deepEqual((await readdir(join(source,'.staging'))).sort(),['recovery-hold-fixture','recovery-inventory-fixture','session-fixture']);
    });
  }finally{await rm(workspace,{recursive:true,force:true});}
});
