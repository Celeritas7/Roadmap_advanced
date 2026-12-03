import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cp,lstat,mkdir,mkdtemp,readFile,readdir,readlink,rm,symlink,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';
import {prepareRecoveryHolds} from '../prepare-recovery-holds.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const inputs=['src','public','supabase','index.html','package.json','package-lock.json','tsconfig.json','vite.config.ts','tailwind.config.ts','postcss.config.js'];
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');

// Every build runs below its own copied source root. In particular, this test
// must never replace the repository's shared session or recovery preview.
async function fixture(run){
 const workspace=await mkdtemp(join(tmpdir(),'roadmap-recovery-isolation-'));
 const source=join(workspace,'source');
 try{
  await mkdir(source);
  for(const file of inputs)await cp(join(root,file),join(source,file),{recursive:true});
  return await run(source,workspace);
 }finally{await rm(workspace,{recursive:true,force:true})}
}

async function snapshot(root,{exclude=[]}={}){
 const entries=[];
 async function visit(path){
  const name=relative(root,path).split('\\').join('/');
  if(exclude.includes(name))return;
  const stat=await lstat(path);
  if(stat.isSymbolicLink()){entries.push([name,'symlink',await readlink(path)]);return}
  if(stat.isDirectory()){
   entries.push([name,'directory']);
   for(const child of (await readdir(path)).sort())await visit(join(path,child));
  }else if(stat.isFile())entries.push([name,'file',digest(await readFile(path))]);
  else throw Error('Unexpected fixture entry: '+name);
 }
 await visit(root);return entries;
}

function unwrap(node){
 while(ts.isParenthesizedExpression(node)||ts.isAsExpression(node)||ts.isNonNullExpression(node)||ts.isTypeAssertionExpression(node))node=node.expression;
 return node;
}

function fromTable(node){
 node=unwrap(node);
 if(!ts.isCallExpression(node)||!ts.isPropertyAccessExpression(node.expression))return null;
 const access=node.expression;
 if(access.name.text==='from'){
  const table=node.arguments[0];
  return table&&ts.isStringLiteralLike(table)?table.text:'<dynamic table>';
 }
 return fromTable(access.expression);
}

async function inspectClientSources(stage){
 const clients=[],writes=[];
 async function visitDirectory(path){
  for(const entry of await readdir(path,{withFileTypes:true})){
   const file=join(path,entry.name);
   if(entry.isDirectory()){await visitDirectory(file);continue}
   if(!entry.isFile()||!/[.](?:[cm]?js|tsx?)$/.test(entry.name))continue;
   const source=await readFile(file,'utf8');
   const parsed=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true);
   const name=relative(stage,file).split('\\').join('/');
   function visit(node){
    if(ts.isCallExpression(node)){
     if(ts.isIdentifier(node.expression)&&node.expression.text==='createClient'){
      clients.push({file:name,args:node.arguments.slice(0,2).map(arg=>arg.getText(parsed))});
     }
     if(ts.isPropertyAccessExpression(node.expression)&&['insert','update','delete','upsert'].includes(node.expression.name.text)){
      const table=fromTable(node.expression.expression);
      if(table)writes.push({file:name,table,method:node.expression.name.text,line:parsed.getLineAndCharacterOfPosition(node.getStart(parsed)).line+1});
     }
    }
    ts.forEachChild(node,visit);
   }
   visit(parsed);
  }
 }
 await visitDirectory(join(stage,'src'));
 await visitDirectory(join(stage,'public'));
 return {clients,writes};
}

test('recovery fixture preserves source and the existing session preview, with only synthetic backend configuration',async()=>fixture(async source=>{
 const session=join(source,'.staging','session-fixture');
 await mkdir(join(session,'nested'),{recursive:true});
 await writeFile(join(session,'sentinel.txt'),'existing independent session preview\n');
 await writeFile(join(session,'nested','state.json'),'["existing session evidence"]\n');
 const hosted='https://synthetic-rm-a4d2d-isolation.supabase.co';
 const marker='synthetic-hosted-rm-a4d2d-env-not-a-credential';
 for(const name of ['.env','.env.local','.env.production','.env.production.local']){
  await writeFile(join(source,name),`VITE_SUPABASE_URL=${hosted}\nVITE_SUPABASE_ANON_KEY=${marker}\nSUPABASE_SERVICE_ROLE_KEY=${marker}-service-role\n`);
 }
 const before=await snapshot(source,{exclude:['.staging']});
 const sessionBefore=await snapshot(session);
 const stage=await prepareRecoveryHolds(source);
 assert.equal(stage,join(source,'.staging','recovery-hold-fixture'));
 assert.deepEqual(await snapshot(source,{exclude:['.staging']}),before,'source files and synthetic environment files must remain byte-identical');
 assert.deepEqual(await snapshot(session),sessionBefore,'the independent session fixture must not be regenerated or replaced');
 assert.deepEqual((await readdir(join(source,'.staging'))).sort(),['recovery-hold-fixture','session-fixture'],'temporary source copies must be cleaned up');

 const generated=await snapshot(stage);
 for(const [path,type] of generated){
  assert.notEqual(type,'symlink','the generated fixture must not escape through a copied link: '+path);
  assert.ok(!path.split('/').some(part=>part==='.env'||part.startsWith('.env.')),'environment file inherited: '+path);
  if(type!=='file')continue;
  const contents=await readFile(join(stage,path),'utf8');
  assert.ok(!contents.includes(hosted)&&!contents.includes(marker),'synthetic hosted credentials inherited: '+path);
  assert.doesNotMatch(contents,/https?:\/\/[^\s'"<>]+[.]supabase[.]co\b/,'hosted Supabase endpoint in generated output: '+path);
 }
 const manifest=JSON.parse(await readFile(join(stage,'RECOVERY-HOLD-STAGING.json'),'utf8'));
 assert.equal(manifest.phase,'RM-A4D2D');
 assert.equal(manifest.synthetic,true);
 assert.equal(manifest.deploy,false);
 assert.equal(manifest.productionQualified,false);
 const auth=await readFile(join(stage,'src/lib/supabase.ts'),'utf8');
 const parsed=ts.createSourceFile('supabase.ts',auth,ts.ScriptTarget.Latest,true);
 const literalConfig=new Map();
 for(const statement of parsed.statements){
  if(!ts.isVariableStatement(statement))continue;
  for(const declaration of statement.declarationList.declarations){
   if(ts.isIdentifier(declaration.name)&&declaration.initializer&&ts.isStringLiteralLike(declaration.initializer))literalConfig.set(declaration.name.text,declaration.initializer.text);
  }
 }
 assert.equal(literalConfig.get('url'),'http://127.0.0.1:54321');
 assert.equal(literalConfig.get('anonKey'),'synthetic-publishable-key-not-a-credential');
 assert.doesNotMatch(auth,/import[.]meta[.]env/,'backend configuration must not depend on inherited environment variables');
 assert.match(auth,/storageKey:\s*'rm_session_fixture_auth'/);
 const {clients,writes}=await inspectClientSources(stage);
 assert.ok(clients.length>0,'the backend client inspection must find the actual generated client');
 for(const client of clients)assert.deepEqual(client,{file:'src/lib/supabase.ts',args:['url','anonKey']},'every generated Supabase client must use the same loopback/dummy configuration');
 // Settings remain an ordinary account preference. Task state, task-associated
 // evidence, and suggestion mutations must use the checked contract writers.
 const bypasses=writes.filter(({table})=>table==='<dynamic table>'||(table.startsWith('roadmap_')&&table!=='roadmap_user_settings'));
 assert.deepEqual(bypasses,[],'direct task/suggestion writes bypass the recovery intent and checked server contracts');
}));

test('recovery fixture rejects source drift before replacing existing generated output',async()=>fixture(async source=>{
 const stage=await prepareRecoveryHolds(source);
 await writeFile(join(stage,'prior-review-sentinel.txt'),'retain the existing reviewed output on input failure\n');
 const app=join(source,'src','App.tsx');
 await writeFile(app,(await readFile(app,'utf8'))+'\n// synthetic baseline drift\n');
 const before=await snapshot(source);
 await assert.rejects(()=>prepareRecoveryHolds(source),/Source drift: src\/App[.]tsx/);
 assert.deepEqual(await snapshot(source),before,'a refused build must preserve existing output and leave no temporary source copy');
}));

test('recovery fixture refuses staging parent and output symlinks before mutating either tree',async t=>{
 for(const boundary of ['.staging','.staging/recovery-hold-fixture']){
  await t.test(boundary,async()=>fixture(async(source,workspace)=>{
   const external=join(workspace,'external');
   await mkdir(join(external,'recovery-hold-fixture'),{recursive:true});
   await writeFile(join(external,'sentinel.txt'),'outside source output boundary\n');
   await writeFile(join(external,'recovery-hold-fixture','sentinel.txt'),'must not be overwritten\n');
   if(boundary.includes('/'))await mkdir(join(source,'.staging'));
   await symlink(external,join(source,boundary),'dir');
   const sourceBefore=await snapshot(source),externalBefore=await snapshot(external);
   await assert.rejects(()=>prepareRecoveryHolds(source),/Recovery staging symlink refused/);
   assert.deepEqual(await snapshot(source),sourceBefore,'symlink refusal must precede source/output mutation');
   assert.deepEqual(await snapshot(external),externalBefore,'symlink refusal must not follow or alter the external target');
  }));
 }
});
