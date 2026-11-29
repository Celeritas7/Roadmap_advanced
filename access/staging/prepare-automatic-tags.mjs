import {cp,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
const replace=(s,a,b)=>{if(s.split(a).length!==2)throw Error('Automatic tag source drift: '+a.slice(0,90));return s.replace(a,b)}
export async function prepareAutomaticTags(stage){
 for(const file of ['auto-tag-contract.ts','auto-tag-sync.ts','AutomaticTagResults.tsx'])
  await cp(new URL('./'+file,import.meta.url),join(stage,'src/store',file))
 const path=join(stage,'src/lib/rmHub.ts');let hub=await readFile(path,'utf8')
 hub="import {captureAutoTagInput,parseAutoTagVocab,type AutoTagInput} from '../store/auto-tag-contract.ts'\nimport {runAutoTagPass} from '../store/auto-tag-sync.ts'\nimport {automaticTagViewReady,displayAutomaticTag} from '../store/AutomaticTagResults.tsx'\nimport {manualTagTarget} from '../store/manual-tag-contract.ts'\nimport {ordinaryTasksBusy,assertNoPendingStructure,assertNoPendingTaskEdit,assertNoPendingTaskCreation,taskWriteVersion,structureWriteVersion} from '../store/task-write-activity.ts'\n"+hub
 hub=replace(hub,`export async function refreshTags():Promise<void>{
 const current=hub;if(!current)return
 const scope=hubAccounts.scope(),next=await current.tags();scope.assert();if(hub===current)tagRows=next
}`,`let automaticTagFlight:Promise<void>|null=null
export function refreshTags():Promise<void>{
 const current=hub,activeStore=store
 if(!current||!activeStore)return Promise.resolve()
 if(automaticTagFlight)return automaticTagFlight
 const scope=hubAccounts.scope(),mirrorContext=mirrors.context()
 const check=()=>{scope.assert();if(hub!==current||store!==activeStore)throw Error('Hub context changed.')}
 const ready=()=>{
  check();mirrors.assertContext(mirrorContext)
  if(mirrorContext.owner!==scope.owner||activeStore.getState().loading||ordinaryTasksBusy()||mirrors.list().length||!automaticTagViewReady())throw Error('Automatic tag inputs are not ready.')
  assertNoPendingStructure();assertNoPendingTaskEdit();assertNoPendingTaskCreation()
 }
 function inputs(rows:HubTagRow[]):AutoTagInput[]{
  const result:AutoTagInput[]=[],counts=new Map<string,number>(),pairs=new Map<string,{address:WfAddr;id:string}[]>()
  for(const r of rows){if(typeof r.addr_key==='string')counts.set(r.addr_key,(counts.get(r.addr_key)??0)+1)}
  for(const [id,address] of addrByRm){
   if(rmByAddr.get(mirrorAddressKey(address))!==id)continue
   try{const t=manualTagTarget(address);if(t.kind!=='document')continue;const list=pairs.get(t.key)??[];list.push({address,id});pairs.set(t.key,list)}catch{/* ambiguous original address stays unmodified */}
  }
  for(const r of rows){
   const key=r.addr_key;if(typeof key!=='string'||counts.get(key)!==1)continue
   const matches=pairs.get(key);if(matches?.length!==1)continue
   const {address,id}=matches[0],task=activeStore!.getState().tree.find(t=>t.id===id)
   if(!task)continue
   const level=levelOfProject(projectOfRow(task,address)),version=String(taskWriteVersion(id))+':'+structureWriteVersion()
   const captured=captureAutoTagInput(scope.owner,r,address,task,level,version)
   if(captured)result.push(captured)
  }
  return result
 }
 const work=(async()=>{
  const rows=await current.tags();check();tagRows=rows
  if(!rows.length||!addrByRm.size||!automaticTagViewReady())return
  try{
   ready();const initial=inputs(rows);if(!initial.length)return
   const client=preparedHubClient(),shared=client.__hubAccount.shared
   const readVocab=async()=>{
    ready()
    const r=await client.from('akatsuki_vocab').select('id,schema').eq('user_id',scope.owner).eq('ns','enum').in('id',['task_type','effort','level'])
    ready();if(r.error)throw Error('Tag vocabulary unavailable.')
    return parseAutoTagVocab(r.data)
   }
   await runAutoTagPass({shared,initial,assertCurrent:ready,readVocab,
    readInputs:async()=>{ready();const next=await current.tags();ready();return inputs(next)},
    guess:input=>window.RmHub.guess({title:input.title,ctx:input.ctx}),
    render:r=>{ready();displayAutomaticTag(r)},report:hubMessage})
   check();const latest=await current.tags();check();tagRows=latest;activeStore.setState(s=>({hubRev:s.hubRev+1}))
  }catch(e){check();hubMessage(e instanceof Error?e.message:'Automatic tag work stays saved.')}
 })()
 automaticTagFlight=work;void work.finally(()=>{if(automaticTagFlight===work)automaticTagFlight=null}).catch(()=>{})
 return work
}`)
 await writeFile(path,hub)
 const appPath=join(stage,'src/App.tsx');let app=await readFile(appPath,'utf8')
 app="import {AutomaticTagResults} from './store/AutomaticTagResults.tsx'\n"+replace(app,'<SharedWriteRecovery />','<SharedWriteRecovery /><AutomaticTagResults />')
 await writeFile(appPath,app)
}
