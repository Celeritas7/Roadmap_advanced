import {useSyncExternalStore} from 'react'
import {recoveryHolds} from './recovery-hold-sync.ts'
import {recoveryHoldsActive} from './recovery-hold-gateway.ts'

// Presentation only: no storage, new authority, or request proof is created.
// The original checked route and the transport guard still validate every action.
export function useRecoveryHoldView(){
  return useSyncExternalStore(recoveryHolds.subscribe,recoveryHolds.snapshot,recoveryHolds.snapshot)
}
export function recoveryInventoryCurrent(){
  return !recoveryHoldsActive()||recoveryHolds.snapshot().status==='ready'
}
export function recoveryTaskAvailable(taskId:string){
  if(!recoveryHoldsActive())return true
  const current=recoveryHolds.snapshot()
  return current.status==='ready'&&recoveryHolds.label(taskId)!==null&&
    !current.projection!.records.some(row=>row.task_id===taskId)
}
export function recoveryReadOnlyMessage(){
  return recoveryInventoryCurrent()?'Read-only — recovery review required.':'Read-only — refresh recovery status.'
}
export function recoveryEmptyMessage(){
  if(!recoveryHoldsActive())return null
  return recoveryInventoryCurrent()?'No checked ordinary next steps.':'Refresh recovery status before acting.'
}
