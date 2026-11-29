import {useEffect,useRef,useState} from 'react'
import {flushSync} from 'react-dom'
import {hubAccounts,preparedHubClient,subscribeHubQueue} from './hub-account-sync.ts'
import {registerPublicationView,savePublication,sendPublication} from './publication-sync.ts'
import {reviewNextPublication,validatePublicationReview,showLatestPublication,type PublicationReview} from '../lib/suggester.ts'
import {PublicationRejected,type PublicationIntent,type PublicationResult,type PublicationSnapshot} from './publication-contract.ts'

export function PublicationRecovery(){
 const [review,setReview]=useState<PublicationReview|null>(null),[result,setResult]=useState<PublicationResult|null>(null)
 const [shown,setShown]=useState<PublicationSnapshot|null>(null),[rejection,setRejection]=useState<PublicationRejected|null>(null)
 const [message,setMessage]=useState(''),[busy,setBusy]=useState(false),[,tick]=useState(0)
 const generation=useRef(0),running=useRef(false)
 useEffect(()=>{
  const reset=()=>{generation.current++;running.current=false;setReview(null);setResult(null);setShown(null);setRejection(null);setBusy(false);setMessage('');tick(n=>n+1)}
  const off=hubAccounts.subscribe(reset),view=registerPublicationView(s=>flushSync(()=>{showLatestPublication(s);setShown(s)})),notify=subscribeHubQueue(()=>tick(n=>n+1))
  const storage=()=>{setResult(null);setRejection(null);tick(n=>n+1)}
  window.addEventListener('storage',storage)
  return ()=>{generation.current++;running.current=false;off();view();notify();window.removeEventListener('storage',storage)}
 },[])
 let pending:PublicationIntent|null=null,history:ReturnType<ReturnType<typeof preparedHubClient>['__hubAccount']['publication']['history']>=[],storageError=''
 try{if(hubAccounts.context().owner){const p=preparedHubClient().__hubAccount.publication;pending=p.pending();history=p.history()}}
 catch(e){storageError=e instanceof Error?e.message:'Publication history needs review.'}
 async function run(action:(check:()=>void)=>Promise<void>){
  if(running.current)return
  const version=generation.current
  let scope:ReturnType<typeof hubAccounts.scope>
  try{scope=hubAccounts.scope()}catch(e){setMessage(e instanceof Error?e.message:'Sign in first.');return}
  const check=()=>{scope.assert();if(generation.current!==version)throw Error('Publication view changed. Original work was kept.')}
  running.current=true;setBusy(true);setMessage('')
  try{await action(check);check()}
  catch(e){if(generation.current===version&&!scope.signal.aborted){
   if(e instanceof PublicationRejected){setRejection(e);setReview(null)}
   setMessage(e instanceof Error?e.message:'Publication remains saved.')
  }}finally{if(generation.current===version){running.current=false;setBusy(false);tick(n=>n+1)}}
 }
 function read(){
  if(review&&!window.confirm('Discard this unsaved suggestion review?'))return
  void run(async check=>{
   setReview(null);setResult(null);setRejection(null)
   const next=await reviewNextPublication();check();setReview(next)
   setMessage('Review both values and the proposed operation before saving.')
  })
 }
 function complete(r:PublicationResult){
  setResult(r.status==='conflict'?r:null);setReview(null)
  setMessage(r.status==='conflict'?'Newer publication kept. Review the latest values before archiving the original request.':'Publication confirmed. Current suggestion and banner are shown.')
 }
 function save(){
  if(!review||pending||storageError)return
  const original=review
  void run(async check=>{validatePublicationReview(original);check();const r=await savePublication(original.snapshot,original.change,check,()=>validatePublicationReview(original));check();complete(r)})
 }
 function retry(){
  if(!pending)return;const p=pending
  void run(async check=>{setResult(null);setRejection(null);const r=await sendPublication(p,check);check();complete(r)})
 }
 function keep(){
  if(!result&&!rejection)return
  const r=result,e=rejection
  void run(async check=>{
   const {publication}=preparedHubClient().__hubAccount
   if(r)await publication.confirm(r,'kept-current')
   else if(e)await publication.keepRejected(e)
   check();setResult(null);setRejection(null);setReview(null);setMessage('Original request retained in history. No replacement was sent.')
  })
 }
 return <section aria-label="Suggestion publication recovery">
  <h2>Suggestion publication (staging)</h2>
  <p>One reviewed operation at a time. Automatic suggestion startup remains paused.</p>
  {(storageError||message)&&<p role="status">{storageError||message}</p>}
  <button type="button" disabled={busy||!!pending||!!storageError} onClick={read}>Review next suggestion</button>
  {review&&!pending&&<div>
   <h3>Reviewed private suggestion and banner</h3><pre aria-label="Reviewed publication">{JSON.stringify(review.snapshot,null,2)}</pre>
   <h3>Proposed operation</h3><pre aria-label="Proposed publication">{JSON.stringify(review.change,null,2)}</pre>
   <button type="button" disabled={busy||!!storageError} onClick={save}>Save reviewed publication</button>
  </div>}
  {pending&&<div><h3>Original saved publication</h3><pre aria-label="Saved publication">{JSON.stringify(pending,null,2)}</pre>
   <button type="button" disabled={busy||!!storageError} onClick={retry}>Retry original publication</button>
  </div>}
  {shown&&<><h3>Latest private suggestion and shared banner</h3><pre aria-label="Latest publication result">{JSON.stringify(shown,null,2)}</pre></>}
  {pending&&(result||rejection)&&<button type="button" disabled={busy||!!storageError} onClick={keep}>{result?'Keep latest publication':'Keep rejected publication in history'}</button>}
  {history.length>0&&<details><summary>Publication history ({history.length})</summary><pre>{JSON.stringify(history,null,2)}</pre></details>}
 </section>
}
