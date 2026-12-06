// Bind the projection to the normal application's current document and store.
import {useSyncExternalStore} from 'react'
import {documentAccount,fixtureOwner} from '../../src/lib/native-document.ts'
import {supabase} from '../../src/lib/supabase.ts'
import {useStore} from '../../src/store/useStore.ts'
import {nativeReviewHeld} from '../minimum-app-stream/native-hold.ts'
import {useReviewView,useReviewedPlanRows} from '../minimum-app-stream/controller.ts'
import {createPlanFilter} from './plan-filter.ts'

const available=()=>documentAccount.active()&&navigator.onLine!==false&&!nativeReviewHeld()&&documentAccount.snapshot().status==='ready'
export const normalPlan=createPlanFilter({
 getRows:()=>useStore.getState().tree,available,
 capture:()=>{const lease=documentAccount.capture();return {owner:fixtureOwner,assert:lease.assert}},
 read:async(lease)=>{
  lease.assert()
  const {data,error}=await supabase.rpc('ga_roadmap_minimum_snapshot',{})
  lease.assert()
  if(error)throw Error('Mirror assessment unavailable. All records remain visible.')
  return data
 }
})
let expiry:number|undefined
const stopExpiry=normalPlan.subscribe(()=>{
 if(expiry!==undefined)window.clearTimeout(expiry)
 const expires=normalPlan.snapshot().expiresAt
 expiry=expires===null?undefined:window.setTimeout(()=>normalPlan.expire(),Math.max(0,expires-Date.now()))
})
const stopTree=useStore.subscribe((s,previous)=>{
 if(s.tree!==previous.tree&&(normalPlan.snapshot().mode==='linked'||normalPlan.snapshot().busy))
  normalPlan.all('Tasks changed. All records shown; refresh the linked view when ready.')
})
const stopAccount=documentAccount.subscribe(()=>{
 if(documentAccount.active())return
 normalPlan.all('Account or connection changed. Saved records remain unchanged.')
 stopTree();stopExpiry()
 if(expiry!==undefined)window.clearTimeout(expiry)
 stopAccount()
})
export function useNormalPlan(){return useSyncExternalStore(normalPlan.subscribe,normalPlan.snapshot,normalPlan.snapshot)}
export function useIntegratedPlanRows(){
 const rows=useStore(s=>s.tree)
 const review=useReviewView()
 const reviewed=useReviewedPlanRows()
 useNormalPlan()
 return review.held?reviewed:normalPlan.rows(rows)
}
