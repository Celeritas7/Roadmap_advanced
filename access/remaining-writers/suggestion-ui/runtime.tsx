import {useState} from 'react'
import {flushSync} from 'react-dom'
import {documentAccount} from '../../../src/lib/native-document.ts'
import {useStore} from '../../../src/store/useStore.ts'
import {assertSuggestionAccount,verifiedSuggestionBindings} from './account-port.ts'
import {NowStrip} from '../../../src/suggestion/features/home/NowStrip.tsx'
import {SuggestionRecovery} from '../../../src/suggestion/store/SuggestionRecovery.tsx'
import {PublicationRecovery} from '../../../src/suggestion/store/PublicationRecovery.tsx'
import {preparedHubClient,hubAccounts} from '../../../src/suggestion/store/hub-account-sync.ts'
import {bootHub,hubInstance,refreshPlaces,refreshWhere,refreshTags} from '../../../src/suggestion/lib/rmHub.ts'
import {showLatestPublication,onAnswer} from '../../../src/suggestion/lib/suggester.ts'
import {suggestionWindow} from '../../../src/suggestion/types.ts'
// Register the retained guards for original pending task/structure work.
import '../../../src/suggestion/store/structure-sync.ts'
import '../../../src/suggestion/store/task-edit-sync.ts'
import '../../../src/suggestion/store/task-creation-sync.ts'

let scripts:Promise<void>|null=null,opening:Promise<void>|null=null
function loadScripts(){
 if(scripts)return scripts
 scripts=(async()=>{
  for(const name of ['akatsuki-client.js','rm-adapter.js','akatsuki-banner.js']){
   assertSuggestionAccount()
   await new Promise<void>((resolve,reject)=>{
    const script=document.createElement('script')
    script.src='/suggestion-context/'+name;script.async=false
    script.onload=()=>resolve();script.onerror=()=>reject(Error('Suggestion scripts could not be loaded.'))
    document.head.append(script)
   })
  }
 })()
 return scripts
}

export async function refreshSuggestionContext(){
 assertSuggestionAccount()
 const client=preparedHubClient(),{scope,publication}=client.__hubAccount
 const snapshot=await publication.read();scope.assert();assertSuggestionAccount()
 flushSync(()=>showLatestPublication(snapshot))
 // The original banner performs its own validated read. It never borrows a
 // fixture cache or the next row while acknowledging an earlier answer.
 await suggestionWindow.rm?.banner.refresh();scope.assert()
}

export function startSuggestionContext():Promise<void>{
 if(opening)return opening
 opening=(async()=>{
  await verifiedSuggestionBindings();await loadScripts();assertSuggestionAccount()
  await bootHub(useStore)
  const client=preparedHubClient(),scope=hubAccounts.scope(),hub=hubInstance()
  if(!hub)throw Error('The current suggestion context is unavailable.')
  await hub.loadVocab();scope.assert()
  await refreshPlaces();scope.assert();await refreshWhere();scope.assert();await refreshTags();scope.assert()
  const banner=suggestionWindow.AkatsukiBanner(client,'rm',{
   reserve:true,onAnswer:async(payload,from)=>{scope.assert();await onAnswer(payload,from,null);scope.assert()},
  })
  suggestionWindow.rm={supabase:client,hub,banner,build:'rm-a5c-suggestion-ui'}
  scope.cleanup(()=>banner.stop())
  banner.start()
  await refreshSuggestionContext();scope.assert()
 })()
 void opening.catch(()=>{/* The original App entry shows the hold. */})
 return opening
}

export function SuggestionWorkspace(){
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('')
 async function refresh(){
  if(busy)return
  setBusy(true);setMessage('')
  try{await refreshSuggestionContext()}
  catch(e){if(documentAccount.active())setMessage(e instanceof Error?e.message:'Current suggestions could not be confirmed.')}
  finally{if(documentAccount.active())setBusy(false)}
 }
 return <>
  <button type="button" disabled={busy} onClick={()=>void refresh()}>Refresh current suggestions</button>
  {message&&<p role="status">{message}</p>}
  <NowStrip />
  <SuggestionRecovery />
  <PublicationRecovery />
 </>
}
