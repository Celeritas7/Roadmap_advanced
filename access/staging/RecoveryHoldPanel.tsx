import {useEffect,useState} from 'react'
import {useStore} from './useStore.ts'
import {recoveryHolds,refreshRecoveryHolds,recoveryHoldMessage,setRecoveryHoldMessage,recoveryHoldInventory} from './recovery-hold-sync.ts'

export function RecoveryHoldPanel(){
 const [revision,setRevision]=useState(0),[refreshing,setRefreshing]=useState(false)
 useEffect(()=>{
  const changed=()=>setRevision(n=>n+1)
  const stopProtection=recoveryHolds.subscribe(changed),stopStore=useStore.subscribe(changed)
  const timer=setInterval(changed,1000)
  return()=>{stopProtection();stopStore();clearInterval(timer)}
 },[])
 const snapshot=recoveryHolds.snapshot(),inventory=recoveryHoldInventory()
 const message=recoveryHoldMessage()
 const refresh=()=>{
  if(refreshing)return
  setRefreshing(true)
  void refreshRecoveryHolds().catch(error=>setRecoveryHoldMessage(error instanceof Error?error.message:'Protection could not be confirmed. Saved work is retained.')).finally(()=>setRefreshing(false))
 }
 return <section aria-label="Recovery protection" data-revision={revision} style={{padding:16,border:'1px solid currentColor',borderRadius:8,marginBlock:12}}>
  <h2 style={{marginTop:0}}>Recovery protection</h2>
  <p>Protected records stay read-only. Your saved requests and study history are retained.</p>
  <p role="status">{
   snapshot.status==='loading'?'Checking current protection…':
   inventory.evidenceReady?message||'Current protection is available for this account.':
   snapshot.status==='offline'?'You are offline. Changes are paused until current protection is available.':
   snapshot.status==='stale'?'Protection has expired. Refresh it before changing records; saved work is retained.':
   'Current protection is unavailable. Changes are paused; saved work is retained.'}</p>
  {inventory.evidenceReady&&<p aria-label="Recovery inventory counts">
   {inventory.ordinaryCount} native {inventory.ordinaryCount===1?'record':'records'} · {inventory.protectedCount} protected {inventory.protectedCount===1?'record':'records'}
  </p>}
  {inventory.records.length>0&&<div style={{overflowX:'auto'}}>
   <table aria-label="Protected records" style={{width:'100%',textAlign:'left',borderCollapse:'collapse'}}>
    <thead><tr><th scope="col">Record</th><th scope="col">Protection</th></tr></thead>
    <tbody>{inventory.records.map(record=><tr key={record.taskId}>
     <th scope="row" style={{fontWeight:400,padding:'8px 12px 8px 0'}}>{record.title}</th>
     <td style={{paddingBlock:8}}>{record.label}</td>
    </tr>)}</tbody>
   </table>
  </div>}
  <button type="button" disabled={refreshing||snapshot.status==='loading'} onClick={refresh}>Refresh protection</button>
  <p style={{fontSize:'0.875rem',marginBottom:0}}>Staging review only. Production activation remains unavailable.</p>
 </section>
}
