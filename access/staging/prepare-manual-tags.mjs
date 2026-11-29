import {cp,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
const replace=(s,a,b)=>{if(s.split(a).length!==2)throw Error('Manual tag source drift: '+a.slice(0,90));return s.replace(a,b)}
export async function prepareManualTags(stage){
 for(const file of ['manual-tag-contract.ts','manual-tag-sync.ts'])
  await cp(new URL('./'+file,import.meta.url),join(stage,'src/store',file))
 const dir=join(stage,'src/features/home')
 await cp(new URL('./ManualTagCorrection.tsx',import.meta.url),join(dir,'ManualTagCorrection.tsx'))
 const hubPath=join(stage,'src/lib/rmHub.ts')
 let hub=await readFile(hubPath,'utf8')
 hub=replace(hub,`export async function correctTag(_addr:WfAddr,_patch:{type?:string;effort?:string}):Promise<void>{
 throw Error('Shared document writes require their separate contract review.')
}`,`export {reviewCurrentTag,correctTag} from '../store/manual-tag-sync.ts'
export type {ManualTagReview} from '../store/manual-tag-sync.ts'`)
 await writeFile(hubPath,hub)
 const path=join(dir,'NowStrip.tsx');let now=await readFile(path,'utf8')
 now=replace(now,"import { addrKey, correctTag, hubInstance, hubPlaces, hubTags, tagAddr } from '../../lib/rmHub.ts'","import { addrKey, hubInstance, hubPlaces } from '../../lib/rmHub.ts'\nimport {ManualTagCorrection} from './ManualTagCorrection.tsx'")
 now=replace(now,"  if (hubState !== 'live') return null","  if (hubState !== 'live') return <ManualTagCorrection />")
 const start=now.indexOf('  const tag = live ?'),end=now.indexOf('\n  return (',start)
 if(start<0||end<0)throw Error('Manual tag cache source drift')
 now=now.slice(0,start)+now.slice(end)
 const block=now.indexOf('      {live && tag && ('),finish=now.indexOf('\n      <WeeklyReview />',block)
 if(block<0||finish<0)throw Error('Manual tag UI source drift')
 now=now.slice(0,block)+'      <ManualTagCorrection />\n'+now.slice(finish)
 await writeFile(path,now)
}
