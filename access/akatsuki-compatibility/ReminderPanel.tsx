import {useState} from 'react'
import {reminderView,useReminderView} from './reminder-runtime.ts'
import {useReviewView} from '../minimum-app-stream/controller.ts'
export function ReminderPanel(){
 const view=useReminderView(),review=useReviewView(),[error,setError]=useState('')
 if(review.held||!view.id)return null
 return <section aria-label="Task reminder status" style={{padding:12,borderBottom:'1px solid currentColor'}}>
  <h2>Task reminder</h2>
  <strong>{view.title}</strong>
  {view.origin&&<p>Original task: {view.origin.app==='wf'?'Weekly Focus':'Roadmap'}</p>}
  {view.status&&<div data-testid="source-reminder-status">
   <p><strong>{view.status.status.replaceAll('_',' ')}</strong></p>
   {view.status.nextShow&&<p>Next reminder: {new Date(view.status.nextShow).toLocaleString()}</p>}
   {view.status.lastResult&&<p>Last reminder result: {view.status.lastResult}</p>}
  </div>}
  <p role="status">{view.message}</p>
  <p>Scheduling and reminder management remain in Akatsuki. No reminder action changes the task checkbox.</p>
  <div style={{display:'flex',flexWrap:'wrap',gap:8}}>
   <button type="button" disabled={view.busy} onClick={()=>{setError('');void reminderView.refresh().catch(e=>setError(e.message))}}>Refresh reminder status</button>
   <a href="https://celeritas7.github.io/Akatsuki/" target="_blank" rel="noreferrer">Manage in Akatsuki</a>
   <button type="button" onClick={()=>{setError('');reminderView.close()}}>Close reminder</button>
  </div>
  {error&&<p role="alert">{error}</p>}
 </section>
}
