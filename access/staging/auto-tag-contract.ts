import {manualTagTarget} from './manual-tag-contract.ts'
import {sharedCanonical,sharedInputBytes,type SharedSnapshot,type SharedTarget} from './shared-writer-contract.ts'
type Json=Record<string,unknown>
const object=(v:unknown):v is Json=>!!v&&typeof v==='object'&&!Array.isArray(v)
const date=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v))
const missing=(v:unknown)=>v===null||v===undefined
export type AutoTagInput={target:SharedTarget;address:Json;taskId:string;title:string;ctx:string[];level:string;wfUpdatedAt:string;rmSeq:number|null;taskVersion:string}
export type AutoTagVocab={type:string[];effort:string[];level:string[]}

// R022 view supplies the source version and exact joined Roadmap sequence.
// An incomplete/ambiguous projection is not permission to generate a tag.
export function captureAutoTagInput(owner:string,view:unknown,address:unknown,task:unknown,level:string|null,version:string):AutoTagInput|null{
 try{
  if(!object(view)||!object(address)||!object(task)||!level||view.user_id!==owner||
   task.kind!=='task'||typeof task.id!=='string'||!Array.isArray(task.tags)||!task.tags.includes('wf')||task.tags.includes('orphaned')||task.tags.includes('parked')||
   task.done!==false||typeof task.title!=='string'||task.title!==view.title||!date(task.updated_at)||
   view.done!==false||view.parked!==false||view.deleted!==false||view.guessed===false||
   !date(view.wf_updated_at)||!(view.rm_seq===null||Number.isSafeInteger(view.rm_seq)&&Number(view.rm_seq)>=0)||
   !(view.ctx===null||Array.isArray(view.ctx)&&view.ctx.every(x=>typeof x==='string')))return null
  if(!missing(view.type)&&!missing(view.effort)&&!missing(view.level))return null
  const target=manualTagTarget(address)
  if(target.kind!=='document'||view.addr_key!==target.key||
   view.board_id!==address.board_id||view.item_key!==address.item_key||view.sub_id!==address.sub_id)return null
  if(view.addr!==undefined&&view.addr!==null&&sharedCanonical(view.addr)!==sharedCanonical(address))return null
  return {target,address:JSON.parse(sharedCanonical(address)),taskId:task.id,title:task.title,
   ctx:view.ctx===null?[]:[...view.ctx] as string[],level,wfUpdatedAt:view.wf_updated_at,
   rmSeq:view.rm_seq as number|null,taskVersion:sharedCanonical({id:task.id,title:task.title,tags:task.tags,updated_at:task.updated_at,version})}
 }catch{return null}
}
export function autoTagChange(snapshot:SharedSnapshot,input:AutoTagInput,guess:{type:string;effort:string},vocab:AutoTagVocab):Json|null{
 if(sharedCanonical(snapshot.target)!==sharedCanonical(input.target))throw Error('Automatic tag target changed.')
 // A tombstone is not absent. Unmarked historical values are ambiguous and
 // must not be adopted as generated data. Explicit manual false always wins.
 const record=snapshot.record
 if(record&&(record.deleted_at!==null||!object(record.value)||record.value.guessed!==true))return null
 if((record?.seq??null)!==input.rmSeq)return null
 const before=record?record.value as Json:{}
 const value={...before},proposed={type:guess.type,effort:guess.effort,level:input.level}
 let changed=false
 for(const field of ['type','effort','level'] as const){
  if(!missing(before[field]))continue
  if(typeof proposed[field]!=='string'||!vocab[field].includes(proposed[field]))return null
  value[field]=proposed[field];changed=true
 }
 if(!changed)return null
 value.guessed=true
 const change={op:'put',value}
 if(sharedInputBytes(change)>32768)throw Error('Automatic tag exceeds the reviewed input bounds.')
 return change
}
export function parseAutoTagVocab(rows:unknown):AutoTagVocab{
 if(!Array.isArray(rows))throw Error('Tag vocabulary unavailable.')
 const vocab:AutoTagVocab={type:[],effort:[],level:[]}
 for(const field of ['type','effort','level'] as const){
  const id=field==='type'?'task_type':field
  const matches=rows.filter(r=>object(r)&&r.id===id)
  const values=matches.length===1&&object(matches[0].schema)?matches[0].schema.values:null
  if(!Array.isArray(values)||!values.length||!values.every(v=>typeof v==='string'&&v.length>0)||new Set(values).size!==values.length)throw Error('Tag vocabulary requires review.')
  vocab[field]=values.slice().sort()
 }
 return vocab
}
