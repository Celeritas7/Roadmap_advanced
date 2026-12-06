import {normalPlan,useNormalPlan} from './plan-runtime.ts'
import {useReviewView} from '../minimum-app-stream/controller.ts'
export function NormalPlanFilter(){
 const view=useNormalPlan(),review=useReviewView()
 if(review.held)return null
 return <section aria-label="Plan mirror visibility" style={{padding:'8px 12px',display:'flex',gap:8,alignItems:'center',flexWrap:'wrap'}}>
  <button type="button" className="rm-tab" aria-pressed={view.mode==='all'} onClick={()=>normalPlan.all()}>All records</button>
  <button type="button" className="rm-tab" aria-pressed={view.mode==='linked'} disabled={view.busy} onClick={()=>void normalPlan.linked()}>Linked mirrors only</button>
  <small role="status">{view.message}{view.mode==='linked'&&view.linked&&view.rows?' ('+view.linked.length+' / '+view.rows.length+')':''}</small>
 </section>
}
