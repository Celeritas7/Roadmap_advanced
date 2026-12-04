import {useEffect,useState,useSyncExternalStore} from 'react'
import {candidateAccount,type CandidateAccount} from '../lib/account-lifecycle.ts'
import {candidateRpc} from '../lib/client-runtime.ts'
import {parseVisibility,selectVisibility,route,type Visibility} from './mirror-visibility-contract.mjs'

type Props={account?:CandidateAccount;client?:{rpc:(name:string,args:Record<string,unknown>)=>Promise<{data:unknown;error:unknown}>}}
type Mode='all'|'linked'|'review'
const names={linked:'Authoritative link observed','link-review':'Linked — history needs review','unlinked-review':'Unlinked — identity needs review'}

export function MirrorVisibility({account=candidateAccount,client=candidateRpc}:Props){
 const view=useSyncExternalStore(account.subscribe,account.snapshot,account.snapshot)
 const [snapshot,setSnapshot]=useState<{generation:number;report:Visibility}|null>(null)
 const [mode,setMode]=useState<Mode>('all'),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const report=view.canWrite&&snapshot?.generation===view.generation?snapshot.report:null
 useEffect(()=>{setSnapshot(null);setMode('all');setError('')},[account,view.generation])
 async function refresh(){
  setBusy(true);setSnapshot(null);setMode('all');setError('')
  const generation=account.snapshot().generation
  try{
   const lease=account.capture(true)
   const result=await client.rpc(route,{})
   account.assert(lease,true)
   if(result.error)throw Error('Unconfirmed review')
   const checked=parseVisibility(result.data,lease.owner)
   account.assert(lease,true)
   setSnapshot({generation:lease.generation,report:checked})
  }catch{if(account.snapshot().generation===generation)setError('Mirror review is unavailable. All original tasks remain unchanged.')}
  finally{setBusy(false)}
 }
 const linked=report?.records.filter(r=>r.state==='linked').length??0
 const review=report?report.records.length-linked:0
 return <section aria-label="Weekly Focus mirror review" style={{margin:'16px 0',padding:'16px',border:'1px solid var(--rule,#aaa)',borderRadius:8}}>
  <h2 style={{fontSize:'1.2rem',margin:'0 0 8px'}}>Weekly Focus mirrors</h2>
  <p>Review exact existing links separately from unresolved mirror records. This local read-only view never deletes, merges, relinks or changes the normal task list.</p>
  <button type="button" disabled={busy||!view.canWrite} onClick={()=>void refresh()}>{busy?'Checking links…':'Review mirror links'}</button>
  {!report&&<p role="status">{error||'No current mirror review. Refresh account data if necessary, then review links.'}</p>}
  {report&&<>
   <p role="status">{report.records.length} mirror-related records · {linked} authoritative link observations · {review} need review · {report.unmatched_link_count} links without a matching task.</p>
   <p>Linked observations are not checked pair admission or proof of original creation. Matching titles are not duplicate identity.</p>
   <div role="group" aria-label="Mirror review filter" style={{display:'flex',flexWrap:'wrap',gap:8}}>
    {([['all','All mirror records'],['linked','Linked only'],['review','Needs review']] as const).map(([value,label])=><button type="button" key={value} aria-pressed={mode===value} onClick={()=>setMode(value)}>{label}</button>)}
   </div>
   {mode==='linked'&&<p role="note">{review} review records are outside this selected view. Choose All mirror records or Needs review to see them. Nothing was removed from Roadmap.</p>}
   {report.unmatched_link_count>0&&<p role="note">Some retained links have no matching task. They need separate review; no missing record is recreated.</p>}
   <ul aria-label="Mirror review records" style={{paddingLeft:0,listStyle:'none',maxHeight:420,overflow:'auto'}}>
    {selectVisibility(report,mode).map(row=><li key={row.task_id} data-task-id={row.task_id} style={{padding:'10px 0',borderBottom:'1px solid var(--rule,#ddd)',overflowWrap:'anywhere'}}>
     <strong>{row.title}</strong> <span>· {row.done?'Done':'Open'}</span>
     <div>{names[row.state]}</div><small><code>{row.task_id}</code>{row.source_seq&&<> · Event <code>{row.source_seq}</code></>}</small>
    </li>)}
   </ul>
   {!selectVisibility(report,mode).length&&<p>No records in this view.</p>}
  </>}
 </section>
}
