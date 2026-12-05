// Compose the previously qualified #70 native safety delta with the actual
// App/main, not a new application UI. All root runtime inputs are pinned.
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,lstat,rm} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {prepareNativeSafety} from '../minimum-native-safety/prepare-client.mjs';
const repo=fileURLToPath(new URL('../../',import.meta.url));
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const replace=(s,a,b)=>{assert.equal(s.split(a).length,2,'Native document source anchor drift: '+a.slice(0,120));return s.replace(a,()=>b)};
const range=(s,a,b,replacement)=>{
 assert.equal(s.split(a).length,2);assert.equal(s.split(b).length,2);
 const i=s.indexOf(a),j=s.indexOf(b,i);assert.ok(j>i);return s.slice(0,i)+replacement+s.slice(j);
};
export async function prepareNativeDocument(){
 const inventory=JSON.parse(await readFile(new URL('./source-pins.json',import.meta.url),'utf8'));
 assert.equal(inventory.protocol,'rm-a5c-native-document-source-v1');
 assert.equal(inventory.revision,'43433896c1e28ed969dd5e8695a907d7282710db');
 const inputs=new Map();
 for(const [path,sha] of Object.entries(inventory.files)){
  assert.ok(!path.split('/').includes('..')&&/^(src\/|access\/|postcss\.config\.js$|tailwind\.config\.ts$)/.test(path));
  const filename=join(repo,path),st=await lstat(filename);assert.ok(st.isFile()&&!st.isSymbolicLink(),path);
  const b=await readFile(filename);assert.equal(blob(b),sha,path);inputs.set(path,b);
 }
 const f=await prepareNativeSafety(),root=f.root;
 const put=async(path,value)=>{await mkdir(dirname(join(root,path)),{recursive:true});await writeFile(join(root,path),value)};
 try{
  // Keep the already-generated #70 store and sync adapter. Copy the remaining
  // exact source bytes, including the real App, UI components and styles.
  for(const [path,b] of inputs){
   if(!path.startsWith('src/')&&!['postcss.config.js','tailwind.config.ts'].includes(path))continue;
   if(['src/store/useStore.ts','src/store/sync.ts','src/lib/supabase.ts','src/lib/wfAuth.ts'].includes(path))continue;
   await put(path,b);
  }
  for(const [source,target] of [
   ['owner-document.ts','access/minimum-document/owner-document.ts'],
   ['entry.ts','access/minimum-document/entry.ts'],
   ['native-document.ts','src/lib/native-document.ts'],
   ['transport.ts','src/lib/supabase.ts'],
   ['fixture-auth.ts','src/lib/wfAuth.ts'],
  ])await put(target,await readFile(new URL('./'+source,import.meta.url)));
  let store=await readFile(join(root,'src/store/useStore.ts'),'utf8');
  store="import {documentAccount} from '../lib/native-document.ts'\n"+store;
  store=replace(store,"import { markDone } from '../lib/suggester.ts'\n",'');
  store=replace(store,'export const useStore = create<StoreState>((set, get) => ({',`export const useStore = create<StoreState>((rawSet, get) => {
  // All async native continuations retain this document's guarded setter.
  const set=(patch:Partial<StoreState>)=>{if(documentAccount.active())rawSet(patch)}
  return ({`);
  store=range(store,'  init: async () => {','  toggleTask: async (id) => {',`  init: async () => {
    if(!documentAccount.active()||get().initialized)return
    set({initialized:true,loading:true,error:null})
    try{
      const [tree,log,settings,resources,sessions,comparison]=await Promise.all([
        sync.fetchTasks(),sync.fetchLogs(),sync.fetchSettings(),resourceSync.fetchResources(),
        sessionSync.fetchSessions(),compareSync.fetchComparisons(),
      ])
      documentAccount.assertActive()
      set({tree,log,settings,resources,sessions,comparisons:comparison.comparisons,
        comparisonItems:comparison.items,loading:false,error:null})
      documentAccount.ready()
      startNativeLoops()
    }catch(e){
      set({initialized:false,loading:false,error:errorMessage(e)})
    }
  },

`);
  store=replace(store,'  toggleTask: async (id) => {\n','  toggleTask: async (id) => {\n    documentAccount.assertActive(true)\n');
  store=replace(store, '    set({ tree: prev.map((t) => (t.id === id ? { ...t, ...patch } : t)) })\n    try {\n      const row = await sync.updateTask(id, patch)\n      set({ tree: get().tree.map((t) => (t.id === id ? row : t)) })\n      if (done) void markDone(id, null)   // closes a live suggestion for this task, if any',
    `    try {
      await checkedBatch(get,set,[{id,patch}])
      documentAccount.assertActive(true)
      // Suggestion publication remains held; no automatic legacy hub boot.`);
  store=replace(store, '      set({ tree: prev, error: errorMessage(e) })\n      throw e\n    }\n  },\n\n  refreshSessions:',`      // A successful task transaction and later session write are separate
      // effects. Never claim the confirmed task was undone.
      set({error:'Task or session confirmation needs review: '+errorMessage(e)})
      throw e
    }
  },

  refreshSessions:`);
  store=range(store,'  updateTask: async (id, patch) => {','  updateTasks: async (patches) => {',`  updateTask: async (id, patch) => {
    documentAccount.assertActive(true)
    await checkedBatch(get,set,[{id,patch}])
  },

`);
  store=replace(store,' if(!changes.length)return\n const before=get().tree',' if(!changes.length)return\n documentAccount.assertActive(true)\n const before=get().tree');
  store=replace(store,' if(dailyResetRunning)return',' if(dailyResetRunning||!documentAccount.active())return');
  store=replace(store,'  for(const id of stale){\n   const row=get().tree.find','  for(const id of stale){\n   if(!documentAccount.active())break\n   const row=get().tree.find');
  store=range(store,'async function captureWithRetry(line: string):','async function doCapture(line: string):',`async function captureWithRetry(line: string): Promise<{ id: string; folder: string } | null> {
  documentAccount.assertActive(true)
  // A lost response is not proof that the first insert never happened.
  // Preserve committed rows; do not automatically run the capture again.
  return doCapture(line)
}

`);
  store=replace(store,'guessCapture, isNetworkError','guessCapture');
  store=replace(store,'}))\n\nfunction errorMessage',`})
})

// Protect external setState continuations as well as the creator's closure.
// Retirement has the sole unguarded reference, used only to clear memory.
const rawStoreSet=useStore.setState
useStore.setState=((patch:StoreState|Partial<StoreState>|((s:StoreState)=>StoreState|Partial<StoreState>),replace?:boolean)=>{
 if(!documentAccount.active())return
 if(replace)rawStoreSet(patch as StoreState|((s:StoreState)=>StoreState),true)
 else rawStoreSet(patch,false)
}) as typeof useStore.setState

let stopLoops:(()=>void)|null=null,starts=0,stops=0,focuses=0,ticks=0
export const nativeLoopStatus=()=>({active:stopLoops!==null,starts,stops,focuses,ticks})
function startNativeLoops(){
 if(stopLoops||documentAccount.snapshot().status!=='ready')return
 const tick=()=>{
  if(!documentAccount.active())return
  ticks++;void runDailyReset(useStore.getState,useStore.setState)
 }
 const focus=()=>{
  if(!documentAccount.active())return
  focuses++;void useStore.getState().refreshSessions();void useStore.getState().loadComparisons()
 }
 const visible=()=>{if(!document.hidden)focus()}
 const timer=window.setInterval(tick,60000)
 window.addEventListener('focus',focus)
 document.addEventListener('visibilitychange',visible)
 starts++
 stopLoops=()=>{
  window.clearInterval(timer);window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',visible)
  stopLoops=null;stops++
 }
}
documentAccount.subscribe(()=>{
 if(documentAccount.active())return
 stopLoops?.()
 // In-memory view only. Never touch persisted Auth, preferences or queues.
 rawStoreSet({tree:[],log:[],settings:null,resources:[],sessions:[],comparisons:[],comparisonItems:[],
  initialized:false,loading:true,error:null,compareOpen:null,captureOpen:false,searchOpen:false,
  focusId:null,selectedRole:null,filters:{projects:new Set(),contexts:new Set()},homeCategory:null,inboxFolder:'all',
  pendingDone:[],hubState:'off',hubError:null,hubRev:0,view:'home'})
})

function errorMessage`);
  await put('src/store/useStore.ts',store);
  let app=inputs.get('src/App.tsx').toString('utf8');
  app=replace(app,"import { useEffect, useState } from 'react'","import {useEffect,useSyncExternalStore} from 'react'");
  app=replace(app,"import { onWfAuthChange, wfAuthState, type WfAuthState } from './lib/wfAuth.ts'","import {documentAccount} from './lib/native-document.ts'");
  app=replace(app,"import { bootHub } from './lib/rmHub.ts'\n",'');
  app=replace(app,"import { startTaskBroadcasts } from './lib/taskReminders.ts'\n",'');
  app=replace(app,"import { NowStrip } from './features/home/NowStrip.tsx'\n",'');
  app=range(app,"  const [auth, setAuth] = useState<WfAuthState>('unknown')","  // Quick capture:",`  const account=useSyncExternalStore(documentAccount.subscribe,documentAccount.snapshot,documentAccount.snapshot)
  const auth='signed-in' as const
  useEffect(()=>{
    if(account.status==='loading'&&!loginParam)void init()
  },[account.status,init])

`);
  app=replace(app,"  const ready = auth === 'signed-in' && !loading","  const ready = account.status==='ready' && !loading");
  app=range(app,"  // 'unknown' is the pre-resolution frame.","  if (planParam) {",`  if(account.status==='reload-required')return <div className="rm" data-theme={theme} data-role={role}>
    <section role="alert" aria-label="Account or connection changed" className="empty">
      <h2>Reload required</h2><p>Account or connection changed. Saved queues remain with their original account.</p>
      <button type="button" onClick={()=>window.location.reload()}>Reload Roadmap</button>
    </section>
  </div>
  if(account.status!=='ready')return <div className="rm" data-theme={theme} data-role={role}>
    <section className="empty" role="status">
      <h2>{error?"Couldn't load tasks":"Loading current account…"}</h2>
      {error&&<><p>{error}</p><button type="button" onClick={()=>void init()}>Retry current account</button></>}
    </section>
  </div>

`);
  app=replace(app,"  const auth='signed-in' as const\n",'');
  // The explicit login page is below the terminal gate, not an escape from it.
  app=range(app,"  if (loginParam) {","  if(account.status==='reload-required')",``);
  app=replace(app,"  if(account.status!=='ready')return",`  if(loginParam)return <div className="rm" data-theme={theme} data-role={role}><LoginPage /></div>
  if(account.status!=='ready')return`);
  app=replace(app,'                    Couldn\'t save that change — it\'s been undone.','                    {error} Refresh current records before retrying.');
  app=replace(app,'                  <NowStrip />','                  <p role="status">Cross-app suggestions and reminders are held in this native qualification.</p>');
  await put('src/App.tsx',app);
  // No legacy dispatch, reminder or Auth provider scripts are started.
  await put('src/features/header/WeeklySync.tsx',`export function WeeklySync(){
 return <button type="button" className="rm-tab" disabled title="Checked delivery and reminders remain separate from native document qualification">Sync held</button>
}
`);
  await put('index.html','<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Roadmap native document qualification</title><div id="root"></div><script type="module" src="/access/minimum-document/entry.ts"></script></html>\n');
  // A single full App entry; the prior #70 fixtures still run independently.
  await put('vite.config.ts',"import {defineConfig} from 'vite'\nimport react from '@vitejs/plugin-react'\nexport default defineConfig({base:'./',plugins:[react()],envDir:false,define:{__BUILD_ID__:JSON.stringify('rm-a5c-native-document-fixture')},server:{host:'127.0.0.1',port:0,hmr:false},preview:{host:'127.0.0.1'}})\n");
  await put('NATIVE-DOCUMENT.json',JSON.stringify({protocol:'rm-a5c-native-document-v1',sourceRevision:inventory.revision,
   sourceFiles:inventory.files,syntheticAuth:true,rootRuntimeModified:false,fullApplicationQualified:false,
   productionQualified:false,installationAuthorized:false,deploymentAllowed:false},null,2)+'\n');
  return f;
 }catch(e){await rm(f.workspace,{recursive:true,force:true});throw e}
}
