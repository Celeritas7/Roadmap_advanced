// Mechanically adapt the exact native source in a disposable copied client.
// Root runtime source and earlier negative-control pins remain unchanged.
import assert from 'node:assert/strict';
import {readFile,writeFile,rm,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {prepareLegacyClient} from '../minimum-callers/prepare-legacy-client.mjs';
const replace=(s,a,b)=>{assert.equal(s.split(a).length,2,'Native caller anchor drift: '+a);return s.replace(a,()=>b)};
const range=(s,a,b,replacement)=>{
 assert.equal(s.split(a).length,2);assert.equal(s.split(b).length,2);
 const i=s.indexOf(a),j=s.indexOf(b,i);assert.ok(j>i);return s.slice(0,i)+replacement+s.slice(j);
};
export async function prepareNativeSafety(){
 const f=await prepareLegacyClient(),root=f.root;
 try{
  const syncPath=join(root,'src/store/sync.ts'),storePath=join(root,'src/store/useStore.ts');
  let sync=await readFile(syncPath,'utf8'),store=await readFile(storePath,'utf8');
  const adapter=`
export async function atomicUpdateTasks(changes: {
 id: string; expected_updated_at: string | null; patch: TaskUpdate
}[]): Promise<TaskRow[]> {
 if (!changes.length) return []
 const { data, error } = await supabase.rpc('ga_roadmap_native_patch',{p_changes:changes})
 if (error) throw error
 if (!Array.isArray(data) || data.length!==changes.length) throw Error('Task batch result is incomplete; refresh required.')
 const expected=new Set(changes.map(c=>c.id))
 const seen=new Set<string>()
 for(const row of data){
  if(!row||typeof row.id!=='string'||!expected.has(row.id)||seen.has(row.id)||typeof row.updated_at!=='string')
   throw Error('Task batch result did not match the requested identities; refresh required.')
  seen.add(row.id)
 }
 return data as TaskRow[]
}

`;
  sync=replace(sync,'export async function deleteTasks(ids: string[]): Promise<void> {',adapter+'export async function deleteTasks(ids: string[]): Promise<void> {');
  store=range(store,'  updateTasks: async (patches) => {','  deleteTasks: async (ids) => {',`  updateTasks: async (patches) => {
    await checkedBatch(get,set,patches)
  },

`);
  store=range(store,'    const positions = siblings.map((t, i) => ({ id: t.id, position: i }))','  toggleFilter: (family, id) => {',`    const changes = siblings.flatMap((t,i)=>t.position===i?[]:[{id:t.id,patch:{position:i}}])
    await checkedBatch(get,set,changes)
  },

`);
  store=range(store,'async function runDailyReset(','// Quick-capture worker',`// Apply only genuine saved rows. Do not optimistically uncheck or renumber.
async function checkedBatch(
 get:()=>StoreState,
 set:(p:Partial<StoreState>)=>void,
 changes:{id:string;patch:TaskUpdate}[],
):Promise<void>{
 if(!changes.length)return
 const before=get().tree
 try{
  const exact=changes.map(({id,patch})=>{
   const row=before.find(t=>t.id===id)
   if(!row)throw Error('Task is unavailable; refresh required.')
   return {id,expected_updated_at:row.updated_at??null,patch}
  })
  const saved=await sync.atomicUpdateTasks(exact)
  if(get().tree!==before)throw Error('Task view changed during save; refresh required.')
  const byId=new Map(saved.map(row=>[row.id,row]))
  set({tree:before.map(row=>byId.get(row.id)??row),error:null})
 }catch(e){
  // A lost reply may mean the transaction committed. Prefer real readback.
  // Never overwrite a newer store array with an older in-flight response.
  if(get().tree===before){
   try{
    const rows=await sync.fetchTasks()
    if(get().tree===before)set({tree:rows})
   }catch{/* retain last confirmed rows and surface uncertainty */}
  }
  set({error:'Task save needs review: '+errorMessage(e)})
  throw e
 }
}

let dailyResetRunning=false
export async function runDailyReset(
 get:()=>StoreState,
 set:(p:Partial<StoreState>)=>void,
):Promise<void>{
 if(dailyResetRunning)return
 dailyResetRunning=true
 try{
  const today=dayKey()
  const stale=get().tree.filter(t=>isDaily(t)&&t.done&&dayKey(new Date(t.updated_at))!==today).map(t=>t.id)
  let failure:string|null=null
  for(const id of stale){
   const row=get().tree.find(t=>t.id===id)
   if(!row||!isDaily(row)||!row.done||dayKey(new Date(row.updated_at))===today)continue
   // Separate resets so a refused mirror cannot starve ordinary tasks.
   try{await checkedBatch(get,set,[{id,patch:{done:false}}])}
   catch(e){failure=errorMessage(e)}
  }
  if(failure)set({error:'Daily reset needs review: '+failure})
 }finally{dailyResetRunning=false}
}

`);
  await writeFile(syncPath,sync);await writeFile(storePath,store);
  await mkdir(join(root,'access/minimum-native-safety'),{recursive:true});
  await writeFile(join(root,'access/minimum-native-safety/NativeSafetyCaller.ts'),await readFile(new URL('./NativeSafetyCaller.ts',import.meta.url)));
  await writeFile(join(root,'index.html'),'<!doctype html><html lang="en"><meta charset="utf-8"><title>Native safety fixture</title><p role="status" id="native-status">Loading</p><script type="module" src="/access/minimum-native-safety/NativeSafetyCaller.ts"></script></html>\n');
  return f;
 }catch(e){await rm(f.workspace,{recursive:true,force:true});throw e}
}
