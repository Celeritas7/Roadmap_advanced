import {supabase} from './supabase.ts'
import {candidateAccount,bindCandidateRpc,candidateRpcPending,type CandidateLease} from './account-lifecycle.ts'
import {fetchOwnerSnapshot,type OwnerReadClient,type OwnerSnapshot} from './owner-snapshot.ts'
import {activateRecoveryHolds,beginRecoveryHoldRead,assertRecoveryHoldRead,finishRecoveryHoldRead,
  observeRecoveryHoldView,recoveryHolds} from '../store/recovery-hold-sync.ts'
import type {HoldView} from '../store/recovery-hold-contract.mjs'

type SavedCompletion={version:1;owner:string;requestId:string;taskId:string;suggestionId:string|null}
type Integration={clear:()=>void;pause:()=>void;reload:()=>Promise<void>;canRead:()=>boolean;
  savedCompletion:(args:Record<string,unknown>)=>SavedCompletion|undefined}
let integration:Integration|null=null,applying=false,lastSnapshot:OwnerSnapshot|null=null,refreshing:Promise<void>|null=null
let expiry:ReturnType<typeof setTimeout>|null=null
export const candidateRpc=bindCandidateRpc(supabase,candidateAccount)
export const candidateAccountSnapshot=candidateAccount.snapshot
export const subscribeCandidateAccount=candidateAccount.subscribe
export const candidateSnapshotAvailable=()=>lastSnapshot!==null
const canRead=()=>!!integration?.canRead()&&candidateRpcPending(candidateAccount)===0

function clearView(){
  lastSnapshot=null;applying=true
  try{integration?.clear()}finally{applying=false}
}
export function activateCandidateRuntime(next:Integration){
  if(integration)throw Error('Candidate account lifecycle is already installed.')
  integration=next
  activateRecoveryHolds({...next,canRead,clear:clearView,reload:refreshCandidateSnapshot})
  candidateAccount.subscribe(()=>{
    const view=candidateAccount.snapshot()
    if(expiry!==null){clearTimeout(expiry);expiry=null}
    const remaining=candidateAccount.remainingMs()
    if(remaining!==null)expiry=setTimeout(()=>candidateAccount.expire(),remaining)
    if(view.status!=='ready')recoveryHolds.invalidate(view.status==='offline'?'offline':view.reason)
    if(['stale','offline','reload-required','signed-out'].includes(view.status))next.pause()
  })
  // Auth callbacks stay synchronous. The bootstrap read runs later, and its
  // ticket cannot overwrite any auth event that arrives while it is pending.
  supabase.auth.onAuthStateChange((event,session)=>{
    const owner=candidateAccount.owner();candidateAccount.observeSession(session,event)
    if(owner!==candidateAccount.owner())clearView()
  })
  const ticket=candidateAccount.beginAuthRead()
  void Promise.resolve().then(()=>supabase.auth.getSession()).then(({data,error})=>{
    const owner=candidateAccount.owner()
    if(candidateAccount.acceptAuthRead(ticket,error?null:data.session)&&owner!==candidateAccount.owner())clearView()
  }).catch(()=>{candidateAccount.acceptAuthRead(ticket,null)})
  const invalidate=(reason:string)=>candidateAccount.invalidate(navigator.onLine===false?'offline':reason)
  window.addEventListener('offline',()=>invalidate('offline'))
  window.addEventListener('online',()=>invalidate('reconnected'))
  window.addEventListener('pagehide',()=>invalidate('page-hidden'))
  window.addEventListener('pageshow',event=>{if(event.persisted)invalidate('page-restored')})
  document.addEventListener('visibilitychange',()=>invalidate('visibility-changed'))
  window.addEventListener('storage',()=>invalidate('storage-changed'))
}

export function observeCandidateView(){
  if(applying||!integration)return
  observeRecoveryHoldView();candidateAccount.invalidate('view-changed')
}

// One view is committed only after every collection, original lease and the
// existing recovery projection have passed. No queue is examined or retried.
export async function loadCandidateSnapshot(apply:(snapshot:OwnerSnapshot)=>void,failed:()=>void){
  let lease:CandidateLease|null=null
  try{
    if(!canRead())throw Error('Wait for the current account action before refreshing.')
    lease=candidateAccount.beginRead()
    const actor=await beginRecoveryHoldRead()
    candidateAccount.assert(lease)
    const snapshot=await fetchOwnerSnapshot(supabase as unknown as OwnerReadClient,candidateAccount,lease)
    candidateAccount.assert(lease);assertRecoveryHoldRead(actor)
    const expected=lease
    const {tasks,log,resources,sessions,comparisons,comparisonItems}=snapshot
    const holdView={tasks,log,resources,sessions,comparisons,comparisonItems} as unknown as HoldView
    const result=await finishRecoveryHoldRead(actor,holdView,()=>{
      candidateAccount.assert(expected);applying=true
      try{apply(snapshot);lastSnapshot=snapshot}finally{applying=false}
    })
    candidateAccount.assert(lease)
    if(result.status!=='ready')throw Error('Current recovery status was not confirmed.')
    candidateAccount.markReady(lease)
  }catch{
    // Neither data nor error UI from an old generation may reach a new owner.
    if(lease&&candidateAccount.isCurrent(lease)){
      candidateAccount.invalidate('read-unavailable');failed()
    }
  }
}

export async function readCandidateOwnerSnapshot():Promise<OwnerSnapshot>{
  if(!canRead())throw Error('Wait for the current account action before refreshing.')
  const lease=candidateAccount.capture()
  return fetchOwnerSnapshot(supabase as unknown as OwnerReadClient,candidateAccount,lease)
}

export function refreshCandidateSnapshot():Promise<void>{
  if(refreshing)return refreshing
  if(!integration||!canRead()||!candidateAccount.snapshot().canRead)return Promise.reject(Error('Reload safely or reconnect before refreshing account data.'))
  const work=integration.reload().then(()=>{
    if(!candidateAccount.snapshot().canWrite)throw Error('Current account data was not confirmed. Saved attempts were kept.')
  })
  refreshing=work;void work.finally(()=>{if(refreshing===work)refreshing=null}).catch(()=>{})
  return work
}
