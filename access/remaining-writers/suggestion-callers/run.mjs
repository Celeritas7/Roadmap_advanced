// The prior complete package and signed saved-work acceptance remain intact.
// Only the precisely rendered ordinary reason helper and caller extension
// are substituted. There is no hosted profile, private packet, or installer.
import assert from 'node:assert/strict';
import {readFile,writeFile,rm} from 'node:fs/promises';
import {createHash,randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {renderPackageFixture} from './render.mjs';
assert.deepEqual(process.argv.slice(2),['--fixture']);
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const exact=(s,a,b)=>{assert.equal(s.split(a).length,2,'Suggestion runner anchor: '+a);return s.replace(a,()=>b)};
const tag=randomBytes(8).toString('hex'),fixtureName='.suggestion-fixture-'+tag+'.mjs';
const fixturePath=fileURLToPath(new URL(fixtureName,import.meta.url));
const entryPath=fileURLToPath(new URL('.suggestion-run-'+tag+'.mjs',import.meta.url));
let source=await readFile(new URL('../successor/run.mjs',import.meta.url),'utf8');
assert.equal(blob(source),'b0116d34dfc3aec28c3f952b92be6ae0876aa6ae');
source=exact(source,
 "const signed=await pinned('../combined/acceptance.mjs','35900ac68a72333ba63323510d4f3697b02b4e43');",
 "const {renderCallerAcceptance}=await import('./render.mjs');\nconst signed=await renderCallerAcceptance();");
source=exact(source,'../remaining-writers/successor/fixture.mjs','../remaining-writers/suggestion-callers/'+fixtureName);
source=exact(source,'  await combinedSignedAcceptance({op,admin,lit,json,id,a,b,db,docker,network});',
 '  const ordinaryEvidence=await combinedSignedAcceptance({op,admin,lit,json,id,a,b,db,docker,network});');
source=exact(source,"status:'PASS_COMPOSED_SIGNED_CONTAINMENT'","status:'PASS_ORDINARY_SUGGESTION_COMPLETE_PACKAGE'");
// The original core witness predates both source-shaped dependency groups.
// Their records, sequence values and exact routine metadata must also remain
// unchanged when the final nonempty inverse refuses.
const historyRows="select jsonb_build_object('rows',(select coalesce(jsonb_agg(to_jsonb(h) order by id),'[]') from public.weekly_focus_history h),'sequence',(select jsonb_build_array(last_value,is_called) from public.weekly_focus_history_id_seq));";
source=exact(source,'  const evidence=privateRows();',
 '  const evidence=privateRows();\n  const historyBeforeInverse=op('+JSON.stringify(historyRows)+');\n'+
 '  const ordinaryBeforeInverse=ordinaryEvidence.ordinaryWitness();');
source=exact(source,'assert.equal(privateRows(),evidence);',
 'assert.equal(privateRows(),evidence);assert.equal(op('+JSON.stringify(historyRows)+'),historyBeforeInverse);\n'+
 '  assert.deepEqual(ordinaryEvidence.ordinaryWitness(),ordinaryBeforeInverse);');
try{
 for(const [path,value] of [[fixturePath,await renderPackageFixture()],[entryPath,source]]){
  await writeFile(path,value,{flag:'wx',mode:0o600});
  execFileSync(process.execPath,['--check',path],{stdio:'inherit'});
 }
 execFileSync(process.execPath,[entryPath,'--fixture'],{stdio:'inherit',timeout:720000});
}finally{for(const path of [entryPath,fixturePath])await rm(path,{force:true})}
