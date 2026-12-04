import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'

function replace(source,before,after,count=1){
  if(source.split(before).length!==count+1)throw Error('Client candidate presentation source drift: '+before.slice(0,100))
  return source.replaceAll(before,after)
}

const capabilities=`import type {TaskRow} from '../types.ts'
import {recoveryHolds} from './recovery-hold-sync.ts'
import {recoveryTaskAvailable,recoveryReadOnlyMessage} from './recovery-hold-view.ts'
export const clientCompletionUnavailable='Completion for this task is unavailable until a checked server route is ready.'
export function clientCanComplete(task:TaskRow){return task.tags.includes('daily-routine')&&recoveryTaskAvailable(task.id)}
export function clientCompletionMessage(task:TaskRow){return !task.tags.includes('daily-routine')?clientCompletionUnavailable:!recoveryTaskAvailable(task.id)?recoveryReadOnlyMessage():undefined}
// These are presentation checks of the existing policy, never new authority.
export function clientDestinationAvailable(parentId:string|null){try{recoveryHolds.assertIntent({taskIds:[],destinationId:parentId});return true}catch{return false}}
export function clientDescendantsAvailable(taskId:string){try{recoveryHolds.assertIntent({taskIds:[taskId],descendants:true});return true}catch{return false}}
`

const status=`import {useState,useSyncExternalStore} from 'react'
import {candidateAccountSnapshot,subscribeCandidateAccount,refreshCandidateSnapshot} from '../lib/client-runtime.ts'
export function ClientCandidateStatus(){
 const view=useSyncExternalStore(subscribeCandidateAccount,candidateAccountSnapshot,candidateAccountSnapshot),[busy,setBusy]=useState(false),[message,setMessage]=useState('')
 const current=view.canWrite
 const description=view.status==='signed-out'?'Sign in to load this account.':view.status==='reload-required'?'Account changed. Reload safely to continue. Saved attempts stay with their original account.':view.status==='offline'?'Offline. Loaded records remain readable. Reconnect and refresh before reviewing a saved attempt.':view.status==='loading'?'Checking the current account…':current?'Current account data checked. Review any saved attempt before starting another change.':'Account data needs a fresh check. Saved attempts remain in their recovery panels.'
 const refresh=async()=>{setBusy(true);setMessage('');try{await refreshCandidateSnapshot()}catch{setMessage('Account data could not be checked. Saved attempts were kept.')}finally{setBusy(false)}}
 return <section role="status" aria-label="Client candidate status" data-current={current} style={{margin:'12px 0',padding:'12px 16px',border:'1px solid var(--rule)',borderRadius:8}}>
  <strong>Client preparation · local candidate</strong>
  <p>{description}</p>
  <p>Checked task edits, folder changes and daily check-ins are available for ordinary records. Reconnecting never sends saved attempts automatically.</p>
  <p>Other task completion, resource changes, log deletion, quick capture, reminders and shared settings are unavailable here.</p>
  <button type="button" disabled={busy||!view.canRead||view.status==='loading'} onClick={()=>void refresh()}>Refresh account data</button>
  {message&&<p>{message}</p>}
 </section>
}
`

const settings=`import {useEffect} from 'react'
import {createPortal} from 'react-dom'
import {AppearanceTab} from './AppearanceTab.tsx'
export function SettingsModal({onClose}:{onClose:()=>void}){
 useEffect(()=>{const close=(event:KeyboardEvent)=>{if(event.key==='Escape')onClose()};window.addEventListener('keydown',close);return()=>window.removeEventListener('keydown',close)},[onClose])
 return createPortal(<div className="st-layer"><div className="st-scrim" onClick={onClose}/>
  <div className="st-modal" role="dialog" aria-modal="true" aria-labelledby="st-title">
   <aside className="st-rail"><div className="st-rail-h">Settings</div><nav className="st-nav" aria-label="Settings sections">
    <button type="button" className="on" aria-current="page">Appearance</button>
    {['Roles & tiers','Projects','Places'].map(label=><button type="button" key={label} disabled title="Shared settings are unavailable in this candidate.">{label}</button>)}
   </nav></aside>
   <section className="st-pane"><div className="st-pane-h"><div><h2 id="st-title">Appearance</h2><p>Saved on this device.</p></div><button type="button" className="st-close" aria-label="Close settings" onClick={onClose}>×</button></div>
    <div className="st-body"><p role="note">Shared settings are unavailable until their checked server route is ready.</p><AppearanceTab/></div>
    <div className="st-foot"><button type="button" className="st-btn" onClick={onClose}>Close</button></div>
   </section>
  </div>
 </div>,document.querySelector('.rm')??document.body)
}
`

const hubStatus=`export function WeeklySync(){
 const account=()=>{const url=new URL(window.location.href);url.searchParams.set('login','1');window.location.assign(url.toString())}
 return <><span className="rm-tab" role="status" title="Automatic hub delivery is unavailable in this candidate.">Hub delivery paused</span><button type="button" className="rm-tab rm-tab-icon" aria-label="Account" title="Account" onClick={account}>···</button></>
}
`

// Called only on the disposable candidate after the unchanged inventory build
// and candidate runtime adapter. Production source and prior previews stay intact.
export async function prepareClientPresentation(stage){
  const edit=async(path,fn)=>{const file=join(stage,'src',path);await writeFile(file,fn(await readFile(file,'utf8')))}
  await writeFile(join(stage,'src/store/client-capabilities.ts'),capabilities)
  await writeFile(join(stage,'src/store/ClientCandidateStatus.tsx'),status)
  await edit('App.tsx',source=>{
    let s="import {ClientCandidateStatus} from './store/ClientCandidateStatus.tsx'\nimport {Tree} from './features/tree/Tree.tsx'\n"+source
    s=replace(s,'{/* Client candidate status */}','<ClientCandidateStatus />',2)
    return replace(s,'<PlanFolders />','<><PlanFolders /><details className="client-task-editor"><summary>Edit task folders</summary><Tree /></details></>')
  })
  for(const path of ['features/home/HomeStop.tsx','features/home/PlanCards.tsx','features/plan/JourneyView.tsx','features/plan/LanguageRoads.tsx','features/tree/TaskRow.tsx']){
    await edit(path,source=>{
      let s="import {clientCanComplete,clientCompletionMessage} from '../../store/client-capabilities.ts'\n"+source
      if(path.endsWith('HomeStop.tsx')){
        s="import {useRecoveryHoldView} from '../../store/recovery-hold-view.ts'\n"+s
        s=replace(s,'export function HomeStop({ task, dx, beyond, here }: Props) {','export function HomeStop({ task, dx, beyond, here }: Props) {\n  useRecoveryHoldView()')
        s=replace(s,'aria-pressed={task.done}','disabled={!clientCanComplete(task)}\n          title={clientCompletionMessage(task)}\n          aria-pressed={task.done}')
      }else if(path.endsWith('PlanCards.tsx')){
        s=replace(s,'className="pc-check"','className="pc-check"\n                        disabled={!clientCanComplete(t)}\n                        title={clientCompletionMessage(t)}')
      }else if(path.endsWith('TaskRow.tsx')){
        s=replace(s,"className={'check station' + (task.done ? ' done' : '')}\n          disabled={!holdAvailable}","className={'check station' + (task.done ? ' done' : '')}\n          disabled={!clientCanComplete(task)}\n          title={clientCompletionMessage(task)}")
        s=replace(s,'<button type="button" disabled={!holdAvailable} aria-label={`Reminder schedule and status for ${task.title}`}','<button type="button" disabled title="Reminders are unavailable until their checked route is ready." aria-label={`Reminder schedule and status for ${task.title}`}')
      }else{
        s=replace(s,'className="jck"\n              disabled={!recoveryTaskAvailable(t.id)}','className="jck"\n              disabled={!clientCanComplete(t)}\n              title={clientCompletionMessage(t)}')
      }
      return s
    })
  }
  await edit('features/tree/Group.tsx',source=>{
    let s="import {clientDescendantsAvailable} from '../../store/client-capabilities.ts'\nimport {useRecoveryHoldView} from '../../store/recovery-hold-view.ts'\n"+source
    s=replace(s,"import { type CSSProperties } from 'react'","import {useState, type CSSProperties } from 'react'")
    s=replace(s,'export function Group({ node, depth, dim }: Props) {','export function Group({ node, depth, dim }: Props) {\n  useRecoveryHoldView()')
    s=replace(s,'const toggleGroup = useStore((s) => s.toggleGroup)','const [expanded,setExpanded]=useState(node.expanded)')
    s=replace(s,'const collapsed = !node.expanded','const collapsed = !expanded')
    s=replace(s,'onClick={() => void toggleGroup(node.id).catch(()=>{})}','onClick={() => setExpanded(value=>!value)}')
    return replace(s,'className="gdel"','className="gdel"\n          disabled={!clientDescendantsAvailable(node.id)}\n          title="Deleting a folder requires every descendant to be an ordinary record."')
  })
  await edit('store/TaskCreationForm.tsx',source=>{
    let s="import {clientDestinationAvailable} from './client-capabilities.ts'\nimport {useRecoveryHoldView} from './recovery-hold-view.ts'\n"+source
    s=replace(s,'export function TaskCreationForm({parentId}:{parentId:string}){','export function TaskCreationForm({parentId}:{parentId:string}){\n useRecoveryHoldView()\n const available=clientDestinationAvailable(parentId)')
    s=replace(s,'className="addbtn" onClick','className="addbtn" disabled={!available} onClick')
    s=replace(s,'if(e.key===\'Enter\'){e.preventDefault();void form.save()}','if(e.key===\'Enter\'){e.preventDefault();if(available)void form.save()}')
    s=replace(s,'disabled={form.busy} onClick={()=>void form.save()}','disabled={form.busy||!available} onClick={()=>void form.save()}')
    s=replace(s,'onSubmit={e=>{e.preventDefault();void form.save()}}','onSubmit={e=>{e.preventDefault()}}')
    s=replace(s,'type="submit" disabled={form.busy||!draft.items.length}','type="submit" disabled title="Choose an exact destination folder before capture can be enabled."')
    s=replace(s,'Capture up to 32 items together. Separate items with commas or new lines; ! marks high priority.','Capture is unavailable until you can choose an exact destination folder. Your text stays here while this page remains open.')
    s=replace(s,'{item.title} → Inbox › {item.folder}','{item.title}')
    return replace(s,'Close keeps this draft here. A Save attempt keeps its retry across reloads. Review saved tasks in Inbox before deleting them.','Close keeps this draft on this page. It has not been saved as a task.')
  })
  await edit('features/plan/LaunchPopover.tsx',source=>{
    let s="import {useRecoveryHoldView,recoveryTaskAvailable} from '../../store/recovery-hold-view.ts'\n"+source
    s=replace(s,'  const resources = useStore((s) => s.resources)','  useRecoveryHoldView()\n  const resources = useStore((s) => s.resources)')
    s=replace(s,'if (mine.length === 1) launchResource(mine[0], taskId)','if (mine.length === 1&&recoveryTaskAvailable(taskId)) launchResource(mine[0], taskId)')
    s=replace(s,'className="lr-poplaunch"','className="lr-poplaunch"\n                disabled={!recoveryTaskAvailable(taskId)}')
    s=replace(s,'className="lr-popdel"','className="lr-popdel"\n                disabled title="Resource changes are unavailable until their checked server route is ready."')
    s=replace(s,'className="lr-popadd" onClick={commitAdd}','className="lr-popadd" disabled onClick={commitAdd}')
    s=replace(s,'className="lr-popaddrow" onClick','className="lr-popaddrow" disabled title="Resource changes are unavailable until their checked server route is ready." onClick')
    return replace(s,'<div className="lr-pop" role="menu" aria-label={`Resources for ${taskTitle}`}>','<div className="lr-pop" role="menu" aria-label={`Resources for ${taskTitle}`}><p role="note">Resource changes are unavailable in this candidate.</p>')
  })
  await edit('features/log/TodaysLog.tsx',source=>replace(source,'className="logdel" aria-label="Delete log entry"','className="logdel" disabled title="Log deletion is unavailable until its checked server route is ready." aria-label="Delete log entry"'))
  await edit('store/DailyLogForm.tsx',source=>{
    let s="import {useRecoveryHoldView,recoveryTaskAvailable,recoveryInventoryCurrent} from './recovery-hold-view.ts'\n"+source
    s=replace(s,'export function DailyLogForm({today}:{today:string}){','export function DailyLogForm({today}:{today:string}){\n useRecoveryHoldView()')
    s=replace(s,'<option key={t.id} value={t.id}>{t.title}</option>','<option key={t.id} value={t.id} disabled={!recoveryTaskAvailable(t.id)}>{t.title}</option>')
    return replace(s,'className="logcommit" disabled={waiting}','className="logcommit" disabled={waiting||!recoveryInventoryCurrent()||!!taskId&&!recoveryTaskAvailable(taskId)}')
  })
  await edit('features/settings/SettingsModal.tsx',source=>{
    if(!source.includes('const places = usePlacesDraft()'))throw Error('Client candidate settings source drift')
    return settings
  })
  await edit('features/header/WeeklySync.tsx',source=>{
    if(!source.includes('export function WeeklySync() {'))throw Error('Client candidate hub status source drift')
    return hubStatus
  })
  await edit('features/auth/LoginPage.tsx',source=>{
    let s=replace(source,'Weekly Focus sync is authorised in this browser','Roadmap account in this browser')
    s=replace(s,"Signing out stops Weekly Focus sync only. Roadmap's own tasks are\n            anon-readable and are unaffected either way.","Signing out closes this account's view. Saved attempts stay with their original account.")
    s=replace(s,'Connect Weekly Focus','Sign in to Roadmap')
    s=replace(s,'Sign in as the Weekly Focus account. The session is stored in this\n          browser only, and exists so the RLS-gated WF tables accept the sync.',
      'Use the account whose Roadmap records you want to review. This candidate connects only to the local test service. Automatic hub delivery remains paused.')
    return replace(s,'← Continue without syncing','← Back to Roadmap')
  })
}
