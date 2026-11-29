import {sharedCanonical,type SharedResult,type createSharedWriters} from './shared-writer-contract.ts'
import {autoTagChange,type AutoTagInput,type AutoTagVocab} from './auto-tag-contract.ts'
type Writer=ReturnType<typeof createSharedWriters>
export const MAX_AUTO_TAG_WRITES=8
export type AutoTagPassOptions={
 shared:Writer;initial:AutoTagInput[];readInputs:()=>Promise<AutoTagInput[]>;
 readVocab:()=>Promise<AutoTagVocab>;guess:(input:AutoTagInput)=>{type:string;effort:string};
 assertCurrent:()=>void;render:(result:SharedResult)=>void;report:(message:string)=>void
}
const same=(a:unknown,b:unknown)=>sharedCanonical(a)===sharedCanonical(b)
export async function runAutoTagPass(o:AutoTagPassOptions){
 let attempted=0,saved=0,conflicts=0
 o.assertCurrent()
 if(!o.initial.length)return {attempted,saved,conflicts}
 const vocab=await o.readVocab();o.assertCurrent()
 for(const input of o.initial){
  o.assertCurrent()
  if(attempted>=MAX_AUTO_TAG_WRITES)break
  try{
   // Do not take over old or another tab's pending work, even when equal.
   if(o.shared.list().some(p=>same(p.target,input.target)))continue
   const snapshot=await o.shared.read(input.target);o.assertCurrent()
   const change=autoTagChange(snapshot,input,o.guess(input),vocab)
   if(!change)continue
   const recheck=async()=>{
    o.assertCurrent()
    const rows=await o.readInputs();o.assertCurrent()
    const matches=rows.filter(r=>same(r.target,input.target))
    if(matches.length!==1||!same(matches[0],input))throw Error('Automatic tag inputs changed. Review again; no stale guess sent.')
    const currentVocab=await o.readVocab();o.assertCurrent()
    if(!same(currentVocab,vocab))throw Error('Tag vocabulary changed. Review again; no stale guess sent.')
   }
   await recheck()
   // prepare rejects any previously saved generated slot under its Web Lock.
   const intent=await o.shared.prepare(snapshot,change);o.assertCurrent()
   attempted++
   // Recheck again inside the write lock, immediately before the RPC.
   const result=await o.shared.run(intent,recheck);o.assertCurrent()
   o.render(result);o.assertCurrent()
   if(result.status==='conflict'){
    // Never rebase an automatic guess. Archive exact conflict after showing
    // the current result; the original draft remains visible in history.
    await o.shared.resolve(result,result.current,false);conflicts++
   }else{await o.shared.acknowledge(result);saved++}
   o.assertCurrent()
  }catch(e){o.assertCurrent();o.report(e instanceof Error?e.message:'Automatic tag unconfirmed; saved work was kept.')}
 }
 return {attempted,saved,conflicts}
}
