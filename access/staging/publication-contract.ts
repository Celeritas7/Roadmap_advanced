// Candidate 26. A single owner-bound durable slot for the combined publication.
// The server alone authorizes and compares the combined version.
import type {AccountScope} from './hub-account.ts'
import type {RpcClient} from './session-contract.ts'
import type {SuggestionRow} from '../lib/suggester.ts'
import {sharedInputBytes,type SharedSnapshot,type SharedTarget} from './shared-writer-contract.ts'
type Json=Record<string,unknown>
type Row=SuggestionRow & {user_id:string}
export type PublicationSnapshot={protocol:'roadmap.publication.v1';owner:string;revision:string;suggestion:Row|null;banner:SharedSnapshot}
export type ReplaceReason='not doable here'|'not enough time'|null
export type Proposal={id:string;task:Json;rm_task_id:string;task_updated_at:string;title:string;level:string|null;ctx:Json;tone_step:number;say:string;until:string}
export type PublicationChange={op:'publish';replace_reason:ReplaceReason;suggestion:Proposal}|{op:'clear';replace_reason:ReplaceReason}|{op:'sync'}
export type PublicationIntent={version:1;owner:string;requestId:string;expectedRevision:string;reviewed:PublicationSnapshot;change:PublicationChange}
export type PublicationResult={protocol:'roadmap.publication.v1';owner:string;request_id:string;expected_revision:string;change:PublicationChange;status:'saved'|'conflict';replayed:boolean;applied_revision?:string;current:PublicationSnapshot}
type Resolution='saved'|'kept-current'|'rejected'
type Slot={version:1;owner:string;active:PublicationIntent|null;history:{intent:PublicationIntent;resolution:Resolution}[]}
type Locks={request<T>(name:string,options:{signal:AbortSignal},work:()=>Promise<T>):Promise<T>}
export const publicationTarget:SharedTarget={kind:'document',doc:'roadmap_now',path:'suggestion',key:''}
export const isPublicationTarget=(t:SharedTarget)=>t.kind==='document'&&t.doc==='roadmap_now'&&t.path==='suggestion'&&t.key===''
const object=(x:unknown):x is Json=>!!x&&typeof x==='object'&&!Array.isArray(x)
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x)
const revision=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{32}$/.test(x)
const stamp=(x:unknown):x is string=>typeof x==='string'&&Number.isFinite(Date.parse(x))
const bytes=(x:string)=>new TextEncoder().encode(x).length
const fields=(x:Json,k:string[])=>Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v))
const bounded=(x:unknown,n:number):x is string=>typeof x==='string'&&bytes(x)>0&&bytes(x)<=n
const nullable=(x:unknown)=>x===null||typeof x==='string'
const nullableStamp=(x:unknown)=>x===null||stamp(x)
const reason=(x:unknown):x is ReplaceReason=>x===null||x==='not doable here'||x==='not enough time'
const address=(x:unknown):x is Json=>object(x)&&['board_id','item_key','sub_id'].every(k=>typeof x[k]==='string'&&String(x[k]).trim().length>0)&&sharedInputBytes(x)<=4096
function encode(x:unknown):string{
 function normalize(v:unknown,d=0):unknown{
  if(d>32)throw Error('Publication evidence is too deeply nested.')
  if(v===null||typeof v==='string'||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v))return v
  if(Array.isArray(v))return v.map(a=>normalize(a,d+1))
  if(object(v)&&Object.getPrototypeOf(v)===Object.prototype)return Object.fromEntries(Object.keys(v).sort().map(k=>[k,normalize(v[k],d+1)]))
  throw Error('Publication evidence must be plain JSON.')
 }
 return JSON.stringify(normalize(x))
}
const same=(a:unknown,b:unknown)=>encode(a)===encode(b)
const clone=<T>(x:T):T=>JSON.parse(encode(x))
const rowKeys=['id','user_id','task','rm_task_id','title','level','ctx','tone_step','say','made_at','until','answer','reason','answer_app','answered_at','missed','done_at']
function row(x:unknown,owner:string):x is Row{
 // Historical rows may have an incomplete address, but they must be shown
 // unchanged. The caller separately refuses to generate from an unknown one.
 return object(x)&&fields(x,rowKeys)&&x.user_id===owner&&bounded(x.id,200)&&object(x.task)&&
  (x.rm_task_id===null||uuid(x.rm_task_id))&&typeof x.title==='string'&&nullable(x.level)&&object(x.ctx)&&
  Number.isInteger(x.tone_step)&&Number(x.tone_step)>=0&&Number(x.tone_step)<=5&&typeof x.say==='string'&&stamp(x.made_at)&&stamp(x.until)&&
  nullable(x.answer)&&nullable(x.reason)&&nullable(x.answer_app)&&nullableStamp(x.answered_at)&&
  (x.missed===null||typeof x.missed==='boolean')&&nullableStamp(x.done_at)
}
function snapshot(x:unknown,owner:string):asserts x is PublicationSnapshot{
 if(!object(x)||!fields(x,['protocol','owner','revision','suggestion','banner'])||x.protocol!=='roadmap.publication.v1'||x.owner!==owner||!revision(x.revision)||
  x.suggestion!==null&&!row(x.suggestion,owner)||!object(x.banner))throw Error('Combined publication snapshot was not confirmed.')
 const b=x.banner,r=b.record
 if(!fields(b,['protocol','owner','target','revision','record'])||b.protocol!=='roadmap.shared.v1'||b.owner!==owner||!same(b.target,publicationTarget)||
  !(r===null&&b.revision===null||object(r)&&revision(b.revision)&&r.user_id===owner&&r.doc==='roadmap_now'&&r.path==='suggestion'&&r.item_key===''&&
   r.owner_app==='rm'&&r.updated_by==='rm'&&Number.isSafeInteger(r.seq)&&Number(r.seq)>=0&&Object.hasOwn(r,'value')&&nullableStamp(r.deleted_at)))
  throw Error('Shared banner snapshot was not confirmed.')
 if(bytes(encode(x))>128000)throw Error('Publication snapshot needs operator review. Original data was kept.')
}
export function validatePublicationChange(c:unknown):asserts c is PublicationChange{
 if(!object(c)||sharedInputBytes(c)>16384)throw Error('Invalid or oversized publication draft.')
 if(c.op==='sync'&&fields(c,['op']))return
 if(c.op==='clear'&&fields(c,['op','replace_reason'])&&reason(c.replace_reason))return
 if(c.op==='publish'&&fields(c,['op','replace_reason','suggestion'])&&reason(c.replace_reason)&&object(c.suggestion)){
  const s=c.suggestion
  if(fields(s,['id','task','rm_task_id','task_updated_at','title','level','ctx','tone_step','say','until'])&&
   bounded(s.id,200)&&address(s.task)&&uuid(s.rm_task_id)&&stamp(s.task_updated_at)&&bounded(s.title,4096)&&
   (s.level===null||['defender','midplayer','attacker'].includes(String(s.level)))&&object(s.ctx)&&Number.isInteger(s.tone_step)&&Number(s.tone_step)>=0&&Number(s.tone_step)<=5&&bounded(s.say,4096)&&stamp(s.until))return
 }
 throw Error('Invalid publication draft fields.')
}
function bannerFor(s:Row){
 return {id:s.id,task:s.task,title:s.title,level:s.level,say:s.say,tone_step:s.tone_step,made_at:s.made_at,until:s.until}
}
function validateFresh(p:PublicationIntent,r:PublicationResult){
 const s=r.current.suggestion,c=p.change,b=r.current.banner.record
 if(c.op==='publish'){
  const v=c.suggestion
  if(!s||s.id!==v.id||s.rm_task_id!==v.rm_task_id||!same(s.task,v.task)||s.title!==v.title||s.level!==v.level||
   !same(s.ctx,v.ctx)||s.tone_step!==v.tone_step||s.say!==v.say||Date.parse(s.until)!==Date.parse(v.until)||
   s.answer!==null||s.reason!==null||s.answer_app!==null||s.answered_at!==null||s.done_at!==null||s.missed!==null)
   throw Error('New publication was not confirmed.')
 }else if(c.op==='sync'){
  if(!s||!same(s,p.reviewed.suggestion))throw Error('Synchronized suggestion changed.')
 }else{
  const prev=p.reviewed.suggestion
  if(!prev){if(s!==null)throw Error('Cleared suggestion identity changed.')}
  else{
   if(!s||s.id!==prev.id)throw Error('Cleared suggestion identity changed.')
   const expected={...prev}
   if(c.replace_reason!==null){expected.answer='skip';expected.reason=c.replace_reason;expected.answer_app='rm';expected.answered_at=s.answered_at;expected.missed=false;if(!stamp(s.answered_at))throw Error('Replacement time was not confirmed.')}
   else if(prev.missed===null&&s.missed===true&&prev.answer===null&&prev.answered_at===null&&prev.done_at===null)expected.missed=true
   if(!same(s,expected))throw Error('Cleared private suggestion changed unexpectedly.')
  }
 }
 if(c.op!=='clear'&&s&&s.task.board_id!=='rm'){
  if(!b||b.deleted_at!==null||!same(b.value,bannerFor(s)))throw Error('Coupled banner was not confirmed.')
 }else if(!b||!stamp(b.deleted_at)||!same(b.value,p.reviewed.banner.record?.value??null))throw Error('Banner tombstone was not confirmed.')
}
// Only these exact, pre-mutation, receipt-checked candidate 26 refusals can
// authorize an explicit rejected-draft archive. Generic failures cannot.
const refusals=new Set([
 '22023:invalid publication input bounds','22023:suggestion time requires review',
 '40001:publication task changed','40001:publication mirror changed','40001:publication native address changed',
 '40001:original suggestion cannot be replaced','40001:live suggestion must be retained or explicitly replaced',
 '40001:no live suggestion to synchronize','40001:existing banner requires reconciliation','40001:suggestion identity already used'
])
export class PublicationRejected extends Error{
 constructor(message:string){super(message);this.name='PublicationRejected'}
}
export function createPublications({scope,client,storage,locks,legacyPending,notify=()=>{},newId=()=>crypto.randomUUID()}:{
 scope:AccountScope;client:RpcClient;storage:Storage;locks:Locks|undefined;legacyPending:()=>boolean;notify?:()=>void;newId?:()=>string
}){
 const key='rm-publication-v1:'+scope.owner,lockName='rm-shared-write-v1:'+scope.owner+':',limit=1500000,historyLimit=200
 const reads=new WeakMap<PublicationSnapshot,string>(),results=new WeakMap<PublicationResult,{raw:string;encoded:string;intent:PublicationIntent}>()
 const rejects=new WeakMap<PublicationRejected,{raw:string;intent:PublicationIntent}>()
 let flight:{requestId:string;promise:Promise<PublicationResult>}|null=null
 function intent(p:unknown):asserts p is PublicationIntent{
  if(!object(p)||!fields(p,['version','owner','requestId','expectedRevision','reviewed','change'])||p.version!==1||p.owner!==scope.owner||!uuid(p.requestId)||!revision(p.expectedRevision))throw Error('Saved publication identity needs review.')
  snapshot(p.reviewed,scope.owner);if(p.reviewed.revision!==p.expectedRevision)throw Error('Saved publication revision changed.')
  validatePublicationChange(p.change)
 }
 function readSlot(raw:string|null):Slot{
  if(raw===null)return {version:1,owner:scope.owner,active:null,history:[]}
  if(bytes(raw)>limit)throw Error('Saved publication history exceeds its limit. Original work was kept.')
  const s:unknown=JSON.parse(raw)
  if(!object(s)||!fields(s,['version','owner','active','history'])||s.version!==1||s.owner!==scope.owner||!Array.isArray(s.history)||s.history.length>historyLimit)
   throw Error('Saved publication history needs review.')
  if(s.active!==null)intent(s.active)
  for(const h of s.history){if(!object(h)||!fields(h,['intent','resolution'])||!['saved','kept-current','rejected'].includes(String(h.resolution)))throw Error('Saved publication history needs review.');intent(h.intent)}
  const slot=s as unknown as Slot
  if(slot.active&&slot.history.length>=historyLimit)throw Error('Saved publication history needs review.')
  const ids=[...slot.history.map(h=>h.intent.requestId),...(slot.active?[slot.active.requestId]:[])]
  if(new Set(ids).size!==ids.length)throw Error('Saved publication request identity needs review.')
  return slot
 }
 const archive=(s:Slot,p:PublicationIntent,resolution:Resolution):Slot=>({...s,active:null,history:[...s.history,{intent:clone(p),resolution}]})
 function writeSlot(s:Slot){
  scope.assert();const raw=encode(s)
  if(bytes(raw)>limit||s.history.length>historyLimit)throw Error('Publication history is full. Existing work was kept.')
  readSlot(raw);storage.setItem(key,raw);notify()
 }
 function current(){scope.assert();return readSlot(storage.getItem(key))}
 function exact(p:PublicationIntent,raw?:string){
  scope.assert();intent(p);const found=storage.getItem(key)
  if(found===null||raw!==undefined&&raw!==found||!same(readSlot(found).active,p))throw Error('Saved publication changed. Original work was kept.')
  return found
 }
 function lock<T>(work:()=>Promise<T>){
  scope.assert();if(!locks)throw Error('Publication paused: Web Locks support is required.')
  return locks.request(lockName,{signal:scope.signal},async()=>{scope.assert();return work()})
 }
 const ready=()=>{scope.assert();if(legacyPending())throw Error('Legacy banner draft requires reconciliation. Original bytes were kept.')}
 return {
  pending(){return current().active},
  history(){return current().history},
  async read(){
   scope.assert();const {data,error}=await client.rpc('ga_roadmap_publication_read',{});scope.assert()
   if(error)throw Error('Combined publication is unavailable. Original work was kept.')
   snapshot(data,scope.owner);const s=clone(data);reads.set(s,encode(s));return s
  },
  prepare(s:PublicationSnapshot,c:PublicationChange,beforePrepare:()=>void=()=>{}){return lock(async()=>{
   ready();beforePrepare();scope.assert();if(reads.get(s)!==encode(s))throw Error('Review the original combined publication first.')
   snapshot(s,scope.owner);validatePublicationChange(c)
   const slot=current();if(slot.active)throw Error('Resolve the original saved publication before starting another.')
   const p:PublicationIntent={version:1,owner:scope.owner,requestId:newId(),expectedRevision:s.revision,reviewed:clone(s),change:clone(c)}
   intent(p)
   const active={...slot,active:p}
   // Reserve every terminal outcome before sending. No auto-pruning.
   if(slot.history.length>=historyLimit||['saved','kept-current','rejected'].some(r=>bytes(encode(archive(active,p,r as Resolution)))>limit))
    throw Error('Publication history is full. Existing work was kept.')
   writeSlot(active);return clone(p)
  })},
  run(p:PublicationIntent,beforeSend:()=>void=()=>{}):Promise<PublicationResult>{
   exact(p);if(flight){if(flight.requestId===p.requestId)return flight.promise;throw Error('Publication work already running.')}
   const work=lock(async()=>{
    ready();const raw=exact(p),original=clone(p);beforeSend();exact(original,raw)
    const {data,error}=await client.rpc('ga_roadmap_publication_write',{p_expected_revision:original.expectedRevision,p_change:original.change,p_request_id:original.requestId});exact(original,raw)
    if(error){
     if(refusals.has(error.code+':'+error.message)){
      const refusal=new PublicationRejected(error.message!);rejects.set(refusal,{raw,intent:original});throw refusal
     }
     throw Error('Publication was not confirmed. Retry the original saved request.')
    }
    if(!object(data)||data.protocol!=='roadmap.publication.v1'||data.owner!==scope.owner||data.request_id!==original.requestId||
     data.expected_revision!==original.expectedRevision||!same(data.change,original.change)||typeof data.replayed!=='boolean'||
     !['saved','conflict'].includes(String(data.status)))throw Error('Publication response was not confirmed.')
    snapshot(data.current,scope.owner)
    if(data.status==='saved'?(!revision(data.applied_revision)||!data.replayed&&data.applied_revision!==data.current.revision):
     (data.replayed||data.current.revision===original.expectedRevision||Object.hasOwn(data,'applied_revision')))throw Error('Publication receipt was not confirmed.')
    const result=clone(data) as PublicationResult
    if(result.status==='saved'&&!result.replayed)validateFresh(original,result)
    results.set(result,{raw,intent:original,encoded:encode(result)});return result
   })
   flight={requestId:p.requestId,promise:work};void work.finally(()=>{if(flight?.promise===work)flight=null}).catch(()=>{});return work
  },
  confirm(r:PublicationResult,resolution:'saved'|'kept-current'){return lock(async()=>{
   const proof=results.get(r)
   if(!proof||proof.encoded!==encode(r)||(r.status==='saved')!==(resolution==='saved'))throw Error('Exact publication confirmation required.')
   const raw=exact(proof.intent,proof.raw);writeSlot(archive(readSlot(raw),proof.intent,resolution))
  })},
  keepRejected(e:PublicationRejected){return lock(async()=>{
   const proof=rejects.get(e);if(!proof)throw Error('Exact publication rejection required.')
   const raw=exact(proof.intent,proof.raw);writeSlot(archive(readSlot(raw),proof.intent,'rejected'))
  })}
 }
}
