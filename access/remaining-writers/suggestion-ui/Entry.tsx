import {useState,type ComponentType} from 'react'
import {documentAccount} from '../../../src/lib/native-document.ts'

export function SuggestionEntry(){
 const [Content,setContent]=useState<ComponentType|null>(null)
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('')
 async function open(){
  if(busy)return
  documentAccount.assertActive(true);setBusy(true);setMessage('')
  try{
   const context=await import('./runtime.tsx')
   documentAccount.assertActive(true)
   await context.startSuggestionContext()
   documentAccount.assertActive(true)
   setContent(()=>context.SuggestionWorkspace)
  }catch(e){if(documentAccount.active())setMessage(e instanceof Error?e.message:'Suggestions could not be loaded. Saved work was kept.')}
  finally{if(documentAccount.active())setBusy(false)}
 }
 return <>
  {!Content&&<button type="button" disabled={busy} onClick={()=>void open()}>Open suggestions</button>}
  {message&&<p role="status">{message}</p>}
  {Content&&<Content />}
 </>
}
