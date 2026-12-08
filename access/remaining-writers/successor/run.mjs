// Extend the unchanged full managed fixture and current signed acceptance.
// The actual app runs on the complete atomic installation tested here.
import assert from 'node:assert/strict';
import {readFile,writeFile,rm} from 'node:fs/promises';
import {createHash,randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
assert.deepEqual(process.argv.slice(2),['--fixture']);
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const exact=(s,a,b)=>{assert.equal(s.split(a).length,2,'Atomic fixture anchor: '+a);return s.replace(a,()=>b)};
async function pinned(path,pin){const s=await readFile(new URL(path,import.meta.url),'utf8');assert.equal(blob(s),pin,path);return s;}
const core=await pinned('../../minimum-closure/managed-authority.mjs','2c0e85129c8a0c72bc6edc12ad779fb3b12a9746');
const final=await pinned('../../minimum-closure/final-transaction-fixture.mjs','a155058d8774b60f752334ec2baea187e0b430bf');
await pinned('../../private-package-successor/fixture.mjs','c5a6a72dd3200f7a826e57447307c33940618d6b');
await pinned('../../final-combined/caller-fixture.mjs','8b841656be7b238ba127e1915b09a6048e86bad2');
const signed=await pinned('../combined/acceptance.mjs','35900ac68a72333ba63323510d4f3697b02b4e43');
await pinned('../combined/weekly-focus.mjs','c27242a6d91a7059dc73736498931dd63802d8ee');
const tag=randomBytes(8).toString('hex'),fn='.containment-final-'+tag+'.mjs',sn='.containment-signed-'+tag+'.mjs';
const corePath=fileURLToPath(new URL('../../minimum-closure/.containment-run-'+tag+'.mjs',import.meta.url));
const finalPath=fileURLToPath(new URL('../../minimum-closure/'+fn,import.meta.url));
const signedPath=fileURLToPath(new URL('../combined/'+sn,import.meta.url));
let next=exact(core,"import {qualifyFinalFixture} from './final-transaction-fixture.mjs';",
 "import {qualifyFinalFixture} from './"+fn+"';\n"+
 "import {callerSetup} from '../final-combined/caller-fixture.mjs';\n"+
 "import {combinedSignedAcceptance} from '../remaining-writers/combined/"+sn+"';\n"+
 "import {fullCatalogSql,rowsSql,privateTables} from '../remaining-writers/successor/witness.mjs';\n"+
 "import {aclWitnessSql as containmentAclWitnessSql} from '../remaining-writers/suggestion-containment/acl.mjs';");
next=exact(next,'  op(marker+integrated.setup);','  op(marker+integrated.setup);\n  if(observed)op(await callerSetup(root,a,b));');
next=exact(next,'if(observed)finalExecutable=qualifyFinalFixture(','if(observed)finalExecutable=await qualifyFinalFixture(');
next=exact(next,' let created=false;\n try{'," const network=db+'-net';\n let created=false,networkCreated=false;\n try{\n  docker(['network','create',network]);networkCreated=true;");
next=exact(next,"'--network','none'","'--network',network,'--network-alias','db'");
next=exact(next,'/RM_FINAL_PRIVATE_STATE_NONEMPTY|RM_MANAGED_INVERSE_NONEMPTY/',
 '/RM_CONTAINMENT_INVERSE_NONEMPTY|RM_FINAL_PRIVATE_STATE_NONEMPTY|RM_MANAGED_INVERSE_NONEMPTY/');
next=exact(next," }finally{if(created)docker(['rm','-f',db]);}",`  // Revoke only the two synthetic admissions made by the original fixture.
  // Their existing roots, projections, receipts and history remain in place.
  assert.equal(op("select count(*) from ga_private.rm_min_sources where enabled;"),'2');
  op('update ga_private.rm_min_sources set enabled=false where id in ('+[id(21),id(22)].map(lit).join(',')+') and enabled;');
  await combinedSignedAcceptance({op,admin,lit,json,id,a,b,db,docker,network});
  check('original 30 cells remain contained after composed signed roundtrip',aclWitnessSql(false));
  const cells=JSON.parse(op(containmentAclWitnessSql));
  assert.equal(cells.effective.length,10);assert.ok(cells.effective.every(x=>x[3]===false));
  const signedRows=op(rowsSql),signedCatalog=op(fullCatalogSql);
  const privateRows=()=>op('select jsonb_build_array('+privateTables.map(t=>"(select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text),'[]') from ga_private."+t+' x)').join(',')+');');
  const evidence=privateRows();
  denied('complete inverse holds actual signed server and suggestion evidence','postgres',marker+finalExecutable.i,/RM_CONTAINMENT_INVERSE_NONEMPTY/);
  assert.equal(op(rowsSql),signedRows);assert.equal(op(fullCatalogSql),signedCatalog);assert.equal(privateRows(),evidence);
  console.log(JSON.stringify({status:'PASS_COMPOSED_SIGNED_CONTAINMENT',atomicInstallation:true,
   currentStagedWeeklyFocus:true,realSignedPostgREST:true,completionAndSkip:true,allFortyPrivilegeCellsContained:true,
   nonemptyInverseHeld:true,privateBytesBound:false,productionQualified:false,installationAuthorized:false,activationAuthorized:false}));
 }finally{
  try{if(created)docker(['rm','-f',db]);}
  finally{if(networkCreated)docker(['network','rm',network]);}
 }`);
let ext=exact(final,"import {descriptors} from '../minimum-privilege-scope/acceptance.mjs';",
 "import {descriptors} from '../minimum-privilege-scope/acceptance.mjs';\nimport {qualifyContainmentPackage} from '../remaining-writers/successor/fixture.mjs';");
ext=exact(ext,'export function qualifyFinalFixture(','export async function qualifyFinalFixture(');
ext=exact(ext,' return executable;',
 ' return await qualifyContainmentPackage({draft,op,denied,marker,catalog,data,expectedCatalog,expectedData});');
// Adjust only fixture identity and prior receipt counts. The current signed
// app/transport/fault assertions remain the same pinned acceptance source.
let app=exact(signed,'/^rm-app-contract-[a-f0-9]{16}$/','/^rm-managed-[a-f0-9]{16}$/');
for(const table of ['rm_min_suggestion_receipts','rm_wf_server_receipts']){
 app=exact(app,'assert.equal(op("select count(*) from ga_private.'+table+';"),\'3\');',
  'assert.equal(op("select count(*) from ga_private.'+table+';"),\'0\');');
 app=exact(app,'assert.equal(op("select count(*) from ga_private.'+table+';"),\'5\');',
  'assert.equal(op("select count(*) from ga_private.'+table+';"),\'2\');');
}
try{
 for(const [path,source] of [[corePath,next],[finalPath,ext],[signedPath,app]]){
  await writeFile(path,source,{flag:'wx',mode:0o600});
  execFileSync(process.execPath,['--check',path],{stdio:'inherit'});
 }
 execFileSync(process.execPath,[corePath,'--disposable-only','--observed-profile'],{stdio:'inherit',timeout:720000});
}finally{for(const path of [corePath,finalPath,signedPath])await rm(path,{force:true})}
