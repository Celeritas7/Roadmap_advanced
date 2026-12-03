import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,cp,mkdir,readFile,readdir,rm,writeFile,symlink} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import ts from 'typescript';
import {prepareRecoveryInventory} from '../prepare-recovery-inventory.mjs';
import {prepareRecoveryHoldPresentation} from '../staging/recovery-inventory/prepare-recovery-hold-presentation.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const id=n=>'d4000000-0000-4000-8000-'+String(n).padStart(12,'0');
const hash=value=>createHash('sha256').update(value).digest('hex');
async function inventory(path,prefix=''){
  const result={};
  for(const entry of (await readdir(path,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){
    const name=prefix+entry.name;
    if(entry.isDirectory())Object.assign(result,await inventory(join(path,entry.name),name+'/'));
    else result[name]=hash(await readFile(join(path,entry.name)));
  }
  return result;
}
const memory=()=>{
  const rows=new Map([['offline-pack','retained offline bytes']]);
  return {rows,get length(){return rows.size},key:i=>[...rows.keys()][i]??null,getItem:key=>rows.get(key)??null,
    setItem:(key,value)=>rows.set(key,value),removeItem:key=>rows.delete(key)};
};

test('generated hold integration stays isolated and actual guarded controllers refuse before queue writes',async t=>{
  const temp=await mkdtemp(join(tmpdir(),'roadmap-hold-stage-'));
  try{
    for(const name of ['src','public','supabase','index.html','package.json','package-lock.json','tsconfig.json','vite.config.ts','tailwind.config.ts','postcss.config.js'])
      await cp(join(root,name),join(temp,name),{recursive:true});
    await mkdir(join(temp,'.github/workflows'),{recursive:true});
    await cp(join(root,'.github/workflows/deploy.yml'),join(temp,'.github/workflows/deploy.yml'));
    const original={src:await inventory(join(temp,'src')),public:await inventory(join(temp,'public')),supabase:await inventory(join(temp,'supabase')),
      deploy:hash(await readFile(join(temp,'.github/workflows/deploy.yml')))};
    const siblings=['session-fixture','recovery-hold-fixture'];
    for(const name of siblings){
      await mkdir(join(temp,'.staging',name),{recursive:true});
      await writeFile(join(temp,'.staging',name,'saved-review.txt'),'Retain the independent '+name+' preview.\n');
    }
    const beforePreviews=await Promise.all(siblings.map(name=>inventory(join(temp,'.staging',name))));
    // The explicit builder performs the unchanged base verification privately.
    const stage=await prepareRecoveryInventory(temp);
    assert.equal(stage,join(temp,'.staging','recovery-inventory-fixture'));

    await t.test('source preservation, exact copied controller and top-level App activation',async()=>{
      assert.deepEqual(await inventory(join(temp,'src')),original.src);
      assert.deepEqual(await inventory(join(temp,'public')),original.public);
      assert.deepEqual(await inventory(join(temp,'supabase')),original.supabase);
      assert.equal(hash(await readFile(join(temp,'.github/workflows/deploy.yml'))),original.deploy);
      for(let n=0;n<siblings.length;n++)assert.deepEqual(await inventory(join(temp,'.staging',siblings[n])),beforePreviews[n]);
      assert.deepEqual((await readdir(join(temp,'.staging'))).sort(),['recovery-hold-fixture','recovery-inventory-fixture','session-fixture']);
      assert.equal(await readFile(join(stage,'src/store/recovery-hold-contract.mjs'),'utf8'),
        await readFile(join(root,'access/staging/recovery-hold-contract.mjs'),'utf8'));
      const declaration=JSON.parse(await readFile(join(stage,'SESSION-STAGING.json'),'utf8'));
      assert.equal(declaration.synthetic,true);assert.equal(declaration.deploy,false);
      const own=JSON.parse(await readFile(join(stage,'RECOVERY-INVENTORY-STAGING.json'),'utf8'));
      assert.equal(own.preview,'recovery-inventory');assert.equal(own.productionQualified,false);assert.equal(own.projectionQualified,false);
      assert.equal(own.contract.sha256,'a920a1a63df63b0d08eb4ea52b9bdba648309522bcaf06c906210eef0c8e52d0');
      const app=ts.createSourceFile('App.tsx',await readFile(join(stage,'src/App.tsx'),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
      const activation=app.statements.filter(statement=>ts.isExpressionStatement(statement)&&ts.isCallExpression(statement.expression)&&
        ts.isIdentifier(statement.expression.expression)&&statement.expression.expression.text==='activateRecoveryHolds');
      assert.equal(activation.length,1,'the actual App arms the policy once at module evaluation, before mounting');
    });

    await t.test('generated before-prepare guards preserve exact saved bytes and original unarmed fixture convention',async()=>{
      const load=file=>import(pathToFileURL(join(stage,'src/store',file)).href);
      const gateway=await load('recovery-hold-gateway.ts');
      const {createTaskEdits}=await load('task-edit-contract.ts');
      const storage=memory(),client={rpc:async()=>{throw Error('No transport is expected');}};
      const edits=createTaskEdits({storage,client,requestId:()=>id(90)});edits.bind(id(1));
      const target={id:id(20),expectedUpdatedAt:'2026-12-03T00:00:00Z',patch:{title:'Retained title'}};
      const retained=edits.prepare([target]);assert.equal(edits.list().length,1,'older isolated fixtures remain unarmed');
      const before=[...storage.rows],calls=[];
      gateway.installRecoveryHoldPolicy({intent(){throw Error('synthetic policy denial')},rpc(){throw Error('synthetic policy denial')},
        prepare(kind,value){calls.push({kind,value});throw Error('synthetic policy denial')},request:async()=>()=>{}});
      assert.throws(()=>edits.prepare([target]),/synthetic policy denial/);
      assert.deepEqual([...storage.rows],before);assert.deepEqual(edits.list(),[retained]);
      assert.equal(calls[0].kind,'edit');assert.deepEqual(calls[0].value,[target]);
      const {createComparisonEdits}=await load('comparison-contract.ts'),comparisonStorage=memory();
      const comparisons=createComparisonEdits({storage:comparisonStorage,client,requestId:()=>id(91)});comparisons.bind(id(1));
      const patch={chosen_item:id(71)},comparisonBefore=[...comparisonStorage.rows];
      assert.throws(()=>comparisons.prepare(id(60),'2026-12-03T00:00:00Z',patch),/synthetic policy denial/);
      assert.deepEqual([...comparisonStorage.rows],comparisonBefore);
      assert.deepEqual(calls.at(-1),{kind:'comparison-edit',value:{comparisonId:id(60),expectedUpdatedAt:'2026-12-03T00:00:00Z',patch}});
      for(const [file,name] of [['mirror-contract.ts','createMirrors'],['study-report-contract.ts','createStudyReports']]){
        const module=await load(file),store=memory(),controller=module[name]({storage:store,client});controller.bind(id(1));
        const originalRows=[...store.rows];
        assert.throws(()=>controller.prepare({}),/synthetic policy denial/);
        assert.deepEqual([...store.rows],originalRows);assert.equal(calls.at(-1).kind,'opaque');
      }
      assert.throws(()=>gateway.installRecoveryHoldPolicy({}),/already installed/,'the armed policy cannot be replaced');
    });

    await t.test('presentation adapter rejects unexpected generated input without replacing it',async()=>{
      const path=join(stage,'src/features/home/HomeView.tsx'),before=await readFile(path,'utf8');
      await assert.rejects(()=>prepareRecoveryHoldPresentation(stage),/presentation source drift/);
      assert.equal(await readFile(path,'utf8'),before);
    });
    await t.test('source drift preserves the prior inventory preview and both independent previews',async()=>{
      const app=join(temp,'src/App.tsx');
      await writeFile(app,(await readFile(app,'utf8'))+'\n// refused synthetic input drift\n');
      const before=await inventory(join(temp,'.staging'));
      await assert.rejects(()=>prepareRecoveryInventory(temp),/Source drift: src\/App\.tsx/);
      assert.deepEqual(await inventory(join(temp,'.staging')),before);
    });
  }finally{await rm(temp,{recursive:true,force:true});}
});

test('inventory builder refuses output and staging-parent symlinks before mutation',async t=>{
  for(const boundary of ['.staging','.staging/recovery-inventory-fixture'])await t.test(boundary,async()=>{
    const temp=await mkdtemp(join(tmpdir(),'roadmap-inventory-link-'));
    try{
      const source=join(temp,'source'),outside=join(temp,'outside');
      await mkdir(source);await mkdir(outside);
      await writeFile(join(outside,'retained.txt'),'Untouched review evidence\n');
      if(boundary.includes('/'))await mkdir(join(source,'.staging'));
      await symlink(outside,join(source,boundary),'dir');
      const before=await inventory(outside);
      await assert.rejects(()=>prepareRecoveryInventory(source),/Recovery inventory staging symlink refused/);
      assert.deepEqual(await inventory(outside),before);
    }finally{await rm(temp,{recursive:true,force:true});}
  });
});
