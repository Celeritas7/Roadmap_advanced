import {useEffect,useRef,useState} from 'react'
import {flushSync} from 'react-dom'
import {reviewCurrentTag,correctTag,type ManualTagReview} from '../../lib/rmHub.ts'
import {hubAccounts,preparedHubClient,subscribeHubQueue} from '../../store/hub-account-sync.ts'
import {manualTagValue,type ManualTagPatch} from '../../store/manual-tag-contract.ts'
import {sharedCanonical,type SharedSnapshot} from '../../store/shared-writer-contract.ts'

export function ManualTagCorrection(){
 const [review,setReview]=useState<ManualTagReview|null>(null),[patch,setPatch]=useState<ManualTagPatch>({})
 const [latest,setLatest]=useState<SharedSnapshot|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('')
 const [,tick]=useState(0),generation=useRef(0),running=useRef(false)
 useEffect(()=>{
  const reset=()=>{generation.current++;running.current=false;setBusy(false);setReview(null);setPatch({});setLatest(null);setMessage('')}
  const off=hubAccounts.subscribe(reset),notify=subscribeHubQueue(()=>tick(n=>n+1)),storage=()=>tick(n=>n+1)
  window.addEventListener('storage',storage)
  return ()=>{generation.current++;running.current=false;off();notify();window.removeEventListener('storage',storage)}
 },[])
 let pending=false,storageError=''
 try{if(review)pending=preparedHubClient().__hubAccount.shared.list().some(p=>sharedCanonical(p.target)===sharedCanonical(review.snapshot.target))}
 catch(e){storageError=e instanceof Error?e.message:'Saved tag draft needs review.'}
 function start(){
  if(running.current)throw Error('Tag work is already running.')
  const version=generation.current,scope=hubAccounts.scope()
  const check=()=>{scope.assert();if(version!==generation.current)throw Error('Tag view changed. Original draft was kept.')}
  running.current=true;setBusy(true);setMessage('')
  return {version,check}
 }
 async function run(action:()=>Promise<void>){
  if(running.current)return
  let work:ReturnType<typeof start>
  try{work=start()}catch(e){setMessage(e instanceof Error?e.message:'Tag review unavailable.');return}
  try{await action();work.check()}
  catch(e){if(work.version===generation.current)setMessage(e instanceof Error?e.message:'Original tag draft was kept.')}
  finally{if(work.version===generation.current){running.current=false;setBusy(false);tick(n=>n+1)}}
 }
 function read(){
  const version=generation.current
  void run(async()=>{
   const next=await reviewCurrentTag()
   if(version!==generation.current)return
   setReview(next);setPatch({});setLatest(null);setMessage('Review the original tag, then save your correction.')
  })
 }
 function save(){
  if(!review||pending||storageError)return
  const version=generation.current,scope=hubAccounts.scope()
  const check=()=>{scope.assert();if(version!==generation.current)throw Error('Tag view changed. Original draft was kept.')}
  void run(async()=>{
   await correctTag(review,patch,r=>{
    check();flushSync(()=>setLatest(r.current));check()
   },check)
   check();setReview(null);setPatch({});setMessage('Manual tag correction confirmed. Latest shared tag shown.')
  })
 }
 const base=review?manualTagValue(review.snapshot):null
 return <section className="ns-row" aria-label="Manual tag correction" style={{display:'block'}}>
  <button type="button" className="ns-chip" disabled={busy} onClick={read}>Review current suggestion tags</button>
  {(storageError||message)&&<p role="status">{storageError||message}</p>}
  {review&&<div>
   <p>Reviewing: {review.title}</p>
   <pre aria-label="Original tag address">{JSON.stringify(review.address)}</pre>
   <pre aria-label="Reviewed tag value">{JSON.stringify(base,null,2)}</pre>
   {(['type','effort'] as const).map(field=>{
    const current=typeof base?.[field]==='string'?String(base[field]):''
    const values=[...new Set([...(current?[current]:[]),...review.vocab[field]])]
    return <label key={field}>{field==='type'?'Type':'Effort'} <select aria-label={'Manual '+field} disabled={busy||pending||!!storageError||!!latest} value={patch[field]??current} onChange={e=>{
     const value=e.target.value
     setPatch(prev=>{const next={...prev};if(value===current)delete next[field];else next[field]=value;return next})
    }}>
     {!current&&<option value="" disabled>—</option>}
     {values.map(v=><option key={v} value={v}>{v}</option>)}
    </select></label>
   })}
   <button type="button" disabled={busy||pending||!!storageError||!!latest||!Object.keys(patch).length} onClick={save}>Save manual tag correction</button>
   {pending&&<p>Original tag draft saved. Use Shared changes to retry or resolve it before reviewing again.</p>}
  </div>}
  {latest&&<pre aria-label="Latest manual tag result">{JSON.stringify(latest.record,null,2)}</pre>}
 </section>
}
