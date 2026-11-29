import type {AccountScope} from './hub-account.ts'
import type {RpcClient} from './session-contract.ts'
type Json=Record<string,unknown>
export type SharedTarget={kind:'document';doc:string;path:string;key:string}|{kind:'place';id:string}
export type SharedSnapshot={protocol:'roadmap.shared.v1';owner:string;target:SharedTarget;revision:string|null;record:Json|null}
export type SharedIntent={owner:string;target:SharedTarget;requestId:string;expectedRevision:string|null;change:Json}
// An instance alone is not proof; only this controller's WeakMap can authorize correction.
export class SharedInputRejection extends Error {
 constructor(){super('Shared input bounds rejected. Review the latest value and correct the saved draft.');this.name='SharedInputRejection'}
}
// Only the exact candidate 23 refusal, after original receipt lookup, permits
// retiring or correcting an unsuccessful place draft. Other 23505 errors do not.
export class SharedPlaceNameCollision extends Error {
 constructor(){super('Place name matches another saved place. Review places and correct the saved draft or retain it in history.');this.name='SharedPlaceNameCollision'}
}
export type SharedRejection=SharedInputRejection|SharedPlaceNameCollision
export type SharedResult={protocol:'roadmap.shared.v1';owner:string;target:SharedTarget;request_id:string;expected_revision:string|null;change:Json;status:'saved'|'conflict';replayed:boolean;applied_revision?:string;current:SharedSnapshot}
type Slot={version:1;owner:string;target:SharedTarget;active:SharedIntent|null;history:{intent:SharedIntent;resolution:string}[]}
type Locks={request<T>(name:string,options:{signal:AbortSignal},work:()=>Promise<T>):Promise<T>}
const object=(x:unknown):x is Json=>!!x&&typeof x==='object'&&!Array.isArray(x)
const hash=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{32}$/.test(x)
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x)
const bytes=(x:string)=>new TextEncoder().encode(x).length
// Input depth is unchanged. Protocol/slot/history envelopes need their own
// bounded depth allowance instead of consuming the user's JSON depth budget.
const VALUE_DEPTH=20,ENVELOPE_DEPTH=28
const HISTORY_LIMIT=200,SLOT_LIMIT=512000,OWNER_LIMIT=2000000,TARGET_LIMIT=100
// Closing an already persisted v1 active intent adds at most 44 ASCII bytes
// and one history record. Allow bounded legacy completion, not new overflow.
const LEGACY_COMPLETION_SLACK=64
function canonical(x:unknown,maxDepth:number):string{
 function normalize(v:unknown,depth=0):unknown{
  if(depth>maxDepth)throw Error('Shared value is too deeply nested.')
  if(v===null||typeof v==='string'||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v))return v
  if(Array.isArray(v))return v.map(a=>normalize(a,depth+1))
  if(object(v)&&Object.getPrototypeOf(v)===Object.prototype)return Object.fromEntries(Object.keys(v).sort().map(k=>[k,normalize(v[k],depth+1)]))
  throw Error('Shared values must be plain JSON.')
 }
 return JSON.stringify(normalize(x))
}
export const sharedCanonical=(x:unknown)=>canonical(x,VALUE_DEPTH)
// The wire is JSON.stringify. PostgreSQL jsonb adds one space after each
// comma/colon and expands exponent notation to decimal. Key order has no
// effect on UTF-8 length. Reject strings that jsonb cannot represent.
function pgStringBytes(value:string):number{
 for(let i=0;i<value.length;i++){
  const c=value.charCodeAt(i)
  if(c===0)throw Error('Shared values cannot contain a NUL character.')
  if(c>=0xd800&&c<=0xdbff){
   const next=value.charCodeAt(++i);if(!(next>=0xdc00&&next<=0xdfff))throw Error('Shared values must contain valid Unicode.')
  }else if(c>=0xdc00&&c<=0xdfff)throw Error('Shared values must contain valid Unicode.')
 }
 return bytes(JSON.stringify(value))
}
function pgNumberBytes(value:number):number{
 const raw=JSON.stringify(value)
 if(!Number.isFinite(value))throw Error('Shared values must be plain JSON.')
 if(!raw.includes('e'))return raw.length
 const [mantissa,power]=raw.split('e'),negative=mantissa.startsWith('-')
 const unsigned=negative?mantissa.slice(1):mantissa
 const [whole,fraction='']=unsigned.split('.'),digits=whole+fraction,point=whole.length+Number(power)
 const length=point<=0?2-point+digits.length:point>=digits.length?point:digits.length+1
 return length+(negative?1:0)
}
export function sharedInputBytes(value:unknown):number{
 // Canonical validation retains the original depth and plain JSON contract.
 const normalized:unknown=JSON.parse(sharedCanonical(value))
 function count(v:unknown):number{
  if(v===null)return 4
  if(typeof v==='string')return pgStringBytes(v)
  if(typeof v==='number')return pgNumberBytes(v)
  if(typeof v==='boolean')return v?4:5
  if(Array.isArray(v))return 2+Math.max(0,v.length-1)*2+v.reduce((n,item)=>n+count(item),0)
  if(object(v)){const keys=Object.keys(v);return 2+Math.max(0,keys.length-1)*2+keys.reduce((n,k)=>n+pgStringBytes(k)+2+count(v[k]),0)}
  throw Error('Shared values must be plain JSON.')
 }
 return count(normalized)
}
function inputBounds(value:unknown){
 if(sharedInputBytes(value)>32768)throw Error('Shared draft exceeds the 32,768-byte JSONB input limit.')
}
function exceedsInputBounds(value:unknown){
 try{inputBounds(value);return false}catch{return true}
}
const envelope=(x:unknown)=>canonical(x,ENVELOPE_DEPTH)
const same=(a:unknown,b:unknown)=>envelope(a)===envelope(b)
const clone=<T>(x:T):T=>JSON.parse(envelope(x))
function target(value:unknown):asserts value is SharedTarget{
 if(!object(value)||bytes(sharedCanonical(value))>4096)throw Error('Invalid shared target.')
 if(value.kind==='document'&&Object.keys(value).length===4&&typeof value.key==='string'&&bytes(value.key)<=1024&&
  (value.doc==='task_tags'&&value.path==='rm'||value.doc==='roadmap_now'&&value.path==='suggestion'&&value.key===''))return
 if(value.kind==='place'&&Object.keys(value).length===2&&typeof value.id==='string'&&value.id.trim().length>0&&value.id.length<=160&&!/[\x00-\x1f\x7f]/.test(value.id))return
 throw Error('This shared target has not been reviewed.')
}
function change(value:unknown,t:SharedTarget):asserts value is Json{
 if(!object(value)||bytes(sharedCanonical(value))>32768)throw Error('Invalid or oversized shared draft.')
 const keys=Object.keys(value)
 if(t.kind==='document'){
  if(value.op==='put'&&keys.length===2&&Object.hasOwn(value,'value')||value.op==='remove'&&keys.length===1)return
 }else{
  if((value.op==='retire'||value.op==='restore')&&keys.length===1)return
  const p=value.op==='create'&&keys.length===5?Object.fromEntries(Object.entries(value).filter(([k])=>k!=='op')):value.op==='edit'&&keys.length===2?value.patch:null
  if(object(p)&&Object.keys(p).length&&Object.keys(p).every(k=>['label','class','ord','aliases'].includes(k))&&
   (value.op!=='create'||['label','class','ord','aliases'].every(k=>Object.hasOwn(p,k)))&&
   (!Object.hasOwn(p,'label')||typeof p.label==='string'&&p.label.trim().length>0&&p.label.length<=160)&&
   (!Object.hasOwn(p,'class')||typeof p.class==='string'&&['home','office','transit','cafe','out'].includes(p.class))&&
   (!Object.hasOwn(p,'ord')||Number.isInteger(p.ord)&&Math.abs(Number(p.ord))<=9999999)&&
   (!Object.hasOwn(p,'aliases')||Array.isArray(p.aliases)&&p.aliases.length<=32&&p.aliases.every(a=>typeof a==='string'&&a.trim().length>0&&a.length<=160)))return
 }
 throw Error('Invalid shared draft fields.')
}
function snapshot(value:unknown,owner:string,t:SharedTarget):asserts value is SharedSnapshot{
 if(!object(value)||value.protocol!=='roadmap.shared.v1'||value.owner!==owner||!same(value.target,t))throw Error('Shared value was not confirmed.')
 if(value.record===null&&value.revision===null)return
 const r=value.record
 if(!hash(value.revision)||!object(r)||r.user_id!==owner||!Number.isSafeInteger(r.seq)||Number(r.seq)<0)throw Error('Shared version was not confirmed.')
 if(t.kind==='document'){
  if(r.doc!==t.doc||r.path!==t.path||r.item_key!==t.key||r.owner_app!=='rm'||!Object.hasOwn(r,'value')||!(r.deleted_at===null||typeof r.deleted_at==='string'))throw Error('Shared document was not confirmed.')
 }else if(r.id!==t.id||typeof r.label!=='string'||typeof r.class!=='string'||!Array.isArray(r.aliases)||!r.aliases.every(a=>typeof a==='string')||!Number.isInteger(r.ord)||!(r.retired_at===null||typeof r.retired_at==='string'))throw Error('Shared place was not confirmed.')
}

// One atomic localStorage value per full target identity, serialized across tabs.
// History retains the original draft when the user rebases or keeps current data.
// Only an exact checked result can close recovery; account scopes never revive.
// A generated full-document draft must never be rebased or corrected onto a
// new revision through generic recovery. Its original CAS retry is still safe.
export function isGeneratedTagChange(t:SharedTarget,c:Json){
 return t.kind==='document'&&t.doc==='task_tags'&&t.path==='rm'&&c.op==='put'&&object(c.value)&&c.value.guessed===true
}
function assertGeneratedTagChange(s:SharedSnapshot,c:Json){
 if(!isGeneratedTagChange(s.target,c))return
 const before=s.record?.value
 if(s.record&&(s.record.deleted_at!==null||!object(before)||before.guessed!==true))throw Error('Existing manual, removed or unreviewed tag was kept.')
 const base=object(before)?before:{},value=c.value as Json,expected={...base,guessed:true} as Json
 let changed=false
 for(const field of ['type','effort','level']){
  if(base[field]!==null&&base[field]!==undefined)continue
  if(Object.hasOwn(value,field)&&value[field]!==null&&value[field]!==undefined){
   if(typeof value[field]!=='string'||!(value[field] as string).length)throw Error('Invalid generated tag field.')
   expected[field]=value[field];changed=true
  }
 }
 if(!changed||!same(value,expected))throw Error('Automatic guesses may only fill missing tag fields.')
}
export function createSharedWriters({scope,client,storage,locks,newId=()=>crypto.randomUUID(),notify=()=>{}}:{scope:AccountScope;client:RpcClient;storage:Storage;locks:Locks|undefined;newId?:()=>string;notify?:()=>void}){
 const prefix='rm-shared-write-v1:'+scope.owner+':',reads=new WeakMap<SharedSnapshot,string>()
 const results=new WeakMap<SharedResult,{raw:string;intent:SharedIntent;encoded:string}>(),flights=new Map<string,Promise<SharedResult>>()
 const rejections=new WeakMap<SharedRejection,{raw:string;intent:SharedIntent}>()
 const key=(t:SharedTarget)=>prefix+sharedCanonical(t)
 function intent(p:unknown):asserts p is SharedIntent{
  if(!object(p)||p.owner!==scope.owner||!uuid(p.requestId)||!(p.expectedRevision===null||hash(p.expectedRevision)))throw Error('Saved shared draft needs review.')
  target(p.target);change(p.change,p.target)
 }
 function parse(raw:string,t:SharedTarget):Slot{
  if(bytes(raw)>SLOT_LIMIT+LEGACY_COMPLETION_SLACK)throw Error('Saved shared history is too large. Original data was kept.')
  const s=JSON.parse(raw) as Slot
  if(!s||s.version!==1||s.owner!==scope.owner||!same(s.target,t)||!Array.isArray(s.history)||
   s.history.length>HISTORY_LIMIT+1||s.active!==null&&(s.history.length>HISTORY_LIMIT||bytes(raw)>SLOT_LIMIT)||
   s.history.some(h=>!object(h)||!['saved','rebased','kept-current','rejected'].includes(h.resolution)||!object(h.intent)))throw Error('Saved shared history needs review.')
  for(const p of [s.active,...s.history.map(h=>h.intent)])if(p!==null){intent(p);if(!same(p.target,t))throw Error('Saved shared target changed.')}
  return s
 }
 function exact(p:SharedIntent,raw?:string){scope.assert();intent(p);const found=storage.getItem(key(p.target));if(!found||raw!==undefined&&found!==raw||!same(parse(found,p.target).active,p))throw Error('Saved shared draft changed. Original work was kept.');return found}
 function archive(s:Slot,p:SharedIntent,resolution:string):Slot{return {...s,history:[...s.history,{intent:clone(p),resolution}],active:null}}
 function terminal(s:Slot,p:SharedIntent,resolution:string){
  const raw=envelope(archive(s,p,resolution));parse(raw,p.target);return raw
 }
 function reservedSize(s:Slot,raw:string){
  if(!s.active)return bytes(raw)
  const final=bytes(terminal(s,s.active,'kept-current'))
  if(final>bytes(raw)+LEGACY_COMPLETION_SLACK)throw Error('Saved shared history needs review. Original work was kept.')
  return Math.max(bytes(raw),final)
 }
 function full():never{throw Error('Shared history storage is full. Existing work was kept. Resolve existing drafts; review retention before starting more.')}
 function save(t:SharedTarget,s:Slot){
  scope.assert()
  // Reserve the longest terminal state, including its history record, before
  // accepting a new or rebased intent. Padding is JSON whitespace: existing
  // readers can still parse it, and closing a new intent needs no extra bytes.
  if(!s.active||s.history.length+1>HISTORY_LIMIT)full()
  const encoded=envelope(s),closed=envelope(archive(s,s.active,'kept-current'))
  const size=Math.max(bytes(encoded),bytes(closed))
  if(size>SLOT_LIMIT)full()
  const raw=encoded+' '.repeat(size-bytes(encoded));parse(raw,t);parse(closed,t)
  let total=size,count=1
  for(let i=0;i<storage.length;i++){
   const k=storage.key(i);if(!k?.startsWith(prefix)||k===key(t))continue
   const other=JSON.parse(k.slice(prefix.length));target(other)
   const existing=storage.getItem(k);if(existing===null)throw Error('Saved shared history changed.')
   total+=reservedSize(parse(existing,other),existing);count++
  }
  if(total>OWNER_LIMIT||count>TARGET_LIMIT)full()
  storage.setItem(key(t),raw);notify()
 }
 function finish(s:Slot,p:SharedIntent,resolution:string,previous:string){
  scope.assert()
  const raw=terminal(s,p,resolution)
  // Existing pending v1 work must be closable even when it was prepared
  // before terminal reservation existed. No new key/intent or pruning;
  // at most one archived record and bounded overhead per existing slot.
  if(bytes(raw)>reservedSize(s,previous))throw Error('Saved shared history needs review. Original work was kept.')
  storage.setItem(key(p.target),raw);notify()
 }
 function lock<T>(work:()=>Promise<T>){scope.assert();if(!locks)throw Error('Shared saves paused: Web Locks support is required.');return locks.request(prefix,{signal:scope.signal},async()=>{scope.assert();return work()})}
 function remember(s:SharedSnapshot){reads.set(s,envelope(s));return s}
 function reviewed(s:SharedSnapshot,t:SharedTarget){scope.assert();if(reads.get(s)!==envelope(s))throw Error('Read and review the current shared value first.');snapshot(s,scope.owner,t)}
 function proof(r:SharedResult){scope.assert();const p=results.get(r);if(!p||p.encoded!==envelope(r))throw Error('Original shared confirmation required.');exact(p.intent,p.raw);return p}
 function next(t:SharedTarget,revision:string|null,c:Json):SharedIntent{
  change(c,t);inputBounds(c)
  if(sharedInputBytes(t)>4096)throw Error('Invalid shared target.')
  const p={owner:scope.owner,target:clone(t),requestId:newId(),expectedRevision:revision,change:clone(c)};intent(p);return p
 }
 function rejectedProof(e:SharedRejection){
  scope.assert();const p=rejections.get(e)
  if(!p)throw Error('Original shared rejection confirmation required.')
  exact(p.intent,p.raw);return p
 }
 return {
  list(){scope.assert();const all:SharedIntent[]=[];for(let i=0;i<storage.length;i++){const k=storage.key(i);if(!k?.startsWith(prefix))continue;const t=JSON.parse(k.slice(prefix.length));target(t);const row=parse(storage.getItem(k)!,t);if(row.active)all.push(clone(row.active))}return all},
  history(){scope.assert();const all:Slot['history']=[];for(let i=0;i<storage.length;i++){const k=storage.key(i);if(!k?.startsWith(prefix))continue;const t=JSON.parse(k.slice(prefix.length));target(t);all.push(...parse(storage.getItem(k)!,t).history)}return clone(all)},
  async read(t:SharedTarget){scope.assert();target(t);const original=clone(t),{data,error}=await client.rpc('ga_roadmap_shared_read',{p_target:original});scope.assert();if(error)throw Error('Current shared value is unavailable. Your draft was kept.');snapshot(data,scope.owner,original);return remember(clone(data))},
  prepare(s:SharedSnapshot,c:Json){return lock(async()=>{
   reviewed(s,s.target);if(s.target.kind==='document'&&s.target.doc==='roadmap_now')throw Error('Use coupled suggestion publication.');change(c,s.target);assertGeneratedTagChange(s,c);const raw=storage.getItem(key(s.target)),slot:Slot=raw?parse(raw,s.target):{version:1,owner:scope.owner,target:clone(s.target),active:null,history:[]}
   if(slot.active){if(!isGeneratedTagChange(s.target,c)&&slot.active.expectedRevision===s.revision&&same(slot.active.change,c))return clone(slot.active);throw Error('Resolve the saved shared draft before preparing another.')}
   const p=next(s.target,s.revision,c);save(s.target,{...slot,active:p});return clone(p)
  })},
  run(p:SharedIntent,beforeSend?:()=>Promise<void>):Promise<SharedResult>{
   exact(p);if(p.target.kind==='document'&&p.target.doc==='roadmap_now')throw Error('Legacy banner draft requires reconciliation. Original bytes were kept.');const running=flights.get(p.requestId);if(running)return running
   const work=lock(async()=>{
    const raw=exact(p),original=clone(p)
    // Verify that a saved or kept-current outcome is representable before
    // sending, including a retained intent from the old capacity contract.
    reservedSize(parse(raw,original.target),raw)
    if(beforeSend){await beforeSend();exact(original,raw)}
    const {data,error}=await client.rpc('ga_roadmap_shared_write',{p_target:original.target,p_expected_revision:original.expectedRevision,p_change:original.change,p_request_id:original.requestId});exact(original,raw)
    if(error){
     // Only the exact paired server rejection after receipt lookup, for a
     // locally out-of-bounds original, establishes non-application. Never
     // infer rejection from generic 22023, transport or ambiguous errors.
     if(error.code==='22023'&&error.message==='shared input bounds rejected'&&exceedsInputBounds(original.change)){
      const rejected=new SharedInputRejection();rejections.set(rejected,{raw,intent:original});throw rejected
     }
     if(error.code==='23505'&&error.message==='place name matches another saved place; review places'&&
      original.target.kind==='place'&&['create','edit','restore'].includes(String(original.change.op))){
      const rejected=new SharedPlaceNameCollision();rejections.set(rejected,{raw,intent:original});throw rejected
     }
     throw Object.assign(Error('Shared save was not confirmed. Retry the original saved draft.'),{code:error.code})
    }
    if(!object(data)||data.protocol!=='roadmap.shared.v1'||data.owner!==scope.owner||data.request_id!==original.requestId||!same(data.target,original.target)||data.expected_revision!==original.expectedRevision||!same(data.change,original.change)||typeof data.replayed!=='boolean'||!['saved','conflict'].includes(String(data.status)))throw Error('Shared save was not confirmed.')
    snapshot(data.current,scope.owner,original.target)
    if(data.status==='saved'?(!hash(data.applied_revision)||!data.replayed&&data.applied_revision!==data.current.revision):(data.replayed||data.current.revision===original.expectedRevision))throw Error('Shared result was not confirmed.')
    const r=clone(data) as SharedResult;results.set(r,{raw,intent:original,encoded:envelope(r)});remember(r.current);return r
   });flights.set(p.requestId,work);void work.finally(()=>{if(flights.get(p.requestId)===work)flights.delete(p.requestId)}).catch(()=>{});return work
  },
  correctRejected(e:SharedRejection,s:SharedSnapshot,c:Json){return lock(async()=>{
   const p=rejectedProof(e);reviewed(s,p.intent.target)
   if(isGeneratedTagChange(p.intent.target,p.intent.change))throw Error('Do not correct a stale automatic guess. Keep the original in history and review fresh inputs.')
   const replacement=next(p.intent.target,s.revision,c)
   if(replacement.requestId===p.intent.requestId)throw Error('A new shared request identity is required.')
   save(p.intent.target,{...archive(parse(p.raw,p.intent.target),p.intent,'rejected'),active:replacement})
   return clone(replacement)
  })},
  keepRejected(e:SharedRejection){return lock(async()=>{
   const p=rejectedProof(e);finish(parse(p.raw,p.intent.target),p.intent,'rejected',p.raw)
  })},
  acknowledge(r:SharedResult){return lock(async()=>{const p=proof(r);if(r.status!=='saved')throw Error('Review the shared conflict before resolving it.');finish(parse(p.raw,p.intent.target),p.intent,'saved',p.raw)})},
  resolve(r:SharedResult,s:SharedSnapshot,reapply:boolean){return lock(async()=>{
   const p=proof(r);if(r.status!=='conflict')throw Error('Only a confirmed conflict can be resolved.');reviewed(s,p.intent.target)
   if(s.revision===p.intent.expectedRevision)throw Error('The original version is current. Retry the original request first.')
   const slot=parse(p.raw,p.intent.target)
   if(!reapply){finish(slot,p.intent,'kept-current',p.raw);return null}
   if(isGeneratedTagChange(p.intent.target,p.intent.change))throw Error('Do not rebase an automatic guess. Keep the latest value and review fresh inputs.')
   const replacement=next(p.intent.target,s.revision,p.intent.change)
   save(p.intent.target,{...archive(slot,p.intent,'rebased'),active:replacement});return clone(replacement)
  })}
 }
}
