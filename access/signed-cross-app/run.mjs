// Reuse the exact managed snapshot, checked command and suggestion rehearsals.
import assert from 'node:assert/strict';
import {readFile,writeFile,rm} from 'node:fs/promises';
import {createHash,randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
assert.deepEqual(process.argv.slice(2),['--fixture']);
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
async function pinned(path,sha){
 const s=await readFile(new URL(path,import.meta.url),'utf8');assert.equal(blob(s),sha,path);return s;
}
const original=await pinned('../application-contracts/managed-snapshot-acceptance.mjs','feea7373f0ef538742246c698ba18d7a855ab325');
const action=await pinned('../checked-actions/acceptance.mjs','3e89210ce96cb0b86b84062783813c565b5858b0');
await pinned('../akatsuki-compatibility/database-acceptance.mjs','3fd8ca68330b3d47f52ce410e7e097cd567482bf');
const replace=(s,a,b)=>{assert.equal(s.split(a).length,2,'Source anchor changed: '+a);return s.replace(a,()=>b)};
const unique=randomBytes(8).toString('hex'),actionName='.signed-'+unique+'.mjs';
const target=fileURLToPath(new URL('../application-contracts/.signed-'+unique+'.mjs',import.meta.url));
const actionTarget=fileURLToPath(new URL('../checked-actions/'+actionName,import.meta.url));
let nextAction=replace(action,'export async function checkedActionAcceptance({op,sql,admin,claims,lit,json,id,a,b,addr,task,call,snap,data}){',
 'export async function checkedActionAcceptance({op,sql,admin,claims,lit,json,id,a,b,addr,task,call,snap,data,db,docker,network}){');
nextAction=replace(nextAction," console.log(JSON.stringify({status:'PASS_DISPOSABLE_CHECKED_ACTION_ROUNDTRIP'",
 ` const {historyAcceptance}=await import('../akatsuki-compatibility/database-acceptance.mjs');
 await historyAcceptance({op,sql,claims,lit,json,id,a,b,addr,task,rpc,prepare,status,publish,projection,journal,ack,mirror,skip,skipSeq,history,originalHistory,deny});
 const {signedCrossApp}=await import('../signed-cross-app/acceptance.mjs');
 await signedCrossApp({op,admin,lit,json,id,a,b,db,docker,network});
 console.log(JSON.stringify({status:'PASS_DISPOSABLE_CHECKED_ACTION_ROUNDTRIP'`);
let next=replace(original,"let created=false;\ntry{","const network=db+'-net';\nlet created=false,networkCreated=false;\ntry{\n docker(['network','create',network]);networkCreated=true;");
next=replace(next,"'--network','none'","'--network',network,'--network-alias','db'");
next=replace(next,"}finally{if(created)docker(['rm','-f',db]);}",`
 const {checkedActionAcceptance}=await import('../checked-actions/${actionName}');
 await checkedActionAcceptance({op,sql,admin,claims,lit,json,id,a,b,addr,task,call,snap,data,db,docker,network});
}finally{
 try{if(created)docker(['rm','-f',db]);}
 finally{if(networkCreated)docker(['network','rm',network]);}
}`);
try{
 await writeFile(actionTarget,nextAction,{flag:'wx',mode:0o600});await writeFile(target,next,{flag:'wx',mode:0o600});
 execFileSync(process.execPath,[target,'--fixture'],{stdio:'inherit',timeout:480000});
}finally{await rm(target,{force:true});await rm(actionTarget,{force:true})}
