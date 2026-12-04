// Read the exact reviewed companion bytes; generate only disposable SQL.
// No hosted target, executor, admission utility or moving-main substitution.
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
export const companionPin='d11e95ea77c42dfb2ef7e83ae17d1e4f3e387e8a';
export const changedSignatures=Object.freeze([
 'public.ga_roadmap_receive_task(jsonb,jsonb,bigint)',
 'public.ga_roadmap_receive_task_event(bigint)',
 'public.ga_roadmap_ack_task_event(bigint)'
]);
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
function replace(s,a,b){assert.equal(s.split(a).length,2,'Expected one exact reviewed receiver anchor');return s.replace(a,()=>b)}
function body(s,name){
 const start=s.indexOf('function public.'+name+'(');
 assert.ok(start>=0);const open=s.indexOf('as $$',start),end=s.indexOf('$$;',open+5);
 assert.ok(open>start&&end>open);return s.slice(open+5,end);
}
function quote(s,tag){assert.ok(!s.includes('$'+tag+'$'));return '$'+tag+'$'+s+'$'+tag+'$'}
export async function renderProspectivePrototype(checkout){
 const root=resolve(checkout);
 assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),companionPin);
 const read=async(name,sha)=>{const s=await readFile(join(root,'platform/operations/general-apps',name),'utf8');assert.equal(blob(s),sha);return s};
 const c19=await read('19_roadmap_completion_replies.sql','aa67457e2234a95e636bca466d5ac7eba9ade116');
 const c21=await read('21b_roadmap_mirror_audio_compatibility.sql','7db520fbf97629ae2981243d2924e752517d8ab2');
 const before=[body(c19,'ga_roadmap_receive_task'),body(c21,'ga_roadmap_receive_task_event'),body(c21,'ga_roadmap_ack_task_event')];
 let receive=replace(before[0],' replayed boolean;pair_exists boolean;rows', ' reviewed ga_private.rm_a5b_event_permits;\n replayed boolean;pair_exists boolean;rows');
 receive=replace(receive,' -- Existing mirrors must have reviewed pair evidence; never match titles or guess owners.',
  ' reviewed:=ga_private.rm_a5b_reviewed_event(actor,p_seq,p_address,p_payload);\n -- Original owner-wide refusal remains unless this one exact prospective event is reviewed.');
 receive=replace(receive," if exists(select from public.roadmap_tasks t where t.user_id=actor and coalesce(t.tags,'{}')&&array['wf','orphaned','wf-orphan']",
  " if reviewed.owner_id is null and exists(select from public.roadmap_tasks t where t.user_id=actor and coalesce(t.tags,'{}')&&array['wf','orphaned','wf-orphan']");
 const start=receive.indexOf('  if not was_deleted then\n   label:=');
 const end=receive.indexOf('  insert into ga_private.roadmap_mirror_pairs',start);
 assert.ok(start>0&&end>start);
 const oldFolder=receive.slice(start,end);
 const scopedFolder=`  if reviewed.owner_id is not null then
   if was_deleted then raise exception 'RM_A5B_DELETION_NOT_IN_PILOT' using errcode='40001';end if;
   folder_identity:=reviewed.root_id;
   if reviewed.mode='legacy' then
    -- First REAL future event establishes a prospective pair to the existing
    -- authoritative task. No historical pair/receipt is seeded.
    task_identity:=reviewed.legacy_task_id;
   else
    if (select count(*) from public.roadmap_tasks where user_id=actor)+1>5000 then
     raise exception 'mirror task capacity requires review' using errcode='22023';end if;
    task_identity:=gen_random_uuid();
    ignored:=ga_private.insert_roadmap_created_task(actor,task_identity,task_identity,folder_identity,title_value,'task',array['wf',project_value]);
   end if;
  else
`+oldFolder+'  end if;\n';
 receive=replace(receive,oldFolder,scopedFolder);
 let wrapper=replace(before[1],'evidence jsonb;result jsonb;begin','evidence jsonb;result jsonb;reviewed ga_private.rm_a5b_event_permits;begin');
 wrapper=replace(wrapper,' perform ga_private.rm_a3b_require_existing_pair(actor,event.src_addr);',
  ` reviewed:=ga_private.rm_a5b_reviewed_event(actor,event.seq,event.src_addr,event.payload);
 if reviewed.owner_id is null or reviewed.mode<>'legacy' or exists(
  select from ga_private.roadmap_mirror_pairs p where p.auth_user_id=actor and p.address_hash=md5(event.src_addr::text))
 then perform ga_private.rm_a3b_require_existing_pair(actor,event.src_addr);end if;`);
 const ack=replace(before[2],
  ' event:=ga_private.roadmap_hub_event(actor,p_seq);evidence:=ga_private.roadmap_hub_evidence(event);',
  ' event:=ga_private.roadmap_hub_event(actor,p_seq);evidence:=ga_private.roadmap_hub_evidence(event);\n perform ga_private.rm_a5b_reviewed_event(actor,event.seq,event.src_addr,event.payload);');
 const after=[receive,wrapper,ack];
 // Only prosrc changes. OIDs, ACL, parameter names/types, owners, defaults,
 // security-definer configuration and all historical C3C routines stay exact.
 const entries=changedSignatures.map((s,i)=>'('+JSON.stringify(s).replace(/^"|"$/g,"'")+','+quote(before[i],'old'+i)+','+quote(after[i],'new'+i)+')').join(',\n');
 return (await readFile(new URL('./prototype.sql',import.meta.url),'utf8'))+
 `\ndo $patch$ declare e record;p pg_proc;q pg_proc;ddl text;meta jsonb;begin
 for e in select * from (values
`+entries+`
 ) v(signature,old_body,new_body) loop
  select * into p from pg_proc where oid=to_regprocedure(e.signature);
  if not found or replace(p.prosrc,chr(13),'') is distinct from e.old_body
   or p.prokind<>'f' or not p.prosecdef or pg_get_userbyid(p.proowner)<>'postgres'
   or p.proconfig is distinct from array['search_path=""','TimeZone=UTC']
  then raise exception 'RM_A5B_PROSPECTIVE_SOURCE_DRIFT: %',e.signature;end if;
  ddl:=pg_get_functiondef(p.oid);meta:=to_jsonb(p)-'prosrc';
  if length(ddl)-length(replace(ddl,p.prosrc,''))<>length(p.prosrc)
  then raise exception 'RM_A5B_PROSPECTIVE_BODY_NOT_UNIQUE';end if;
  execute replace(ddl,p.prosrc,e.new_body);
  select * into q from pg_proc where oid=to_regprocedure(e.signature);
  if (to_jsonb(q)-'prosrc') is distinct from meta or q.prosrc is distinct from e.new_body
  then raise exception 'RM_A5B_PROSPECTIVE_ROUTINE_DRIFT';end if;
 end loop;
end $patch$;
commit;
`;
}
