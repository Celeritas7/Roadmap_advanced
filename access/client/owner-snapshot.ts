import type {CandidateAccount,CandidateLease} from './account-lifecycle.ts'

// Each collection is an exact-count, owner-filtered bounded read. These separate
// HTTP reads are not a database transaction. Checked server RPCs must still
// revalidate versions, references, holds and authorization when a write runs.
export const OWNER_COLLECTIONS=Object.freeze({
  tasks:{table:'roadmap_tasks',columns:'id,user_id,parent_id,title,done,kind,position,expanded,tags,streak,streak_day,created_at,updated_at',order:['id'],limit:1000},
  log:{table:'roadmap_daily_logs',columns:'id,user_id,task_id,log_date,context,duration_minutes,notes,created_at',order:['id'],limit:1000},
  settings:{table:'roadmap_user_settings',columns:'user_id,role_overrides,custom_rules,preferences,updated_at',order:['user_id'],limit:1},
  resources:{table:'roadmap_task_resources',columns:'id,user_id,task_id,label,url,kind,position,created_at',order:['id'],limit:1000},
  sessions:{table:'roadmap_study_sessions',columns:'id,user_id,task_id,day_key,source,started_at,completed_at,duration_min,feedback,verification,created_at',order:['id'],limit:1000},
  comparisons:{table:'roadmap_comparisons',columns:'id,user_id,task_id,title,need,weights,source,notes,chosen_item,created_at,updated_at',order:['id'],limit:1000},
  comparisonItems:{table:'roadmap_comparison_items',columns:'id,user_id,comparison_id,name,brand,model,image_url,url,shop,price,currency,quality,life_years,warranty_months,size,rating,review_count,pros,cons,extra,notes,position,created_at',order:['id'],limit:1000},
  roleLocations:{table:'roadmap_role_locations',columns:'user_id,role_id,location_id',order:['role_id','location_id'],limit:1000},
})
export type OwnerCollection=keyof typeof OWNER_COLLECTIONS
export type OwnedRow=Record<string,unknown>&{id:string;user_id:string}
export type OwnerSnapshot={
  tasks:OwnedRow[];log:OwnedRow[];settings:Record<string,unknown>|null;resources:OwnedRow[];
  sessions:OwnedRow[];comparisons:OwnedRow[];comparisonItems:OwnedRow[];roleLocations:Record<string,unknown>[]
}
type ReadReply={data:unknown;error:unknown;count:number|null}
type Query=PromiseLike<ReadReply>&{
  select(columns:string,options:{count:'exact'}):Query;eq(column:string,value:string):Query;
  order(column:string):Query;range(from:number,to:number):Query;
  setHeader(name:string,value:string):Query;abortSignal(signal:AbortSignal):Query
}
export type OwnerReadClient={from(table:string):Query}
const id=(value:unknown):value is string=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
const object=(value:unknown):value is Record<string,unknown>=>value!==null&&typeof value==='object'&&!Array.isArray(value)
const text=(value:unknown)=>typeof value==='string'&&value.length<=262_144
const nullableText=(value:unknown)=>value===null||text(value)
const finite=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)
const integer=(value:unknown)=>typeof value==='number'&&Number.isSafeInteger(value)
const timestamp=(value:unknown)=>typeof value==='string'&&Number.isFinite(Date.parse(value))
const day=(value:unknown)=>{
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false
  const date=new Date(value+'T00:00:00Z');return Number.isFinite(+date)&&date.toISOString().slice(0,10)===value
}
const strings=(value:unknown)=>Array.isArray(value)&&value.length<=10_000&&value.every(text)
const missing=()=>Error('A complete owned account view could not be confirmed. Loaded records and saved attempts remain read-only.')
function require(condition:unknown):asserts condition{if(!condition)throw missing()}
const nullable=(predicate:(value:unknown)=>unknown,value:unknown)=>value===null||predicate(value)
function jsonObject(value:unknown){
  if(!object(value))return false
  let nodes=0
  const visit=(v:unknown,depth:number):boolean=>{
    if(++nodes>20_000||depth>32)return false
    if(v===null||typeof v==='boolean'||text(v)||finite(v))return true
    if(Array.isArray(v))return v.every(x=>visit(x,depth+1))
    if(!object(v))return false
    return Object.entries(v).every(([k,x])=>k.length<=10_000&&visit(x,depth+1))
  }
  return visit(value,0)
}
function numeric(value:unknown):number|null{
  if(value===null)return null
  // PostgREST numeric columns may arrive as decimal strings. They are display
  // values only; no identity, cursor, digest or receipt is converted here.
  require(finite(value)||typeof value==='string'&&/^-?(?:\d+)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(value))
  const number=Number(value);require(Number.isFinite(number));return number
}
function validateRows(key:OwnerCollection,data:unknown,count:unknown,owner:string):Record<string,unknown>[]{
  const spec=OWNER_COLLECTIONS[key]
  require(Array.isArray(data)&&Number.isSafeInteger(count)&&count===data.length&&data.length<=spec.limit)
  const seen=new Set<string>()
  return (data as unknown[]).map(value=>{
    require(object(value));const row=structuredClone(value as Record<string,unknown>)
    require(row.user_id===owner&&spec.columns.split(',').every(column=>Object.hasOwn(row,column)))
    require(JSON.stringify(row).length<=524_288)
    const identity=key==='settings'?owner:key==='roleLocations'?JSON.stringify([row.role_id,row.location_id]):row.id
    require(typeof identity==='string'&&!seen.has(identity));seen.add(identity)
    if(key!=='settings'&&key!=='roleLocations')require(id(row.id))
    if(key==='tasks')require(nullable(id,row.parent_id)&&text(row.title)&&typeof row.done==='boolean'&&
      ['task','group'].includes(String(row.kind))&&finite(row.position)&&typeof row.expanded==='boolean'&&
      strings(row.tags)&&integer(row.streak)&&Number(row.streak)>=0&&nullable(day,row.streak_day)&&
      timestamp(row.created_at)&&timestamp(row.updated_at))
    if(key==='log')require(nullable(id,row.task_id)&&nullable(day,row.log_date)&&nullableText(row.context)&&
      nullable(integer,row.duration_minutes)&&nullableText(row.notes)&&nullable(timestamp,row.created_at))
    if(key==='settings'){
      require(nullable(jsonObject,row.role_overrides)&&nullable(jsonObject,row.custom_rules)&&nullable(jsonObject,row.preferences)&&nullable(timestamp,row.updated_at))
      require(row.role_overrides===null||Object.values(row.role_overrides as object).every(value=>['auto','on','off'].includes(String(value))))
    }
    if(key==='resources')require(id(row.task_id)&&text(row.label)&&text(row.url)&&
      ['web','app'].includes(String(row.kind))&&integer(row.position)&&timestamp(row.created_at))
    if(key==='sessions')require(nullable(id,row.task_id)&&day(row.day_key)&&text(row.source)&&
      nullable(timestamp,row.started_at)&&nullable(timestamp,row.completed_at)&&nullable(integer,row.duration_min)&&
      jsonObject(row.feedback)&&['app','api','manual'].includes(String(row.verification))&&timestamp(row.created_at))
    if(key==='comparisons')require(nullable(id,row.task_id)&&text(row.title)&&nullableText(row.need)&&
      jsonObject(row.weights)&&Object.values(row.weights as object).every(finite)&&nullableText(row.source)&&
      nullableText(row.notes)&&nullable(id,row.chosen_item)&&timestamp(row.created_at)&&timestamp(row.updated_at))
    if(key==='comparisonItems'){
      require(id(row.comparison_id)&&text(row.name)&&text(row.currency)&&strings(row.pros)&&strings(row.cons)&&jsonObject(row.extra)&&
        integer(row.position)&&timestamp(row.created_at))
      for(const column of ['brand','model','image_url','url','shop','size','notes'])require(nullableText(row[column]))
      for(const column of ['price','quality','life_years','warranty_months','rating','review_count']){
        row[column]=numeric(row[column]);require(row[column]===null||Number(row[column])>=0)
      }
      require(nullable(integer,row.warranty_months)&&nullable(integer,row.review_count))
      for(const column of ['quality','rating'])require(row[column]===null||Number(row[column])<=5)
    }
    if(key==='roleLocations')require(text(row.role_id)&&text(row.location_id)&&row.role_id!==''&&row.location_id!=='')
    return row
  })
}
export function validateOwnerSnapshot(replies:Record<OwnerCollection,ReadReply>,owner:string):OwnerSnapshot{
  require(id(owner))
  const rows={} as Record<OwnerCollection,Record<string,unknown>[]>
  for(const key of Object.keys(OWNER_COLLECTIONS) as OwnerCollection[]){
    const reply=replies[key];require(reply&&reply.error===null)
    rows[key]=validateRows(key,reply.data,reply.count,owner)
  }
  const taskById=new Map(rows.tasks.map(row=>[row.id,row]))
  for(const task of rows.tasks){
    const ancestors=new Set<unknown>([task.id]);let parent=task.parent_id
    while(parent!==null){
      require(!ancestors.has(parent));ancestors.add(parent)
      const target=taskById.get(parent);require(target?.kind==='group');parent=target!.parent_id
    }
  }
  for(const key of ['log','resources','sessions','comparisons'] as const)
    for(const row of rows[key])require(row.task_id===null||taskById.has(row.task_id))
  const comparisonById=new Map(rows.comparisons.map(row=>[row.id,row]))
  const itemById=new Map(rows.comparisonItems.map(row=>[row.id,row]))
  for(const item of rows.comparisonItems)require(comparisonById.has(item.comparison_id))
  for(const comparison of rows.comparisons)
    require(comparison.chosen_item===null||itemById.get(comparison.chosen_item)?.comparison_id===comparison.id)
  return {...rows,settings:rows.settings[0]??null} as OwnerSnapshot
}
export async function fetchOwnerSnapshot(client:OwnerReadClient,account:CandidateAccount,lease:CandidateLease):Promise<OwnerSnapshot>{
  account.assert(lease)
  const authorization=account.authorization(lease),entries=Object.entries(OWNER_COLLECTIONS) as [OwnerCollection,typeof OWNER_COLLECTIONS[OwnerCollection]][]
  const replies=await Promise.all(entries.map(async([key,spec])=>{
    account.assert(lease)
    let query=client.from(spec.table).select(spec.columns,{count:'exact'}).eq('user_id',lease.owner)
    for(const column of spec.order)query=query.order(column)
    query=query.range(0,spec.limit-1).setHeader('Authorization',authorization).abortSignal(lease.signal)
    const reply=await query;account.assert(lease);return [key,reply] as const
  }))
  account.assert(lease)
  const result=validateOwnerSnapshot(Object.fromEntries(replies) as Record<OwnerCollection,ReadReply>,lease.owner)
  account.assert(lease);return result
}
