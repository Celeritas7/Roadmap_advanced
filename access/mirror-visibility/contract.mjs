// Display-only. The server observes exact source identity; neither this
// parser nor a UI filter proves an unlinked row is a duplicate.
export const protocol='rm-a5b-mirror-visibility-v1';
export const route='ga_roadmap_mirror_visibility';
const id=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,ks)=>obj(x)&&Object.keys(x).sort().join('|')===[...ks].sort().join('|');
const count=(x,cap=5000)=>Number.isSafeInteger(x)&&x>=0&&x<=cap;
const seq=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x)&&BigInt(x)<=9223372036854775807n;
const stamp=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(Z|[+-]\d\d:\d\d)$/.test(x)&&Number.isFinite(Date.parse(x));
const need=x=>{if(!x)throw Error('The complete current mirror review could not be confirmed.')};
const states=['linked','link-review','unlinked-review'];
const recordKeys=['task_id','title','done','updated_at','state','link_count','link_id','source_seq'];
export function parseVisibility(reply,owner){
 need(id(owner)&&exact(reply,['protocol','owner_id','complete','scope','task_count','link_count','unmatched_link_count','records','productionQualified','admissionEnabled','mutationAllowed']));
 need(reply.protocol===protocol&&reply.owner_id===owner&&reply.complete===true&&reply.scope==='legacy-link-display-only'&&
  reply.productionQualified===false&&reply.admissionEnabled===false&&reply.mutationAllowed===false);
 need(count(reply.task_count)&&count(reply.link_count)&&count(reply.unmatched_link_count,reply.link_count)&&
  Array.isArray(reply.records)&&reply.records.length<=reply.task_count);
 const seen=new Set(),links=new Set();let matched=0;
 const records=reply.records.map(r=>{
  need(exact(r,recordKeys)&&id(r.task_id)&&!seen.has(r.task_id)&&typeof r.title==='string'&&
   new TextEncoder().encode(r.title).length<=4096&&typeof r.done==='boolean'&&stamp(r.updated_at)&&states.includes(r.state)&&
   count(r.link_count,reply.link_count)&&(r.link_id===null||id(r.link_id))&&(r.source_seq===null||seq(r.source_seq)));
  seen.add(r.task_id);matched+=r.link_count;
  if(r.link_count===1){need(id(r.link_id)&&!links.has(r.link_id));links.add(r.link_id)}
  else need(r.link_id===null&&r.source_seq===null);
  if(r.state==='linked')need(r.link_count===1&&seq(r.source_seq));
  if(r.state==='unlinked-review')need(r.link_count===0);
  if(r.state==='link-review')need(r.link_count>0);
  return Object.freeze({...r});
 });
 need(matched+reply.unmatched_link_count===reply.link_count);
 return Object.freeze({...reply,records:Object.freeze(records)});
}
export function selectVisibility(report,mode='all'){
 need(['all','linked','review'].includes(mode));
 // No deduplication by title, date, folder, status or guessed source address.
 // The normal app store is never changed. A filter is an explicit view only.
 return Object.freeze(report.records.filter(r=>mode==='all'||(mode==='linked'?r.state==='linked':r.state!=='linked')));
}
