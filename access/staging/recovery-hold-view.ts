import {useEffect,useState,useSyncExternalStore} from 'react'
import {useStore} from './useStore.ts'
import {recoveryHolds,recoveryTaskState,recoveryAccountBlocked} from './recovery-hold-sync.ts'

export const useRecoveryAccountBlocked=()=>useSyncExternalStore(recoveryHolds.subscribe,recoveryAccountBlocked,()=>true)

export function useRecoveryProtection(taskId:string,descendants=false){
 const [,render]=useState(0)
 useStore(s=>s.tree)
 useEffect(()=>{
  const off=recoveryHolds.subscribe(()=>render(n=>n+1))
  const timer=setInterval(()=>render(n=>n+1),1000)
  return()=>{off();clearInterval(timer)}
 },[])
 const state=recoveryTaskState(taskId)
 if(descendants&&!state.readOnly){
  // Avoid mutation/message side effects during render; this is presentation.
  try{recoveryHolds.assertIntent({targetIds:[taskId],includeDescendants:true},useStore.getState().tree)}
  catch{return {...state,readOnly:true,label:'Contains protected records — read-only'}}
 }
 return state
}
