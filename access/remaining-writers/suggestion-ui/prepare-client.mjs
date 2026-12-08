// Add the original suggestion interface to the already-qualified real App.
// Only disposable copies are transformed; all previous source pins remain.
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,mkdtemp,readdir,lstat,cp,rm} from 'node:fs/promises';
import {join,dirname,resolve,relative,posix} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {prepareAkatsukiCompatibility} from '../../akatsuki-compatibility/prepare-client.mjs';
import {prepareStaging} from '../../prepare-staging.mjs';

const repo=fileURLToPath(new URL('../../../',import.meta.url));
const digest=s=>createHash('sha256').update(s).digest('hex');
const exact=(s,a,b)=>{assert.equal(s.split(a).length,2,'Suggestion UI source anchor drift: '+a);return s.replace(a,()=>b)};
async function filesBelow(dir){
 const out=[];
 for(const name of (await readdir(dir)).sort()){
  const p=join(dir,name),stat=await lstat(p);assert.ok(!stat.isSymbolicLink(),p);
  if(stat.isDirectory())out.push(...await filesBelow(p));else if(stat.isFile())out.push(p);
 }
 return out;
}
async function verifyInputs(){
 const names=[
  'access/prepare-staging.mjs','access/akatsuki-compatibility/prepare-client.mjs',
  'access/source-baseline.json','public/akatsuki/akatsuki-banner.js',
  ...(await filesBelow(join(repo,'access/staging'))).map(p=>relative(repo,p)),
 ].sort();
 const entries=await Promise.all(names.map(async p=>[p,digest(await readFile(join(repo,p)))]));
 assert.equal(entries.length,91);
 assert.equal(digest(entries.map(([p,h])=>p+'\0'+h+'\n').join('')),
  '8ac693159689aebefadf8826c24ba0c99524e491dffafed0e8c1b74210751eee','Retained staging input tree drift');
 return Object.fromEntries(entries);
}

export async function prepareSuggestionUi(){
 const pins=await verifyInputs(),f=await prepareAkatsukiCompatibility(),root=f.root;
 const put=async(p,value)=>{await mkdir(dirname(join(root,p)),{recursive:true});await writeFile(join(root,p),value)};
 const edit=async(p,fn)=>put(p,fn(await readFile(join(root,p),'utf8')));
 let inputs;
 try{
  // Render the complete retained staging transforms in their expected order.
  // Import only the dependency closure needed by the original suggestion UI.
  inputs=await mkdtemp(join(f.workspace,'suggestion-input-'));
  for(const name of ['src','public','index.html','package.json','package-lock.json','tsconfig.json','vite.config.ts','tailwind.config.ts','postcss.config.js'])
   await cp(join(repo,name),join(inputs,name),{recursive:true});
  const baseline=JSON.parse(await readFile(join(repo,'access/source-baseline.json'),'utf8'));
  for(const name of Object.keys(baseline.sha256)){
   assert.ok(!name.split('/').includes('..'));
   await mkdir(dirname(join(inputs,name)),{recursive:true});await cp(join(repo,name),join(inputs,name));
  }
  const stage=await prepareStaging(inputs),base=join(stage,'src');
  const sources=new Map();
  const override=new Map([
   ['store/useStore.ts',"export * from '../../store/useStore.ts'\n"],
   ['lib/supabase.ts',"export {suggestionClient as supabase} from '../../../access/remaining-writers/suggestion-ui/account-port.ts'\n"],
  ]);
  const visit=async p=>{
   if(sources.has(p))return;
   assert.ok(!p.startsWith('../')&&!posix.isAbsolute(p),p);
   const text=override.get(p)??await readFile(join(base,p),'utf8');sources.set(p,text);
   if(override.has(p))return;
   for(const m of text.matchAll(/(?:from\s*|import\s*|import\s*\()(['"])(\.[^'"\n]+)\1/g)){
    const next=posix.normalize(posix.join(posix.dirname(p),m[2]));
    assert.ok(/\.(?:ts|tsx|js)$/.test(next),'Unexpected suggestion dependency: '+next);
    await visit(next);
   }
  };
  // Preserve the complete original NowStrip markup, including its context
  // controls. Manual tag writes remain visibly disabled in this phase.
  let now=await readFile(join(repo,'src/features/home/NowStrip.tsx'),'utf8');
  now="import {setSuggestionMessage} from '../../store/suggestion-sync.ts'\nimport {hubContextStorage} from '../../store/hub-account-sync.ts'\n"+now;
  now=exact(now,"}, 'roadmap', null).then(() => tick())","}, 'rm', null).then(() => tick()).catch(e=>setSuggestionMessage(e instanceof Error?e.message:'Answer stays saved.'))");
  now=now.replaceAll('localStorage.','hubContextStorage.');
  now=exact(now,'<select className="ns-sel" value={tag.type',
   '<select disabled title="Tag changes await their separate review" className="ns-sel" value={tag.type');
  now=exact(now,'<select className="ns-sel" value={tag.effort',
   '<select disabled title="Tag changes await their separate review" className="ns-sel" value={tag.effort');
  await writeFile(join(base,'features/home/NowStrip.tsx'),now);
  let hub=await readFile(join(base,'lib/rmHub.ts'),'utf8');
  hub=exact(hub,"export {reviewCurrentTag,correctTag} from '../store/manual-tag-sync.ts'\nexport type {ManualTagReview} from '../store/manual-tag-sync.ts'",`export async function correctTag(_addr:WfAddr,_patch:{type?:string;effort?:string}):Promise<void>{
 throw Error('Tag changes await their separate review.')
}`);
  hub=exact(hub,"try{current.start();scope.assert();s.setState({hubState:'live',hubRev:s.getState().hubRev+1})}",
   "try{scope.assert();s.setState({hubState:'live',hubRev:s.getState().hubRev+1})}");
  await writeFile(join(base,'lib/rmHub.ts'),hub);
  for(const p of ['features/home/NowStrip.tsx','store/SuggestionRecovery.tsx','store/PublicationRecovery.tsx',
   'store/structure-sync.ts','store/task-edit-sync.ts','store/task-creation-sync.ts'])await visit(p);
  // Keep copied types private. The existing App retains its original global
  // declaration; the reviewed adapter has its separately qualified callbacks.
  let types=sources.get('types.ts');assert.ok(types);
  types=exact(types,'declare global {\n  interface Window {','export type SuggestionBrowserWindow = {');
  types=exact(types,'  }\n  const __BUILD_ID__: string\n}',
   '}\nexport const suggestionWindow=window as unknown as SuggestionBrowserWindow');
  sources.set('types.ts',types);
  for(let [p,text] of sources){
   if(text.includes('window.RmHub')||text.includes('window.AkatsukiBanner')||text.includes('window.rm')){
    let path=posix.relative(posix.dirname(p),'types.ts');if(!path.startsWith('.'))path='./'+path;
    text="import {suggestionWindow} from '"+path+"'\n"+text;
    text=text.replaceAll('window.RmHub','suggestionWindow.RmHub').replaceAll('window.AkatsukiBanner','suggestionWindow.AkatsukiBanner').replaceAll('window.rm','suggestionWindow.rm');
   }
   if(p==='store/suggestion-contract.ts')text=exact(text,"error.code==='40001'?", "(error.code==='40001'||error.code==='PT409')?");
   if(p==='store/hub-account.ts')text=exact(text,
    "if(!['rm-ak-checkin','rm-ak-device','rm-ak-place','rm-ak-place-at','rm-ak-stuck','rm-stale-day'].includes(name))",
    "if(!['rm-ak-checkin','rm-ak-device','rm-ak-place','rm-ak-place-at','rm-ak-stuck','rm-stale-day'].includes(name)&&!/^rm-ak-review-\\d{4}-\\d{2}-\\d{2}$/.test(name))");
   if(p==='store/studySessions.ts'){
    const start=text.indexOf("  const root=document.getElementById('root');"),end=text.indexOf('\n }',start);
    assert.ok(start>=0&&end>start);text=text.slice(0,start)+
     '  // The verified App account gate owns the terminal reload interface.'+text.slice(end);
   }
   await put('src/suggestion/'+p,text);
  }
  // The existing App remains the only store and renderer. These modules load
  // only after the user explicitly opens suggestions in its ready account.
  for(const p of ['account-port.ts','Entry.tsx','runtime.tsx'])
   await put('access/remaining-writers/suggestion-ui/'+p,await readFile(new URL('./'+p,import.meta.url)));
  await edit('src/App.tsx',s=>exact(
   "import {SuggestionEntry} from '../access/remaining-writers/suggestion-ui/Entry.tsx'\n"+s,
   '<p role="status">Cross-app suggestions and reminders are held in this native qualification.</p>',
   '<SuggestionEntry />'));
  await edit('src/lib/supabase.ts',s=>{
   s=exact(s,'const reads=new Set([',"const reads=new Set(['roadmap_suggestions','akatsuki_vocab','akatsuki_task_tags','akatsuki_places','akatsuki_where_now','akatsuki_visits_recent',");
   return exact(s,'const writes=new Map<string,string[]>([',`const writes=new Map<string,string[]>([
 ['rpc/ga_roadmap_answer_local_suggestion',['POST']],['rpc/ga_roadmap_receive_suggestion_event',['POST']],
 ['rpc/ga_roadmap_ack_consumer_event',['POST']],['rpc/ga_roadmap_consumer_status',['POST']],
 ['rpc/ga_roadmap_publication_read',['POST']],['rpc/ga_roadmap_publication_write',['POST']],`);
  });
  for(const name of ['akatsuki-client.js','rm-adapter.js'])
   await put('public/suggestion-context/'+name,await readFile(join(stage,'public/akatsuki',name)));
  let banner=await readFile(join(repo,'public/akatsuki/akatsuki-banner.js'),'utf8');
  banner=exact(banner,"    const KEY = 'akatsuki_banner_' + app, roadmapUrl = opts.roadmapUrl || null;",`    const scope=supabase.__hubAccount.scope;scope.assert();
    const KEY = 'akatsuki_banner_' + app + ':' + scope.owner, roadmapUrl = opts.roadmapUrl || null;`);
  banner=exact(banner,'      if (!current) return;\n      const payload = { suggestion_id: current.id, action,',
   '      scope.assert();if (!current) return;\n      const answeredId=current.id;\n      const payload = { suggestion_id: answeredId, action,');
  banner=banner.replaceAll('markAnswered(current.id, action); render();','scope.assert();markAnswered(answeredId, action); render();');
  banner=exact(banner,"addr: { suggestion_id: current.id }, key: `${app}:ans:${current.id}`",
   "addr: { suggestion_id: answeredId }, key: `${app}:ans:${answeredId}`");
  banner=exact(banner,"      const box = mount(); box.replaceChildren(); box.style.display = 'none'; reserve(false);",
   "      if(scope.signal.aborted)return;\n      const box = mount(); box.replaceChildren(); box.style.display = 'none'; reserve(false);");
  banner=exact(banner,"requestAnimationFrame(() => reserve(box.style.display !== 'none'));",
   "requestAnimationFrame(() => {if(!scope.signal.aborted)reserve(box.style.display !== 'none')});");
  banner=exact(banner,"        const { value } = await hub.doc('roadmap_now');",`        scope.assert();
        const snapshot=await supabase.__hubAccount.publication.read();scope.assert();
        const record=snapshot.banner.record;
        const value=record&&record.deleted_at===null?{suggestion:record.value}:null;`);
  banner=exact(banner,"      } catch (e) { console.warn('[ak banner] read failed', e.message); }\n      render();",
   "      } catch (e) { if(scope.signal.aborted)return;console.warn('[ak banner] read failed', e.message); }\n      if(!scope.signal.aborted)render();");
  await put('public/suggestion-context/akatsuki-banner.js',banner);
  await put('SUGGESTION-UI.json',JSON.stringify({phase:'RM-A5C',base:'c7f419d36e6143e821fa1dc83521bd29bdc40410',
   sourcePins:pins,namespaceFiles:Object.keys(sources).sort(),actualApp:true,originalNowStrip:true,originalBanner:true,
   verifiedExistingAuthPort:true,newAuthClient:false,fixtureSessionInjection:false,source26Publication:true,
   automaticSuggestionPublication:false,legacyHubConsumer:false,legacyHubPolling:false,manualTagWrites:false,
   oldSavedPayloadMigration:false,legacyReconciliationCode:'PT409',productionQualified:false,
   installationAuthorized:false,deploymentAllowed:false},null,2)+'\n');
  return f;
 }catch(error){await rm(f.workspace,{recursive:true,force:true});throw error}
 finally{if(inputs)await rm(inputs,{recursive:true,force:true})}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 if(process.argv.slice(2).join(' ')!=='--fixture')throw Error('Use --fixture; no hosted configuration is supported.');
 console.log((await prepareSuggestionUi()).root);
}
