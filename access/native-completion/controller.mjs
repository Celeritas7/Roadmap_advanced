// Additive A5B client adapter. No singleton, automatic send, hosted endpoint,
// direct table writer, legacy markDone fallback or production integration.
import {bindCandidateRpc} from '../client/account-lifecycle.ts';

export const protocol='rm-a5b1-native-completion-v1';
export const companionRevision='d11e95ea77c42dfb2ef7e83ae17d1e4f3e387e8a';
export const readRoute='ga_roadmap_native_completion_snapshot';
export const writeRoute='ga_roadmap_set_native_completion';
const prefix='rm-native-completion-v1:';
const encoder=new TextEncoder();
const bytes=s=>encoder.encode(s).length;
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const keys=(x,expected)=>object(x)&&Object.keys(x).sort().join('|')===[...expected].sort().join('|');
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const sid=x=>typeof x==='string'&&x.trim().length>0&&bytes(x)<=200&&!x.includes('\0');
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const stamp=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(x)&&Number.isFinite(Date.parse(x));
const refused=()=>Error('Completion is not confirmed. Current records and the original saved attempt were kept.');
const require=x=>{if(!x)throw refused()};
const freeze=x=>{if(object(x)||Array.isArray(x)){for(const v of Object.values(x))freeze(v);Object.freeze(x)}return x};
const choiceValid=x=>keys(x,['mode'])&&x.mode==='none'||keys(x,['mode','id'])&&x.mode==='exact'&&sid(x.id);
const payloadChoice=x=>keys(x,['mode'])&&x.mode==='none'||keys(x,['mode','id','expected_revision'])&&x.mode==='exact'&&sid(x.id)&&digest(x.expected_revision);
const taskKeys=['id','parent_id','title','done','kind','position','expanded','tags','streak','streak_day','created_at','updated_at'];
function taskRow(row,id){
 require(keys(row,taskKeys)&&row.id===id&&uuid(id)&&(row.parent_id===null||uuid(row.parent_id))&&
  row.kind==='task'&&typeof row.title==='string'&&typeof row.done==='boolean'&&Number.isFinite(row.position)&&
  typeof row.expanded==='boolean'&&Array.isArray(row.tags)&&row.tags.every(t=>typeof t==='string'&&!['daily-routine','wf','orphaned','wf-orphan'].includes(t))&&
  Number.isSafeInteger(row.streak)&&row.streak>=0&&(row.streak_day===null||typeof row.streak_day==='string'&&/^\d{4}-\d\d-\d\d$/.test(row.streak_day))&&
  stamp(row.created_at)&&stamp(row.updated_at)&&bytes(JSON.stringify(row))<=65536);
 return freeze(structuredClone(row));
}
async function suggestionRow(row,owner,taskId,choice){
 if(choice.mode==='none'){require(row===null);return null}
 require(keys(row,['id','revision','before_image'])&&row.id===choice.id&&digest(row.revision)&&
  typeof row.before_image==='string'&&bytes(row.before_image)<=65536);
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(row.before_image))),b=>b.toString(16).padStart(2,'0')).join('');
 require(hash===row.revision);
 // Inspect only identity and completion fields. The full PostgreSQL JSON text
 // remains opaque: never serialize its parsed representation back to storage/RPC.
 const image=JSON.parse(row.before_image);
 require(object(image)&&image.id===choice.id&&image.user_id===owner&&image.rm_task_id===taskId&&
  object(image.task)&&image.task.board_id==='rm'&&image.task.sub_id===taskId&&typeof image.task.item_key==='string'&&image.task.item_key.trim()&&
  (image.done_at===null||stamp(image.done_at)));
 return freeze({id:row.id,revision:row.revision,before_image:row.before_image,doneAt:image.done_at});
}
function decode(raw,owner){
 require(typeof raw==='string'&&bytes(raw)<=8192);
 const p=JSON.parse(raw);
 require(keys(p,['version','owner','requestId','taskId','expectedUpdatedAt','done','suggestion'])&&
  p.version===1&&p.owner===owner&&uuid(owner)&&uuid(p.requestId)&&uuid(p.taskId)&&stamp(p.expectedUpdatedAt)&&
  typeof p.done==='boolean'&&payloadChoice(p.suggestion)&&(p.done||p.suggestion.mode==='none'));
 // Canonical serialization is required for saved payload identity. No additional
 // fields or duplicate JSON members are silently accepted.
 require(JSON.stringify(p)===raw);
 return freeze(p);
}
const args=p=>({p_task_id:p.taskId,p_expected_updated_at:p.expectedUpdatedAt,p_done:p.done,p_suggestion:structuredClone(p.suggestion),p_request_id:p.requestId});
const readArgs=(taskId,choice)=>({p_task_id:taskId,p_suggestion_id:choice.mode==='exact'?choice.id:null});

// The caller MUST supply the existing current-target/protection gate and a
// shared exclusive writer interlock. Neither is inferred from a server reply.
// acceptCurrent is synchronous and must confirm current-state application,
// not an optimistic write or merely receipt of a network response. A failed
// application keeps the exact pending request for a deliberate retry.
export function createNativeCompletion({account,client,storage,requestId,exclusive,assertTarget,acceptCurrent}){
 require(account&&client&&storage&&typeof requestId==='function'&&typeof exclusive==='function'&&
  typeof assertTarget==='function'&&typeof acceptCurrent==='function');
 const rpc=bindCandidateRpc(client,account);
 const reviews=new WeakMap();
 const key=owner=>prefix+owner;
 const saved=owner=>{const raw=storage.getItem(key(owner));return raw===null?null:{raw,p:decode(raw,owner)}};
 const current=()=>account.capture(true);
 const check=(lease,taskId,operation)=>{account.assert(lease,true);assertTarget({owner:lease.owner,taskId,operation});account.assert(lease,true)};
 const locked=(lease,work)=>exclusive(lease.owner,async()=>{account.assert(lease,true);return work()});
 function pending(){const lease=current();return saved(lease.owner)?.p??null}
 async function review(taskId,choice){
  const lease=current();require(uuid(taskId)&&choiceValid(choice));const selected=freeze(structuredClone(choice));
  return locked(lease,async()=>{
   check(lease,taskId,'review');require(!saved(lease.owner));
   const reply=await rpc.rpc(readRoute,readArgs(taskId,selected));
   account.assert(lease,true);require(!reply.error&&keys(reply.data,['protocol','task','suggestion'])&&reply.data.protocol===protocol);
   const task=taskRow(reply.data.task,taskId),suggestion=await suggestionRow(reply.data.suggestion,lease.owner,taskId,selected);
   check(lease,taskId,'review');require(!saved(lease.owner));
   const reviewed=freeze({task,suggestion,choice:selected});
   reviews.set(reviewed,lease);return reviewed;
  });
 }
 async function prepare(reviewed,done){
  const lease=reviews.get(reviewed);require(lease&&typeof done==='boolean');account.assert(lease,true);
  return locked(lease,async()=>{
   check(lease,reviewed.task.id,'prepare');require(!saved(lease.owner));
   require(reviewed.choice.mode==='none'||done&&reviewed.suggestion?.doneAt===null);
   const suggestion=reviewed.choice.mode==='none'?{mode:'none'}:{mode:'exact',id:reviewed.suggestion.id,expected_revision:reviewed.suggestion.revision};
   const raw=JSON.stringify({version:1,owner:lease.owner,requestId:requestId(),taskId:reviewed.task.id,
    expectedUpdatedAt:reviewed.task.updated_at,done,suggestion});
   const p=decode(raw,lease.owner);
   storage.setItem(key(lease.owner),raw);require(storage.getItem(key(lease.owner))===raw);
   reviews.delete(reviewed);return p;
  });
 }
 async function send(originalRequestId){
  const lease=current();require(uuid(originalRequestId));
  return locked(lease,async()=>{
   const attempt=saved(lease.owner);require(attempt&&attempt.p.requestId===originalRequestId);
   const {p,raw}=attempt;
   try{
    check(lease,p.taskId,'send');
    // A deliberate retry sends the saved revision even if the current task
    // has changed: the server determines whether this is an original or replay.
    const reply=await rpc.rpc(writeRoute,args(p));
    account.assert(lease,true);
    const d=reply.data;
    require(!reply.error&&keys(d,['protocol','task','suggestion','request_id','replayed','original_task_changed','original_suggestion_changed','suggestion_mode'])&&
     d.protocol===protocol&&d.request_id===p.requestId&&d.suggestion_mode===p.suggestion.mode&&
     typeof d.replayed==='boolean'&&typeof d.original_task_changed==='boolean'&&d.original_suggestion_changed===(p.suggestion.mode==='exact'));
    const task=taskRow(d.task,p.taskId),suggestion=await suggestionRow(d.suggestion,lease.owner,p.taskId,p.suggestion);
    if(!d.replayed){
     require(task.done===p.done&&(task.updated_at!==p.expectedUpdatedAt)===d.original_task_changed);
     if(suggestion)require(suggestion.doneAt!==null);
    }
    check(lease,p.taskId,'apply');require(storage.getItem(key(lease.owner))===raw);
    const result=freeze({owner:lease.owner,requestId:p.requestId,replayed:d.replayed,
     originalTaskChanged:d.original_task_changed,originalSuggestionChanged:d.original_suggestion_changed,task,suggestion});
    require(acceptCurrent(result)===true);account.assert(lease,true);
    require(storage.getItem(key(lease.owner))===raw);storage.removeItem(key(lease.owner));
    require(storage.getItem(key(lease.owner))===null);return result;
   }catch(error){
    if(account.isCurrent(lease))account.invalidate('native-completion-unconfirmed');
    throw error;
   }
  });
 }
 return Object.freeze({pending,review,prepare,send});
}
