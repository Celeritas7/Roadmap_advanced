// Extend the exact retained signed acceptance with actual ordinary queue
// replay and the source-pinned history function. No original fixture edits.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const exact=(s,a,b)=>{
 assert.equal(s.split(a).length,2,'Caller continuation anchor drift: '+a);
 return s.replace(a,()=>b);
};
const lines=items=>items.join('\n');

export async function renderCallerAcceptance(){
 let s=await readFile(new URL('../combined/acceptance.mjs',import.meta.url),'utf8');
 assert.equal(blob(s),'35900ac68a72333ba63323510d4f3697b02b4e43');
 s=exact(s,"import {loadWeeklyFocus,wfRevision} from './weekly-focus.mjs';",
  "import {loadWeeklyFocusCaller,wfRevision} from '../caller-continuation/weekly-focus.mjs';\n"+
  "import {historySetup} from '../caller-continuation/history.mjs';");
 s=exact(s,'const mount=await loadWeeklyFocus(),','const mount=await loadWeeklyFocusCaller(),');
 s=exact(s,' try{\n  // Only the fixture administrator',lines([
  ' try{',
  '  const history=await historySetup({op,admin,lit,json,a,b});',
  '  history.qualifyOrdinary();',
  '  cases.exactHistoryRetentionControl=true;',
  '  // Only the fixture administrator',
 ]));
 s=exact(s,"   const storage=new Map([['akatsuki_outbox_wf'",lines([
  '   const historyCase=history.seedCase({owner:a,board,item,payload:entry});',
  "   const storage=new Map([['akatsuki_outbox_wf'",
 ]));
 s=exact(s,'checkpointBeforeAck:false};',
  'checkpointBeforeAck:false,loseOrdinaryWrite:false,ordinaryWriteLost:false};');
 const old=lines([
  "   const pendingKey='wf_outbox:'+a+':'+board;",
  "   const pendingValue=JSON.stringify({['entry:'+item]:{table:'weekly_focus_entries',row:{user_id:a,board_id:board,item_key:item,payload:{...entry,notes:'local unsent note'}}}});",
  '   storage.set(pendingKey,pendingValue);const pendingTrace=trace.length;',
  '   assert.ok((await wf.apply(command,field)).defer);assert.equal(trace.length,pendingTrace);',
  '   assert.equal(storage.get(pendingKey),pendingValue);assert.deepEqual(entryRows()[0],beforeLegacy);assert.equal(serverReceipts().length,0);',
  '   // The test owns this synthetic local operation; explicit resolution is',
  '   // simulated here, not a new queue-clearing behavior in the client.',
  '   storage.delete(pendingKey);cases.legacyAndPendingHeld=true;',
 ]);
 const replacement=lines([
  "   const pendingKey='wf_outbox:'+a+':'+board;",
  "   let desired={...entry,notes:'local unsent note '+i};",
  "   const pendingOperation={table:'weekly_focus_entries',taskBase:entry,taskOwner:a,taskOpId:id(970+i),",
  '    row:{user_id:a,board_id:board,item_key:item,payload:desired}};',
  "   const pendingValue=JSON.stringify({['entry:'+item]:pendingOperation});",
  '   storage.set(pendingKey,pendingValue);const pendingTrace=trace.length;',
  '   assert.ok((await wf.apply(command,field)).defer);assert.equal(trace.length,pendingTrace);',
  '   assert.equal(storage.get(pendingKey),pendingValue);assert.deepEqual(entryRows()[0],beforeLegacy);assert.equal(serverReceipts().length,0);',
  '   // Cold reload restores the real durable queue. Offline replay cannot',
  '   // dispatch; the existing ordinary writer alone can confirm and drain it.',
  '   wf=wf.reload({entry});wf.restore();wf.setOnline(false);',
  '   const offlineTrace=trace.length;await wf.flush();',
  '   assert.equal(trace.length,offlineTrace);assert.equal(storage.get(pendingKey),pendingValue);',
  '   assert.deepEqual(entryRows()[0],beforeLegacy);wf.setOnline(true);',
  '   fault.loseOrdinaryWrite=i===0;const ordinaryTrace=trace.length;',
  '   const firstDesired=desired;let newerRaw=null;',
  '   if(i===1)fault.afterOrdinaryCommit=()=>{',
  '    delete fault.afterOrdinaryCommit;',
  "    desired={...firstDesired,notes:'later saved note from a second tab'};",
  "    newerRaw=JSON.stringify({['entry:'+item]:{...pendingOperation,taskBase:firstDesired,",
  "     taskOpId:id(975+i),row:{...pendingOperation.row,payload:desired}}});",
  '    storage.set(pendingKey,newerRaw);',
  '   };',
  '   await wf.flush();',
  '   assert.deepEqual(entryRows()[0].payload,firstDesired);',
  "   assert.equal(trace.slice(ordinaryTrace).filter(r=>r.actor==='wf'&&r.method==='PATCH'&&r.path==='/weekly_focus_entries'&&r.status===200).length,1);",
  '   history.assertFirstChange(historyCase,entry);',
  '   if(i===0){',
  '    assert.equal(fault.ordinaryWriteLost,true);',
  "    const pending=JSON.parse(storage.get(pendingKey));assert.deepEqual(pending['entry:'+item].row.payload,desired);",
  "    assert.deepEqual(pending['entry:'+item].taskBase,entry);",
  '    // A committed ordinary PATCH followed by response loss must recover',
  '    // through readback after reload, without a second UPDATE/history effect.',
  '    history.seedReplaySentinel({owner:a,board,item});',
  '    const historyBefore=history.witness(),committedOrdinary=entryRows()[0],retryTrace=trace.length;',
  '    wf=wf.reload({entry});wf.restore();await wf.flush();',
  '    assert.deepEqual(entryRows()[0],committedOrdinary);history.assertReplayUnchanged(historyBefore);',
  "    assert.equal(trace.slice(retryTrace).filter(r=>r.actor==='wf'&&['PATCH','POST','DELETE'].includes(r.method)).length,0);",
  '    cases.ordinaryCommitLossReloadRecovered=true;',
  '   }else{',
  '    assert.ok(newerRaw);assert.equal(storage.get(pendingKey),newerRaw);',
  "    assert.ok(!storage.has('wf_task_confirmed:'+JSON.stringify([a,board])));",
  '    assert.equal(serverReceipts().length,0);',
  '    // Reload is explicit. It observes the later saved operation and lets',
  '    // the same ordinary CAS writer confirm that edit before checked work.',
  '    wf=wf.reload({entry:desired});wf.restore();await wf.flush();',
  '    assert.deepEqual(entryRows()[0].payload,desired);',
  "    assert.equal(trace.slice(ordinaryTrace).filter(r=>r.actor==='wf'&&r.method==='PATCH'&&r.path==='/weekly_focus_entries'&&r.status===200).length,2);",
  '    cases.newerDurableEditPreservedUntilExplicitReload=true;',
  '   }',
  "   assert.equal(storage.has(pendingKey),false,'Only the actual ordinary flusher may drain saved work');",
  '   assert.deepEqual(wf.entry(),desired);',
  "   const checkpointKey='wf_task_confirmed:'+JSON.stringify([a,board]);",
  '   const ordinaryCheckpoint=storage.get(checkpointKey);assert.ok(ordinaryCheckpoint);',
  '   assert.deepEqual(JSON.parse(ordinaryCheckpoint).rows[item].payload,desired);',
  '   assert.equal(serverReceipts().length,0);assert.equal(commands()[0].status,\'pending\');',
  '   cases.realOrdinaryReplayBeforeCheckedCommand=true;',
 ]);
 s=exact(s,old,replacement);
 const missingCheckpoint="    assert.equal(storage.has('wf_task_confirmed:'+JSON.stringify([a,board])),false);";
 assert.equal(s.split(missingCheckpoint).length,3);
 s=s.replaceAll(missingCheckpoint,
  '    assert.equal(storage.get(checkpointKey),ordinaryCheckpoint);');
 const reload="    const committed=entryRows()[0],receipt=serverReceipts()[0];wf=create(committed.payload);";
 assert.equal(s.split(reload).length,3);
 s=s.replaceAll(reload,lines([
  '    const committed=entryRows()[0],receipt=serverReceipts()[0];',
  '    history.seedReplaySentinel({owner:a,board,item});const historyBefore=history.witness();',
  '    wf=wf.reload({entry:committed.payload});wf.restore();',
 ]));
 const consume="    assert.equal(await wf.consume(),1);assert.deepEqual(entryRows()[0],committed);assert.deepEqual(serverReceipts(),[receipt]);";
 assert.equal(s.split(consume).length,3);
 s=s.replaceAll(consume,consume+'\n    history.assertReplayUnchanged(historyBefore);');
 s=exact(s,'assert.equal(after.notes,entry.notes);','assert.equal(after.notes,desired.notes);');
 s=exact(s,"   const afterReplay=good(await rpc('ga_weekly_focus_apply_roadmap_command',commandArgs,wfToken));",lines([
  '   history.seedReplaySentinel({owner:a,board,item});const finalReplayHistory=history.witness();',
  "   const afterReplay=good(await rpc('ga_weekly_focus_apply_roadmap_command',commandArgs,wfToken));",
  '   history.assertReplayUnchanged(finalReplayHistory);',
  '   cases.checkedReplayPreservesHistory=true;',
 ]));
 s=exact(s,"  assert.ok(trace.every(r=>r.actor!=='wf'||r.path!=='/weekly_focus_entries'||r.method!=='PATCH'||r.status>=400));",
  "  assert.equal(trace.filter(r=>r.actor==='wf'&&r.path==='/weekly_focus_entries'&&r.method==='PATCH'&&r.status===200).length,3);");
 s=exact(s,"status:'PASS_COMBINED_SIGNED_CROSS_APP'","status:'PASS_SAVED_WORK_SIGNED_CONTINUATION'");
 s=exact(s,'reminderSchedulingTested:false,productionQualified:false,',lines([
  'reminderSchedulingTested:false,actualOrdinaryQueueReplay:true,ordinaryResponseLossReload:true,',
  'sourceHistoryFunction:true,historyDependenciesSynthetic:true,actualPrivateCatalogMatched:false,',
  'physicalBrowserLifecycleTested:false,oldClientQuiescenceVerified:false,productionQualified:false,',
 ]));
 assert.ok(!s.includes('storage.delete(pendingKey)'));
 return s;
}
