import {useState,useSyncExternalStore} from 'react'
import {candidateAccount,type CandidateAccount} from '../lib/account-lifecycle.ts'
import {candidateRpc,refreshCandidateSnapshot} from '../lib/client-runtime.ts'
import {useStore} from './useStore.ts'
import {createReviewedStreamClient,type StreamStep} from './reviewed-stream-client.ts'
import {ordinaryTasksBusy,assertNoPendingStructure,assertNoPendingTaskEdit,assertNoPendingTaskCreation,runMirrorMutation} from './task-write-activity.ts'
import {sessionActions} from './studySessions.ts'
import {dailyResets} from './daily-reset-sync.ts'
import {dailyLogs,legacyLogsBusy} from './daily-log-sync.ts'
import {comparisonEdits,comparisonImports} from './compareSync.ts'

const controller=createReviewedStreamClient({
 account:candidateAccount,rpc:candidateRpc,storage:localStorage,
 currentRows:()=>useStore.getState().tree,
 exclusive:async(owner,work)=>{
  if(!navigator.locks)throw Error('This browser cannot safely coordinate the reviewed mirror delivery.')
  return navigator.locks.request('rm-a5b-reviewed-stream:'+owner,{mode:'exclusive',ifAvailable:true},async lock=>{
   if(!lock)throw Error('A different tab is reviewing this mirror.')
   if(ordinaryTasksBusy()||legacyLogsBusy()||useStore.getState().loading)throw Error('Wait for the current task action.')
   assertNoPendingStructure();assertNoPendingTaskEdit();assertNoPendingTaskCreation()
   if(sessionActions.list().length||dailyResets.list().length||dailyLogs.list().length||comparisonEdits.list().length||comparisonImports.list().length)
    throw Error('Resolve saved task or study actions first.')
   return runMirrorMutation(work)
  })
 }
})
type Props={account?:CandidateAccount;delivery?:{step:()=>Promise<StreamStep>};refresh?:()=>Promise<void>}
export function StreamDelivery({account=candidateAccount,delivery=controller,refresh=refreshCandidateSnapshot}:Props){
 const view=useSyncExternalStore(account.subscribe,account.snapshot,account.snapshot)
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('')
 async function next(){
  const owner=account.owner()
  setBusy(true);setMessage('')
  try{
   const result=await delivery.step()
   if(account.owner()!==owner||account.snapshot().status==='reload-required')return
   setMessage(result.status==='idle'?'No reviewed pending event.':result.status==='refresh'
    ?'Receive saved. Refresh account data, then confirm the same saved event. Nothing is acknowledged yet.'
    :'Exact event acknowledged. Review the next event when ready.')
  }catch{
   if(account.owner()===owner)setMessage('Delivery needs review. The saved original remains available for retry.')
  }finally{setBusy(false)}
 }
 async function reload(){
  setBusy(true)
  try{await refresh();setMessage('Current account data refreshed. Synchronize or confirm the saved event.')}
  catch{setMessage('Current data could not be refreshed. Saved work was retained.')}
  finally{setBusy(false)}
 }
 return <section aria-label="Reviewed mirror delivery" style={{margin:'16px 0',padding:16,border:'1px solid var(--rule,#aaa)',borderRadius:8}}>
  <h2 style={{fontSize:'1.2rem',margin:'0 0 8px'}}>Reviewed mirror delivery · local candidate</h2>
  <p>Process only the next exact reviewed source event. An existing source keeps its task identity. A receive is acknowledged only after the current account view matches it.</p>
  <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
   <button type="button" disabled={busy||!view.canWrite} onClick={()=>void next()}>Synchronize / confirm saved event</button>
   <button type="button" disabled={busy||!view.canRead} onClick={()=>void reload()}>Refresh account data for delivery</button>
  </div>
  <p role="status">{message||'No background replay. Original saved attempts are kept across reloads.'}</p>
 </section>
}
