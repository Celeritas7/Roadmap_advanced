// Compose merged #89 exactly, then replace only its disposable Auth boundary.
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {prepareCheckedActionsUi} from '../checked-actions-ui/prepare-client.mjs';
const repo=fileURLToPath(new URL('../../',import.meta.url));
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const pins={
 'access/checked-actions-ui/prepare-client.mjs':'ee6b9b96881a84d8d1290ab3ffb31ba9f9773bbe',
 'access/checked-actions-ui/runtime.ts':'68950cc8e5613b6e325c43ab889ccf942de32b92',
 'access/checked-actions-ui/ActionPanel.tsx':'8380fb2593ad06a7dd1fd03f950615b9e61842d1',
 'access/checked-actions-ui/evidence.ts':'20bb1f09b012522f3a490463531175fe18b5b15c',
 'access/checked-actions-ui/selection.ts':'3c2f21418e17678c6a69f38acf79e28d12fd9b36',
 'access/minimum-document/owner-document.ts':'a22b3de809bb103a9a3392dbba40c015794422fb',
 'access/minimum-document/transport.ts':'d17014746708d5b4b6766debd99ea5c395739549',
 'access/minimum-app-stream/controller.ts':'793facb62c3b704b56de5b28cb6d5730d6c51b54',
 'src/lib/wfAuth.ts':'e14d634d8d873105758cb97bd7f4b3300820c63f',
 'src/lib/supabase.ts':'b7c9d2806f2a2c4b1ae834207a7c862d18467b00',
 'src/features/auth/LoginPage.tsx':'4ce255fa6f36b34ca55ca5b77959e79b800ebc72',
 'src/features/header/WeeklySync.tsx':'0656b65011ef0cad965f2021773f2ec1d9f08d62',
 'package-lock.json':'e03556b968ca46bf911491b863b80aeead1fbf1c',
};
const replace=(s,a,b)=>{assert.equal(s.split(a).length,2,'Account source anchor drift: '+a);return s.replace(a,()=>b)};
const range=(s,a,b,r)=>{assert.equal(s.split(a).length,2);assert.equal(s.split(b).length,2);const i=s.indexOf(a),j=s.indexOf(b,i);assert.ok(j>i);return s.slice(0,i)+r+s.slice(j)};
export async function prepareGoogleAccount(){
 for(const [path,sha] of Object.entries(pins))assert.equal(blob(await readFile(join(repo,path))),sha,path);
 const f=await prepareCheckedActionsUi(),root=f.root;
 const put=async(path,value)=>{await mkdir(dirname(join(root,path)),{recursive:true});await writeFile(join(root,path),value)};
 const edit=async(path,fn)=>put(path,fn(await readFile(join(root,path),'utf8')));
 try{
  for(const [source,target] of [['gate.ts','access/google-auth-integration/gate.ts'],['bootstrap.tsx','access/google-auth-integration/bootstrap.tsx'],
   ['AccountAccess.tsx','access/google-auth-integration/AccountAccess.tsx'],['auth-client.ts','src/lib/auth-client.ts'],['native-document.ts','src/lib/native-document.ts'],['wf-auth.ts','src/lib/wfAuth.ts']])
   await put(target,await readFile(new URL('./'+source,import.meta.url)));
  // No synthetic session setter or test command global in the candidate.
  await rm(join(root,'access/minimum-document/entry.ts'));
  await edit('index.html',s=>replace(s,'/access/minimum-document/entry.ts','/access/google-auth-integration/bootstrap.tsx'));
  await edit('src/lib/supabase.ts',s=>{
   s="import {candidateAnonKey} from './auth-client.ts'\n"+s;
   s=replace(s,"createClient(fixtureOrigin,'synthetic-loopback-only'","createClient(fixtureOrigin,candidateAnonKey");
   // Real Supabase REST routing; the data client remains fixed-lease only.
   return replace(s,"target.pathname='/'+path","target.pathname='/rest/v1/'+path");
  });
  for(const path of ['access/checked-actions-ui/runtime.ts','access/minimum-app-stream/controller.ts'])await edit(path,s=>{
   s="import {candidateAnonKey} from '../../src/lib/auth-client.ts'\n"+s;
   s=replace(s,"fixtureOrigin+'/rpc/'+name","fixtureOrigin+'/rest/v1/rpc/'+name");
   return replace(s,"headers:{'Content-Type':'application/json',Authorization:","headers:{'Content-Type':'application/json',apikey:candidateAnonKey,'x-akatsuki-app':'rm',Authorization:");
  });
  await edit('src/features/auth/LoginPage.tsx',s=>{
   s=replace(s,"import { useEffect, useRef, useState } from 'react'","import {useState,useSyncExternalStore} from 'react'\nimport {authGate} from '../../lib/auth-client.ts'");
   s=replace(s,'  onWfAuthChange,\n','');s=replace(s,'  wfAuthState,\n  wfUserEmail,\n  type WfAuthState,\n','');
   s=range(s,'  const [auth, setAuth]','  const [email, setEmail]',"  const account=useSyncExternalStore(authGate.subscribe,authGate.snapshot,authGate.snapshot)\n  const auth=account.status==='verified'?'signed-in':'signed-out'\n  const who=account.email\n");
   s=range(s,'  // A session that already existed','  const google =','');
   s=replace(s,"Signing out stops Weekly Focus sync only. Roadmap's own tasks are\n            anon-readable and are unaffected either way.","Signing out closes this Roadmap session. Your saved tasks and pending requests remain with their original account.");
   s=replace(s,'Weekly Focus sync is authorised in this browser','Roadmap account verified in this browser');
   s=replace(s,'Sign in as the Weekly Focus account. The session is stored in this\n          browser only, and exists so the RLS-gated WF tables accept the sync.','Sign in with your existing account. Roadmap data stays held until your current account is verified.');
   return replace(s,'<a className="lg-back" href={appUrl()}>\n          ← Continue without syncing\n        </a>','<p className="lg-note">A verified account is required to open Roadmap.</p>');
  });
  await put('src/features/header/WeeklySync.tsx',"import {AccountAccess} from '../../../access/google-auth-integration/AccountAccess.tsx'\nexport function WeeklySync(){return <><button type=\"button\" className=\"rm-tab\" disabled>Sync held</button><AccountAccess /></>}\n");
  await edit('src/App.tsx',s=>replace("import {AccountAccess} from '../access/google-auth-integration/AccountAccess.tsx'\n"+s,'<><ActionPanel /><NormalPlanFilter />','<><AccountAccess /><ActionPanel /><NormalPlanFilter />'));
  await put('GOOGLE-ACCOUNT.json',JSON.stringify({phase:'RM-A5C',base:'c556f2b727ba7afd8ce34e525ad3f2f75e28df78',sourcePins:pins,actualApp:true,realSdkAuth:true,originalStorageKey:'rm_sb_auth',loopbackOnly:true,
   syntheticSessionInjection:false,providerServerSimulated:true,hostedGoogleAccepted:false,productionQualified:false,installationAuthorized:false,deploymentAllowed:false},null,2)+'\n');
  return f;
 }catch(e){await rm(f.workspace,{recursive:true,force:true});throw e}
}
