import {preparedHubClient} from './hub-account-sync.ts'
import type {PublicationChange,PublicationSnapshot,PublicationResult,PublicationIntent} from './publication-contract.ts'
import {ordinaryTasksBusy,assertNoPendingTaskEdit,assertNoPendingStructure,assertNoPendingTaskCreation} from './task-write-activity.ts'
import {useStore} from './useStore.ts'
import {suggestionAnswers} from './suggestion-sync.ts'
import {mirrors} from './mirror-sync.ts'
import {sessionActions} from './studySessions.ts'
let display:((s:PublicationSnapshot)=>void)|null=null
export const registerPublicationView=(fn:(s:PublicationSnapshot)=>void)=>{display=fn;return ()=>{if(display===fn)display=null}}
export function publicationReady(){
 const client=preparedHubClient(),{scope}=client.__hubAccount
 scope.assert()
 if(!['localhost','127.0.0.1','[::1]'].includes(location.hostname)||!display||useStore.getState().loading||ordinaryTasksBusy()||
  suggestionAnswers.context().owner!==scope.owner||mirrors.context().owner!==scope.owner||sessionActions.currentOwner()!==scope.owner||
  suggestionAnswers.list().length||mirrors.list().length||sessionActions.list().length)
  throw Error('Wait for current tasks, study actions and suggestion answers before reviewing publication.')
 assertNoPendingTaskEdit();assertNoPendingStructure();assertNoPendingTaskCreation()
 return client
}
function show(s:PublicationSnapshot){
 const {scope}=preparedHubClient().__hubAccount
 scope.assert();if(s.owner!==scope.owner||!display)throw Error('Publication view is unavailable. Original work was kept.')
 display(s);scope.assert()
}
export async function sendPublication(p:PublicationIntent,check:()=>void=()=>{},beforeSend:()=>void=()=>{}):Promise<PublicationResult>{
 const client=publicationReady(),{scope,publication}=client.__hubAccount
 const r=await publication.run(p,()=>{check();publicationReady();beforeSend()});scope.assert();check()
 publicationReady();show(r.current);scope.assert();check()
 if(r.status==='saved')await publication.confirm(r,'saved')
 scope.assert();return r
}
export async function savePublication(s:PublicationSnapshot,c:PublicationChange,check:()=>void,validate:()=>void){
 const client=publicationReady(),{scope,publication}=client.__hubAccount
 const guard=()=>{scope.assert();check();publicationReady();validate()}
 const p=await publication.prepare(s,c,guard);scope.assert();check()
 return sendPublication(p,check,validate)
}
