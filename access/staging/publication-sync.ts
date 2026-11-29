import {hubAccounts,preparedHubClient} from './hub-account-sync.ts'
import type {PublicationChange,PublicationSnapshot,PublicationResult,PublicationIntent} from './publication-contract.ts'
import {ordinaryTasksBusy,assertNoPendingTaskEdit,assertNoPendingStructure,assertNoPendingTaskCreation} from './task-write-activity.ts'
import {useStore} from './useStore.ts'
import {suggestionAnswers} from './suggestion-sync.ts'
import {mirrors} from './mirror-sync.ts'
import {sessionActions} from './studySessions.ts'
let display:((s:PublicationSnapshot)=>void)|null=null
let latestView:((s:PublicationSnapshot)=>void)|null=null
export const registerPublicationView=(fn:(s:PublicationSnapshot)=>void)=>{display=fn;return ()=>{if(display===fn)display=null}}
export const registerPublicationLatest=(fn:(s:PublicationSnapshot)=>void)=>{latestView=fn}
export function publicationReady(){
 const client=preparedHubClient(),{scope}=client.__hubAccount
 scope.assert()
 if(!display||useStore.getState().loading||ordinaryTasksBusy()||suggestionAnswers.list().length||mirrors.list().length||sessionActions.list().length)
  throw Error('Wait for current tasks, study actions and suggestion answers before reviewing publication.')
 assertNoPendingTaskEdit();assertNoPendingStructure();assertNoPendingTaskCreation()
 return client
}
function show(s:PublicationSnapshot){
 const {scope}=preparedHubClient().__hubAccount
 scope.assert();if(s.owner!==scope.owner||!display)throw Error('Publication view is unavailable. Original work was kept.')
 latestView?.(s);display(s);scope.assert()
}
export async function sendPublication(p:PublicationIntent):Promise<PublicationResult>{
 const client=publicationReady(),{scope,publication}=client.__hubAccount
 const r=await publication.run(p);scope.assert()
 show(r.current);scope.assert()
 if(r.status==='saved')await publication.confirm(r,'saved')
 scope.assert();return r
}
export async function savePublication(s:PublicationSnapshot,c:PublicationChange){
 const client=publicationReady(),{scope,publication}=client.__hubAccount
 const p=await publication.prepare(s,c);scope.assert()
 return sendPublication(p)
}
export function assertPublicationOwner(){
 const {scope}=preparedHubClient().__hubAccount
 if(scope!==hubAccounts.scope())throw Error('Publication account changed.')
 scope.assert();return scope
}
