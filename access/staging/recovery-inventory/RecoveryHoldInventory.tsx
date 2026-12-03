import {useEffect,useState,useSyncExternalStore} from 'react'
import {recoveryHolds,recoveryHoldLabel,refreshRecoveryHolds} from './recovery-hold-sync.ts'

type Controller=Pick<typeof recoveryHolds,'snapshot'|'subscribe'|'refresh'|'exportInventory'|'label'>
type Props={controller?:Controller;refresh?:()=>Promise<unknown>;taskLabel?:(taskId:string)=>string|null}
const states=['held','unresolved','conflict','paired-review-required'] as const
const names={held:'Preserved',unresolved:'Unresolved',conflict:'Conflicting evidence','paired-review-required':'Pair review required'}
const descriptions={held:'This exact record is preserved and remains read-only.',
 unresolved:'Source identity still needs reconciliation.',conflict:'The current evidence does not agree. Review is required.',
 'paired-review-required':'A pair exists; recovery qualification is still required.'}
const styles=`
.rhi{margin:16px 0;padding:22px;border:1px solid var(--rule-strong,#d9ddd9);border-radius:14px;background:var(--panel,#fff);color:var(--ink,#202825);font-family:var(--ui,system-ui,sans-serif);box-shadow:var(--shadow-card,0 2px 12px #17251a05);text-align:left;font-size:14px;line-height:1.5}
.rhi *{box-sizing:border-box}.rhi-head{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;flex-wrap:wrap}.rhi-kicker{margin:0 0 4px;color:var(--ink-2,#606861);font-size:11px;font-weight:700;letter-spacing:.09em;text-transform:uppercase}.rhi h2{margin:0;font-family:var(--display,system-ui,sans-serif);font-size:23px;font-weight:650;line-height:1.2;letter-spacing:-.025em}.rhi-qualification{display:inline-flex;align-items:center;gap:7px;flex-shrink:0;border:1px solid #e8c674;background:#fff6d9;color:#684a08;padding:6px 10px;border-radius:7px;font-size:12px;font-weight:650}.rhi-qualification::before{content:'';width:6px;height:6px;border-radius:50%;background:#a87614}.rhi-intro{max-width:74ch;margin:13px 0 17px;color:var(--ink-2,#606861)}
.rhi-status{display:flex;align-items:center;gap:8px;margin:0 0 16px;font-size:13px;font-weight:600}.rhi-status::before{content:'';display:block;width:6px;height:6px;background:var(--ink-3,#89938d);border-radius:50%}.rhi[data-current=true] .rhi-status::before{background:var(--accent,#456fbd)}.rhi-counts{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:0 0 19px}.rhi-counts>div{padding:12px 13px;background:var(--panel-2,#f5f7f4);border:1px solid var(--rule,#e7ebe5);border-radius:8px}.rhi-counts dt{color:var(--ink-2,#606861);font-size:12px;font-weight:500}.rhi-counts dd{margin:3px 0 0;font-family:var(--display,system-ui,sans-serif);font-size:26px;font-weight:650;line-height:1.2;font-variant-numeric:tabular-nums}.rhi-list-head{display:flex;justify-content:space-between;gap:12px;align-items:baseline;margin-bottom:8px}.rhi h3{margin:0;font-size:14px;font-weight:650}.rhi-list-head span{color:var(--ink-2,#606861);font-size:12px}.rhi-list{max-height:360px;overflow:auto;list-style:none;margin:0;padding:0;border-top:1px solid var(--rule,#e7ebe5)}.rhi-list li{display:grid;grid-template-columns:minmax(0,1fr) 178px;gap:10px 20px;padding:14px 0;border-bottom:1px solid var(--rule,#e7ebe5)}.rhi-title{margin:0;font-size:14px;font-weight:600;white-space:pre-wrap;overflow-wrap:anywhere}.rhi-id{display:block;margin-top:4px;color:var(--ink-2,#606861);font-family:var(--mono,ui-monospace,monospace);font-size:10px;letter-spacing:.015em;overflow-wrap:anywhere}.rhi-record-state{align-self:start;justify-self:start;font-size:11px;font-weight:650;border-radius:5px;padding:4px 7px;color:var(--ink-2,#606861);border:1px solid var(--rule-strong,#d9ddd9);background:var(--panel-2,#f5f7f4)}.rhi-description{margin:4px 0 0;color:var(--ink-2,#606861);font-size:12px}.rhi-empty{margin:0;padding:17px 0;color:var(--ink-2,#606861);border-top:1px solid var(--rule,#e7ebe5)}.rhi-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:18px}.rhi-actions button{appearance:none;cursor:pointer;min-height:39px;border-radius:7px;padding:8px 12px;border:1px solid var(--rule-strong,#d9ddd9);background:var(--panel,#fff);color:var(--ink,#202825);font:inherit;font-size:12px;font-weight:650}.rhi-actions button:first-child{color:var(--accent-ink,#3057a4);background:var(--accent-soft,#edf2fc);border-color:transparent}.rhi-actions button:hover:enabled{filter:brightness(.97)}.rhi-actions button:focus-visible{outline:2px solid var(--accent,#456fbd);outline-offset:3px}.rhi-actions button:disabled{cursor:not-allowed;opacity:.45}.rhi-footer{margin:11px 0 0;color:var(--ink-2,#606861);font-size:11px}.rhi-message{margin:12px 0 0;font-size:12px;color:var(--ink-2,#606861)}
@media(max-width:600px){.rhi{padding:16px;margin:12px 0}.rhi h2{font-size:21px}.rhi-head{gap:10px}.rhi-qualification{font-size:11px}.rhi-counts{grid-template-columns:repeat(2,minmax(0,1fr))}.rhi-list li{grid-template-columns:minmax(0,1fr);gap:9px}.rhi-record-state{grid-row:1}.rhi-list{max-height:430px}.rhi-actions button{flex:1}.rhi-list-head{align-items:flex-start;flex-direction:column;gap:2px}}
`

// Optional real-controller injection is for isolated browser fixtures. The App
// uses the owner-bound runtime singleton and its verified task-label resolver.
export function RecoveryHoldInventory({controller=recoveryHolds,refresh,taskLabel}:Props={}){
 const [message,setMessage]=useState('')
 const view=useSyncExternalStore(controller.subscribe,controller.snapshot,controller.snapshot)
 useEffect(()=>{setMessage('')},[controller,view.owner,view.epoch,view.projection?.revision])
 const current=view.status==='ready'&&view.qualified===false&&view.projection?.qualified===false
 const records=current?view.projection!.records:[]
 const label=taskLabel??(controller===recoveryHolds?recoveryHoldLabel:(id:string)=>controller.label(id))
 const status=current?'Current owner snapshot':view.status==='loading'?'Checking current recovery status…':
  view.status==='signed-out'?'Sign in to review recovery status':view.reason==='offline'?'Offline — current recovery status is unavailable.':
  ['view-changed','view-mismatch','revision-conflict'].includes(view.reason)?'Recovery evidence changed. Refresh before continuing.':
  'Current status unavailable. Refresh before continuing.'
 function refreshView(){
  const actor=controller.snapshot();setMessage('')
  const run=refresh??(controller===recoveryHolds?refreshRecoveryHolds:()=>controller.refresh())
  void run().catch(()=>{
   const next=controller.snapshot()
   if(next.owner===actor.owner&&next.epoch===actor.epoch)setMessage('Current status could not be confirmed. Existing records and saved work were kept.')
  })
 }
 function download(){
  setMessage('')
  try{
   // The controller rechecks current identity, view and freshness here. Never
   // export the rendered closure's earlier snapshot or a raw backend reply.
   const inventory=controller.exportInventory()
   const url=URL.createObjectURL(new Blob([JSON.stringify(inventory,null,2)+'\n'],{type:'application/json'}))
   const link=document.createElement('a');link.href=url;link.download='roadmap-recovery-inventory.json'
   document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),0)
   setMessage('Protected inventory exported. Recovery remains unqualified.')
  }catch{setMessage('The inventory is no longer current. Refresh before exporting.')}
 }
 return <section className="rhi" aria-label="Recovery hold inventory" data-current={current?'true':'false'} data-qualified="false">
  <style>{styles}</style>
  <div className="rhi-head"><div><p className="rhi-kicker">Preservation review</p><h2>Recovery inventory</h2></div>
   <span className="rhi-qualification">Not qualified for recovery</span></div>
  <p className="rhi-intro">Preserved records stay read-only. Unresolved identities and conflicting evidence still need review. This inventory does not authorize recovery or delivery.</p>
  <p className="rhi-status" role="status" aria-live="polite">{status}</p>
  <dl className="rhi-counts" aria-label="Protected record counts">{states.map(state=><div key={state}>
   <dt>{names[state]}</dt><dd aria-label={names[state]+' count'}>{current?view.counts[state]:'—'}</dd>
  </div>)}</dl>
  <div className="rhi-list-head"><h3>Protected records</h3><span>{current?records.length+' records · all read-only':'Inventory unavailable'}</span></div>
  {records.length>0?<ul className="rhi-list" aria-label="Protected records" tabIndex={0}>{records.map(record=><li key={record.task_id} data-task-id={record.task_id}>
   <div><p className="rhi-title">{label(record.task_id)||'Task record'}</p><code className="rhi-id">{record.task_id}</code>
    <p className="rhi-description">{descriptions[record.state]}</p></div>
   <span className="rhi-record-state">{names[record.state]}</span>
  </li>)}</ul>:<p className="rhi-empty">{current?'No protected records were returned in this snapshot. Recovery remains unqualified.':'No current inventory is shown. Existing tasks and saved requests have not been removed.'}</p>}
  <div className="rhi-actions">
   <button type="button" disabled={!view.owner||view.status==='loading'} onClick={refreshView}>Refresh recovery status</button>
   <button type="button" disabled={!current} onClick={download}>Export protected inventory</button>
  </div>
  <p className="rhi-footer">The export contains task IDs, recovery states and snapshot fingerprints. Preserved and unresolved records remain included.</p>
  {message&&<p className="rhi-message" role="status">{message}</p>}
 </section>
}
