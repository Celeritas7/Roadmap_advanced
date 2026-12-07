// Compose existing full private-shape fixture with a narrowly extended
 // dependency and test hook, without modifying the original repository files.
import assert from 'node:assert/strict';
import {readFile,writeFile,rm} from 'node:fs/promises';
import {createHash,randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
assert.deepEqual(process.argv.slice(2),['--fixture']);
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const exact=(s,a,b)=>{assert.equal(s.split(a).length,2,'Fixture anchor '+a);return s.replace(a,()=>b)};
const core=await readFile(new URL('../minimum-closure/managed-authority.mjs',import.meta.url),'utf8');
const final=await readFile(new URL('../minimum-closure/final-transaction-fixture.mjs',import.meta.url),'utf8');
assert.equal(blob(core),'2c0e85129c8a0c72bc6edc12ad779fb3b12a9746');
assert.equal(blob(final),'a155058d8774b60f752334ec2baea187e0b430bf');
const tag=randomBytes(8).toString('hex'),fixtureName='.package-final-'+tag+'.mjs';
const mainFile=fileURLToPath(new URL('../minimum-closure/.package-run-'+tag+'.mjs',import.meta.url));
const finalFile=fileURLToPath(new URL('../minimum-closure/'+fixtureName,import.meta.url));
let next=exact(core,"import {qualifyFinalFixture} from './final-transaction-fixture.mjs';",
 "import {qualifyFinalFixture} from './"+fixtureName+"';\nimport {answerSetup} from '../private-package-successor/fixture.mjs';");
next=exact(next,'  op(marker+integrated.setup);','  op(marker+integrated.setup);\n  if(observed)op(await answerSetup(root,a));');
next=exact(next,'if(observed)finalExecutable=qualifyFinalFixture(','if(observed)finalExecutable=await qualifyFinalFixture(');
let ext=exact(final,"import {descriptors} from '../minimum-privilege-scope/acceptance.mjs';",
 "import {descriptors} from '../minimum-privilege-scope/acceptance.mjs';\nimport {qualifyPackage} from '../private-package-successor/fixture.mjs';");
ext=exact(ext,'export function qualifyFinalFixture(','export async function qualifyFinalFixture(');
ext=exact(ext,' return executable;',' await qualifyPackage({draft,op,denied,marker,catalog,data,expectedCatalog,expectedData});\n return executable;');
try{
 await writeFile(mainFile,next,{flag:'wx',mode:0o600});await writeFile(finalFile,ext,{flag:'wx',mode:0o600});
 execFileSync(process.execPath,[mainFile,'--disposable-only','--observed-profile'],{stdio:'inherit',timeout:360000});
}finally{await rm(mainFile,{force:true});await rm(finalFile,{force:true})}
