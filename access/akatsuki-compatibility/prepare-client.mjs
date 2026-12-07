// Non-deploying composition of #90, #89 and the original checked controller.
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {prepareGoogleAccount} from '../google-auth-integration/prepare-client.mjs';
const repo=fileURLToPath(new URL('../../',import.meta.url));
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const pins={
 'access/google-auth-integration/prepare-client.mjs':'f517e05c5c3653a063b4a5de76e933a12e7afa19',
 'access/google-auth-integration/gate.ts':'5dcb2fdc70580018c722951af90c946b69107874',
 'access/checked-actions-ui/runtime.ts':'68950cc8e5613b6e325c43ab889ccf942de32b92',
 'access/checked-actions-ui/ActionPanel.tsx':'8380fb2593ad06a7dd1fd03f950615b9e61842d1',
 'access/checked-actions-ui/evidence.ts':'20bb1f09b012522f3a490463531175fe18b5b15c',
 'access/checked-actions/client.ts':'13e43461c224261401ebbb6030fdd6ada4304967',
 'src/lib/taskReminders.ts':'0cda2e315760d7dae0b6cab532baf13ee6268ce3',
 'src/features/tree/TaskRow.tsx':'b6b19503d0f353773a65b1305970709a87351953',
};
const replace=(s,a,b)=>{assert.equal(s.split(a).length,2,'Akatsuki App source anchor drift: '+a);return s.replace(a,()=>b)};
export async function prepareAkatsukiCompatibility(){
 for(const [p,h] of Object.entries(pins))assert.equal(blob(await readFile(join(repo,p))),h,p);
 const f=await prepareGoogleAccount(),root=f.root;
 const put=async(p,value)=>{await mkdir(dirname(join(root,p)),{recursive:true});await writeFile(join(root,p),value)};
 const edit=async(p,fn)=>put(p,fn(await readFile(join(root,p),'utf8')));
 try{
  for(const p of ['context.ts','reminder-runtime.ts','ReminderPanel.tsx'])await put('access/akatsuki-compatibility/'+p,await readFile(new URL('./'+p,import.meta.url)));
  await edit('src/lib/supabase.ts',s=>{
   s=replace(s,"'rpc/ga_roadmap_minimum_snapshot'])","'rpc/ga_roadmap_minimum_snapshot','rpc/ga_roadmap_action_context','akatsuki_task_status'])");
   return replace(s,"(method==='POST'&&path==='rpc/ga_roadmap_minimum_snapshot')","(method==='POST'&&['rpc/ga_roadmap_minimum_snapshot','rpc/ga_roadmap_action_context'].includes(path))");
  });
  // Keep the existing task-level Reminder button, but don't boot its former
  // independent Auth subscriber or broad shared editor/feed in this slice.
  await put('src/lib/taskReminders.ts',"export {openTaskReminder} from '../../access/akatsuki-compatibility/reminder-runtime.ts'\n");
  await edit('src/App.tsx',s=>{
   s="import {ReminderPanel} from '../access/akatsuki-compatibility/ReminderPanel.tsx'\n"+s;
   s=replace(s,'<><AccountAccess /><ActionPanel />','<><AccountAccess /><ReminderPanel /><ActionPanel />');
   return replace(s,'              <ActionPanel />','              <ReminderPanel />\n              <ActionPanel />');
  });
  // The actual Plan road has no original Reminder button. Add the same
  // source-status entry to the existing rendered task, not a separate app.
  await edit('src/features/plan/JourneyView.tsx',s=>{
   s="import {openTaskReminder} from '../../lib/taskReminders.ts'\n"+s;
   return replace(s,'<span className="jtitle">{t.title}</span>','<span className="jtitle">{t.title}</span><button type="button" aria-label={`Reminder schedule and status for ${t.title}`} onClick={()=>void openTaskReminder(t).catch(()=>{})}>Reminder</button>');
  });
  await edit('access/checked-actions-ui/evidence.ts',s=>replace(s,"'rm-native-completion-v1:'+owner]","'rm-native-completion-v1:'+owner,'rm-suggestion-answer-v1:'+owner+':']"));
  await edit('access/checked-actions/client.ts',s=>{
   s=replace(s,'exclusive,assertTarget,acceptCurrent}:{','exclusive,assertTarget,acceptCurrent,confirmHistory}:{');
   s=replace(s,' acceptCurrent:(result:ActionResult)=>boolean',' acceptCurrent:(result:ActionResult)=>boolean\n confirmHistory:(result:ActionResult,sid:string)=>Promise<void>');
   return replace(s,'     current();storage.removeItem(k);need(storage.getItem(k)===null)',`     // A confirmed associated action must also receive its durable history
     // receipt. Lost responses retain the original intent; recheck before removal.
     if(result.state==='confirmed'&&p.suggestionId!==null){
      current();await confirmHistory(result,p.suggestionId);current();need(acceptCurrent(result))
     }
     current();storage.removeItem(k);need(storage.getItem(k)===null)`);
  });
  await edit('access/checked-actions-ui/runtime.ts',s=>{
   s="import {parseContext,chooseSuggestion,contextCurrent,confirmReceipt,type Context} from '../akatsuki-compatibility/context.ts'\n"+s;
   s=replace(s,"'ga_roadmap_action_status','akatsuki_publish'","'ga_roadmap_action_status','akatsuki_publish','ga_roadmap_action_context','ga_roadmap_confirm_action_suggestion'");
   s=replace(s,'let evidence:ActionEvidence|null=null','let evidence:ActionEvidence|null=null\nlet actionContext:Context|null=null\nlet historyOutcome:string|null=null');
   s=replace(s,'savedIds:readonly string[];eligible:boolean','savedIds:readonly string[];eligible:boolean;context:Context|null');
   s=replace(s,'savedIds:[],eligible:false','savedIds:[],eligible:false,context:null');
   s=replace(s,'eligible:available()&&!!evidence&&canStart(evidence)','eligible:available()&&!!evidence&&canStart(evidence)&&!!actionContext,context:actionContext');
   s=replace(s,'timeout=undefined;evidence=null;proof=null;message=notice','timeout=undefined;evidence=null;proof=null;actionContext=null;historyOutcome=null;message=notice');
   s=replace(s,'  assertNoOlderWork(localStorage,owner)\n },',`  if(!actionContext||!contextCurrent(actionContext,owner,evidence.task,Date.now())||actionContext.baseSeq!==input.baseSeq)
   throw Error('Refresh the exact suggestion context before sending.')
  chooseSuggestion(actionContext,input.suggestionId,Date.now())
  assertNoOlderWork(localStorage,owner)
 },`);
   s=replace(s,' acceptCurrent,\n})',` acceptCurrent,
 async confirmHistory(result,sid){
  if(!acceptCurrent(result))throw Error('Refresh the exact task proof before confirming suggestion history.')
  const lease=account.capture(true)
  const receipt=await request('ga_roadmap_confirm_action_suggestion',{p_request_id:result.canonicalId,p_task:result.task},account.authorization(lease),lease.signal)
  account.assert(lease,true)
  historyOutcome=confirmReceipt(receipt.data,result,sid)
 },
})`);
   s=replace(s,'  account.markReady(lease);evidence=next',`  // The snapshot's display classification alone does not admit a source.
  // Old saved terminal requests remain checkable even if new sends are held.
  if(canStart(next)){
   const contextReply=await request('ga_roadmap_action_context',{p_task_id:id},account.authorization(lease),lease.signal)
   account.assert(lease)
   if(!available()||useStore.getState().tree!==rows||actionSelection.snapshot().taskId!==id)throw Error('Task view changed during suggestion review.')
   const ctx=parseContext(contextReply.data,fixtureOwner,next.task,started,Date.now())
   if(ctx.baseSeq!==next.baseSeq||!ctx.address)throw Error('The exact reviewed source revision changed.')
   actionContext=ctx
  }
  account.markReady(lease);evidence=next`);
   s=replace(s,"async function submit(kind:'task.done'|'task.skipped',reason:string|null)","async function submit(kind:'task.done'|'task.skipped',reason:string|null,sid:string|null=null)");
   s=replace(s,'  await actions.save({taskId:e.task.id,baseSeq:e.baseSeq,kind,suggestionId:null,reason})',`  if(!actionContext||!contextCurrent(actionContext,fixtureOwner,e.task,Date.now()))throw Error('Refresh suggestion context before sending.')
  await actions.save({taskId:e.task.id,baseSeq:e.baseSeq,kind,suggestionId:chooseSuggestion(actionContext,sid,Date.now()),reason})`);
   s=replace(s,'  showResult(await actions.run(e.task.id,retry))','  historyOutcome=null;showResult(await actions.run(e.task.id,retry))');
   return replace(s,"'Checked outcome: '+result.state+'. Current view confirmed.'","'Checked outcome: '+result.state+'. Current view confirmed.'+(historyOutcome==='recorded'?' Suggestion history confirmed.':historyOutcome==='previous-history-retained'?' Earlier suggestion history retained.':'')");
  });
  await edit('access/checked-actions-ui/ActionPanel.tsx',s=>{
   s="import {openTaskReminder} from '../akatsuki-compatibility/reminder-runtime.ts'\n"+s;
   s=replace(s,"const [reason,setReason]=useState(''),[error,setError]=useState('')","const [reason,setReason]=useState(''),[error,setError]=useState(''),[sid,setSid]=useState('')");
   s=replace(s," useLayoutEffect(()=>{setReason('');setError('');"," useLayoutEffect(()=>{setSid('')},[view.context])\n useLayoutEffect(()=>{setReason('');setError('');");
   s=replace(s,'    <button type="button" disabled={view.busy} onClick={actionControl.close}>Close actions</button>','    <button type="button" disabled={view.busy||!task} onClick={()=>{if(task)act(()=>openTaskReminder(task))}}>Reminder status</button>\n    <button type="button" disabled={view.busy} onClick={actionControl.close}>Close actions</button>');
   s=replace(s,"   </div>:<>\n    <button",`   </div>:<>
    {view.context&&<label style={{display:'block',marginTop:8}}>Associate a current suggestion
     <select aria-label="Current suggestion" value={sid} disabled={view.busy} onChange={ev=>setSid(ev.target.value)}>
      <option value="">Task only — no suggestion</option>
      {view.context.suggestions.map(s=><option key={s.id} value={s.id}>{s.title} · {s.answer==='start'?'Started':'Offered'} · {s.id}</option>)}
     </select>
    </label>}
    <button`);
   s=replace(s,"actionControl.submit('task.done',null)","actionControl.submit('task.done',null,sid||null)");
   return replace(s,"actionControl.submit('task.skipped',reason.trim())","actionControl.submit('task.skipped',reason.trim(),sid||null)");
  });
  await put('AKATSUKI-COMPATIBILITY.json',JSON.stringify({phase:'RM-A5C',base:'875299f46ca907b5967332fa75e24b2449df8c14',sourcePins:pins,
   actualApp:true,checkedSuggestionHistory:true,readOnlyReminderStatus:true,fullReminderEditor:false,automaticSuggestionPublication:false,
   realSdkAuth:true,hostedAccepted:false,productionQualified:false,installationAuthorized:false,deploymentAllowed:false},null,2)+'\n');
  return f;
 }catch(e){await rm(f.workspace,{recursive:true,force:true});throw e}
}
