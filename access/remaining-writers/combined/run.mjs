// Use the original managed fixture and exact checked-action initialization,
// then the merged 3B3 acceptance and the combined signed browser acceptance.
// All resources are created and removed on an isolated CI Docker network.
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
await pinned('../suggestion-containment/acceptance.mjs','82f556ce1a04defb4601ff3bdbc18f1a01055e5e');
await pinned('../server-journal/prepare-client.mjs','4cd9af017345e17836a56db74233bb1f6c987cdb');
await pinned('../server-journal/source.mjs','824926c56895e609e958c8b66b78d73c54cc2c4b');
await pinned('../../signed-cross-app/acceptance.mjs','76385772a72e58c6047ccb8f2c4d347b916da9ea');
await pinned('../../signed-cross-app/weekly-focus.mjs','b1537fdb2ee76ba3f7c5050292d54d6a46c5271b');
function exact(s,a,b){assert.equal(s.split(a).length,2,'Combined fixture anchor drift: '+a);return s.replace(a,()=>b);}
const anchor=" const rpc=(who,name,args='')=>";
assert.equal(checked.split(anchor).length,2);
const unique=randomBytes(8).toString('hex'),name='.combined-'+unique+'.mjs';
const originalTarget=fileURLToPath(new URL('../../application-contracts/'+name,import.meta.url));
const checkedTarget=fileURLToPath(new URL('../../checked-actions/'+name,import.meta.url));
const initial=exact(checked.slice(0,checked.indexOf(anchor)),'snap,data}){','snap,data,db,docker,network}){')+
 " const {suggestionContainmentAcceptance}=await import('../remaining-writers/suggestion-containment/acceptance.mjs');\n"+
 " await suggestionContainmentAcceptance({op,sql,admin,claims,lit,json,id,a,b,addr,task,call,snap,data,db});\n"+
 " const {combinedSignedAcceptance}=await import('../remaining-writers/combined/acceptance.mjs');\n"+
 " await combinedSignedAcceptance({op,admin,lit,json,id,a,b,db,docker,network});\n}\n";
let next=exact(original,"let created=false;\ntry{","const network=db+'-net';\nlet created=false,networkCreated=false;\ntry{\n docker(['network','create',network]);networkCreated=true;");
next=exact(next,"'--network','none'","'--network',network,'--network-alias','db'");
next=exact(next,"}finally{if(created)docker(['rm','-f',db]);}",
 " const {checkedActionAcceptance}=await import('../checked-actions/"+name+"');\n"+
 " await checkedActionAcceptance({op,sql,admin,claims,lit,json,id,a,b,addr,task,call,snap,data,db,docker,network});\n"+
 "}finally{\n try{if(created)docker(['rm','-f',db]);}\n finally{if(networkCreated)docker(['network','rm',network]);}\n}");
try{
 await writeFile(checkedTarget,initial,{flag:'wx',mode:0o600});
 await writeFile(originalTarget,next,{flag:'wx',mode:0o600});
 execFileSync(process.execPath,[originalTarget,'--fixture'],{stdio:'inherit',timeout:480000});
}finally{await rm(originalTarget,{force:true});await rm(checkedTarget,{force:true})}
