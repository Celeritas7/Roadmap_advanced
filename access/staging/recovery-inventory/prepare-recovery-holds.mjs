import {cp,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
const replace=(s,a,b)=>{if(s.split(a).length!==2)throw Error('Recovery hold source drift: '+a.slice(0,100));return s.replace(a,b)}
export async function prepareRecoveryHolds(stage){
  for(const name of ['recovery-hold-contract.mjs','recovery-hold-contract.d.mts'])
    await cp(new URL('../'+name,import.meta.url),join(stage,'src/store',name))
  for(const name of ['recovery-hold-gateway.ts','recovery-hold-sync.ts','RecoveryHoldInventory.tsx'])
    await cp(new URL('./'+name,import.meta.url),join(stage,'src/store',name))
  const edit=async(path,change)=>{const file=join(stage,'src',path);await writeFile(file,change(await readFile(file,'utf8')))}
  await edit('lib/supabase.ts',s=>{
    s="import {recoveryHoldFetch} from '../store/recovery-hold-gateway.ts'\n"+s
    s=replace(s,"global: { headers: { 'x-akatsuki-app': 'rm' } },","global: { headers: { 'x-akatsuki-app': 'rm' }, fetch: recoveryHoldFetch },")
    return replace(s,"const response=await fetch(input,{...init,cache:'no-store'})","const response=await recoveryHoldFetch(input,{...init,cache:'no-store'})")
  })
  await edit('App.tsx',s=>{
    s="import {RecoveryHoldInventory} from './store/RecoveryHoldInventory.tsx'\nimport {activateRecoveryHolds,observeRecoveryHoldView} from './store/recovery-hold-sync.ts'\nimport {ordinaryTasksBusy} from './store/task-write-activity.ts'\nimport {completions} from './store/completion-sync.ts'\n"+s
    s=replace(s,"const search = new URLSearchParams(window.location.search)",`// Arm before React mounts or any load/action effect can run.
activateRecoveryHolds({
 clear:()=>useStore.setState({tree:[],resources:[],log:[],sessions:[],comparisons:[],comparisonItems:[],settings:null,
  initialized:false,loading:true,error:null,compareOpen:null,captureOpen:false,searchOpen:false}),
 canRead:()=>!ordinaryTasksBusy(),
 reload:async()=>{useStore.setState({initialized:false});await useStore.getState().init()},
 savedCompletion:args=>completions.list().find(p=>p.requestId===args.p_request_id&&p.taskId===args.p_task_id&&p.suggestionId===args.p_suggestion_id),
})
useStore.subscribe((state,before)=>{
 if(['tree','resources','log','sessions','comparisons','comparisonItems'].some(key=>state[key as keyof typeof state]!==before[key as keyof typeof before]))observeRecoveryHoldView()
})
const search = new URLSearchParams(window.location.search)`)
    s=replace(s,'<Header /><HubQueueRecovery />','<Header /><RecoveryHoldInventory /><HubQueueRecovery />')
    // Long read-only inventories must not cover the main task controls while
    // scrolling. Keep this diagnostic staging header in normal document flow.
    s=replace(s,'<header className="rm-header">','<header className="rm-header" style={{position:"static"}}>')
    return replace(s,'<PlanWindow projectId={planParam} />','<><RecoveryHoldInventory /><PlanWindow projectId={planParam} /></>')
  })
  await edit('store/useStore.ts',s=>{
    s="import {recoveryHoldsActive,guardHoldIntent,blockHoldLegacy} from './recovery-hold-gateway.ts'\nimport {beginRecoveryHoldRead,assertRecoveryHoldRead,fetchRecoveryHoldTasks,finishRecoveryHoldRead,failRecoveryHoldRead} from './recovery-hold-sync.ts'\nimport type {HoldView} from './recovery-hold-contract.mjs'\n"+s
    s=replace(s,'  init: async () => {\n    if (get().initialized) return',`  init: async () => {
    if (get().initialized) return
    if(recoveryHoldsActive()){
      let actor:Awaited<ReturnType<typeof beginRecoveryHoldRead>>|null=null
      set({initialized:true,loading:true,error:null})
      try{
        actor=await beginRecoveryHoldRead(start=>{actor=start})
        const [tasks,log,settings,resources,sessions,comparison]=await Promise.all([
          fetchRecoveryHoldTasks(actor),sync.fetchLogs(),sync.fetchSettings(),resourceSync.fetchResources(),
          sessionSync.fetchSessions(),compareSync.fetchComparisons(),
        ])
        assertRecoveryHoldRead(actor)
        compareSync.comparisonEdits.assertContext(comparison.context)
        const tree=tasks as unknown as TaskRow[],comparisons=comparison.comparisons,comparisonItems=comparison.items
        await finishRecoveryHoldRead(actor,{tasks,log,resources,sessions,comparisons,comparisonItems} as unknown as HoldView,
          ()=>set({tree,log,settings,resources,sessions,comparisons,comparisonItems,initialized:true,loading:false,error:null}))
      }catch(e){
        // An old owner's response must not write data or errors into a new view.
        if(failRecoveryHoldRead(actor))set({initialized:false,loading:false,error:'Current recovery inventory is unavailable. Refresh before acting.'})
      }
      return
    }`)
    s=replace(s,'  toggleTask: async (id) => {\n    try { await runLegacyTaskMutation',"  toggleTask: async (id) => {\n    try { guardHoldIntent({taskIds:[id]}); if(!get().tree.find(t=>t.id===id)?.tags.includes('daily-routine'))blockHoldLegacy(); await runLegacyTaskMutation")
    for(const [needle,guard] of [
      ['  deleteLog: async (id) => {',"guardHoldIntent({taskIds:[],indirect:[{kind:'log',id}]});blockHoldLegacy()"],
      ['  addResource: async (taskId, label, url) => {',"guardHoldIntent({taskIds:[taskId]});blockHoldLegacy()"],
      ['  deleteResource: async (id) => {',"guardHoldIntent({taskIds:[],indirect:[{kind:'resource',id}]});blockHoldLegacy()"],
      ['  cycleRole: async (roleId) => {','blockHoldLegacy()'],
    ])s=replace(s,needle,needle+'\n    '+guard)
    return s
  })
  // These guards run before durable prepare/optimistic changes. The independent
  // fetch gateway checks again after asynchronous token acquisition and on reply.
  const entries=[
    ['task-edit-contract.ts',' function prepare(tasks:EditTarget[]){',"guardHoldPreparation('edit',tasks)"],
    ['daily-reset-contract.ts',' function prepare(tasks:ResetTarget[],day:string,timezone:string){',"guardHoldPreparation('tasks',tasks)"],
    ['daily-log-contract.ts',' function prepare(input:unknown){',"guardHoldPreparation('log',input)"],
    ['task-creation-contract.ts',' function prepare(input:unknown){',"guardHoldPreparation('create',input)"],
    ['structure-contract.ts',' function prepare(input:StructurePayload){',"guardHoldPreparation('structure',input)"],
    ['comparison-contract.ts',' function prepare(comparisonId:string,expectedUpdatedAt:string,patch:ComparisonPatch){',"guardHoldPreparation('comparison-edit',{comparisonId,expectedUpdatedAt,patch})"],
    ['comparison-import-contract.ts'," function prepare(input:Omit<ImportIntent,'version'|'owner'|'requestId'>){","guardHoldPreparation('import',input)"],
    ['session-contract.ts'," function prepare(kind:'start'|'daily',taskId:string,options:{day?:string;done?:boolean;expectedUpdatedAt?:string}={}) {","guardHoldPreparation('task',taskId)"],
    ['suggestion-contract.ts',' function prepare(input:unknown){',"guardHoldPreparation('opaque',input)"],
    ['mirror-contract.ts',' function prepare(input:unknown){',"guardHoldPreparation('opaque',input);"],
    ['study-report-contract.ts',' function prepare(input:unknown){',"guardHoldPreparation('opaque',input);"],
  ]
  for(const [file,needle,guard] of entries)await edit('store/'+file,s=>
    "import {guardHoldPreparation} from './recovery-hold-gateway.ts'\n"+replace(s,needle,needle+'\n  '+guard))
  await edit('store/structure-contract.ts',s=>
    "import {guardHoldRpc} from './recovery-hold-gateway.ts'\n"+replace(s,'  try{if(!p.attempted){',"  try{guardHoldRpc('ga_roadmap_structure',{p_payload:p.payload,p_request_id:p.requestId})}catch(e){return Promise.reject(e)}\n  try{if(!p.attempted){"))
  await edit('store/completion-contract.ts',s=>
    "import {guardHoldPreparation} from './recovery-hold-gateway.ts'\n"+replace(s,'if(prior)return prior\n',"if(prior)return prior\n  guardHoldPreparation('task',taskId)\n"))
  for(const [file,needle] of [
    ['shared-writer-contract.ts','  prepare(s:SharedSnapshot,c:Json){return lock(async()=>{'],
    ['publication-contract.ts','  prepare(s:PublicationSnapshot,c:PublicationChange,beforePrepare:()=>void=()=>{}){return lock(async()=>{'],
  ])await edit('store/'+file,s=>"import {guardHoldPreparation} from './recovery-hold-gateway.ts'\n"+replace(s,needle,needle+"\n   guardHoldPreparation('opaque',null)"))
  await edit('lib/taskReminders.ts',s=>"import {guardHoldIntent,blockHoldLegacy} from '../store/recovery-hold-gateway.ts'\n"+
    replace(s,'export async function openTaskReminder(task: SourceTask) {',"export async function openTaskReminder(task: SourceTask) {\n  guardHoldIntent({taskIds:[task.id]});blockHoldLegacy()"))
  await edit('features/plan/launch.ts',s=>"import {guardHoldIntent,recoveryHoldsActive} from '../../store/recovery-hold-gateway.ts'\n"+
    replace(s,'): void {\n  // Open the session first',`): void {
  if(recoveryHoldsActive())try{
    const resource=r as ResourceRow
    if(!resource.id||!taskId)throw Error('Review the current resource and task before opening it.')
    guardHoldIntent({taskIds:[taskId],indirect:[{kind:'resource',id:resource.id}]})
  }catch(e){showToast(e instanceof Error?e.message:'This resource requires recovery review.');return}
  // Open the session first`))
  await edit('features/inbox/InboxView.tsx',s=>{
    s="import {guardHoldIntent} from '../../store/recovery-hold-gateway.ts'\n"+s
    for(const [needle,ids] of [
      ['  const pendBatch = (ts: TaskRow[], kind: PendingKind) => {','ts.map(t=>t.id)'],
      ['  const pend = (t: TaskRow, kind: PendingKind) => {','[t.id]'],
      ['  const file = (t: TaskRow, cat: string) => {','[t.id]'],
    ])s=replace(s,needle,needle+`\n    try{guardHoldIntent({taskIds:${ids},descendants:true})}catch(e){setLive(e instanceof Error?e.message:'Recovery review required.');return}`)
    return s
  })
}
