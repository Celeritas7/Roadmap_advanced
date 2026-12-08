// Reuse the complete atomic fixture unchanged, substituting only the new
// signed caller acceptance. No hosted profile or private input is accepted.
import assert from 'node:assert/strict';
import {readFile,writeFile,rm} from 'node:fs/promises';
import {createHash,randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
assert.deepEqual(process.argv.slice(2),['--fixture']);
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const exact=(s,a,b)=>{assert.equal(s.split(a).length,2,'Saved-work fixture anchor drift: '+a);return s.replace(a,()=>b)};
let source=await readFile(new URL('../successor/run.mjs',import.meta.url),'utf8');
assert.equal(blob(source),'b0116d34dfc3aec28c3f952b92be6ae0876aa6ae');
source=exact(source,
 "const signed=await pinned('../combined/acceptance.mjs','35900ac68a72333ba63323510d4f3697b02b4e43');",
 "const {renderCallerAcceptance}=await import('./render.mjs');\nconst signed=await renderCallerAcceptance();");
source=exact(source,"status:'PASS_COMPOSED_SIGNED_CONTAINMENT'","status:'PASS_SAVED_WORK_COMPLETE_PACKAGE'");
// The retained core witness predates this source-shaped history dependency.
// Measure its rows and sequence explicitly around the final refusal as well.
const historyRows="select jsonb_build_object('rows',(select coalesce(jsonb_agg(to_jsonb(h) order by id),'[]') from public.weekly_focus_history h),'sequence',(select jsonb_build_array(last_value,is_called) from public.weekly_focus_history_id_seq));";
source=exact(source,'  const evidence=privateRows();',
 '  const evidence=privateRows();\n  const historyBeforeInverse=op('+JSON.stringify(historyRows)+');');
source=exact(source,'assert.equal(privateRows(),evidence);',
 'assert.equal(privateRows(),evidence);assert.equal(op('+JSON.stringify(historyRows)+'),historyBeforeInverse);');
const path=fileURLToPath(new URL('.caller-run-'+randomBytes(8).toString('hex')+'.mjs',import.meta.url));
try{
 await writeFile(path,source,{flag:'wx',mode:0o600});
 execFileSync(process.execPath,['--check',path],{stdio:'inherit'});
 execFileSync(process.execPath,[path,'--fixture'],{stdio:'inherit',timeout:720000});
}finally{await rm(path,{force:true})}
