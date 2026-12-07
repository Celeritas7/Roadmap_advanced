// Build only a disposable copy of the actual Roadmap App. Preserve every
// original runtime input, deployment file, and preceding source pin.
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {prepareApplicationIntegration} from '../application-integration/prepare-client.mjs';
const repo=fileURLToPath(new URL('../../',import.meta.url));
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const pins={
 'access/application-integration/prepare-client.mjs':'c1f9624b65efd502d29bd2ece2661d8184bb02a5',
 'access/application-integration/plan-filter.ts':'69f263552cb5f35b33c0826357124924ebb7001e',
 'access/checked-actions/client.ts':'13e43461c224261401ebbb6030fdd6ada4304967',
 'src/store/useStore.ts':'1c9655efd1b2f64952f205137575cfb123d5f2c7',
};
const replace=(s,a,b)=>{assert.equal(s.split(a).length,2,'Checked App anchor drift: '+a);return s.replace(a,()=>b)};
export async function prepareCheckedActionsUi(){
 for(const [path,sha] of Object.entries(pins))assert.equal(blob(await readFile(join(repo,path))),sha,path);
 const f=await prepareApplicationIntegration(),root=f.root;
 const put=async(path,value)=>{await mkdir(dirname(join(root,path)),{recursive:true});await writeFile(join(root,path),value)};
 const edit=async(path,fn)=>put(path,fn(await readFile(join(root,path),'utf8')));
 try{
  // Preserve #88's exact source pin and runtime validation. TypeScript's
  // Input predicate narrows away the independently validated requestId field;
  // this type-only assertion restores that information in the generated copy.
  const checked=await readFile(join(repo,'access/checked-actions/client.ts'),'utf8');
  await put('access/checked-actions/client.ts',replace(checked,'requestId:p.requestId as string','requestId:(p as Input&{requestId:string}).requestId'));
  for(const name of ['selection.ts','evidence.ts','runtime.ts','ActionPanel.tsx'])
   await put('access/checked-actions-ui/'+name,await readFile(new URL('./'+name,import.meta.url)));
  await edit('src/store/useStore.ts',s=>{
   s=replace(s,"import { hubAddrOf, tickMirror } from '../lib/rmHub.ts'","import { hubAddrOf } from '../lib/rmHub.ts'\nimport {openMirrorAction} from '../../access/checked-actions-ui/selection.ts'");
   const start='    if (hubAddrOf(id)) {',end='    const done = !target.done';
   assert.equal(s.split(start).length,2);assert.equal(s.split(end).length,2);
   const a=s.indexOf(start),b=s.indexOf(end,a);assert.ok(b>a);
   return s.slice(0,a)+`    if (hubAddrOf(id)||target.tags.some(t=>['wf','orphaned','wf-orphan'].includes(t))) {
      // Native mirror edits and old task.done publication are never used.
      if(nativeReviewHeld())return
      openMirrorAction(id)
      return
    }
`+s.slice(b);
  });
  await edit('src/App.tsx',s=>{
   s="import {ActionPanel} from '../access/checked-actions-ui/ActionPanel.tsx'\n"+s;
   s=replace(s,'<><NormalPlanFilter /><MirrorReviewPlan><PlanWindow projectId={planParam} /></MirrorReviewPlan></>','<><ActionPanel /><NormalPlanFilter /><MirrorReviewPlan><PlanWindow projectId={planParam} /></MirrorReviewPlan></>');
   // The original App home and inbox views share the same global task
   // checkbox path. A single panel on each normal document owns selection.
   return replace(s,'              {error && (','              <ActionPanel />\n              {error && (');
  });
  await put('CHECKED-ACTIONS-UI.json',JSON.stringify({phase:'RM-A5C',base:'24c5c14087fc0dcd866cf713f4c74f6ffff09907',sourcePins:pins,
   actualApp:true,checkedActionControllerReused:true,legacyLanesHeld:true,syntheticAuth:true,
   productionQualified:false,installationAuthorized:false,deploymentAllowed:false},null,2)+'\n');
  return f;
 }catch(error){await rm(f.workspace,{recursive:true,force:true});throw error}
}
