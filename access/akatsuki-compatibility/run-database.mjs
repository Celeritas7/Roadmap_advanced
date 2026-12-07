// Compose the exact earlier managed fixture and all #88 assertions, then add
// the suggestion/identity acceptance at the end of its disposable transaction.
import assert from 'node:assert/strict';
import {readFile,writeFile,rm} from 'node:fs/promises';
import {createHash,randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
assert.deepEqual(process.argv.slice(2),['--fixture']);
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const original=await readFile(new URL('../application-contracts/managed-snapshot-acceptance.mjs',import.meta.url),'utf8');
const action=await readFile(new URL('../checked-actions/acceptance.mjs',import.meta.url),'utf8');
assert.equal(blob(original),'feea7373f0ef538742246c698ba18d7a855ab325');
assert.equal(blob(action),'3e89210ce96cb0b86b84062783813c565b5858b0');
const unique=randomBytes(8).toString('hex'),actionName='.compat-'+unique+'.mjs';
const target=fileURLToPath(new URL('../application-contracts/.compat-'+unique+'.mjs',import.meta.url));
const actionTarget=fileURLToPath(new URL('../checked-actions/'+actionName,import.meta.url));
const replace=(s,a,b)=>{assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b)};
const nextAction=replace(action," console.log(JSON.stringify({status:'PASS_DISPOSABLE_CHECKED_ACTION_ROUNDTRIP'",` const {historyAcceptance}=await import('../akatsuki-compatibility/database-acceptance.mjs');
 await historyAcceptance({op,sql,claims,lit,json,id,a,b,addr,task,rpc,prepare,status,publish,projection,journal,ack,mirror,skip,skipSeq,history,originalHistory,deny});
 console.log(JSON.stringify({status:'PASS_DISPOSABLE_CHECKED_ACTION_ROUNDTRIP'`);
const end="}finally{if(created)docker(['rm','-f',db]);}";
const next=replace(original,end,` const {checkedActionAcceptance}=await import('../checked-actions/${actionName}');
 await checkedActionAcceptance({op,sql,admin,claims,lit,json,id,a,b,addr,task,call,snap,data});
`+end);
try{
 await writeFile(actionTarget,nextAction,{flag:'wx',mode:0o600});await writeFile(target,next,{flag:'wx',mode:0o600});
 execFileSync(process.execPath,[target,'--fixture'],{stdio:'inherit',timeout:180000});
}finally{await rm(target,{force:true});await rm(actionTarget,{force:true})}
