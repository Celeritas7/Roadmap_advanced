// Synthetic dependencies only. This is not a hosted catalog or installer.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {join,resolve} from 'node:path';
import {answerSetup} from '../private-package-successor/fixture.mjs';
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const lit=s=>"'"+String(s).replaceAll("'","''")+"'";
const json=v=>lit(JSON.stringify(v))+'::jsonb';
function excerpt(s,marker,kind){
 const start=s.indexOf(marker);
 assert.ok(start>=0&&s.indexOf(marker,start+marker.length)===-1,marker);
 const end=kind==='routine'?s.indexOf('$$;',s.indexOf('as $$',start)+5)+3:
  kind==='table'?s.indexOf('\n);',start)+3:s.indexOf(';',start)+1;
 assert.ok(end>start,marker);return s.slice(start,end);
}
export async function callerSetup(root,a,b){
 const ar=resolve(process.env.RM_A5C_AKATSUKI_ROOT??'missing');
 assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:ar,encoding:'utf8'}).trim(),'902a6670676db8ae1cad282cb81f1ad83373038c');
 async function source(file,expected){
  const s=await readFile(join(ar,'sql',file),'utf8');assert.equal(blob(s),expected,file);return s;
 }
 const schema=await source('akatsuki_schema_R001.sql','00410540d886190ab73540184e6beae329a6badc');
 const hub=await source('akatsuki_hub_hardening_R017.sql','f4d5ea846b64b7fbd097cd4e1eeda0e29c0cff7b');
 const task=await source('akatsuki_tasks_R068.sql','f08481b747ff3aece316f6cc50325a9a3a433d6d');
 const status=await source('akatsuki_conditions_status_R072.sql','b3c66423fcb3aa9299d1b424c011bd63ffcf74b8');
 // The core already installed the original consume/replies, WF entries,
 // suggestion rows and session functions. Never recreate or overwrite them.
 const records=await readFile(join(root,'platform/tests/roadmap-records-fixture.sql'),'utf8');
 assert.equal(blob(records),'1ab88d83f07de640f30c8eb1b2589935df0dddec');
 // The real App load includes settings, roles and role locations. Reuse
 // their exact legacy source shapes rather than mocking a successful read.
 const settingsTables=['roadmap_user_settings','roadmap_roles','roadmap_role_locations'];
 const settings=[...settingsTables.map(n=>excerpt(records,'create table public.'+n+' (','table'))];
 for(const line of records.split('\n')){
  if(settingsTables.some(n=>line.startsWith('alter table public.'+n+' ')||
   line.startsWith('grant all on public.'+n+' ')||
   (line.startsWith('create policy ')&&line.includes(' on public.'+n+' '))||
   (line.startsWith('create trigger ')&&line.includes(' on public.'+n+' ')))){
   if(line.toLowerCase().includes('references auth.users'))continue;
   assert.ok(line.endsWith(';'));settings.push(line);
  }
 }
 const statements=[await answerSetup(root,a),...settings,
  excerpt(schema,'create table if not exists akatsuki_apps (','table'),
  excerpt(schema,'create table if not exists akatsuki_routes (','table'),
  excerpt(schema,'create or replace view akatsuki_docs ','statement'),
  excerpt(hub,'create function akatsuki_publish(','routine'),
  excerpt(hub,'create or replace function akatsuki_defer(','routine'),
  `alter table public.akatsuki_apps enable row level security;
create policy akatsuki_apps_owner on public.akatsuki_apps for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
alter table public.akatsuki_routes enable row level security;
create policy akatsuki_routes_owner on public.akatsuki_routes for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy entries_insert_own on public.weekly_focus_entries for insert to authenticated with check(user_id=auth.uid());
create policy entries_update_own on public.weekly_focus_entries for update to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
grant insert,update on public.weekly_focus_entries to authenticated;
grant select on public.akatsuki_docs to authenticated;`];
 for(const actor of [a,b])statements.push(`insert into public.akatsuki_apps(user_id,id,name,pattern,emits,accepts) values
 (${lit(actor)},'rm','Synthetic Roadmap','stream',array['task.done','task.skipped'],array['task.upsert']),
 (${lit(actor)},'wf','Synthetic Weekly Focus','stream',array['task.upsert'],array['task.done','task.skipped']);
 insert into public.akatsuki_routes(user_id,from_app,to_app,kind,state) values
 (${lit(actor)},'wf','rm','task.upsert','live'),(${lit(actor)},'rm','wf','task.done','live'),(${lit(actor)},'rm','wf','task.skipped','live');
 insert into public.akatsuki_vocab(user_id,ns,id,schema,meta) values
 (${lit(actor)},'kind','task.upsert',${json({required:['title']})},'{}'),
 (${lit(actor)},'kind','task.done',${json({required:['board_id','item_key','sub_id','at']})},${json({closed_statuses:['applied','already','unknown']})}),
 (${lit(actor)},'kind','task.skipped',${json({required:['board_id','item_key','sub_id','reason','at']})},${json({closed_statuses:['applied','already','unknown']})});`);
 // Source-pinned R072 status view, not the scheduling engine. The two
 // broadcast relations are deliberately minimal synthetic read dependencies.
 // No due-time eligibility is simulated: NULL outer-join rows return NULL;
 // the stub throws if any actual occurrence reaches eligibility evaluation.
 const authFK=' references auth.users(id) on delete cascade';
 const taskTable=excerpt(task,'create table public.akatsuki_tasks (','table');
 assert.equal(taskTable.split(authFK).length,2);
 statements.push(taskTable.replace(authFK,''),
  `create table public.akatsuki_broadcasts(id uuid primary key,user_id uuid not null,task_id uuid not null,title text,state text,show_at timestamptz,snoozed_until timestamptz,done_at timestamptz,created_at timestamptz default now(),updated_at timestamptz default now());
create table public.akatsuki_broadcast_rules(id uuid primary key,user_id uuid not null,task_id uuid not null,title text,state text,updated_at timestamptz default now());
create function public.akatsuki_broadcast_eligible(uuid) returns boolean language plpgsql strict set search_path='' as $$begin raise exception 'FIXTURE_DUE_CONDITIONS_NOT_QUALIFIED';end $$;`);
 for(const name of ['akatsuki_tasks','akatsuki_broadcasts','akatsuki_broadcast_rules'])statements.push(
  'alter table public.'+name+' enable row level security;',
  'create policy combined_owner_read on public.'+name+' for select to authenticated using(user_id=(select auth.uid()));',
  'revoke all on public.'+name+' from anon,authenticated;grant select on public.'+name+' to authenticated;');
 statements.push(excerpt(status,'create or replace view public.akatsuki_task_status ','statement'),
  'revoke all on public.akatsuki_task_status from anon,authenticated;grant select on public.akatsuki_task_status to authenticated;',
  "select setval('public.akatsuki_seq',10000,true);");
 return statements.join('\n');
}
