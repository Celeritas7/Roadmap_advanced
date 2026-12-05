// Actual copied store, no live Auth or automatic hub boot in this fixture.
import {useStore,runDailyReset} from '../../src/store/useStore.ts'
import {fetchTasks} from '../../src/store/sync.ts'
import {legacyOwner} from '../../src/lib/supabase.ts'
import type {TaskUpdate} from '../../src/types.ts'
async function refresh(){
 const tree=await fetchTasks()
 useStore.setState({tree,initialized:true,loading:false,error:null})
}
const fixture={
 ready:false,owner:legacyOwner,refresh,
 state:()=>({tree:useStore.getState().tree,error:useStore.getState().error}),
 batch:(patches:{id:string;patch:TaskUpdate}[])=>useStore.getState().updateTasks(patches),
 reorder:(id:string,index:number)=>useStore.getState().reorderTask(id,index),
 reset:()=>runDailyReset(useStore.getState,useStore.setState),
}
declare global{interface Window{nativeSafetyFixture:typeof fixture}}
window.nativeSafetyFixture=fixture
void refresh().then(()=>{
 fixture.ready=true
 document.getElementById('native-status')!.textContent='Signed native batch candidate ready.'
})
