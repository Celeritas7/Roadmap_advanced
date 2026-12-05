// Boot the actual copied main/App/Plan components, with test controls exposed
// only by this generated synthetic entrypoint. Never ship this entrypoint.
import '../../src/main.tsx'
import {useStore,nativeLoopStatus} from '../../src/store/useStore.ts'
import {fetchTasks} from '../../src/store/sync.ts'
import {documentAccount,observeFixtureSession} from '../../src/lib/native-document.ts'
import type {TaskUpdate} from '../../src/types.ts'
import type {DocumentSession} from './owner-document.ts'
let ticket:object|null=null,pending=0
const run=async(work:()=>Promise<unknown>)=>{
 pending++
 try{await work();return true}catch{return false}finally{pending--}
}
const fixture={
 state:()=>{
  const s=useStore.getState()
  return {account:documentAccount.snapshot(),initialized:s.initialized,loading:s.loading,tree:s.tree,
   log:s.log,resources:s.resources,settings:s.settings,sessions:s.sessions,comparisons:s.comparisons,items:s.comparisonItems,
   error:s.error,loops:nativeLoopStatus(),pending}
 },
 observe:observeFixtureSession,
 beginAuthRead:()=>{ticket=documentAccount.beginAuthRead()},
 finishAuthRead:(s:DocumentSession|null)=>ticket?documentAccount.acceptAuthRead(ticket,s):false,
 edit:(id:string,patch:TaskUpdate)=>run(()=>useStore.getState().updateTask(id,patch)),
 toggle:(id:string)=>run(()=>useStore.getState().toggleTask(id)),
 read:()=>run(fetchTasks),
 refreshSessions:()=>run(()=>useStore.getState().refreshSessions()),
 init:()=>run(()=>useStore.getState().init()),
}
declare global{interface Window{documentFixture:typeof fixture}}
window.documentFixture=fixture
