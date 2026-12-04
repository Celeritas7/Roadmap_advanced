// Display-only successor to the exact legacy-link review. This module never
// deletes, edits, admits or deduplicates task identities. The caller owns the
// current-account/freshness lease and keeps the complete canonical snapshot.
import {parseVisibility} from '../mirror-visibility/contract.mjs';

export const minimumSnapshotProtocol='rm-a5c-minimum-snapshot-v1';
const accepted=new WeakSet();
const taskKeys=['id','user_id','parent_id','title','done','kind','position','expanded',
 'tags','streak','streak_day','created_at','updated_at'];
const snapshotKeys=['protocol','owner_id','complete','tasks','visibility','productionQualified'];
const mirrorTags=new Set(['wf','orphaned','wf-orphan']);
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
 [Object.prototype,null].includes(Object.getPrototypeOf(value));
const exact=(value,keys)=>object(value)&&Object.keys(value).sort().join('|')===[...keys].sort().join('|');
const bytes=value=>new TextEncoder().encode(value).length;
const stamp=value=>typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(Z|[+-]\d\d:\d\d)$/.test(value)&&Number.isFinite(Date.parse(value));
const day=value=>typeof value==='string'&&/^\d{4}-\d\d-\d\d$/.test(value)&&
 Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
const related=row=>row.kind==='task'&&row.tags.some(tag=>mirrorTags.has(tag));
const refused=()=>Object.assign(Error('The complete current task view could not be confirmed. Original records remain unchanged.'),{code:'RM_MIN_SNAPSHOT_INVALID'});
const need=value=>{if(!value)throw refused()};

export function parseMinimumSnapshot(value,owner){
 need(uuid(owner)&&exact(value,snapshotKeys)&&value.protocol===minimumSnapshotProtocol&&
  value.owner_id===owner&&value.complete===true&&value.productionQualified===false&&
  Array.isArray(value.tasks)&&value.tasks.length<=5000);
 const byId=new Map(),tasks=[];
 for(const row of value.tasks){
  need(exact(row,taskKeys)&&uuid(row.id)&&row.user_id===owner&&!byId.has(row.id)&&
   (row.parent_id===null||uuid(row.parent_id))&&typeof row.title==='string'&&bytes(row.title)<=262144&&
   typeof row.done==='boolean'&&['task','group'].includes(row.kind)&&Number.isSafeInteger(row.position)&&
   typeof row.expanded==='boolean'&&Array.isArray(row.tags)&&row.tags.length<=10000&&
   Number.isSafeInteger(row.streak)&&row.streak>=0&&(row.streak_day===null||day(row.streak_day))&&
   stamp(row.created_at)&&stamp(row.updated_at));
  for(const tag of row.tags)need(typeof tag==='string'&&bytes(tag)<=262144);
  // Copy before freezing. A filter must never freeze or otherwise change the
  // transport/canonical objects supplied by its caller.
  const copy=Object.freeze({...row,tags:Object.freeze([...row.tags])});
  tasks.push(copy);byId.set(copy.id,copy);
 }
 // Verify complete ancestry without recursion (a valid 5,000-row chain must
 // not overflow the JS call stack). Keep unusual retained parent kinds intact.
 const resolved=new Set();
 for(const row of tasks){
  const path=new Set();let current=row;
  while(current&&!resolved.has(current.id)){
   need(!path.has(current.id));path.add(current.id);
   if(current.parent_id===null)break;
   need(byId.has(current.parent_id));current=byId.get(current.parent_id);
  }
  for(const id of path)resolved.add(id);
 }
 let visibility;
 try{visibility=parseVisibility(value.visibility,owner)}catch{throw refused()}
 need(visibility.task_count===tasks.length);
 const assessed=new Map();
 for(const record of visibility.records){
  const row=byId.get(record.task_id);
  need(row&&record.title===row.title&&record.done===row.done&&record.updated_at===row.updated_at);
  if(record.state==='linked')need(row.kind==='task'&&row.tags.includes('wf')&&
   !row.tags.some(tag=>tag==='orphaned'||tag==='wf-orphan'));
  if(record.state==='unlinked-review')need(related(row));
  assessed.set(row.id,record);
 }
 // A missing assessment may not turn a tagged mirror into an ordinary task.
 // Untagged linked rows are covered by the server's complete link accounting.
 for(const row of tasks)if(related(row))need(assessed.has(row.id));
 const snapshot=Object.freeze({...value,tasks:Object.freeze(tasks),visibility});
 accepted.add(snapshot);return snapshot;
}

export function selectMinimumTasks(snapshot,mode='linked'){
 need(accepted.has(snapshot)&&['linked','all'].includes(mode));
 if(mode==='all')return snapshot.tasks;
 const assessed=new Map(snapshot.visibility.records.map(record=>[record.task_id,record]));
 const byId=new Map(snapshot.tasks.map(row=>[row.id,row]));
 const keep=new Set(snapshot.tasks.filter(row=>row.kind==='group'||
  !assessed.has(row.id)||assessed.get(row.id).state==='linked').map(row=>row.id));
 // Retain ancestors of every displayed row. Even an unusual historical task
 // parent cannot be hidden if that would strand an ordinary retained child.
 for(const id of [...keep]){
  let parent=byId.get(id).parent_id;
  while(parent!==null&&!keep.has(parent)){keep.add(parent);parent=byId.get(parent).parent_id}
 }
 return Object.freeze(snapshot.tasks.filter(row=>keep.has(row.id)));
}
