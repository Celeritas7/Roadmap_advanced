import {supabase} from '../lib/supabase.ts'
import {createRecoveryHolds,type HoldContext,type HoldView,type HoldTask} from './recovery-hold-contract.mjs'
import {installRecoveryHoldPolicy,recoveryHoldsActive} from './recovery-hold-gateway.ts'

export const recoveryHolds=createRecoveryHolds({online:()=>navigator.onLine!==false,client:{rpc:async(name,args)=>{
  const actor=recoveryHolds.context(),copy=structuredClone(args)
  recoveryHolds.assertContext(actor)
  const {data,error}=await supabase.auth.getSession()
  recoveryHolds.assertContext(actor)
  if(error||!data.session||data.session.user.id!==actor.owner)throw Error('Sign in with the original account before reviewing recovery holds.')
  return await supabase.rpc(name,copy).setHeader('Authorization','Bearer '+data.session.access_token)
}}})
type SavedCompletion={version:1;owner:string;requestId:string;taskId:string;suggestionId:string|null}
type Integration={clear:()=>void;reload:()=>Promise<void>;canRead:()=>boolean;savedCompletion:(args:Record<string,unknown>)=>SavedCompletion|undefined}
let integration:Integration|null=null,token:string|null=null,readGeneration=0,authGeneration=0,committing=false
type ReadContext=HoldContext & {readGeneration:number}
const object=(value:unknown):value is Record<string,unknown>=>value!==null&&typeof value==='object'&&!Array.isArray(value)
const reviewRoutes=new Set(['ga_roadmap_done_recovery','ga_roadmap_prepare_done','ga_roadmap_reconcile_done'])
const denied=()=>{throw Error('This action needs a checked recovery review. Original records and saved requests were kept.')}
function bind(owner:string|null,accessToken:string|null){
  const previous=recoveryHolds.context()
  const changed=token!==accessToken
  if(changed||previous.owner!==owner)authGeneration++
  token=accessToken
  const current=recoveryHolds.bind(owner)
  if(current.epoch!==previous.epoch){readGeneration++;integration?.clear()}
  else if(changed){readGeneration++;recoveryHolds.invalidate('auth-refreshed')}
  return current
}
function rpcProof(name:string,args:Record<string,unknown>){
  return reviewRoutes.has(name)
    ? recoveryHolds.assertRecoveryRead(name,args,name==='ga_roadmap_prepare_done'?integration?.savedCompletion(args):undefined)
    : recoveryHolds.assertRpc(name,args)
}
function prepare(kind:string,value:unknown){
  if(kind==='tasks'){
    if(!Array.isArray(value))return denied()
    return recoveryHolds.assertIntent({taskIds:value.map(row=>object(row)?String(row.id):'')})
  }
  if(kind==='task')return recoveryHolds.assertIntent({taskIds:[String(value)]})
  if(kind==='create'){
    if(!object(value)||value.kind!=='task'||!Object.hasOwn(value,'parent_id'))return denied()
    return recoveryHolds.assertIntent({taskIds:[],destinationId:value.parent_id as string|null})
  }
  if(kind==='structure'){
    if(!object(value)||!Array.isArray(value.tasks))return denied()
    const tasks=value.tasks as Record<string,unknown>[]
    if(tasks.length)recoveryHolds.assertIntent({taskIds:tasks.map(row=>String(row.id)),descendants:true})
    const folder=object(value.folder)?value.folder:null
    if(folder)recoveryHolds.assertIntent({taskIds:[],destinationId:folder.parent_id as string|null})
    if(value.kind==='move')for(const row of tasks)if(row.parent_id!=='$new')
      recoveryHolds.assertIntent({taskIds:[],destinationId:row.parent_id as string|null})
    if(!tasks.length&&!folder)return denied()
    return
  }
  if(kind==='log'){
    if(!object(value))return denied()
    return recoveryHolds.assertIntent(value.task_id?{taskIds:[String(value.task_id)]}:{taskIds:[],destinationId:null})
  }
  if(kind==='comparison')return recoveryHolds.assertIntent({taskIds:[],indirect:[{kind:'comparison',id:String(value)}]})
  if(kind==='comparison-edit'){
    if(!object(value))return denied()
    return recoveryHolds.assertRpc('ga_roadmap_edit_comparison',{
      p_comparison_id:value.comparisonId,p_expected_updated_at:value.expectedUpdatedAt,p_patch:value.patch,
      p_request_id:'00000000-0000-4000-8000-000000000000',
    })
  }
  if(kind==='edit'){
    if(!Array.isArray(value))return denied()
    return recoveryHolds.assertRpc('ga_roadmap_edit_tasks',{
      p_tasks:value.map(row=>object(row)?{id:row.id,expected_updated_at:row.expectedUpdatedAt,patch:row.patch}:null),
      p_request_id:'00000000-0000-4000-8000-000000000000',
    })
  }
  if(kind==='import'){
    if(!object(value))return denied()
    return recoveryHolds.assertRpc('ga_roadmap_import_comparison',{
      p_comparison_id:value.comparisonId,p_task_id:value.taskId,p_expected_revision:value.expectedRevision,
      p_document:value.document,p_request_id:'00000000-0000-4000-8000-000000000000',
    })
  }
  return denied() // opaque mirror/shared/reminder/publication targets are not guessed.
}
export function activateRecoveryHolds(next:Integration){
  if(integration)return
  integration=next
  installRecoveryHoldPolicy({intent:intent=>{recoveryHolds.assertIntent(intent)},prepare,
    rpc:(name,args)=>{rpcProof(name,structuredClone(args))},
    request:async(input,init)=>{
      const url=new URL(input instanceof Request?input.url:String(input),location.href)
      if(!url.pathname.startsWith('/rest/v1/'))return ()=>{}
      const actor=recoveryHolds.context(),headers=new Headers(init?.headers??(input instanceof Request?input.headers:undefined))
      recoveryHolds.assertContext(actor)
      if(!token||headers.get('authorization')!=='Bearer '+token)throw Error('The original account changed. Reload safely; saved requests were kept.')
      const requestToken=token,method=(init?.method??(input instanceof Request?input.method:'GET')).toUpperCase()
      const current=()=>{
        recoveryHolds.assertContext(actor)
        if(token!==requestToken||navigator.onLine===false)throw Error('Connection or account changed. Refresh recovery holds; the original request stays saved.')
      }
      current()
      if(url.pathname.startsWith('/rest/v1/rpc/')){
        if(method!=='POST')return denied()
        const raw=init?.body??(input instanceof Request?await input.clone().text():'{}')
        if(typeof raw!=='string')return denied()
        const args:unknown=JSON.parse(raw||'{}');if(!object(args))return denied()
        current()
        const proof=rpcProof(url.pathname.slice('/rest/v1/rpc/'.length),args)
        return ()=>{current();recoveryHolds.assertProof(proof)}
      }
      if(method!=='GET'&&method!=='HEAD')return denied()
      return current
    },
  })
  supabase.auth.onAuthStateChange((_event,session)=>{bind(session?.user.id??null,session?.access_token??null)})
  const stale=()=>{readGeneration++;recoveryHolds.invalidate(navigator.onLine===false?'offline':'connection-changed')}
  window.addEventListener('offline',stale)
  window.addEventListener('online',stale) // manual refresh; never replay a saved queue.
  window.addEventListener('storage',()=>{readGeneration++;recoveryHolds.invalidate('storage-changed')})
}
export async function beginRecoveryHoldRead(onStart?:(actor:ReadContext)=>void):Promise<ReadContext>{
  if(!recoveryHoldsActive()||!integration?.canRead())throw Error('Wait for the current task action before refreshing recovery holds.')
  const initial=recoveryHolds.context(),authAtStart=authGeneration,generation=++readGeneration
  recoveryHolds.invalidate('reading-view')
  onStart?.({...initial,readGeneration:generation})
  const {data,error}=await supabase.auth.getSession()
  if(error||!data.session||navigator.onLine===false)throw Error('Sign in online before reviewing recovery holds.')
  const current=recoveryHolds.context()
  if(current.owner!==initial.owner||current.epoch!==initial.epoch||authGeneration!==authAtStart||readGeneration!==generation)
    throw Error('Account or task view changed while reading. Refresh recovery holds.')
  const actor=bind(data.session.user.id,data.session.access_token)
  return {...actor,readGeneration:++readGeneration}
}
export function assertRecoveryHoldRead(actor:ReadContext){
  recoveryHolds.assertContext(actor)
  if(actor.readGeneration!==readGeneration||navigator.onLine===false)throw Error('This task view is no longer current. Refresh recovery holds.')
}
export async function fetchRecoveryHoldTasks(actor:ReadContext):Promise<HoldTask[]>{
  assertRecoveryHoldRead(actor)
  const {data,error,count}=await supabase.from('roadmap_tasks')
    .select('id,user_id,parent_id,title,done,kind,position,expanded,tags,streak,streak_day,created_at,updated_at',{count:'exact'})
    .eq('user_id',actor.owner!).order('id').range(0,999)
  assertRecoveryHoldRead(actor)
  // Never infer a complete descendant graph from a truncated PostgREST result.
  if(error||!Array.isArray(data)||!Number.isSafeInteger(count)||count!==data.length||count!>1000)
    throw Error('A complete current task inventory is unavailable. Existing records stay read-only.')
  if(data.some(row=>row.user_id!==actor.owner))throw Error('Task inventory owner was not confirmed.')
  return data as HoldTask[]
}
export async function finishRecoveryHoldRead(actor:ReadContext,view:HoldView,apply:()=>void){
  assertRecoveryHoldRead(actor)
  recoveryHolds.setView(actor,view)
  committing=true
  try{apply()}finally{committing=false}
  const result=await recoveryHolds.refresh()
  assertRecoveryHoldRead(actor)
  return result
}
export function observeRecoveryHoldView(){
  if(!integration||committing)return
  // A changed owned view needs a new read/projection pairing. It never silently
  // blesses the current store (which may contain an optimistic edit or rollback).
  readGeneration++;recoveryHolds.invalidate('local-view-changed')
}
export function failRecoveryHoldRead(actor:ReadContext|null):boolean{
  const current=recoveryHolds.context()
  if(!actor||actor.owner!==current.owner||actor.epoch!==current.epoch||actor.readGeneration!==readGeneration)return false
  recoveryHolds.invalidate(navigator.onLine===false?'offline':'read-unavailable')
  return true
}
export const recoveryHoldLabel=(taskId:string)=>recoveryHolds.label(taskId)
export async function refreshRecoveryHolds(){
  if(!integration)throw Error('Recovery inventory is not connected.')
  if(!integration.canRead())throw Error('Wait for the current task action before refreshing recovery holds.')
  await integration.reload()
  return recoveryHolds.snapshot()
}
