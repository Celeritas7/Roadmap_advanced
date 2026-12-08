// Non-activated original Home correction; source/checkout stays byte-for-byte pinned.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {preparePublicationRecoveryUi} from '../publication-recovery/prepare-client.mjs';

const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
export const roadSourceBlob='50faafa7de3ec7570daae4b5ee8b3d6b5482e446';
const anchor='export function roadGeometry(n: number, cap: number): RoadGeometry {\n';
const guard=[
 '  // Home can have no eligible stops (empty account or filtered category).',
 '  // No endpoints exist in that state; never format undefined x coordinates.',
 "  if (n <= 0) return { dOpen: '', dClosed: '', H: 0, xs: [], cap: 0, boundaryY: 0 }",
 ''
].join('\n');
export function renderEmptyHomeRoad(original){
 assert.equal(blob(original),roadSourceBlob,'Original Home geometry source drift');
 assert.equal(original.split(anchor).length,2,'Home geometry entry point changed');
 const next=original.replace(anchor,anchor+guard);
 assert.equal(next.replace(anchor+guard,anchor),original,'Candidate changed unrelated geometry');
 return next;
}
export async function prepareEmptyHomeCandidate(){
 const candidate=await preparePublicationRecoveryUi();
 try{
  const path=join(candidate.root,'src/features/home/road.ts');
  const original=await readFile(path,'utf8'),next=renderEmptyHomeRoad(original);
  await writeFile(path,next);
  await writeFile(join(candidate.root,'EMPTY-HOME-REVIEW.json'),JSON.stringify({
   phase:'RM-A5C',scope:'zero-visible-stops-only',originalBlob:roadSourceBlob,
   candidateBlob:blob(next),originalUi:true,emptyMessagePreserved:true,
   originalSourceUnchanged:true,recordsChanged:false,permissionsChanged:false,
   productionQualified:false,installationAuthorized:false,activationAuthorized:false,
  },null,2)+'\n');
  return candidate;
 }catch(e){await rm(candidate.workspace,{recursive:true,force:true});throw e}
}
