// Preserve the complete suggestion UI and durable publication controller.
// Only these named source-26 refusals gain a non-retried transport code.
import assert from 'node:assert/strict';
import {readFile,writeFile,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {prepareSuggestionUi} from '../suggestion-ui/prepare-client.mjs';

const repo=fileURLToPath(new URL('../../../',import.meta.url));
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const inputs=Object.freeze({
 'access/remaining-writers/suggestion-ui/prepare-client.mjs':'bc5faf6f326efc1d2731fe45255c889f7b5fc65d',
 'access/staging/publication-contract.ts':'2c8a0504eccd2b741a5bcfae54bd8ee32981aa8b',
});
export const publicationRefusalMessages=Object.freeze([
 'publication task changed','publication mirror changed','publication native address changed',
 'original suggestion cannot be replaced','live suggestion must be retained or explicitly replaced',
 'no live suggestion to synchronize','existing banner requires reconciliation','suggestion identity already used',
]);
const predecessor=`const refusals=new Set([
 '22023:invalid publication input bounds','22023:suggestion time requires review',
 '40001:publication task changed','40001:publication mirror changed','40001:publication native address changed',
 '40001:original suggestion cannot be replaced','40001:live suggestion must be retained or explicitly replaced',
 '40001:no live suggestion to synchronize','40001:existing banner requires reconciliation','40001:suggestion identity already used'
])`;

export async function renderPublicationRecoveryContract(source){
 const retained=source??await readFile(join(repo,'access/staging/publication-contract.ts'),'utf8');
 assert.equal(blob(retained),inputs['access/staging/publication-contract.ts'],'Retained publication contract drift');
 assert.equal(retained.split(predecessor).length,2,'Publication refusal allowlist drift');
 const additions=publicationRefusalMessages.map(message=>JSON.stringify('PT409:'+message)).join(',\n ');
 // Retain the exact older 40001/22023 pairs. Unlisted PT409 and genuine
 // serialization failures still cannot authorize a rejected-draft archive.
 return retained.replace(predecessor,()=>predecessor.slice(0,-3)+',\n '+additions+'\n])');
}

export async function preparePublicationRecoveryUi(){
 for(const [path,pin] of Object.entries(inputs))
  assert.equal(blob(await readFile(join(repo,path))),pin,'Publication recovery input drift: '+path);
 const f=await prepareSuggestionUi();
 try{
  const path=join(f.root,'src/suggestion/store/publication-contract.ts');
  const candidate=await renderPublicationRecoveryContract(await readFile(path,'utf8'));
  await writeFile(path,candidate);
  await writeFile(join(f.root,'PUBLICATION-RECOVERY-UI.json'),JSON.stringify({
   phase:'RM-A5C',base:'91f6f3f45e525ada189a2a15b9a452229500fbd8',sourcePins:inputs,
   transformedFile:'src/suggestion/store/publication-contract.ts',candidateBlob:blob(candidate),
   addedRefusals:publicationRefusalMessages.map(message=>'PT409:'+message),
   originalUi:true,originalDurableController:true,explicitRejectedArchive:true,
   predecessorRefusalsRetained:true,genericSerializationArchiveAllowed:false,
   oldSavedPayloadMigration:false,newWriterAuthority:false,productionQualified:false,
   installationAuthorized:false,deploymentAllowed:false,
  },null,2)+'\n');
  return f;
 }catch(error){await rm(f.workspace,{recursive:true,force:true});throw error}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 if(process.argv.slice(2).join(' ')!=='--fixture')throw Error('Use --fixture; no hosted configuration is supported.');
 console.log((await preparePublicationRecoveryUi()).root);
}
