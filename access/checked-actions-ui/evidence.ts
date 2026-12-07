// Validate the entire independently read owner snapshot before allowing a
// checked action. A display classification is not itself source admission.
import type {TaskRow} from '../../src/types.ts'
import {parseMinimumSnapshot} from '../minimum-enabled/task-view.mjs'
import {projectCurrentPlan} from '../application-integration/plan-filter.ts'
import {canonical} from '../staging/mirror-contract.ts'
export type ActionEvidence=Readonly<{owner:string;rows:TaskRow[];task:TaskRow;assessment:string;baseSeq:number|null;started:number}>
export const sameRow=(a:unknown,b:unknown)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b))
export function buildEvidence(raw:unknown,owner:string,rows:TaskRow[],id:string,started:number):ActionEvidence{
 projectCurrentPlan(raw,owner,rows)
 const snapshot=parseMinimumSnapshot(raw,owner)
 const task=rows.find(r=>r.id===id)
 const assessed=snapshot.visibility.records.find((r:{task_id:string})=>r.task_id===id)
 if(!task||task.kind!=='task'||!assessed||!task.tags.includes('wf'))throw Error('This task has no current Weekly Focus mirror evidence.')
 const seq=Number(assessed.source_seq)
 const baseSeq=assessed.state==='linked'&&Number.isSafeInteger(seq)&&seq>0?seq:null
 const copy=structuredClone(task)
 Object.freeze(copy.tags);Object.freeze(copy)
 return Object.freeze({owner,rows,task:copy,assessment:assessed.state,baseSeq,started})
}
export function currentEvidence(e:ActionEvidence|null,owner:string,rows:TaskRow[],id:string|null,now:number){
 if(!e||e.owner!==owner||e.rows!==rows||e.task.id!==id||now<e.started||now-e.started>=30000)return false
 const task=rows.find(r=>r.id===id)
 return !!task&&sameRow(task,e.task)
}
export function canStart(e:ActionEvidence|null){
 return !!e&&e.assessment==='linked'&&e.baseSeq!==null&&!e.task.done&&
  !e.task.tags.some(t=>['parked','orphaned','wf-orphan'].includes(t))
}
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)
// Old unowned work cannot be safely assigned to a current owner or source.
// Keep it byte-for-byte. Hold NEW publication until it is separately reviewed.
export function assertNoOlderWork(storage:Storage,owner:string){
 const blocked=()=>Error('Older synchronization work needs review before a new send. All saved work is retained.')
 for(const [key,empty] of [['rm-ak-pending-done','object'],['akatsuki_outbox_rm','array']] as const){
  const raw=storage.getItem(key)
  if(raw===null)continue
  let value:unknown
  try{value=JSON.parse(raw)}catch{throw blocked()}
  if(empty==='object'?(!object(value)||Object.keys(value).length!==0):(!Array.isArray(value)||value.length!==0))throw blocked()
 }
 const prefixes=['rm-mirror-v1:'+owner+':','rm-a5b-reviewed-stream:rm-mirror-v1:'+owner+':',
  'rm-completion-v1:'+owner+':','rm-native-completion-v1:'+owner]
 for(let i=0;i<storage.length;i++){
  const k=storage.key(i)
  if(k&&prefixes.some(p=>k.startsWith(p)))throw blocked()
 }
}
