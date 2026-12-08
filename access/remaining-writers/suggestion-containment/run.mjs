// Run the original managed fixture and original checked-action setup,
// then the independent suggestion-containment acceptance instead of its legacy journal tests.
// Original pinned historical tests continue in their existing workflows.
import assert from 'node:assert/strict';
import {readFile,writeFile,rm} from 'node:fs/promises';
import {createHash,randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
assert.deepEqual(process.argv.slice(2),['--fixture']);
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
async function pinned(path,sha){const s=await readFile(new URL(path,import.meta.url),'utf8');assert.equal(blob(s),sha,path);return s;}
const original=await pinned('../../application-contracts/managed-snapshot-acceptance.mjs','feea7373f0ef538742246c698ba18d7a855ab325');
const checked=await pinned('../../checked-actions/acceptance.mjs','3e89210ce96cb0b86b84062783813c565b5858b0');
const end="}finally{if(created)docker(['rm','-f',db]);}";
assert.equal(original.split(end).length,2);
const anchor=" const rpc=(who,name,args='')=>";
assert.equal(checked.split(anchor).length,2);
const unique=randomBytes(8).toString('hex'),name='.suggestion-containment-'+unique+'.mjs';
const originalTarget=fileURLToPath(new URL('../../application-contracts/'+name,import.meta.url));
const checkedTarget=fileURLToPath(new URL('../../checked-actions/'+name,import.meta.url));
const initial=checked.slice(0,checked.indexOf(anchor)).replace("snap,data}){","snap,data,db}){")+
 " const {suggestionContainmentAcceptance}=await import('../remaining-writers/suggestion-containment/acceptance.mjs');\n"+
 " await suggestionContainmentAcceptance({op,sql,admin,claims,lit,json,id,a,b,addr,task,call,snap,data,db});\n}\n";
const next=original.replace(end," const {checkedActionAcceptance}=await import('../checked-actions/"+name+"');\n"+
 " await checkedActionAcceptance({op,sql,admin,claims,lit,json,id,a,b,addr,task,call,snap,data,db});\n"+end);
try{
 await writeFile(checkedTarget,initial,{flag:'wx',mode:0o600});await writeFile(originalTarget,next,{flag:'wx',mode:0o600});
 execFileSync(process.execPath,[originalTarget,'--fixture'],{stdio:'inherit',timeout:240000});
}finally{await rm(originalTarget,{force:true});await rm(checkedTarget,{force:true})}
