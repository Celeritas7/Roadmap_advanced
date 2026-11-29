// N1: copied settings only. A reviewed row is the draft's base; never refresh
// its revision at send time. The shared controller owns durable intent/history.
import {useCallback,useEffect,useMemo,useRef,useState} from 'react'
import {flushSync} from 'react-dom'
import {hubAccounts,preparedHubClient,subscribeHubQueue} from '../../store/hub-account-sync.ts'
import type {SharedSnapshot,SharedTarget} from '../../store/shared-writer-contract.ts'
import {refreshPlaces} from '../../lib/rmHub.ts'
import type {HubPlace,RoleLocationRow} from '../../types.ts'

type Patch={label?:string;class?:string;ord?:number}
type Draft={op:'edit';patch:Patch}|{op:'retire'}|{op:'restore'}
type AddResult={id:string;label:string;class:string;status:'confirmed'|'exists'}
const target=(id:string):SharedTarget=>({kind:'place',id})
const row=(s:SharedSnapshot)=>s.record as unknown as HubPlace|null
export const hubErrText=(e:unknown):string=>{
 const code=(e as {code?:string})?.code,msg=(e as Error)?.message??String(e)
 return code?code+' · '+msg:msg
}
export type PlacesDraft=ReturnType<typeof usePlacesDraft>
export function usePlacesDraft(){
 const [all,setAll]=useState<HubPlace[]>([]),[drafts,setDrafts]=useState(new Map<string,Draft>())
 const [roleLocs,setRoleLocs]=useState<RoleLocationRow[]>([])
 const [status,setStatus]=useState<'loading'|'ready'|'nohub'|'error'>('loading')
 const [error,setError]=useState<string|null>(null),[saving,setSaving]=useState(false)
 const [latest,setLatest]=useState<SharedSnapshot|null>(null)
 const [epoch,setEpoch]=useState(hubAccounts.context().epoch),[,tick]=useState(0)
 const snapshots=useRef(new Map<string,SharedSnapshot>()),generation=useRef(0),busy=useRef(false)
 const load=useCallback(async()=>{
  if(busy.current)return
  const version=++generation.current
  setStatus('loading');setError(null);setLatest(null)
  let client:ReturnType<typeof preparedHubClient>
  try{client=preparedHubClient()}catch(e){if(version===generation.current){setStatus('nohub');setError(hubErrText(e))}return}
  const {scope,shared}=client.__hubAccount
  const check=()=>{scope.assert();if(version!==generation.current)throw Error('Place review changed.')}
  try{
   // Discovery is read-only; each displayed row comes from its exact checked
   // snapshot, not the earlier unversioned list. No automatic hub boot.
   const ids=await client.from('akatsuki_places').select('id').eq('user_id',scope.owner).order('id')
   check();if(ids.error||!Array.isArray(ids.data))throw Error('Could not discover shared places.')
   const names=ids.data.map((v:unknown)=>{
    if(!v||typeof v!=='object'||!('id' in v)||typeof v.id!=='string')throw Error('Invalid place list.')
    return v.id
   }) as string[]
   if(new Set(names).size!==names.length)throw Error('Duplicate place identity.')
   const reviewed=await Promise.all(names.map(id=>shared.read(target(id))))
   check()
   const roles=await client.from('roadmap_role_locations').select('role_id,location_id')
   check()
   snapshots.current=new Map(reviewed.filter(s=>s.record!==null).map(s=>[(s.target as {id:string}).id,s]))
   setAll(reviewed.map(row).filter((p):p is HubPlace=>p!==null))
   setRoleLocs(roles.error?[]:(roles.data??[]) as RoleLocationRow[])
   setDrafts(new Map());setStatus('ready')
  }catch(e){if(version===generation.current&&!scope.signal.aborted){setError(hubErrText(e));setStatus('error')}}
 },[])
 useEffect(()=>{
  const changed=()=>{
   generation.current++;busy.current=false;snapshots.current.clear()
   setAll([]);setDrafts(new Map());setRoleLocs([]);setLatest(null);setSaving(false)
   setEpoch(hubAccounts.context().epoch);void load()
  }
  const off=hubAccounts.subscribe(changed),notify=subscribeHubQueue(()=>tick(n=>n+1))
  const storageChanged=()=>tick(n=>n+1)
  window.addEventListener('storage',storageChanged);void load()
  return ()=>{generation.current++;busy.current=false;off();notify();window.removeEventListener('storage',storageChanged)}
 },[load])
 let pendingIds=new Set<string>(),pendingError=''
 try{
  if(status==='ready')pendingIds=new Set(preparedHubClient().__hubAccount.shared.list().filter(p=>p.target.kind==='place').map(p=>(p.target as {id:string}).id))
 }catch(e){pendingError=hubErrText(e)}
 const byId=useMemo(()=>new Map(all.map(p=>[p.id,p])),[all])
 const patch=(id:string):Patch=>{const d=drafts.get(id);return d?.op==='edit'?d.patch:{}}
 const labelOf=(p:HubPlace)=>patch(p.id).label??p.label
 const classOf=(p:HubPlace)=>patch(p.id).class??p.class
 const live=all.filter(p=>!p.retired_at).sort((a,b)=>(patch(a.id).ord??a.ord??Number.MAX_SAFE_INTEGER)-(patch(b.id).ord??b.ord??Number.MAX_SAFE_INTEGER)||a.label.localeCompare(b.label)||a.id.localeCompare(b.id))
 const retired=all.filter(p=>p.retired_at)
 const retire=[...drafts].filter(([,d])=>d.op==='retire').map(([id])=>id)
 const restore=[...drafts].filter(([,d])=>d.op==='restore').map(([id])=>id)
 const blankIds=live.filter(p=>!retire.includes(p.id)&&!labelOf(p).trim()).map(p=>p.id)
 const canEdit=(id:string)=>status==='ready'&&!busy.current&&!pendingError&&!pendingIds.has(id)
 const putDraft=(id:string,d:Draft|null)=>setDrafts(prev=>{const next=new Map(prev);if(d)next.set(id,d);else next.delete(id);return next})
 const setField=(id:string,field:'label'|'class',value:string)=>{
  const p=byId.get(id),old=drafts.get(id)
  if(!p||p.retired_at||!canEdit(id)||old&&old.op!=='edit')return
  const next:Patch={...patch(id),[field]:value}
  if((field==='label'?value.trim():value)===p[field])delete next[field]
  putDraft(id,Object.keys(next).length?{op:'edit',patch:next}:null)
 }
 const toggle=(id:string,op:'retire'|'restore')=>{
  const p=byId.get(id),d=drafts.get(id)
  if(!p||!canEdit(id)||Boolean(p.retired_at)!==(op==='restore'))return
  if(d?.op==='edit'){setError('Save or undo this place’s edits before changing its retirement status.');return}
  putDraft(id,d?.op===op?null:{op})
 }
 const setOrder=(ids:string[])=>{
  if(busy.current||pendingError||pendingIds.size||retire.length||restore.length||
   ids.length!==live.length||new Set(ids).size!==ids.length||ids.some(id=>!live.some(p=>p.id===id)))return
  if(ids.every((id,i)=>id===live[i].id))return
  setDrafts(prev=>{
   const next=new Map(prev)
   for(const [i,id] of ids.entries()){
    const p=byId.get(id)!,old=next.get(id),value:Patch={...(old?.op==='edit'?old.patch:{})}
    const ord=(i+1)*10;if(p.ord===ord)delete value.ord;else value.ord=ord
    if(Object.keys(value).length)next.set(id,{op:'edit',patch:value});else next.delete(id)
   }return next
  })
 }
 const reset=()=>{if(!busy.current){setDrafts(new Map());setError(null)}}
 function begin(){
  if(busy.current||status!=='ready'||pendingError)throw Error('Place settings are not ready. Existing drafts were kept.')
  const {scope,shared}=preparedHubClient().__hubAccount,version=generation.current
  shared.list() // fail before sending if retained history is unreadable
  const check=()=>{scope.assert();if(version!==generation.current)throw Error('Place review changed. Original work was kept.')}
  check();busy.current=true;setSaving(true);setError(null)
  return {scope,shared,version,check}
 }
 type Work=ReturnType<typeof begin>
 const finish=(w:Work)=>{if(w.version===generation.current){busy.current=false;setSaving(false);tick(n=>n+1)}}
 function show(w:Work,s:SharedSnapshot){
  w.check();const id=(s.target as {id:string}).id,p=row(s)
  // The exact latest returned row (even a tombstone/retirement or null)
  // becomes visible before the original durable slot can be acknowledged.
  flushSync(()=>{
   snapshots.current.set(id,s)
   setAll(prev=>[...prev.filter(x=>x.id!==id),...(p?[p]:[])])
   setLatest(s)
  })
  w.check()
 }
 async function send(w:Work,s:SharedSnapshot,c:Record<string,unknown>,prepared:()=>void){
  w.check();const intent=await w.shared.prepare(s,c);w.check()
  // From this point the original request/revision/change is durable. Local
  // UI edits may be cleared but the recovery slot must survive all failures.
  prepared()
  const result=await w.shared.run(intent);w.check();show(w,result.current)
  if(result.status==='conflict')throw Error('A newer place was kept. Resolve the original saved draft in Shared changes.')
  await w.shared.acknowledge(result);w.check()
  void refreshPlaces()
  return result.current
 }
 async function save():Promise<boolean>{
  if(!drafts.size||blankIds.length||busy.current)return false
  let w:Work
  try{w=begin()}catch(e){setError(hubErrText(e));return false}
  const fails:string[]=[]
  try{
   for(const [id,d] of drafts){
    w.check()
    try{
     const s=snapshots.current.get(id);if(!s||!s.record)throw Error('Original place review is unavailable.')
     const change=d.op==='edit'?{op:'edit',patch:{...d.patch,...(d.patch.label!==undefined?{label:d.patch.label.trim()}:{})}}:d
     await send(w,s,change,()=>{w.check();putDraft(id,null)})
    }catch(e){w.check();fails.push((byId.get(id)?.label??id)+': '+hubErrText(e))}
   }
   w.check();setError(fails.length?'Some place changes are unconfirmed. Each saved draft remains in Shared changes; unsaved edits remain here. '+fails.join(' · '):null)
   return !fails.length
  }catch(e){if(w.version===generation.current&&!w.scope.signal.aborted)setError(hubErrText(e));return false}
  finally{finish(w)}
 }
 async function add(label:string,cls:string):Promise<AddResult>{
  const w=begin()
  try{
   // Never mint a replacement ID for an uncertain create. The saved slot
   // must be retried/resolved explicitly before another create is attempted.
   if(w.shared.list().some(p=>p.target.kind==='place'&&p.change.op==='create'))throw Error('Resolve the saved place creation in Shared changes before adding another.')
   const name=label.trim();if(!name)throw Error('A place needs a label.')
   const existing=all.find(p=>!p.retired_at&&[p.label,p.id,...(p.aliases??[])].some(x=>x.trim().toLowerCase()===name.toLowerCase()))
   if(existing)return {id:existing.id,label:existing.label,class:existing.class,status:'exists'}
   const id='rm-'+crypto.randomUUID(),s=await w.shared.read(target(id));w.check()
   if(s.record!==null)throw Error('New place identity already exists; no write sent.')
   const ord=Math.max(0,...all.filter(p=>!p.retired_at).map(p=>p.ord??0))+10
   const result=await send(w,s,{op:'create',label:name,class:cls,aliases:[],ord},()=>{})
   const p=row(result);if(!p)throw Error('Place save confirmed but current row is absent. Review the latest state.')
   return {id:p.id,label:p.label,class:p.class,status:'confirmed'}
  }finally{finish(w)}
 }
 return {status,error:pendingError||error,saving,live,retired,roleLocs,retire,restore,byId,changes:drafts.size,blankIds,latest,epoch,pendingIds,pendingCount:pendingIds.size,
  labelOf,classOf,setField,setOrder,toggleRetire:(id:string)=>toggle(id,'retire'),toggleRestore:(id:string)=>toggle(id,'restore'),reset,save,add,reload:()=>{if(!drafts.size)void load()}}
}
