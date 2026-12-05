// Compose #71 unchanged, then mechanically integrate the exact #68 stream
// and projection modules. Never rewrite root runtime/deployment source.
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {prepareNativeDocument} from '../minimum-document/prepare-client.mjs';
const repo=fileURLToPath(new URL('../../',import.meta.url));
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const pins={
 'access/minimum-document/prepare-client.mjs':'0a277ff88fb0149595f382ff48bf1170c2180733',
 'access/minimum-document/transport.ts':'d17014746708d5b4b6766debd99ea5c395739549',
 'access/client/account-lifecycle.ts':'3b4c32c2ac0aada59374ce6befb2c5ff22afad08',
 'access/stream-compatibility/client.ts':'c49365b38713a5d4edc065f1e3e70a47c72943f2',
 'access/staging/mirror-contract.ts':'0800368cb001fc27a79422d76a9c5b1e44864fdf',
 'access/staging/session-contract.ts':'7b02b1c0d0f33517ed3085a54d9a4fc133705662',
 'access/staging/task-edit-contract.ts':'59393cc5af466b10dde6026b6ebdfd88f17ddefc',
 'access/minimum-enabled/task-view.mjs':'933759f0ffc94accdae964b51a895b416043a40c',
 'access/mirror-visibility/contract.mjs':'56fe7a268f89ed5e4c11467f24607bc03469ed46',
};
const replace=(s,a,b)=>{assert.equal(s.split(a).length,2,'App stream source anchor drift: '+a);return s.replace(a,()=>b)};
export async function prepareAppStream(){
 const sources=new Map();
 for(const [path,sha] of Object.entries(pins)){
  const b=await readFile(join(repo,path));assert.equal(blob(b),sha,path);sources.set(path,b);
 }
 const f=await prepareNativeDocument(),root=f.root;
 const put=async(path,value)=>{await mkdir(dirname(join(root,path)),{recursive:true});await writeFile(join(root,path),value)};
 const edit=async(path,fn)=>put(path,fn(await readFile(join(root,path),'utf8')));
 try{
  for(const [path,b] of sources)if(!path.startsWith('access/minimum-document/'))await put(path,b);
  for(const path of ['native-hold.ts','controller.ts','MirrorReviewPlan.tsx'])await put('access/minimum-app-stream/'+path,await readFile(new URL('./'+path,import.meta.url)));
  await edit('src/lib/supabase.ts',s=>{
   s="import {nativeRequest} from '../../access/minimum-app-stream/native-hold.ts'\n"+s;
   // Track all native fetches, not just writes. Review entry refuses in-flight
   // work, and the permanent hold blocks every new native request.
   s=replace(s,' const lease=documentAccount.capture(!read)',' const end=nativeRequest()\n try{\n const lease=documentAccount.capture(!read)');
   return replace(s,' return response\n}', ' return response\n }finally{end()}\n}');
  });
  await edit('src/store/useStore.ts',s=>{
   s="import {nativeReviewHeld} from '../../access/minimum-app-stream/native-hold.ts'\n"+s;
   // Creator's async continuations cannot overwrite the reviewed tree.
   // External guarded setState is reserved for confirmed readback; no legacy
   // hub/suggestion/notification lifecycle is booted in this fixture.
   s=replace(s,'const set=(patch:Partial<StoreState>)=>{if(documentAccount.active())rawSet(patch)}',
    'const set=(patch:Partial<StoreState>)=>{if(documentAccount.active()&&!nativeReviewHeld())rawSet(patch)}');
   s=replace(s,'if(dailyResetRunning||!documentAccount.active())return','if(dailyResetRunning||!documentAccount.active()||nativeReviewHeld())return');
   s=replace(s,'if(!documentAccount.active())return\n  ticks++;','if(!documentAccount.active()||nativeReviewHeld())return\n  ticks++;');
   s=replace(s,'if(!documentAccount.active())return\n  focuses++;','if(!documentAccount.active()||nativeReviewHeld())return\n  focuses++;');
   return s;
  });
  // Use projection only for the visible Plan components, not store.tree,
  // edit handlers, resources, other selectors or offline recovery.
  for(const path of ['src/features/tree/PlanWindow.tsx','src/features/plan/JourneyView.tsx','src/features/plan/LanguageRoads.tsx']){
   await edit(path,s=>{
    s="import {useReviewedPlanRows} from '../../../access/minimum-app-stream/controller.ts'\n"+s;
    return replace(s,'const tree = useStore((s) => s.tree)','const tree = useReviewedPlanRows()');
   });
  }
  await edit('src/App.tsx',s=>{
   s="import {MirrorReviewPlan} from '../access/minimum-app-stream/MirrorReviewPlan.tsx'\n"+s;
   return replace(s,'<PlanWindow projectId={planParam} />','<MirrorReviewPlan><PlanWindow projectId={planParam} /></MirrorReviewPlan>');
  });
  await put('APP-STREAM.json',JSON.stringify({phase:'RM-A5C',sourceRevision:'51f06a7099ea2b1808aa2c93bae8e070b64215ce',
   sourcePins:pins,actualPlan:true,productionQualified:false,installationAuthorized:false,deploymentAllowed:false},null,2)+'\n');
  return f;
 }catch(error){await rm(f.workspace,{recursive:true,force:true});throw error}
}
