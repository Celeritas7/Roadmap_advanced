import {sharedCanonical,sharedInputBytes,type SharedSnapshot,type SharedTarget} from './shared-writer-contract.ts'
type Json=Record<string,unknown>
export type ManualTagField='type'|'effort'
export type ManualTagPatch=Partial<Record<ManualTagField,string>>
export type ManualTagVocab=Record<ManualTagField,string[]>
const object=(v:unknown):v is Json=>!!v&&typeof v==='object'&&!Array.isArray(v)

// The R022 adapter's key is board/item/sub; item_key may itself contain '/'
// or Unicode. Never split/reconstruct it or normalize the saved address.
export function manualTagTarget(address:unknown):SharedTarget{
 if(!object(address)||typeof address.board_id!=='string'||!address.board_id||address.board_id.includes('/')||
  typeof address.item_key!=='string'||typeof address.sub_id!=='string'||!address.sub_id||address.sub_id.includes('/'))
  throw Error('Invalid original task address.')
 const key=address.board_id+'/'+address.item_key+'/'+address.sub_id
 if(new TextEncoder().encode(key).length>1024||/[\x00-\x1f\x7f]/.test(key))throw Error('Invalid original task address.')
 const target:SharedTarget={kind:'document',doc:'task_tags',path:'rm',key}
 sharedInputBytes(target)
 return target
}
export function manualTagValue(snapshot:SharedSnapshot):Json{
 const t=snapshot.target
 if(t.kind!=='document'||t.doc!=='task_tags'||t.path!=='rm')throw Error('Review the original Roadmap tag first.')
 if(snapshot.record===null)return {}
 if(snapshot.record.deleted_at!==null)throw Error('This tag was removed. Manual correction cannot restore a removed tag.')
 if(!object(snapshot.record.value))throw Error('Existing tag has an unsupported shape. Original value was kept.')
 return JSON.parse(sharedCanonical(snapshot.record.value))
}
export function manualTagChange(snapshot:SharedSnapshot,patch:ManualTagPatch,vocab:ManualTagVocab){
 const before=manualTagValue(snapshot)
 const fields=Object.keys(patch)
 if(!fields.length||fields.some(k=>k!=='type'&&k!=='effort'))throw Error('Select a manual tag correction.')
 for(const field of fields as ManualTagField[]){
  const v=patch[field]
  if(typeof v!=='string'||!vocab[field].includes(v))throw Error('Choose a reviewed tag vocabulary value.')
 }
 if(fields.every(k=>before[k]===patch[k as ManualTagField])&&before.guessed===false)throw Error('No manual tag change.')
 // Do not use the merged WF/RM view or synthesize level/defaults. Preserve all
 // existing Roadmap fields (including future nested/unknown metadata).
 const value={...before,...patch,guessed:false}
 const change={op:'put',value}
 if(sharedInputBytes(change)>32768)throw Error('Corrected tag exceeds the reviewed input bounds.')
 return change
}
