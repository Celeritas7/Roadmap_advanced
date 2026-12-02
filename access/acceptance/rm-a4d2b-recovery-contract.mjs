// RM-A4D2B executable design model ONLY. Not imported by app or staging runtime.
// All inputs represent trusted, owner-scoped evidence assembled and checked by a
// future server implementation, not a browser request or authorization token.
// This deliberately models extant, nonorphaned legacy targets only.
const MIRROR_TAGS=new Set(['wf','orphaned','wf-orphan']);
const nonempty=x=>typeof x==='string'&&x.trim().length>0;
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const tagged=t=>Array.isArray(t.tags)&&t.tags.some(x=>MIRROR_TAGS.has(x));
const validAddress=a=>a!==null&&typeof a==='object'&&!Array.isArray(a)&&['board_id','item_key','sub_id'].every(k=>nonempty(a[k]));
const canonical=x=>Array.isArray(x)?'['+x.map(canonical).join(',')+']':x!==null&&typeof x==='object'?
 '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}':JSON.stringify(x);
const same=(a,b)=>canonical(a)===canonical(b);
const validSeq=x=>Number.isSafeInteger(x)&&x>0;
const by=(xs,key)=>{const m=new Map();for(const x of xs){const k=key(x);m.set(k,[...(m.get(k)??[]),x])}return m};
export function classifyRecoveryEvidence(s){
 const problems=[],states=new Map();
 const arrays=['tasks','links','pairs','holds'];
 const invalid=()=>({states,problems:['INVALID_OR_INCOMPLETE_EVIDENCE'],coverageReady:false,deliveryAllowed:false,ordinaryWritesReady:false});
 if(!s||!nonempty(s.owner)||s.snapshotVerified!==true||arrays.some(k=>!Array.isArray(s[k])))return invalid();
 if(arrays.some(k=>s[k].some(x=>!x||!nonempty(x.owner))))return invalid();
 const tasks=s.tasks.filter(t=>t.owner===s.owner);
 if(tasks.some(t=>!nonempty(t.id)||!['task','group'].includes(t.kind)||!Array.isArray(t.tags)||t.tags.some(x=>!nonempty(x))||!digest(t.rowDigest)))return invalid();
 const taskBy=by(tasks,t=>t.id);
 if([...taskBy.values()].some(xs=>xs.length!==1))return invalid();
 const ownedIds=new Set(taskBy.keys());
 for(const t of s.tasks)if(t.owner!==s.owner&&ownedIds.has(t.id))problems.push('FOREIGN_TASK_ID_COLLISION');
 // Foreign references to owned targets are a conflict, not invisible evidence.
 for(const key of ['links','pairs','holds'])if(s[key].some(x=>x.owner!==s.owner&&ownedIds.has(x.taskId)))problems.push('FOREIGN_TARGET_REFERENCE');
 const links=s.links.filter(x=>x.owner===s.owner),pairs=s.pairs.filter(x=>x.owner===s.owner),holds=s.holds.filter(x=>x.owner===s.owner);
 for(const x of [...links,...pairs,...holds])if(!ownedIds.has(x.taskId))problems.push('MISSING_OWNED_TARGET');
 const linksBy=by(links,x=>x.taskId),pairsBy=by(pairs,x=>x.taskId),holdsBy=by(holds,x=>x.taskId);
 const linkIds=by(links,x=>x.id),linkAddresses=by(links,x=>canonical(x.address)),pairAddresses=by(pairs,x=>canonical(x.address));
 if(links.some(l=>!nonempty(l.id)||!validAddress(l.address)||!validSeq(l.seq)||l.orphaned!==false)||[...linkIds.values(),...linkAddresses.values(),...pairAddresses.values()].some(xs=>xs.length!==1))problems.push('AMBIGUOUS_ROUTE_EVIDENCE');
 for(const t of tasks){
  const ls=linksBy.get(t.id)??[],ps=pairsBy.get(t.id)??[],hs=holdsBy.get(t.id)??[];
  let state='ordinary';
  if(ls.length>1||ps.length>1||hs.length>1||(!tagged(t)&&(ls.length||ps.length||hs.length)))state='conflict';
  else if(tagged(t)){
   if(t.kind!=='task')state='unresolved';
   else if(hs.length){
    const h=hs[0];
    // A preservation disposition is not a source identity. Never construct a
    // pair or receipt for a held row. Evidence is rechecked under server locks.
    state=!ls.length&&!ps.length&&h.disposition==='preserve-only'&&h.approved===true&&nonempty(h.decisionId)
     &&h.expectedDigest===t.rowDigest&&h.evidenceVerified===true&&h.dependenciesClear===true&&h.linkFree===true
     &&!Object.hasOwn(h,'address')&&!Object.hasOwn(h,'sourceSeq')&&!Object.hasOwn(h,'pairId')?'held':'conflict';
   }else if(ls.length===1&&ps.length===1){
    const l=ls[0],p=ps[0];
    state=p.evidenceVerified===true&&p.linkId===l.id&&p.seq===l.seq&&validSeq(p.seq)&&validAddress(l.address)&&validAddress(p.address)
     &&same(p.address,l.address)&&l.orphaned===false&&l.eventVerified===true?'paired':'conflict';
   }else state=ps.length?'conflict':'unresolved';
  }
  states.set(t.id,state);
 }
 const coverageReady=problems.length===0&&[...states.values()].every(x=>x!=='conflict'&&x!=='unresolved');
 // Separate independent qualifications. A single hold never authorizes admission.
 const deliveryAllowed=coverageReady&&s.writersFenced===true&&s.guardsQualified===true&&s.folderSelectionVerified===true&&s.activationAuthorized===true;
 return {states,problems,coverageReady,deliveryAllowed,ordinaryWritesReady:problems.length===0&&s.writersFenced===true&&s.guardsQualified===true};
}
const kinds=new Set(['ordinary-write','reference-write','structure-write','checked-mirror-write']);
// The future server must resolve every indirect target and revision under lock.
// Here structural descendant expansion is deliberately explicit for fixture tests.
export function evaluateRecoveryIntent(snapshot,intent){
 const result=classifyRecoveryEvidence(snapshot);
 const deny=reason=>({allowed:false,reason});
 if(!intent||!kinds.has(intent.kind)||!Array.isArray(intent.targetIds)||!intent.targetIds.length||intent.targetIds.some(id=>!nonempty(id)))return deny('INVALID_INTENT');
 if(!result.ordinaryWritesReady||intent.targetResolutionVerified!==true||intent.revisionVerified!==true)return deny('UNVERIFIED_CURRENT_GUARDS_OR_TARGETS');
 const targets=new Set(intent.targetIds);
 if(intent.kind==='structure-write'){
  // Include the destination and the full affected subtree; never mutate a
  // protected child through a folder move/delete or cascade.
  if(Object.hasOwn(intent,'destinationId')&&intent.destinationId!==null){
   if(!nonempty(intent.destinationId)||result.states.get(intent.destinationId)!=='ordinary')return deny('PROTECTED_OR_UNKNOWN_DESTINATION');
   targets.add(intent.destinationId);
  }
  let changed=true;
  while(changed){changed=false;for(const t of snapshot.tasks){
   if(targets.has(t.parentId)&&!targets.has(t.id)){if(t.owner!==snapshot.owner)return deny('FOREIGN_DESCENDANT');targets.add(t.id);changed=true}
  }}
 }
 for(const id of targets){
  const state=result.states.get(id);
  if(!state||state==='held'||state==='unresolved'||state==='conflict')return deny('PROTECTED_OR_UNKNOWN_TASK');
  if(intent.kind==='checked-mirror-write'){
   if(state!=='paired'||!result.deliveryAllowed)return deny('MIRROR_ADMISSION_OR_PAIR_REQUIRED');
  }else if(state==='paired')return deny('CHECKED_MIRROR_ROUTE_REQUIRED');
 }
 // A positive result is merely this additional guard; existing authorization,
 // RPC-specific validation, ordering and idempotency must still pass.
 return {allowed:true,reason:'RECOVERY_GUARD_ONLY'};
}
export function presentationState(snapshot,id){
 const result=classifyRecoveryEvidence(snapshot),state=result.states.get(id);
 if(!result.ordinaryWritesReady||!state||result.problems.length)return 'read-only-evidence-unavailable';
 if(state==='held')return 'read-only-preserved';
 if(state==='unresolved'||state==='conflict')return 'read-only-reconciliation-required';
 if(state==='paired')return 'checked-mirror-only';
 return 'ordinary';
}
