// Reuse exact PR #93 managed fixture + PR #92 signed acceptance in one DB.
import assert from 'node:assert/strict';
import {readFile,writeFile,rm} from 'node:fs/promises';
import {createHash,randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
assert.deepEqual(process.argv.slice(2),['--fixture']);
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const exact=(s,a,b)=>{assert.equal(s.split(a).length,2,'Combined fixture anchor: '+a);return s.replace(a,()=>b)};
async function pinned(path,sha){
 const s=await readFile(new URL(path,import.meta.url),'utf8');assert.equal(blob(s),sha,path);return s;
}
const core=await pinned('../minimum-closure/managed-authority.mjs','2c0e85129c8a0c72bc6edc12ad779fb3b12a9746');
const final=await pinned('../minimum-closure/final-transaction-fixture.mjs','a155058d8774b60f752334ec2baea187e0b430bf');
await pinned('../private-package-successor/fixture.mjs','c5a6a72dd3200f7a826e57447307c33940618d6b');
const signed=await pinned('../signed-cross-app/acceptance.mjs','76385772a72e58c6047ccb8f2c4d347b916da9ea');
const tag=randomBytes(8).toString('hex'),fn='.combined-final-'+tag+'.mjs',sn='.combined-signed-'+tag+'.mjs';
const corePath=fileURLToPath(new URL('../minimum-closure/.combined-run-'+tag+'.mjs',import.meta.url));
const finalPath=fileURLToPath(new URL('../minimum-closure/'+fn,import.meta.url));
const signedPath=fileURLToPath(new URL('../signed-cross-app/'+sn,import.meta.url));
let next=exact(core,"import {qualifyFinalFixture} from './final-transaction-fixture.mjs';",
 "import {qualifyFinalFixture} from './"+fn+"';\nimport {callerSetup} from '../final-combined/caller-fixture.mjs';\nimport {signedCrossApp} from '../signed-cross-app/"+sn+"';");
next=exact(next,'  op(marker+integrated.setup);','  op(marker+integrated.setup);\n  if(observed)op(await callerSetup(root,a,b));');
next=exact(next,'if(observed)finalExecutable=qualifyFinalFixture(','if(observed)finalExecutable=await qualifyFinalFixture(');
next=exact(next,' let created=false;\n try{',' const network=db+\'-net\';\n let created=false,networkCreated=false;\n try{\n  docker([\'network\',\'create\',network]);networkCreated=true;');
next=exact(next,"'--network','none'","'--network',network,'--network-alias','db'");
next=exact(next,'/RM_FINAL_PRIVATE_STATE_NONEMPTY|RM_MANAGED_INVERSE_NONEMPTY/','/RM_PACKAGE_INVERSE_NONEMPTY|RM_FINAL_PRIVATE_STATE_NONEMPTY|RM_MANAGED_INVERSE_NONEMPTY/');
next=exact(next," }finally{if(created)docker(['rm','-f',db]);}",`  // The final executable is the COMPOSED successor, not the base renderer.
  await signedCrossApp({op,admin,lit,json,id,a,b,db,docker,network});
  check('all 30 privilege removals survive signed application roundtrip',aclWitnessSql(false));
  const signedData=data(),signedCatalog=catalog(),evidence=op("select jsonb_build_array((select jsonb_agg(to_jsonb(t) order by request_id) from ga_private.rm_min_commands t),(select jsonb_agg(to_jsonb(t) order by request_id) from ga_private.rm_min_suggestion_receipts t));");
  denied('composed inverse holds actual signed evidence','postgres',marker+finalExecutable.i,/RM_PACKAGE_INVERSE_NONEMPTY/);
  assert.equal(data(),signedData);assert.equal(catalog(),signedCatalog);
  assert.equal(op("select jsonb_build_array((select jsonb_agg(to_jsonb(t) order by request_id) from ga_private.rm_min_commands t),(select jsonb_agg(to_jsonb(t) order by request_id) from ga_private.rm_min_suggestion_receipts t));"),evidence);
  console.log(JSON.stringify({status:'PASS_FINAL_COMBINED_FIXTURE',composedInstallation:true,signedRoundtrip:true,nativeSafety:true,legacyReplacements:4,privilegeRemovals:30,nonemptyInverseHeld:true,privateBytesBound:false,semanticWriterClosure:false,productionQualified:false,installationAuthorized:false,activationAuthorized:false}));
 }finally{
  try{if(created)docker(['rm','-f',db]);}
  finally{if(networkCreated)docker(['network','rm',network]);}
 }`);
let ext=exact(final,"import {descriptors} from '../minimum-privilege-scope/acceptance.mjs';",
 "import {descriptors} from '../minimum-privilege-scope/acceptance.mjs';\nimport {qualifyPackage} from '../private-package-successor/fixture.mjs';\nimport {composeDraft} from '../private-package-successor/compose.mjs';");
ext=exact(ext,'export function qualifyFinalFixture(','export async function qualifyFinalFixture(');
ext=exact(ext,' return executable;',` await qualifyPackage({draft,op,denied,marker,catalog,data,expectedCatalog,expectedData});
 const composed=await composeDraft(draft,'fixture');
 assert.equal(composed.manifest.installationAuthorized,false);
 console.log('Combined composed forward SHA-256: '+composed.manifest.forward);
 return fixtureExecutable(composed);`);
let app=exact(signed,'/^rm-app-contract-[a-f0-9]{16}$/','/^rm-managed-[a-f0-9]{16}$/');
app=exact(app,"assert.equal(op(\"select count(*) from ga_private.rm_min_suggestion_receipts;\"),'2');","assert.equal(op(\"select count(*) from ga_private.rm_min_suggestion_receipts;\"),'0');");
app=exact(app,"  cases.signedOwnerBoundary=true;",`  cases.signedOwnerBoundary=true;
  // New native probe only: no pre-existing row is edited. Exercise the
  // installed native RPC and both exact legacy session replacements.
  const native=id(960),day='2099-03-01';
  op('insert into public.roadmap_tasks(id,user_id,title,kind,tags,parent_id) values('+[lit(native),lit(a),lit('Combined native probe'),lit('task'),"array['dx']",lit(id(1))].join(',')+');');
  const nativeBefore=good(await rpc('ga_roadmap_minimum_snapshot',{},wfToken)).tasks.find(t=>t.id===native);
  assert.ok(nativeBefore);
  const change={id:native,expected_updated_at:nativeBefore.updated_at,patch:{title:'Combined native edited'}};
  rejected(await rpc('ga_roadmap_native_patch',{p_changes:[change]},otherToken));
  assert.equal(good(await rpc('ga_roadmap_native_patch',{p_changes:[change]},wfToken))[0].id,native);
  rejected(await rpc('ga_roadmap_native_patch',{p_changes:[change]},wfToken));
  const session={p_task_id:native,p_day_key:day,p_source:'combined-fixture'};
  rejected(await rpc('roadmap_start_session',session,otherToken));
  const sessionId=good(await rpc('roadmap_start_session',session,wfToken));
  assert.equal(good(await rpc('roadmap_complete_session',{...session,p_duration:3,p_feedback:{fixture:true},p_verification:'manual'},wfToken)),sessionId);
  const ledger=rows('public.roadmap_study_sessions','id='+lit(sessionId));
  assert.equal(ledger.length,1);assert.equal(ledger[0].user_id,a);assert.equal(ledger[0].task_id,native);assert.ok(ledger[0].completed_at);
  cases.signedNativePatchAndStudySession=true;`);
app=exact(app,"   await page.reload();await box(task).waitFor();assert.equal(await box(task).getAttribute('aria-pressed'),'false');",`   await page.reload();await box(task).waitFor();assert.equal(await box(task).getAttribute('aria-pressed'),'false');
   // Use the exact R072 security-invoker view with a future reminder and a
   // completed occurrence. No scheduler, conditions or actual delivery.
   const sourceKey=JSON.stringify([board,item,sub]),reminder=id(970+i),foreignReminder=id(980+i);
   op('insert into public.akatsuki_tasks(id,user_id,source_app,source_task_id,title) values ('+
    [lit(reminder),lit(a),lit('wf'),lit(sourceKey),lit(title)].join(',')+'),('+
    [lit(foreignReminder),lit(b),lit('wf'),lit(sourceKey),lit('Foreign reminder')].join(',')+');');
   op('insert into public.akatsuki_broadcasts(id,user_id,task_id,title,state,show_at,done_at,updated_at) values ('+
    [lit(id(990+i)),lit(a),lit(reminder),lit(title),lit('scheduled'),"now()+interval '1 day'",'null','now()'].join(',')+'),('+
    [lit(id(994+i)),lit(a),lit(reminder),lit(title),lit('done'),"now()-interval '1 day'","now()-interval '1 day'","now()-interval '1 day'"].join(',')+');');
   const reminderBefore=rows('public.akatsuki_broadcasts','task_id='+lit(reminder));
   const reminderRead=await fetch(origin+'/akatsuki_task_status?source_app=eq.wf&source_task_id=eq.'+encodeURIComponent(sourceKey),{headers:{authorization:'Bearer '+otherToken}});
   const otherReminders=await reminderRead.json();assert.equal(reminderRead.status,200,JSON.stringify(otherReminders));assert.equal(otherReminders.length,1);assert.equal(otherReminders[0].id,foreignReminder);
   await page.getByRole('button',{name:'Reminder schedule and status for '+title,exact:true}).click();
   await page.getByTestId('source-reminder-status').filter({hasText:'Last reminder result: done'}).waitFor();
   assert.equal(await box(task).getAttribute('aria-pressed'),'false');
   await click('Close reminder');`);
app=exact(app,"   assert.equal(commands().length,1);assert.equal(sourceEvents().length,2);assert.equal(journalRows().length,2);",`   assert.equal(commands().length,1);assert.equal(sourceEvents().length,2);assert.equal(journalRows().length,2);
   assert.deepEqual(rows('public.akatsuki_broadcasts','task_id='+lit(reminder)),reminderBefore);
   cases.sourcePinnedReadOnlyReminderSeparate=true;`);
try{
 await writeFile(corePath,next,{flag:'wx',mode:0o600});
 await writeFile(finalPath,ext,{flag:'wx',mode:0o600});
 await writeFile(signedPath,app,{flag:'wx',mode:0o600});
 for(const file of [corePath,finalPath,signedPath])execFileSync(process.execPath,['--check',file],{stdio:'inherit'});
 execFileSync(process.execPath,[corePath,'--disposable-only','--observed-profile'],{stdio:'inherit',timeout:720000});
}finally{for(const file of [corePath,finalPath,signedPath])await rm(file,{force:true})}
