// Only called from the exact copied managed-profile fixture on owned,
 // network-isolated PostgreSQL. No local private draft or hosted input.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {composeDraft} from './compose.mjs';
import {fixtureExecutable} from '../minimum-closure/final-qualification.mjs';
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const exact=(s,a,b)=>{assert.equal(s.split(a).length,2,'Fixture anchor '+a);return s.replace(a,()=>b)};
const lit=s=>"'"+String(s).replaceAll("'","''")+"'";
export async function answerSetup(root,a){
 const source=await readFile(join(root,'platform/tests/roadmap-records-fixture.sql'),'utf8');
 assert.equal(blob(source),'1ab88d83f07de640f30c8eb1b2589935df0dddec');
 const start=source.indexOf('create table public.roadmap_suggestion_answers ('),end=source.indexOf('\n);',start);
 assert.ok(start>=0&&end>start);
 const table=source.slice(start,end+3),lines=source.split('\n').filter(l=>
  (/^(alter table public\.roadmap_suggestion_answers |grant all on public\.roadmap_suggestion_answers |create policy .* on public\.roadmap_suggestion_answers |grant all on sequence public\.roadmap_suggestion_answers_id_seq )/.test(l))&&!l.toLowerCase().includes('references auth.users'));
 assert.equal(lines.length,6);assert.ok(lines.every(l=>l.endsWith(';')));
 return table+'\n'+lines.join('\n')+"\ninsert into public.roadmap_suggestion_answers(user_id,seq,suggestion_id,from_app,action,reason) values("+lit(a)+",123,'prior-synthetic-suggestion','rm','skip','Retain prior answer');";
}
export async function qualifyPackage({draft,op,denied,marker,catalog,data,expectedCatalog,expectedData}){
 const before=op("select jsonb_build_array((select jsonb_agg(to_jsonb(t) order by id) from public.roadmap_suggestion_answers t),(select jsonb_build_array(last_value,is_called) from public.roadmap_suggestion_answers_id_seq));");
 const unchanged=()=>{assert.equal(catalog(),expectedCatalog);assert.equal(data(),expectedData);
  assert.equal(op("select jsonb_build_array((select jsonb_agg(to_jsonb(t) order by id) from public.roadmap_suggestion_answers t),(select jsonb_build_array(last_value,is_called) from public.roadmap_suggestion_answers_id_seq));"),before)};
 const composed=await composeDraft(draft,'fixture');
 assert.equal(composed.manifest.installationAuthorized,false);assert.equal(composed.manifest.entryRefusalRetained,true);
 denied('successor review refuses forward execution','postgres',marker+composed.f,/RM_A5C_REVIEW_ONLY_NOT_APPROVED/);unchanged();
 const exec=fixtureExecutable(composed);
 op(marker+exact(exec.f,'\ncommit;\n','\nrollback;\n'));unchanged();
 console.log('PASS composed transaction rollback preserves previous catalog and rows');
 // Deliberately broaden an exposed grant after the exact forward stages.
 // The postcondition must reject the new privilege, not a generic error.
 const bad=exact(exec.f,'do $rm_pkg_installed$ begin\n',`grant rm_min_writer to postgres with set true, inherit false granted by postgres;
set local role rm_min_writer;
grant execute on function public.ga_roadmap_action_context(uuid) to cp_excel_owner;
reset role;
revoke rm_min_writer from postgres granted by postgres;
do $rm_pkg_installed$ begin
`);
 denied('successor rejects unexpected new RPC grant','postgres',marker+bad,/RM_PACKAGE_ROUTINE_ACL/);unchanged();
 const altered=exact(exec.f,'do $rm_pkg_after$ declare actual jsonb;',`grant select on public.roadmap_suggestion_answers to cp_excel_owner;
do $rm_pkg_after$ declare actual jsonb;`);
 denied('successor rejects unrelated ACL changes','postgres',marker+altered,/RM_PACKAGE_UNRELATED_METADATA_DRIFT/);unchanged();
 op(marker+exec.f);assert.equal(data(),expectedData);
 assert.equal(op("select count(*) from ga_private.rm_min_commands;"),'0');
 assert.equal(op("select count(*) from ga_private.rm_min_suggestion_receipts;"),'0');
 const installed=catalog();
 denied('successor review refuses inverse execution','postgres',marker+composed.i,/RM_A5C_REVIEW_ONLY_NOT_APPROVED/);assert.equal(catalog(),installed);
 // Seed nonempty evidence inside the attempted inverse transaction. It must
 // refuse before dropping any object and leave the committed empty state.
 const seed=`insert into ga_private.rm_min_roots(owner_id,root_id,before_image)
 select user_id,id,to_jsonb(t) from public.roadmap_tasks t where parent_id is null and kind='group' limit 1;
do $seed$ declare r ga_private.rm_min_roots;begin
 select * into strict r from ga_private.rm_min_roots;
 insert into ga_private.rm_min_sources(id,owner_id,address,root_id,first_seq,creation_review,enabled)
 values('a5c90000-0000-4000-8000-000000000001',r.owner_id,'{"board_id":"synthetic-nonempty","item_key":"app:synthetic","sub_id":"1"}',r.root_id,900001,'synthetic retained',true);
 insert into ga_private.rm_min_commands(owner_id,request_id,source_id,task_id,base_seq,kind,address,payload)
 values(r.owner_id,'a5c90000-0000-4000-8000-000000000002','a5c90000-0000-4000-8000-000000000001',r.root_id,900001,'task.done',
 '{"board_id":"synthetic-nonempty","item_key":"app:synthetic","sub_id":"1"}','{}');
 insert into ga_private.rm_min_suggestion_receipts(owner_id,request_id,suggestion_id,command_seq,kind,outcome)
 values(r.owner_id,'a5c90000-0000-4000-8000-000000000002','synthetic-receipt',900002,'task.done','recorded');
end $seed$;
`;
 denied('successor inverse refuses admitted command and receipt evidence','postgres',marker+exact(exec.i,'do $rm_pkg_empty$ begin\n',seed+'do $rm_pkg_empty$ begin\n'),/RM_PACKAGE_INVERSE_NONEMPTY/);
 assert.equal(catalog(),installed);assert.equal(op('select count(*) from ga_private.rm_min_commands;'),'0');assert.equal(data(),expectedData);
 op(marker+exec.i);unchanged();
 console.log(JSON.stringify({status:'PASS_PRIVATE_PACKAGE_SUCCESSOR_FIXTURE',originalGuardRetained:true,
  completeComposedCommit:true,exactEmptyInverse:true,oldRowsAndSequencesPreserved:true,unrelatedCatalogDriftDenied:true,
  newAclDriftDenied:true,nonemptyEvidenceHeld:true,privateBytesBound:false,productionQualified:false,installationAuthorized:false}));
}
