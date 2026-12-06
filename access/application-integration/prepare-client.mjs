// Compose the actual App and already-qualified checked receiver. Output is a
// disposable source candidate, never the production source or Pages artifact.
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {prepareAppStream} from '../minimum-app-stream/prepare-client.mjs';
const repo=fileURLToPath(new URL('../../',import.meta.url));
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const pins={
 'access/minimum-app-stream/prepare-client.mjs':'267acdc9002a22ad3124f8a1794e8478b193e168',
 'access/minimum-app-stream/controller.ts':'793facb62c3b704b56de5b28cb6d5730d6c51b54',
 'access/minimum-app-stream/native-hold.ts':'95d08c2fb9c06813d1676711447e14d2d03fdb4d',
 'access/minimum-app-stream/MirrorReviewPlan.tsx':'2d18d95b7663996428e64d77e89c087a686060ad',
 'access/minimum-enabled/task-view.mjs':'933759f0ffc94accdae964b51a895b416043a40c',
 'src/lib/rmHub.ts':'e36a8fe253aa14c62741949ae171a780c1e520b5',
 'src/features/plan/PlanFolders.tsx':'41378babf8fce6b84475e0515c12a0e8181fd72a',
};
const replace=(s,a,b)=>{assert.equal(s.split(a).length,2,'Normal app source anchor drift: '+a);return s.replace(a,()=>b)};
export async function prepareApplicationIntegration(){
 for(const [path,sha] of Object.entries(pins))assert.equal(blob(await readFile(join(repo,path))),sha,path);
 const f=await prepareAppStream(),root=f.root;
 const put=async(path,value)=>{await mkdir(dirname(join(root,path)),{recursive:true});await writeFile(join(root,path),value)};
 const edit=async(path,fn)=>put(path,fn(await readFile(join(root,path),'utf8')));
 try{
  for(const name of ['plan-filter.ts','plan-runtime.ts','NormalPlanFilter.tsx'])await put('access/application-integration/'+name,await readFile(new URL('./'+name,import.meta.url)));
  // POST is the read-only signed snapshot function. No extra write route.
  await edit('src/lib/supabase.ts',s=>{
   s=replace(s,"'roadmap_study_sessions','roadmap_comparisons','roadmap_comparison_items','roadmap_role_locations'])","'roadmap_study_sessions','roadmap_comparisons','roadmap_comparison_items','roadmap_role_locations','rpc/ga_roadmap_minimum_snapshot'])");
   return replace(s,"read=method==='GET'||method==='HEAD'","read=method==='GET'||method==='HEAD'||(method==='POST'&&path==='rpc/ga_roadmap_minimum_snapshot')");
  });
  for(const path of ['src/features/tree/PlanWindow.tsx','src/features/plan/JourneyView.tsx','src/features/plan/LanguageRoads.tsx']){
   await edit(path,s=>replace(replace(s,"import {useReviewedPlanRows} from '../../../access/minimum-app-stream/controller.ts'","import {useIntegratedPlanRows} from '../../../access/application-integration/plan-runtime.ts'"),'const tree = useReviewedPlanRows()','const tree = useIntegratedPlanRows()'));
  }
  await edit('src/features/plan/PlanFolders.tsx',s=>replace(replace(s,"import { useStore } from '../../store/useStore.ts'","import {useIntegratedPlanRows} from '../../../access/application-integration/plan-runtime.ts'"),'const tree = useStore((s) => s.tree)','const tree = useIntegratedPlanRows()'));
  await edit('src/App.tsx',s=>{
   s="import {NormalPlanFilter} from '../access/application-integration/NormalPlanFilter.tsx'\n"+s;
   s=replace(s,'<MirrorReviewPlan><PlanWindow projectId={planParam} /></MirrorReviewPlan>','<><NormalPlanFilter /><MirrorReviewPlan><PlanWindow projectId={planParam} /></MirrorReviewPlan></>');
   return replace(s,'<PlanFolders />','<><NormalPlanFilter /><PlanFolders /></>');
  });
  // Defense in depth for this candidate document. Never start a second
  // consumer, publish a legacy done, clear pending storage or apply an old reply.
  // A previously deployed/open document still requires external quiescence.
  await edit('src/lib/rmHub.ts',s=>{
   s="function assertLegacyHeld():void {throw Error('Legacy mirror and completion lanes are held. Saved work remains unchanged.')}\n"+s;
   for(const signature of [
    'async function onTask(addr: WfAddr, p: Record<string, unknown>, seq: number): Promise<string | null> {',
    'export async function tickMirror(rmId: string): Promise<void> {',
    'export async function pollReplies(): Promise<void> {',
    'async function applyReply(r: HubReplyRow) {',
    'export function bootHub(s: Store): Promise<void> {',
   ])s=replace(s,signature,signature+'\n  assertLegacyHeld()');
   return s;
  });
  await put('APPLICATION-INTEGRATION.json',JSON.stringify({phase:'RM-A5C',base:'33ead2edc4b41b16f0f99116976fe161b6e3b9a4',pins,normalPlan:true,checkedReceiverReused:true,legacyLanesHeld:true,
   syntheticAuth:true,fullApplicationQualified:false,installationAuthorized:false,activationAuthorized:false,deploymentAllowed:false},null,2)+'\n');
  return f;
 }catch(error){await rm(f.workspace,{recursive:true,force:true});throw error}
}
