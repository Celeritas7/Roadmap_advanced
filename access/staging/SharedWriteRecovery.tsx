import {useEffect,useState} from 'react'
import {flushSync} from 'react-dom'
import {preparedHubClient,hubAccounts,subscribeHubQueue} from './hub-account-sync.ts'
import {isPublicationTarget} from './publication-contract.ts'
import {SharedInputRejection,SharedPlaceNameCollision,isGeneratedTagChange,type SharedRejection,type SharedIntent,type SharedResult,type SharedSnapshot} from './shared-writer-contract.ts'
export function SharedWriteRecovery(){
 const [,tick]=useState(0),[busy,setBusy]=useState(false),[message,setMessage]=useState('')
 const [review,setReview]=useState<{result:SharedResult;latest:SharedSnapshot}|null>(null)
 const [shown,setShown]=useState<SharedSnapshot|null>(null)
 const [rejected,setRejected]=useState<{proof:SharedRejection;intent:SharedIntent;latest:SharedSnapshot|null}|null>(null)
 const [corrected,setCorrected]=useState('')
 useEffect(()=>{const changed=()=>{setReview(null);setRejected(null);setCorrected('');setShown(null);setMessage('');tick(n=>n+1)}
  const off=hubAccounts.subscribe(changed),notify=subscribeHubQueue(()=>tick(n=>n+1));window.addEventListener('storage',changed)
  return ()=>{off();notify();window.removeEventListener('storage',changed)}
 },[])
 let rows:SharedIntent[]=[],history:{intent:SharedIntent;resolution:string}[]=[],storageError=''
 try{const writer=preparedHubClient().__hubAccount.shared;rows=writer.list();history=writer.history()}catch(e){if(hubAccounts.context().owner)storageError=e instanceof Error?e.message:'Saved shared history needs review.'}
 if(!rows.length&&!history.length&&!message&&!shown&&!storageError)return null
 async function retry(p:SharedIntent){setBusy(true);setMessage('');setReview(null);setRejected(null);setCorrected('')
  const epoch=hubAccounts.context().epoch
  try{const writer=preparedHubClient().__hubAccount.shared,r=await writer.run(p)
   flushSync(()=>setShown(r.current))
   if(r.status==='conflict'){setReview({result:r,latest:r.current});setMessage('A newer shared value was kept. Compare it with your saved draft before deciding.')}
   else{await writer.acknowledge(r);setMessage('Saved change confirmed. The latest shared value is shown.')}
  }catch(e){
   if((e instanceof SharedInputRejection||e instanceof SharedPlaceNameCollision)&&epoch===hubAccounts.context().epoch){
    setShown(null);setRejected({proof:e,intent:p,latest:null});setCorrected(JSON.stringify(p.change,null,2))
   }
   setMessage(e instanceof Error?e.message:'Your shared draft remains saved.')
  }finally{setBusy(false);tick(n=>n+1)}
 }
 async function readForCorrection(){
  if(!rejected)return;const original=rejected,epoch=hubAccounts.context().epoch;setBusy(true)
  try{
   const latest=await preparedHubClient().__hubAccount.shared.read(original.intent.target)
   if(epoch===hubAccounts.context().epoch){setShown(latest);setRejected({...original,latest})}
  }catch(e){if(epoch===hubAccounts.context().epoch)setMessage(e instanceof Error?e.message:'Could not read the shared value.')}
  finally{setBusy(false)}
 }
 async function closeRejected(replace:boolean){
  if(!rejected)return;const original=rejected,epoch=hubAccounts.context().epoch;setBusy(true)
  try{
   const writer=preparedHubClient().__hubAccount.shared
   if(replace){
    if(!original.latest)throw Error('Read and review the latest shared value first.')
    await writer.correctRejected(original.proof,original.latest,JSON.parse(corrected))
   }else await writer.keepRejected(original.proof)
   if(epoch===hubAccounts.context().epoch){
    setRejected(null);setCorrected('')
    setMessage(replace?'Corrected draft prepared. Original rejected draft kept in history; retry when ready.':'Rejected draft retained in history. No new change was sent.')
   }
  }catch(e){if(epoch===hubAccounts.context().epoch)setMessage(e instanceof Error?e.message:'Your shared draft remains saved.')}
  finally{setBusy(false);tick(n=>n+1)}
 }
 async function refresh(){if(!review)return;setBusy(true)
  try{const latest=await preparedHubClient().__hubAccount.shared.read(review.result.target);setShown(latest);setReview({...review,latest})}
  catch(e){setReview(null);setMessage(e instanceof Error?e.message:'Could not read the shared value.')}finally{setBusy(false)}
 }
 async function resolve(reapply:boolean){if(!review)return;setBusy(true)
  try{const next=await preparedHubClient().__hubAccount.shared.resolve(review.result,review.latest,reapply);setReview(null)
   if(next)await retry(next);else setMessage('Latest shared value kept. Your original draft remains in saved history.')
  }catch(e){setMessage(e instanceof Error?e.message:'Your shared draft remains saved.')}finally{setBusy(false);tick(n=>n+1)}
 }
 return <section aria-label="Shared change recovery"><h2>Shared changes</h2><p role="status">{storageError||message}</p>
  <ul>{rows.map(p=><li key={p.requestId}>{p.target.kind==='place'?'Place: '+p.target.id:'Shared document: '+p.target.doc}
   {isGeneratedTagChange(p.target,p.change)&&<p>Automatic guess: retry only the original version and payload; it may reflect earlier source inputs.</p>}
   {isPublicationTarget(p.target)?<p>Legacy banner draft requires reconciliation. Original bytes were kept.</p>:<button disabled={busy} onClick={()=>void retry(p)}>Retry original shared draft</button>}</li>)}</ul>
  {shown&&<div><h3>Latest shared value</h3><pre aria-label="Latest shared value">{JSON.stringify(shown.record,null,2)}</pre></div>}
  {review&&<div><h3>Your saved draft</h3><pre aria-label="Your saved draft">{JSON.stringify(review.result.change,null,2)}</pre>
   <button disabled={busy} onClick={()=>void refresh()}>Refresh latest value</button>
   {isGeneratedTagChange(review.result.target,review.result.change)?<p>Automatic guesses cannot be rebased. Keep the latest value; future generation must review fresh inputs.</p>:<button disabled={busy} onClick={()=>void resolve(true)}>Save draft against reviewed version</button>}
   <button disabled={busy} onClick={()=>void resolve(false)}>Keep latest value</button></div>}
  {rejected&&<div><h3>Correct rejected shared draft</h3>
   <p>{rejected.proof instanceof SharedPlaceNameCollision?'The server refused the duplicate place name. Your original draft is still saved.':'The server confirmed the original input exceeded its bounds. Your original draft is still saved.'}</p>
   <button disabled={busy} onClick={()=>void readForCorrection()}>Read current value for correction</button>
   <label>Corrected change (JSON)<textarea aria-label="Corrected change (JSON)" rows={6} disabled={busy} value={corrected} onChange={e=>setCorrected(e.target.value)}/></label>
   {!isGeneratedTagChange(rejected.intent.target,rejected.intent.change)&&<button disabled={busy||!rejected.latest} onClick={()=>void closeRejected(true)}>Prepare corrected draft</button>}
   <button disabled={busy} onClick={()=>void closeRejected(false)}>Keep rejected draft in history</button>
  </div>}
  {history.length>0&&<details><summary>Saved draft history ({history.length})</summary><pre>{JSON.stringify(history,null,2)}</pre></details>}
 </section>
}
