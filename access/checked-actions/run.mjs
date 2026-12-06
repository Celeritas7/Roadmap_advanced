// Reuse the existing exact #87 runner rather than another database setup.
import assert from 'node:assert/strict';
import {readFile,writeFile,rm} from 'node:fs/promises';
import {createHash,randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
assert.deepEqual(process.argv.slice(2),['--fixture']);
const original=await readFile(new URL('../application-contracts/managed-snapshot-acceptance.mjs',import.meta.url),'utf8');
assert.equal(createHash('sha1').update('blob '+Buffer.byteLength(original)+'\0').update(original).digest('hex'),'feea7373f0ef538742246c698ba18d7a855ab325');
const end="}finally{if(created)docker(['rm','-f',db]);}";
assert.equal(original.split(end).length,2);
const source=original.replace(end,` const {checkedActionAcceptance}=await import('../checked-actions/acceptance.mjs');
 await checkedActionAcceptance({op,sql,admin,claims,lit,json,id,a,b,addr,task,call,snap,data});
`+end);
const target=fileURLToPath(new URL('../application-contracts/.checked-action-'+randomBytes(8).toString('hex')+'.mjs',import.meta.url));
try{
 await writeFile(target,source,{flag:'wx',mode:0o600});
 execFileSync(process.execPath,[target,'--fixture'],{stdio:'inherit',timeout:180000});
}finally{await rm(target,{force:true})}
