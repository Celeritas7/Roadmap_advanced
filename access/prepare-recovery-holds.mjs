// Explicit RM-A4D2D copy of the reviewed staging client. No hosted config,
// production source edits, default preview changes, or deployment output.
import {prepareStaging} from './prepare-staging.mjs';
import {readFile,writeFile,cp,mkdir,mkdtemp,rm,lstat,readdir} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import ts from 'typescript';

const root=fileURLToPath(new URL('../',import.meta.url));
const replace=(s,a,b)=>{if(s.split(a).length!==2)throw Error('Recovery staging source drift: '+a.slice(0,100));return s.replace(a,b)};
const parse=(s)=>ts.createSourceFile('staging.tsx',s,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
function edits(source,changes){for(const {start,end,text} of changes.sort((a,b)=>b.start-a.start))source=source.slice(0,start)+text+source.slice(end);return source}
function functions(source,names,transform){
 const changes=[],seen=new Set(),file=parse(source);
 function visit(n){
  if(ts.isFunctionDeclaration(n)&&n.name&&names.includes(n.name.text)&&n.body){
   const text=transform(n.name.text,n.body.getText(file));
   seen.add(n.name.text);changes.push({start:text===null?n.getStart(file):n.body.getStart(file),end:n.body.end,text:text??''});
  }ts.forEachChild(n,visit);
 }visit(file);for(const name of names)if(!seen.has(name))throw Error('Recovery function missing: '+name);
 return edits(source,changes);
}
function contractInstances(source,factories){
 const file=parse(source),changes=[],seen=new Set();
 function visit(n){
  if(ts.isCallExpression(n)&&ts.isIdentifier(n.expression)&&factories[n.expression.text]){
   const factory=n.expression.text,surface=factories[factory];if(seen.has(factory))throw Error('Repeated recovery factory: '+factory);seen.add(factory);
   if(!ts.isVariableDeclaration(n.parent)||n.parent.type)throw Error('Recovery factory declaration changed: '+factory);
   changes.push({start:n.parent.name.end,end:n.parent.name.end,text:`:ReturnType<typeof ${factory}>`});
   let call=n.getText(file);
   if(factory!=='createHubOutbox'){
    if(n.arguments.length!==1)throw Error('Recovery factory options changed: '+factory);
    const arg=n.arguments[0];call=call.slice(0,arg.getStart(file)-n.getStart(file))+`recoveryOptions('${surface}',${arg.getText(file)})`+call.slice(arg.end-n.getStart(file));
   }
   changes.push({start:n.getStart(file),end:n.end,text:`protectRecoveryContract('${surface}',${call})`});return;
  }ts.forEachChild(n,visit);
 }visit(file);for(const f of Object.keys(factories))if(!seen.has(f))throw Error('Recovery factory missing: '+f);
 return "import {protectRecoveryContract,recoveryOptions} from './recovery-hold-sync.ts'\n"+edits(source,changes);
}
function storeGuards(source){
 const names=['toggleTask','toggleGroup','updateTask','updateTasks','deleteTask','deleteTasks','reorderTask','addTask','addFolder','capture','addLog','deleteLog','addResource','deleteResource','setCompareWeights','chooseCompareItem'];
 const file=parse(source),changes=[],seen=new Set();
 function visit(n){
  if(ts.isPropertyAssignment(n)&&names.includes(n.name.getText(file))&&ts.isArrowFunction(n.initializer)&&ts.isBlock(n.initializer.body)){
   const name=n.name.getText(file),body=n.initializer.body,params=n.initializer.parameters.map(p=>p.name.getText(file));seen.add(name);
   changes.push({start:body.getStart(file)+1,end:body.getStart(file)+1,text:`\n    assertRecoveryStoreAction('${name}',[${params.join(',')}]);\n`});
  }ts.forEachChild(n,visit);
 }visit(file);for(const n of names)if(!seen.has(n))throw Error('Recovery store action missing: '+n);
 return "import {assertRecoveryStoreAction,refreshRecoveryHolds} from './recovery-hold-sync.ts'\n"+edits(source,changes);
}
function disableButtons(source,condition,match=()=>true){
 const file=parse(source),changes=[];
 function visit(n){
  if((ts.isJsxOpeningElement(n)||ts.isJsxSelfClosingElement(n))&&n.tagName.getText(file)==='button'){
   if(!match(n,file))return;
   if(n.attributes.properties.some(a=>ts.isJsxAttribute(a)&&a.name.text==='data-recovery-view'))return;
   const disabled=n.attributes.properties.find(a=>ts.isJsxAttribute(a)&&a.name.text==='disabled');
   if(disabled){const value=disabled.initializer&&ts.isJsxExpression(disabled.initializer)?disabled.initializer.expression?.getText(file):'true';changes.push({start:disabled.getStart(file),end:disabled.end,text:condition==='true'?'disabled={true}':`disabled={${condition}||(${value||'true'})}`})}
   else changes.push({start:n.tagName.end,end:n.tagName.end,text:` disabled={${condition}}`});
  }ts.forEachChild(n,visit);
 }visit(file);return edits(source,changes);
}

export async function prepareRecoveryHolds(sourceRoot=root){
 const out=join(sourceRoot,'.staging','recovery-hold-fixture');
 for(const p of [join(sourceRoot,'.staging'),out]){try{if((await lstat(p)).isSymbolicLink())throw Error('Recovery staging symlink refused')}catch(e){if(e.code!=='ENOENT')throw e}}
 await mkdir(join(sourceRoot,'.staging'),{recursive:true});
 const temp=await mkdtemp(join(sourceRoot,'.staging','recovery-source-'));
 try{
  for(const file of ['src','public','supabase','index.html','package.json','package-lock.json','tsconfig.json','vite.config.ts','tailwind.config.ts','postcss.config.js'])await cp(join(sourceRoot,file),join(temp,file),{recursive:true});
  const base=await prepareStaging(temp);
  await rm(out,{recursive:true,force:true});await cp(base,out,{recursive:true});
 }finally{await rm(temp,{recursive:true,force:true})}
 const read=p=>readFile(join(out,p),'utf8'),write=(p,s)=>writeFile(join(out,p),s);
 for(const file of ['recovery-hold-contract.ts','recovery-hold-sync.ts','recovery-hold-view.ts','RecoveryHoldPanel.tsx'])await cp(new URL('./staging/'+file,import.meta.url),join(out,'src/store',file));
 const factories={
  'task-edit-sync.ts':{createTaskEdits:'task-edit'},'structure-sync.ts':{createStructures:'structure'},
  'task-creation-sync.ts':{createTaskCreations:'creation'},'studySessions.ts':{createSessionActions:'session'},
  'daily-reset-sync.ts':{createDailyResets:'reset'},'daily-log-sync.ts':{createDailyLogs:'log'},
  'compareSync.ts':{createComparisonEdits:'comparison',createComparisonImports:'import'},
  'completion-sync.ts':{createCompletions:'completion'},'mirror-sync.ts':{createMirrors:'mirror'},
  'study-report-sync.ts':{createStudyReports:'study'},'suggestion-sync.ts':{createSuggestionAnswers:'answer'},
  'hub-account-sync.ts':{createSharedWriters:'shared',createPublications:'publication',createHubOutbox:'hub-outbox'},
 };
 for(const [file,map] of Object.entries(factories))await write('src/store/'+file,contractInstances(await read('src/store/'+file),map));
 let publication=await read('src/store/publication-contract.ts');
 publication=replace(publication,"confirm(r:PublicationResult,resolution:'saved'|'kept-current'){return lock(async()=>{", "confirm(r:PublicationResult,resolution:'saved'|'kept-current',beforeConfirm:()=>Promise<void>=async()=>{}){return lock(async()=>{\n   await beforeConfirm()");
 await write('src/store/publication-contract.ts',publication);
 let store=storeGuards(await read('src/store/useStore.ts'));
 store=replace(store,'set({ tree, log, settings, resources, loading: false, error: null })',
  "set({ tree, log, settings, resources, loading: false, error: null })\n      await refreshRecoveryHolds()");
 if(store.split('void markDone(id, null)').length!==3)throw Error('Suggestion completion caller changed');
 store=store.replaceAll('void markDone(id, null)','void markDone(id, null).catch(()=>{})');
 await write('src/store/useStore.ts',store);

 let sync=await read('src/store/sync.ts');
 sync="import {recoveryHolds,bindRecoveryTaskSnapshot,refuseRecoveryLegacy} from './recovery-hold-sync.ts'\n"+sync;
 sync=functions(sync,['fetchTasks'],()=>`{
  const actor=recoveryHolds.context();recoveryHolds.assertContext(actor)
  const {data:auth,error:authError}=await supabase.auth.getSession();recoveryHolds.assertContext(actor)
  if(authError||auth.session?.user.id!==actor.owner||!auth.session.access_token)throw Error('Current task account is unavailable.')
  const rows:TaskRow[]=[]
  for(let offset=0;offset<20000;offset+=1000){
   const {data,error}=await supabase.from('roadmap_tasks').select(TASK_COLUMNS+',user_id').eq('user_id',actor.owner!)
    .order('id',{ascending:true}).range(offset,offset+999).setHeader('Authorization','Bearer '+auth.session.access_token)
   recoveryHolds.assertContext(actor)
   const owned=data as unknown as Array<TaskRow&{user_id:string}>|null
   if(error||!Array.isArray(owned)||owned.some(r=>!r||r.user_id!==actor.owner))throw Error('Complete owned task inventory was not confirmed.')
   rows.push(...owned)
   if(owned.length<1000){bindRecoveryTaskSnapshot(actor.owner!,rows);return rows.sort((a,b)=>a.position-b.position||a.id.localeCompare(b.id))}
  }
  throw Error('Task inventory exceeds the reviewed bound. Records remain read-only.')
 }`);
 // Retained direct writers cannot become an alternate path when a checked
 // route refuses. These explicit refusals are local to this copied preview.
 const legacyParams={insertTask:['input'],updateTaskWrite:['id','patch'],deleteTasks:['ids'],deleteTask:['id'],reorderTasks:['positions'],insertLog:['input'],deleteLog:['id'],insertResource:['input'],deleteResource:['id']};
 const legacyRefusal=name=>`{ ${legacyParams[name].map(p=>'void '+p+';').join(' ')} return refuseRecoveryLegacy() }`;
 sync=functions(sync,['insertTask','updateTaskWrite','deleteTasks','deleteTask','reorderTasks','insertLog','deleteLog'],legacyRefusal);
 await write('src/store/sync.ts',sync);
 let resources=await read('src/store/resourceSync.ts');
 resources="import {refuseRecoveryLegacy} from './recovery-hold-sync.ts'\n"+functions(resources,['insertResource','deleteResource'],legacyRefusal);
 await write('src/store/resourceSync.ts',resources);

 let app=await read('src/App.tsx');app="import {RecoveryHoldPanel} from './store/RecoveryHoldPanel.tsx'\nimport {useRecoveryAccountBlocked} from './store/recovery-hold-view.ts'\n"+replace(app,'<Header />','<Header /><RecoveryHoldPanel />');
 app=replace(app,'export default function App() {','export default function App() {\n  const recoveryBlocked=useRecoveryAccountBlocked()');
 app=replace(app,'  if (loginParam) {',`  if(recoveryBlocked)return <main role="alert"><h1>Account changed</h1><p>Reload to review the current account. Original records and saved work remain retained for their owner.</p><button onClick={()=>location.reload()}>Reload current account</button></main>\n  if (loginParam) {`);
 await write('src/App.tsx',app);
 let row=await read('src/features/tree/TaskRow.tsx');
 row="import {useRecoveryProtection} from '../../store/recovery-hold-view.ts'\n"+replace(row,'  const toggleTask =','  const protection=useRecoveryProtection(task.id)\n  const toggleTask =');
 row=replace(row,'useSortable({ id: task.id })','useSortable({ id: task.id, disabled: protection.readOnly })');
 row=replace(row,'  const startEdit=()=>{','  const startEdit=()=>{\n    if(protection.readOnly)return');
 row=replace(row,'        <span className="tags">','        {protection.readOnly&&<span role="status">{protection.label}</span>}\n        <span className="tags">');
 row=disableButtons(row,'protection.readOnly');await write('src/features/tree/TaskRow.tsx',row);
 let group=await read('src/features/tree/Group.tsx');
 group="import {useRecoveryProtection} from '../../store/recovery-hold-view.ts'\nimport {recoveryTaskReadOnly} from '../../store/recovery-hold-sync.ts'\nimport {useState} from 'react'\n"+group;
 group=replace(group,'  const toggleGroup = useStore((s) => s.toggleGroup)','  const protection=useRecoveryProtection(node.id,true)');
 group=replace(group,'  const collapsed = !node.expanded','  const [collapsed,setCollapsed]=useState(!node.expanded)');
 group=replace(group,'onClick={() => void toggleGroup(node.id).catch(()=>{})}','onClick={() => setCollapsed(v=>!v)}');
 group=replace(group,"className={'ghead' + (collapsed ? ' col' : '')}","data-recovery-view=\"true\" className={'ghead' + (collapsed ? ' col' : '')}");
 group=replace(group,"  const total = tasksHere.length","  const actionable=tasksHere.filter(t=>!recoveryTaskReadOnly(t.id))\n  const total = actionable.length");
 group=replace(group,'  const done = tasksHere.filter((t) => t.done).length','  const done = actionable.filter((t) => t.done).length');
 group=replace(group,'<TaskCreationForm parentId={node.id} />','{!protection.readOnly&&<TaskCreationForm parentId={node.id} />}');
 await write('src/features/tree/Group.tsx',disableButtons(group,'protection.readOnly'));
 let home=await read('src/features/home/HomeStop.tsx');
 home="import {useRecoveryProtection} from '../../store/recovery-hold-view.ts'\n"+replace(home,'  const toggleTask =','  const protection=useRecoveryProtection(task.id)\n  const toggleTask =');
 home=replace(home,'        <LaunchPopover','        {!protection.readOnly&&<LaunchPopover');
 home=replace(home,'        {proj && (','        }\n        {protection.readOnly&&<span role="status">{protection.label}</span>}\n        {proj && (');
 await write('src/features/home/HomeStop.tsx',disableButtons(home,'protection.readOnly'));

 let selectors=await read('src/store/selectors.ts');
 selectors="import {recoveryTaskReadOnly} from './recovery-hold-sync.ts'\n"+functions(selectors,['roleProgress','folderProgress','nextAction'],(_name,body)=>body.replace('{','{\n  tasks=tasks.filter(t=>t.kind!==\'task\'||!recoveryTaskReadOnly(t.id))'));
 await write('src/store/selectors.ts',selectors);
 let suggester=await read('src/lib/suggester.ts');
 suggester="import {recoveryTaskReadOnly,refuseRecoveryLegacy} from '../store/recovery-hold-sync.ts'\n"+suggester;
 suggester=replace(suggester,"    if (r.kind !== 'task' || r.tags.includes(MIRROR_TAG) || hubAddrOf(r.id)) continue","    if (recoveryTaskReadOnly(r.id) || r.kind !== 'task' || r.tags.includes(MIRROR_TAG) || hubAddrOf(r.id)) continue");
 suggester=replace(suggester,"  if(!addr||row.kind!=='task'","  if(recoveryTaskReadOnly(row.id)||!addr||row.kind!=='task'");
 suggester=functions(suggester,['markDone'],()=>'{ void rmId; void sid; return refuseRecoveryLegacy() }');
 suggester=functions(suggester,['latestRow'],()=>null);
 await write('src/lib/suggester.ts',suggester);
 let seed=await read('src/seed.ts');
 seed="import {refuseRecoveryLegacy} from './store/recovery-hold-sync.ts'\n"+functions(seed,['seedTasksIfEmpty','seedLogsIfEmpty'],()=>'{ void supabase; return refuseRecoveryLegacy() }');
 seed=replace(functions(seed,['flattenForInsert'],()=>null),'  TaskInsert,\n','');
 await write('src/seed.ts',seed);
 let launch=await read('src/features/plan/launch.ts');
 launch="import {assertRecoveryTargets} from '../../store/recovery-hold-sync.ts'\n"+functions(launch,['launchResource'],(_name,body)=>body.replace('{','{\n  if(taskId)assertRecoveryTargets([taskId])'));await write('src/features/plan/launch.ts',launch);
 await write('src/lib/taskReminders.ts',`// RM-A4D2D: scheduling and reminder feeds remain closed in this copied preview.
import type {TaskRow} from '../types.ts'
import {assertRecoveryTargets,refuseRecoveryLegacy} from '../store/recovery-hold-sync.ts'
export async function openTaskReminder(task:Pick<TaskRow,'id'|'title'|'tags'>){assertRecoveryTargets([task.id]);return refuseRecoveryLegacy()}
export function startTaskBroadcasts():()=>void{return()=>{}}
`);

 // No UI discard can erase original evidence during this preservation phase.
 // The contract proxies also refuse programmatic discard/rebase paths.
 for(const file of await readdir(join(out,'src/store'))){
  if(!file.endsWith('.tsx'))continue;
  const source=await read('src/store/'+file);
  await write('src/store/'+file,disableButtons(source,'true',(node,file)=>{
   const click=node.attributes.properties.find(p=>ts.isJsxAttribute(p)&&p.name.text==='onClick');
   return !!click&&/\b(?:discard\w*|resolve|closeRejected)\b/.test(click.getText(file));
  }));
 }
 const page=replace(await read('index.html'),'Synthetic session preview. No hosted cutover approved.','Recovery preservation preview. Production activation is unavailable.');await write('index.html',page);
 const sourceFiles=['recovery-hold-contract.ts','recovery-hold-sync.ts','recovery-hold-view.ts','RecoveryHoldPanel.tsx'];
 const sources={};for(const file of sourceFiles)sources[file]=createHash('sha256').update(await readFile(new URL('./staging/'+file,import.meta.url))).digest('hex');
 await write('RECOVERY-HOLD-STAGING.json',JSON.stringify({phase:'RM-A4D2D',synthetic:true,deploy:false,productionQualified:false,source:JSON.parse(await readFile(new URL('./source-baseline.json',import.meta.url))).commit,sources},null,2)+'\n');
 return out;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 if(process.argv.slice(2).join(' ')!=='--fixture')throw Error('Use --fixture; hosted configuration is not supported');
 console.log(await prepareRecoveryHolds());
}
