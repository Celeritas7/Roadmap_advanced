import {useRef,useState,type ReactNode} from 'react'
import {reviewControl,useReviewView,useRenderedReview} from './controller.ts'
export function MirrorReviewPlan({children}:{children:ReactNode}){
 const view=useReviewView(),root=useRef<HTMLDivElement>(null)
 const [notice,setNotice]=useState('')
 useRenderedReview(root)
 function act(work:()=>unknown){
  setNotice('')
  try{void Promise.resolve(work()).catch(e=>setNotice(String(e instanceof Error?e.message:e)))}
  catch(e){setNotice(String(e instanceof Error?e.message:e))}
 }
 return <>
 <section aria-label="Weekly Focus mirror review" style={{padding:'12px',borderBottom:'1px solid currentColor'}}>
  {!view.held?<button type="button" onClick={()=>act(reviewControl.enter)}>Review Weekly Focus mirrors</button>:<>
   <p>Native editing is paused in this review. Reload Roadmap to return.</p>
   <div style={{display:'flex',flexWrap:'wrap',gap:8}}>
    <button type="button" disabled={view.busy} onClick={()=>act(reviewControl.refresh)}>Refresh mirror view</button>
    <button type="button" disabled={view.busy||!view.ready||view.mode!=='all'} onClick={()=>act(reviewControl.step)}>Synchronize / confirm</button>
    <button type="button" disabled={view.busy||!view.ready} aria-pressed={view.mode==='all'} onClick={()=>act(()=>reviewControl.select('all'))}>All records</button>
    <button type="button" disabled={view.busy||!view.ready} aria-pressed={view.mode==='linked'} onClick={()=>act(()=>reviewControl.select('linked'))}>Linked mirrors only</button>
    <button type="button" disabled={view.busy} onClick={()=>window.location.reload()}>Reload Roadmap</button>
   </div>
   <p role="status" data-testid="mirror-message">{view.message}</p>
   <p data-testid="mirror-count">{view.shown} of {view.total} records shown; no records removed.</p>
  </>}
  {notice&&<p role="alert">{notice}</p>}
 </section>
 <div ref={root} inert={view.held}>{children}</div>
 </>
}
