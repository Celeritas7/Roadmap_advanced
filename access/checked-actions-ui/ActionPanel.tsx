import {useLayoutEffect,useRef,useState} from 'react'
import {useStore} from '../../src/store/useStore.ts'
import {useReviewView} from '../minimum-app-stream/controller.ts'
import {actionControl,useActionView} from './runtime.ts'
export function ActionPanel(){
 const view=useActionView(),review=useReviewView(),tree=useStore(s=>s.tree)
 const task=tree.find(t=>t.id===view.taskId)
 const saved=view.taskId!==null&&view.savedIds.includes(view.taskId)
 const [reason,setReason]=useState(''),[error,setError]=useState('')
 const proof=useRef<HTMLDivElement>(null),panel=useRef<HTMLElement>(null)
 useLayoutEffect(()=>{setReason('');setError('');if(view.taskId)panel.current?.scrollIntoView({block:'nearest'})},[view.taskId])
 useLayoutEffect(()=>{
  if(view.evidence&&proof.current&&!review.held)return actionControl.rendered(view.evidence,proof.current)
 },[view.evidence,review.held])
 if(review.held||(!view.taskId&&!view.savedIds.length))return null
 const act=(work:()=>Promise<void>)=>{setError('');void work().catch(e=>setError(e instanceof Error?e.message:String(e)))}
 const e=view.evidence
 const disabled=view.busy||!e
 return <section ref={panel} aria-label="Weekly Focus task actions" style={{padding:'12px',borderBottom:'1px solid currentColor'}}>
  <h2>Weekly Focus task actions</h2>
  {view.savedIds.length>0&&<div aria-label="Saved checked requests">
   <p>Saved requests ({view.savedIds.length})</p>
   {view.savedIds.map(id=><button key={id} type="button" disabled={view.busy} onClick={()=>actionControl.open(id)}>
    Check {tree.find(t=>t.id===id)?.title??id}
   </button>)}
  </div>}
  {view.taskId&&<>
   <p><strong>{task?.title??'Saved task not present in this view'}</strong></p>
   <p>Weekly Focus owns this task. Nothing is ticked or parked here until its checked mirror is confirmed.</p>
   <div style={{display:'flex',flexWrap:'wrap',gap:8}}>
    <button type="button" disabled={view.busy} onClick={()=>act(actionControl.refresh)}>Refresh task evidence</button>
    <button type="button" disabled={view.busy} onClick={actionControl.close}>Close actions</button>
   </div>
   {e&&<div ref={proof} data-testid="action-evidence" data-task-id={e.task.id} data-done={String(e.task.done)} data-parked={String(e.task.tags.includes('parked'))}>
    <strong data-action-title>{e.task.title}</strong>
    <p>{e.task.done?'Done':'Open'} · {e.task.tags.includes('parked')?'Parked':'Not parked'} · {e.assessment}</p>
    {e.baseSeq!==null&&<small>Reviewed source revision {e.baseSeq}</small>}
   </div>}
   {saved?<div style={{display:'flex',flexWrap:'wrap',gap:8}}>
    <button type="button" disabled={disabled} onClick={()=>act(()=>actionControl.check(false))}>Check saved request</button>
    <button type="button" disabled={disabled||!view.eligible} onClick={()=>act(()=>actionControl.check(true))}>Retry original send</button>
   </div>:<>
    <button type="button" disabled={disabled||!view.eligible} onClick={()=>act(()=>actionControl.submit('task.done',null))}>Send completion</button>
    <label style={{display:'block',marginTop:8}}>Skip reason
     <input aria-label="Skip reason" value={reason} maxLength={500} disabled={view.busy} onChange={ev=>setReason(ev.target.value)}/>
    </label>
    <button type="button" disabled={disabled||!view.eligible||!reason.trim()||new TextEncoder().encode(reason.trim()).length>500}
     onClick={()=>act(()=>actionControl.submit('task.skipped',reason.trim()))}>Send skip</button>
   </>}
  </>}
  <p role="status" data-testid="checked-action-message">{view.message}</p>
  {error&&<p role="alert">{error}</p>}
 </section>
}
