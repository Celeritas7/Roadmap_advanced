import {cp,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'

const replace=(source,before,after)=>{
  if(source.split(before).length!==2)throw Error('Client runtime source drift: '+before.slice(0,100))
  return source.replace(before,after)
}
function between(source,start,end,replacement){
  const at=source.indexOf(start),until=source.indexOf(end,at+start.length)
  if(at<0||until<0||source.indexOf(start,at+start.length)>=0)throw Error('Client runtime function drift: '+start)
  return source.slice(0,at)+replacement+source.slice(until)
}
export async function prepareClientRuntime(stage){
  for(const file of ['account-lifecycle.ts','owner-snapshot.ts','client-runtime.ts'])
    await cp(new URL('./'+file,import.meta.url),join(stage,'src/lib',file))
  const edit=async(path,fn)=>{const file=join(stage,'src',path);await writeFile(file,fn(await readFile(file,'utf8')))}
  await edit('types.ts',source=>{
    // The pinned catalog permits these history/settings nulls. Keep their bytes
    // and represent them honestly; neither default a date nor rewrite a row.
    let s=replace(source,'  role_overrides: RoleOverrides\n  custom_rules: CustomRules\n  preferences: Preferences\n  updated_at: string',
      '  role_overrides: RoleOverrides | null\n  custom_rules: CustomRules | null\n  preferences: Preferences | null\n  updated_at: string | null')
    s=replace(s,'  log_date: string\n  context: string | null','  log_date: string | null\n  context: string | null')
    return replace(s,'  notes: string | null\n  created_at: string\n}', '  notes: string | null\n  created_at: string | null\n}')
  })
  await edit('App.tsx',source=>{
    let s=replace(source,"import {activateRecoveryHolds,observeRecoveryHoldView} from './store/recovery-hold-sync.ts'",
      "import {activateCandidateRuntime,observeCandidateView,candidateAccountSnapshot,subscribeCandidateAccount} from './lib/client-runtime.ts'")
    s=replace(s,"import { useEffect, useState } from 'react'","import { useEffect, useSyncExternalStore } from 'react'")
    s=replace(s,"import { onWfAuthChange, wfAuthState, type WfAuthState } from './lib/wfAuth.ts'\n",'')
    s=replace(s,'activateRecoveryHolds({','activateCandidateRuntime({')
    s=replace(s,'  initialized:false,loading:true,error:null,compareOpen:null,captureOpen:false,searchOpen:false}),',
      "  initialized:false,loading:true,error:null,compareOpen:null,captureOpen:false,searchOpen:false,focusId:null,\n  selectedRole:null,filters:{projects:new Set(),contexts:new Set()},homeCategory:null,inboxFolder:'all',\n  pendingDone:[],hubState:'off',hubError:null,hubRev:0}),\n pause:()=>useStore.setState({initialized:false,loading:false}),")
    s=replace(s,"['tree','resources','log','sessions','comparisons','comparisonItems']","['tree','resources','log','sessions','comparisons','comparisonItems','settings']")
    s=replace(s,'observeRecoveryHoldView()','observeCandidateView()')
    s=between(s,"  const [auth, setAuth] = useState<WfAuthState>('unknown')",'  // init() only once',
      `  const account=useSyncExternalStore(subscribeCandidateAccount,candidateAccountSnapshot,candidateAccountSnapshot)
  const auth=account.status==='signed-out'?'signed-out':account.canRead||account.status==='offline'?'signed-in':'unknown'

`)
    // Same-owner token/page/connection invalidation requires an explicit refresh.
    // A second identity can never unlock modules created for the first one.
    s=replace(s,"  if (loginParam) {",`  if(account.status==='reload-required')return <div className="rm" data-theme={theme} data-role={role}>
    <section role="alert" aria-label="Account change"><h2>Account changed</h2>
      <p>Reload safely to continue. Saved attempts stay with their original account.</p>
      <button type="button" onClick={()=>window.location.reload()}>Reload safely</button>
    </section>
  </div>

  if (loginParam) {`)
    s=replace(s,'<Header /><RecoveryHoldInventory />','<Header />{/* Client candidate status */}<RecoveryHoldInventory />')
    s=replace(s,'<><RecoveryHoldInventory /><PlanWindow projectId={planParam} /></>','<PlanWindow projectId={planParam} />')
    const planAt=s.indexOf('  if (planParam) {'),mainAt=s.indexOf('<main className="rm-pad">',planAt)
    if(planAt<0||mainAt<0)throw Error('Client plan gate source drift')
    s=s.slice(0,mainAt)+s.slice(mainAt).replace('<main className="rm-pad">','<main className="rm-pad">\n            {/* Client candidate status */}<RecoveryHoldInventory />')
    return s
  })
  await edit('store/useStore.ts',source=>{
    let s=replace(source,"import {beginRecoveryHoldRead,assertRecoveryHoldRead,fetchRecoveryHoldTasks,finishRecoveryHoldRead,failRecoveryHoldRead} from './recovery-hold-sync.ts'\nimport type {HoldView} from './recovery-hold-contract.mjs'",
      "import {loadCandidateSnapshot,candidateSnapshotAvailable,refreshCandidateSnapshot} from '../lib/client-runtime.ts'")
    s=replace(s,'recoveryHoldsActive,guardHoldIntent,blockHoldLegacy','guardHoldIntent,blockHoldLegacy')
    s=between(s,'  init: async () => {','  toggleTask: async (id) => {',`  init: async () => {
    if(get().initialized)return
    set({initialized:true,loading:!candidateSnapshotAvailable(),error:null})
    await loadCandidateSnapshot(snapshot=>{
      const {tasks,log,settings,resources,sessions,comparisons,comparisonItems}=snapshot
      set({tree:tasks as unknown as TaskRow[],log:log as unknown as LogRow[],settings:settings as UserSettings|null,
        resources:resources as unknown as ResourceRow[],sessions:sessions as unknown as SessionRow[],
        comparisons:comparisons as unknown as Comparison[],comparisonItems:comparisonItems as unknown as ComparisonItem[],
        initialized:true,loading:false,error:null})
    },()=>set({initialized:false,loading:false,error:'Current account data is unavailable. Refresh before acting.'}))
  },

`)
    // The candidate init has no legacy minute/focus loop, and cannot start a
    // daily reset or saved attempt merely because a document was reloaded.
    s=replace(s,"import { runDailyReset } from './daily-reset-sync.ts'\n",'')
    s=replace(s,"import {studyReportVersion} from './task-write-activity.ts'\n",'')
    s=between(s,'  loadComparisons: async () => {','  setCompareOpen:',`  loadComparisons: async () => {
    try{await refreshCandidateSnapshot()}catch{/* Existing complete data stays read-only until a successful full refresh. */}
  },
`)
    s=between(s,'  refreshSessions: async () => {','  addTask:',`  refreshSessions: async () => {
    try{await refreshCandidateSnapshot()}catch{/* Never apply an independently refreshed side list. */}
  },

`)
    return s
  })
  await edit('store/ComparisonRecovery.tsx',source=>{
    let s="import {refreshCandidateSnapshot} from '../lib/client-runtime.ts'\n"+source
    s=replace(s,'comparisonEdits,retryComparison,fetchComparisons,normalizeItems','comparisonEdits,retryComparison,normalizeItems')
    return replace(s,`   const result=await fetchComparisons();comparisonEdits.assertContext(result.context)
   useStore.setState({comparisons:result.comparisons,comparisonItems:result.items})`,
      '   await refreshCandidateSnapshot()')
  })
  await edit('store/recovery-hold-sync.ts',source=>{
    const before=`  recoveryHolds.setView(actor,view)
  committing=true
  try{apply()}finally{committing=false}
  const result=await recoveryHolds.refresh()
  assertRecoveryHoldRead(actor)
  return result`
    return replace(source,before,`  recoveryHolds.setView(actor,view)
  const result=await recoveryHolds.refresh()
  assertRecoveryHoldRead(actor)
  if(result.status!=='ready')throw Error('Current recovery projection is unavailable.')
  committing=true
  try{apply()}finally{committing=false}
  return result`)
  })
  for(const file of ['task-creation-sync.ts','task-edit-sync.ts','daily-log-sync.ts','daily-reset-sync.ts','structure-sync.ts','studySessions.ts','compareSync.ts'])
    await edit('store/'+file,source=>{
      const count=file==='compareSync.ts'?2:1
      if(source.split('client:supabase').length!==count+1)throw Error('Client native RPC constructor drift: '+file)
      return "import {candidateRpc} from '../lib/client-runtime.ts'\n"+source.replaceAll('client:supabase','client:candidateRpc')
    })
  // Central React account gate replaces the prior imperative body overlay. The
  // native session controller keeps its original permanent owner-change lock.
  await edit('store/studySessions.ts',source=>between(source,
    "  const root=document.getElementById('root');if(root)root.style.display='none'",' }\n previous=next;seen=true',
    '  // Candidate App owns the safe reload panel; no private view remains mounted.\n'))
  await edit('store/account-rpc.ts',()=>`import type {RpcClient} from './session-contract.ts'
import type {AnswerContext} from './suggestion-contract.ts'
import {candidateAccount,bindCandidateRpc,type CandidateRpcSource} from '../lib/account-lifecycle.ts'
export function accountRpc(client:CandidateRpcSource,context:()=>AnswerContext,assertContext:(c:AnswerContext)=>void):RpcClient{
 const bound=bindCandidateRpc(client,candidateAccount)
 return {rpc:async(name,args)=>{
  const actor=context();assertContext(actor)
  if(actor.owner!==candidateAccount.owner())throw Error('Sign in with the original account before retrying.')
  const result=await bound.rpc(name,args);assertContext(actor);return result
 }}
}
`)
  await edit('store/recovery-hold-gateway.ts',source=>{
    let s="import {candidateAccount} from '../lib/account-lifecycle.ts'\nimport {OWNER_COLLECTIONS} from '../lib/owner-snapshot.ts'\n"+source
    s=replace(s,'export const guardHoldIntent=(intent:HoldIntent)=>policy?.intent(intent)',
      'export const guardHoldIntent=(intent:HoldIntent)=>{candidateAccount.capture(true);policy?.intent(intent)}')
    s=replace(s,'export const guardHoldPreparation=(kind:string,value:unknown)=>policy?.prepare(kind,value)',
      'export const guardHoldPreparation=(kind:string,value:unknown)=>{candidateAccount.capture(true);policy?.prepare(kind,value)}')
    s=replace(s,'export const guardHoldRpc=(name:string,args:Record<string,unknown>)=>policy?.rpc(name,args)',
      'export const guardHoldRpc=(name:string,args:Record<string,unknown>)=>{candidateAccount.capture(true);policy?.rpc(name,args)}')
    return replace(s,`  if(!policy)return fetch(input,init)
  const current=await policy.request(input,init)
  current()
  const response=await fetch(input,{...init,cache:'no-store'})
  current()
  return response`,
      `  const url=new URL(input instanceof Request?input.url:String(input),location.href)
  if(!url.pathname.startsWith('/rest/v1/'))return fetch(input,init)
  if(!policy)throw Error('Current account policy is unavailable.')
  const method=(init?.method??(input instanceof Request?input.method:'GET')).toUpperCase()
  const projection=url.pathname==='/rest/v1/rpc/ga_roadmap_recovery_hold_projection'
  const write=method!=='GET'&&method!=='HEAD'&&!projection,lease=candidateAccount.capture(write)
  const headers=new Headers(init?.headers??(input instanceof Request?input.headers:undefined))
  if(headers.get('authorization')!==candidateAccount.authorization(lease))throw Error('Original account token is unavailable.')
  if(!url.pathname.startsWith('/rest/v1/rpc/')){
    const table=url.pathname.slice('/rest/v1/'.length)
    if(!Object.values(OWNER_COLLECTIONS).some(spec=>spec.table===table)||
      url.searchParams.getAll('user_id').length!==1||url.searchParams.get('user_id')!=='eq.'+lease.owner)
      throw Error('An explicitly owned account read is required.')
  }
  const current=await policy.request(input,init)
  candidateAccount.assert(lease,write);current()
  const response=await fetch(input,{...init,cache:'no-store'})
  candidateAccount.assert(lease,write);current()
  return response`)
  })
  // All remaining read entry points use the same full owner/count validator,
  // including recovery panels. None can silently supply a limited side list.
  await edit('store/sync.ts',source=>{
    let s="import {readCandidateOwnerSnapshot} from '../lib/client-runtime.ts'\n"+source
    for(const [name,type,key,next] of [
      ['fetchTasks','TaskRow[]','tasks','export async function insertTask'],
      ['fetchLogs','LogRow[]','log','export async function insertLog'],
      ['fetchSettings','UserSettings | null','settings','export async function upsertSettings'],
    ])s=between(s,`export async function ${name}()`,next,`export async function ${name}(): Promise<${type}> {\n  return (await readCandidateOwnerSnapshot()).${key} as unknown as ${type}\n}\n\n`)
    const start=s.indexOf('export async function fetchRoleLocations()')
    if(start<0||s.indexOf('export ',start+10)>=0)throw Error('Client role locations source drift')
    s=s.slice(0,start)+`export async function fetchRoleLocations(): Promise<RoleLocationRow[]> {\n  return (await readCandidateOwnerSnapshot()).roleLocations as unknown as RoleLocationRow[]\n}\n`
    return s
  })
  await edit('store/resourceSync.ts',source=>"import {readCandidateOwnerSnapshot} from '../lib/client-runtime.ts'\n"+
    between(source,'export async function fetchResources()', 'export async function insertResource',
      `export async function fetchResources(): Promise<ResourceRow[]> {\n return (await readCandidateOwnerSnapshot()).resources as unknown as ResourceRow[]\n}\n\n`))
  await edit('store/studySessions.ts',source=>{
    let s="import {readCandidateOwnerSnapshot} from '../lib/client-runtime.ts'\n"+source
    s=replace(s,'export async function fetchSessions(limit=400):Promise<SessionRow[]> {','export async function fetchSessions():Promise<SessionRow[]> {')
    s=between(s," const {data,error}=await supabase.from('roadmap_study_sessions')",' assertUnlocked();if(studyRevision',
      ' const data=(await readCandidateOwnerSnapshot()).sessions\n')
    s=replace(s,' if(error)throw error\n','')
    return replace(s,' return (data??[]) as SessionRow[]',' return data as unknown as SessionRow[]')
  })
  await edit('store/compareSync.ts',source=>{
    let s="import {readCandidateOwnerSnapshot} from '../lib/client-runtime.ts'\n"+source
    s=replace(s,"createComparisonEdits,comparisonSnapshot,type ComparisonPatch","createComparisonEdits,type ComparisonPatch")
    s=between(s,' // One PostgREST statement keeps comparisons and products in the same snapshot.', ' unlocked();comparisonEdits.assertContext(actor)',
      ' const snapshot=await readCandidateOwnerSnapshot()\n')
    s=between(s,' if(error)throw error\n','export async function retryComparison',
      ` return {context:actor,comparisons:snapshot.comparisons as unknown as Comparison[],items:snapshot.comparisonItems as unknown as ComparisonItem[]}\n}\n`)
    return s
  })
}
