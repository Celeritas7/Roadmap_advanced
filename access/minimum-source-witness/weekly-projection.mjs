// Pure comparison with the exact deployed Weekly Focus v196 publisher.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {join,resolve} from 'node:path';
import vm from 'node:vm';
export const revision='7b942851df6598c474d84a45f99666d6a18036f6';
const pins={
 'js/wf-task-data.js':'e523f431594539983b93c7aea4a14946c3f96fab',
 'js/weekly-focus-app.js':'d0f8e75cb6c52a376800ef9bce3fb73b89a2b982'
};
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const fail=message=>{throw Error('Fresh source held: '+message)};
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const validId=x=>typeof x==='string'&&x.length>0&&x===x.trim()&&x.length<=512;
const keys=x=>Object.keys(x).sort().join('|');
const time=x=>typeof x==='string'&&Number.isFinite(Date.parse(x));
const clone=x=>JSON.parse(JSON.stringify(x));
export async function loadWeeklyPublisher(root=process.env.RM_A5C_WEEKLY_ROOT){
 root=resolve(root??'missing');
 assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),revision);
 const texts={};
 for(const [path,sha] of Object.entries(pins)){
  const s=await readFile(join(root,path),'utf8');assert.equal(blob(s),sha,path);texts[path]=s;
 }
 const app=texts['js/weekly-focus-app.js'];
 // Both routines are exact source excerpts; no browser startup code runs.
 const start=app.indexOf('  function rmPayload(s) {'),end=app.indexOf('\n',start);
 assert.ok(start>=0&&end>start&&app.indexOf('  function rmPayload(s) {',start+1)===-1);
 const marker='  function rmPublicationPayload(p) {';
 const p=app.indexOf(marker),q=app.indexOf('\n  function rmReadSeen(ctx) {',p);
 assert.ok(p>=0&&q>p&&app.indexOf(marker,p+1)===-1);
 const sandbox={module:{exports:{}},taskObject:object};
 vm.createContext(sandbox);
 vm.runInContext(texts['js/wf-task-data.js'],sandbox,{timeout:1000});
 vm.runInContext(app.slice(start,end)+'\n'+app.slice(p,q),sandbox,{timeout:1000});
 const data=sandbox.module.exports;
 const equal=(a,b)=>data.canonical(a)===data.canonical(b);
 function checklist(entry){
  if(!object(entry)||!object(entry.payload)||!Array.isArray(entry.payload.subtasks)
   ||entry.payload.subtasks.length>5000||data.writeIssue(entry.payload))fail('unsupported source checklist');
  // Never infer legacy IDs. This narrow pilot is for explicit string IDs.
  const items=entry.payload.subtasks;
  if(items.some(x=>!object(x)||!validId(x.id)||x.id.startsWith('l_')))fail('inferred or ambiguous source identity');
  return items;
 }
 function projection(entry,subId){
  const rows=checklist(entry),matches=rows.filter(s=>s.id===subId);
  if(matches.length!==1)fail('source does not identify exactly one task');
  const row=matches[0];
  // Hold normalization-dependent contexts, malformed values, and imported or
  // nested/recurrent tasks. An empty context array is invariant under ctxNorm.
  if(typeof row.t!=='string'||!row.t.trim()||typeof row.done!=='boolean'
   ||!Number.isSafeInteger(row.u)||row.u<=0
   ||row.del===true||row.archived===true||row.parentId!=null||row.occurrenceId!=null
   ||row.src!=null||row.ctx!=null&&(!Array.isArray(row.ctx)||row.ctx.length!==0)
   ||['urg','dl','lat','del'].some(k=>row[k]!=null&&typeof row[k]!=='boolean')
   ||row.latAt!=null&&(!Number.isSafeInteger(row.latAt)||row.latAt<0)
   ||row.when!=null&&typeof row.when!=='string')fail('source outside simple live pilot profile');
  const normalized=data.normalize([row],a=>Array.isArray(a)&&a.length===0?[]:a==null?[]:fail('context normalization required'))[0];
  const result=clone(sandbox.rmPayload(normalized));
  if(!sandbox.rmPublicationPayload(result)||result.del)fail('publisher rejected projection');
  return result;
 }
 const matches=(a,scope)=>object(a)&&a.board_id===scope.board_id&&a.item_key===scope.item_key;
 const matchesSub=(a,scope,id)=>matches(a,scope)&&String(a.sub_id)===id;
 function scopeOk(snapshot,scope){
  if(!object(snapshot)||!object(snapshot.entry)||snapshot.entry.user_id!==scope.owner_id
   ||snapshot.entry.board_id!==scope.board_id||snapshot.entry.item_key!==scope.item_key
   ||!time(snapshot.entry.updated_at)||!Array.isArray(snapshot.events)||!Array.isArray(snapshot.links)||!Array.isArray(snapshot.sources)
   ||!object(snapshot.root)||snapshot.root.id!==scope.root_id||snapshot.root.user_id!==scope.owner_id
   ||snapshot.root.parent_id!==null||snapshot.root.kind!=='group'||!snapshot.root.tags?.includes(scope.item_key.startsWith('study:')?'lang':'dx')
   ||!equal(snapshot.root,snapshot.reviewed_root))fail('owner, scope or reviewed root changed');
 }
 function fresh({scope,before,after,armedAt,seq,reviewRef}){
  if(!validId(reviewRef)||!time(armedAt)||!Number.isSafeInteger(seq)||seq<=0
   ||!validId(scope.board_id)||scope.board_id==='rm'||!validId(scope.item_key)||! /^(app|study|office):.+$/.test(scope.item_key))
   fail('explicit supervised scope required');
  scopeOk(before,scope);scopeOk(after,scope);
  if(!equal(before.root,after.root))fail('root changed');
  const old=checklist(before.entry),rows=checklist(after.entry);
  const prior=clone(before.entry.payload),current=clone(after.entry.payload);delete prior.subtasks;delete current.subtasks;
  if(rows.length!==old.length+1||!equal(old,rows.slice(0,-1))||!equal(prior,current))
   fail('not exactly one appended task with preserved source entry');
  const sub=rows.at(-1);
  if(old.some(x=>x.id===sub.id)||sub.done||Date.parse(after.entry.updated_at)<Date.parse(armedAt)
   ||Date.parse(after.entry.updated_at)<=Date.parse(before.entry.updated_at))fail('no witnessed new live source transition');
  const addr={board_id:scope.board_id,item_key:scope.item_key,sub_id:sub.id};
  const history=s=>s.events.filter(e=>matchesSub(e.src_addr,scope,sub.id));
  const linked=s=>s.links.some(l=>l.a_app==='wf'&&matchesSub(l.a_addr,scope,sub.id)||l.b_app==='wf'&&matchesSub(l.b_addr,scope,sub.id));
  const known=s=>s.sources.some(x=>matchesSub(x.address,scope,sub.id));
  if(history(before).length||linked(before)||linked(after)||known(before)||known(after))
   fail('historical or already paired source; no adoption');
  const events=history(after);
  if(events.length!==1)fail('missing or ambiguous first event');
  const event=events[0],p=projection(after.entry,sub.id);
  if(event.user_id!==scope.owner_id||event.seq!==seq||event.from_app!=='wf'||event.to_app!=='rm'||event.kind!=='task.upsert'
   ||!equal(event.src_addr,addr)||!equal(event.payload,p)||event.src_clock!==String(p.u)
   ||event.status!=='pending'||event.delivered_at!==null||event.reply!==null||event.reply_seq!==null
   ||event.error!==null||event.attempts!==0||event.next_try_at!==null
   ||!time(event.created_at)||Date.parse(event.created_at)<Date.parse(armedAt)
   ||Date.parse(event.created_at)<Date.parse(after.entry.updated_at))
   fail('event is not the exact confirmed source projection');
  return {address:addr,projection:p,event:clone(event)};
 }
 return Object.freeze({projection,fresh,equal,revision,pins});
}
