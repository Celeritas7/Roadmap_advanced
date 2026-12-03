import type {HoldIntent} from './recovery-hold-contract.mjs'

// The generated App installs this policy before mounting. Standalone fixtures
// for older candidate contracts retain their original, separately tested scope.
// This is a client safeguard; the database's independent fences stay authoritative.
type Policy = {
  intent: (intent:HoldIntent)=>void
  prepare: (kind:string,value:unknown)=>void
  rpc: (name:string,args:Record<string,unknown>)=>void
  request: (input:RequestInfo|URL,init?:RequestInit)=>Promise<()=>void>
}
let policy:Policy|null=null
export const recoveryHoldsActive=()=>policy!==null
export function installRecoveryHoldPolicy(next:Policy){
  if(policy)throw Error('Recovery hold policy is already installed.')
  policy=next
}
export const guardHoldIntent=(intent:HoldIntent)=>policy?.intent(intent)
export const guardHoldPreparation=(kind:string,value:unknown)=>policy?.prepare(kind,value)
export const guardHoldRpc=(name:string,args:Record<string,unknown>)=>policy?.rpc(name,args)
export function blockHoldLegacy(){
  if(policy)throw Error('This action needs a checked recovery route. Existing records and saved requests were kept.')
}
export async function recoveryHoldFetch(input:RequestInfo|URL,init?:RequestInit):Promise<Response>{
  if(!policy)return fetch(input,init)
  const current=await policy.request(input,init)
  current()
  const response=await fetch(input,{...init,cache:'no-store'})
  current()
  return response
}
