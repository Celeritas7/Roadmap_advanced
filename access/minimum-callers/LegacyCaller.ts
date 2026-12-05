// Fixture entry only. All mutations and stream callbacks below are the exact
// original application's modules and the exact public SDK classic scripts.
import {useStore} from '../../src/store/useStore.ts'
import {bootHub,hubInstance,pollReplies} from '../../src/lib/rmHub.ts'
import {legacyOwner} from '../../src/lib/supabase.ts'
import {fetchTasks} from '../../src/store/sync.ts'
import type {WfAddr} from '../../src/types.ts'

const saved=()=>Object.fromEntries(['rm-ak-pending-done','rm-ak-reply-seq','akatsuki_outbox_rm'].map(key=>[key,localStorage.getItem(key)]))
async function refresh(){
 const tree=await fetchTasks()
 useStore.setState({tree,initialized:true,loading:false,error:null})
 return tree
}
const fixture={
 ready:false,
 owner:legacyOwner,
 refresh,
 saved,
 state:()=>({hubState:useStore.getState().hubState,hubError:useStore.getState().hubError,
  tree:useStore.getState().tree,pendingDone:useStore.getState().pendingDone,saved:saved()}),
 startStream:()=>{const hub=hubInstance();if(!hub)throw Error('Old hub has not booted');hub.start(3600000)},
 stopStream:()=>hubInstance()?.stop(),
 pollReplies,
 queueDone:(address:WfAddr)=>{const hub=hubInstance();if(!hub)throw Error('Old hub has not booted');return hub.done(address,null)},
}
declare global{interface Window{legacyFixture:typeof fixture}}
window.legacyFixture=fixture
async function boot(){
 try{
  await refresh()
  // A real same-origin Web Lock is already held by the fixture's other page.
  // bootHub keeps its original leadership behavior. We explicitly exercise its
  // stream later; the unrelated suggestion scheduler remains outside this slice.
  const locks=await navigator.locks.query()
  if(!locks.held?.some(lock=>lock.name==='rm-ak-leader'))throw Error('The isolated caller leader lock is required')
  await bootHub(useStore)
  if(useStore.getState().hubState!=='live')throw Error('Original hub boot did not complete')
  fixture.ready=true
  document.getElementById('caller-status')!.textContent='Original hub caller loaded against the signed fixture.'
 }catch(error){
  document.getElementById('caller-status')!.textContent='Caller fixture failed: '+String(error instanceof Error?error.message:error)
  throw error
 }
}
void boot()
