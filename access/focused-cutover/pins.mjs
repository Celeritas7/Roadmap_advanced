// Exact reviewed inputs, not a deployment or execution authorization.
import assert from 'node:assert/strict';
import {readFile,lstat,realpath} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
export const sourcePins=Object.freeze({
 roadmap:'62dedeb0d6143a71c97d9152c84c4f150c909ef1',
 commonplace:'d11e95ea77c42dfb2ef7e83ae17d1e4f3e387e8a'
});
const pins=Object.freeze({
 'stream-compatibility/acceptance.mjs':'f094a95cdf94ba7ee737a90cd3e8c93aaaae8a8f',
 'stream-compatibility/prepare.mjs':'02d24e83be8dba1d2e299f1a620045448214e71d',
 'stream-compatibility/prototype.sql':'b671894277893bcdfa508d0539f7bd7b7872cde1',
 'stream-compatibility/client.ts':'c49365b38713a5d4edc065f1e3e70a47c72943f2',
 'stream-compatibility/StreamDelivery.tsx':'8549712a39077885d740fce628bc99602babb712',
 'stream-compatibility/prepare-client.mjs':'5f55b72857673262589db080929a505d02372b46',
 'stream-compatibility/qualify.mjs':'b9378c60b482c09d2471202546df90fe55b6d9b5',
 'tests/prospective-mirror-compatibility.test.mjs':'79c4f6eb924d9a27d779c344cb461a6d5d63f88f',
 'mirror-compatibility/prepare.mjs':'df84bc3fe7be15ac6b9c3a1a96c1a353e4c7b071',
 'mirror-compatibility/prototype.sql':'8188c13b1967ec48fe084934085818561b3b92b3',
 'mirror-visibility/MirrorVisibility.tsx':'e14c9a716411b92a9d4ea6cb66779d8b2b697cf8',
 'mirror-visibility/contract.d.mts':'3c57d37f7383fcc946741bea759d14846e7fa698',
 'mirror-visibility/contract.mjs':'56fe7a268f89ed5e4c11467f24607bc03469ed46',
 'mirror-visibility/prepare.mjs':'ccb11f7db13384d09b75727557b0073b1ee7ad17',
 'mirror-visibility/projection-fixture.sql':'8d183800b85d23f906be334af05eafb15db2e58c',
 'client/owner-snapshot.ts':'995e53d35f8d10284583da719e8606f70058ed29',
 'readiness/catalog-preflight.sql':'f177ea7d31ed962175a4ef171c7afceb313664a2',
 'readiness/catalog-review.mjs':'81b7bf0ca628784442c9ece19d5bd8175035ad86'
});
const digest=(algorithm,b)=>createHash(algorithm).update(b).digest('hex');
export async function pinned(path){
 assert.ok(Object.hasOwn(pins,path),'Unreviewed input');
 const file=fileURLToPath(new URL('../'+path,import.meta.url)),st=await lstat(file);
 assert.ok(st.isFile()&&!st.isSymbolicLink()&&st.size<=4*1024*1024);
 assert.equal(await realpath(file),resolve(file));
 const bytes=await readFile(file),gitBlob=digest('sha1',Buffer.concat([Buffer.from('blob '+bytes.length+'\0'),bytes]));
 assert.equal(gitBlob,pins[path],path+' exact source changed');
 return bytes.toString('utf8');
}
export async function reviewInputs(){
 const inputs={};
 for(const path of Object.keys(pins)){
  const source=await pinned(path);
  inputs['access/'+path]={gitBlob:pins[path],sha256:digest('sha256',source)};
 }
 return {protocol:'rm-a5b-focused-cutover-review-v1',sourcePins,inputs,
  status:'NO_GO',nextReview:'A5C_CURRENT_METADATA_ONLY',
  hostedCatalogVerified:false,productionQualified:false,installationAuthorized:false,
  deploymentAuthorized:false,admissionAuthorized:false,activationAuthorized:false,
  metadataExecutionAuthorized:false,recoveryAuthorized:false,
  completionAcceptanceRequired:true,signedPostgrestAcceptanceRequired:true,
  sourceCreationAttestationRequired:true,multiSourceCompatibilityRequired:true};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 assert.deepEqual(process.argv.slice(2),['--review-only']);
 console.log(JSON.stringify(await reviewInputs(),null,2));
}
