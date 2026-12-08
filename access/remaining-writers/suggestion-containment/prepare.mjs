// Prepare the scoped fence only inside the exact synthetic predecessor.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
async function pinned(path,sha){const s=await readFile(new URL(path,import.meta.url),'utf8');assert.equal(blob(s),sha,path);return s;}
const checked=await pinned('../../checked-actions/component.sql','2d568b450312753b208ec0b241146dcb31a85766');
const server=await pinned('../server-journal/component.sql','8e536283c40f733b8c2f14518c6c661a588511bd');
const suggestion=await pinned('../../akatsuki-compatibility/component.sql','18751ed33970efee61a98ff528bd6702914935d4');
function extract(source,name,tag){
 const re=new RegExp('create (?:or replace )?function '+name.replaceAll('.','\\.')+'\\([\\s\\S]*? as \\$'+tag+'\\$([\\s\\S]*?)\\$'+tag+'\\$;','g');
 const matches=[...source.matchAll(re)];assert.equal(matches.length,1,name);return {sql:matches[0][0],body:matches[0][1]};
}
const original=extract(checked,'ga_private.rm_min_command_guard','command_guard');
const journal=extract(server,'ga_private.rm_min_command_journal','journal');
const confirm=extract(suggestion,'public.ga_roadmap_confirm_action_suggestion','confirm');
const anchor="  select * into s from ga_private.rm_min_sources where owner_id=actor and id=c.source_id and enabled;";
assert.equal(original.sql.split(anchor).length,2);
const modified=original.sql.replace('create function','create or replace function').replace(anchor,
 "  -- Never adopt or overwrite a pre-existing log at a newly allocated checked command seq.\n"+
 "  if exists(select from public.roadmap_suggestion_answers h where h.user_id=actor and h.seq=p_new.seq) then return 0;end if;\n"+anchor);
const newGuard=extract(modified,'ga_private.rm_min_command_guard','command_guard');
const component=await readFile(new URL('./component.sql',import.meta.url),'utf8');
const functionSpecs=[
 ['ga_private.rm_min_suggestion_class','uuid,text,uuid,jsonb','class'],
 ['ga_private.rm_min_answer_class','uuid,text,bigint','class'],
 ['ga_private.rm_min_ordinary_answer_event','uuid,text,bigint,text,text,text,text','event'],
 ['ga_private.rm_min_suggestion_checked_effect','uuid,text,text,timestamptz,bigint,text,text','effect'],
 ['ga_private.rm_min_suggestion_statement_lock','','lock'],
 ['ga_private.rm_min_suggestion_row_fence','','fence'],
 ['ga_private.rm_min_suggestion_answer_fence','','fence']
];
const triggers=[
 ['roadmap_suggestions','rm_min_suggestion_lock','rm_min_suggestion_statement_lock',30],
 ['roadmap_suggestions','rm_min_suggestion_rows','rm_min_suggestion_row_fence',29],
 ['roadmap_suggestions','rm_min_suggestion_no_truncate','rm_min_suggestion_row_fence',34],
 ['roadmap_suggestion_answers','rm_min_answer_lock','rm_min_suggestion_statement_lock',30],
 ['roadmap_suggestion_answers','rm_min_answer_rows','rm_min_suggestion_answer_fence',29],
 ['roadmap_suggestion_answers','rm_min_answer_no_truncate','rm_min_suggestion_answer_fence',34]
];
const priorCheck=(sig,owner,body)=>"if not exists(select from pg_proc where oid=to_regprocedure('"+sig+"') and proowner='"+owner+"'::regrole and prosrc=$pin$"+body+"$pin$) then raise exception 'RM_SUGGESTION_FENCE_SOURCE_DRIFT';end if;";
const gate=[
 "if current_database()<>'rm_min_fixture' or current_user<>'postgres' or session_user<>'postgres'",
 " or current_setting('server_version_num')::int<>170006",
 " or current_setting('rm_suggestion_containment.fixture',true) is distinct from 'synthetic-only'",
 " or to_regclass('ga_private.rm_min_commands') is null or to_regclass('ga_private.rm_min_suggestion_receipts') is null",
 " or to_regclass('ga_private.rm_wf_server_receipts') is null",
 " or exists(select from ga_private.rm_min_commands) or exists(select from ga_private.rm_min_suggestion_receipts) or exists(select from ga_private.rm_wf_server_receipts)",
 " or pg_has_role('postgres','rm_min_writer','SET') or pg_has_role('postgres','rm_min_writer','USAGE')",
 " then raise exception 'RM_SUGGESTION_FENCE_DISPOSABLE_ONLY';end if;"
].join('\n');
const guardSig='ga_private.rm_min_command_guard(text,public.akatsuki_requests,public.akatsuki_requests)';
const checks=(inverse)=>[
 gate,
 priorCheck(guardSig,'postgres',inverse?newGuard.body:original.body),
 priorCheck('ga_private.rm_min_command_journal(uuid,public.akatsuki_requests)','postgres',journal.body),
 priorCheck('public.ga_roadmap_confirm_action_suggestion(uuid,jsonb)','rm_min_writer',confirm.body),
 "if not exists(select from pg_proc where oid=to_regprocedure('"+guardSig+"') and prosecdef and proconfig=array['search_path=\"\"']::text[]) then raise exception 'RM_SUGGESTION_FENCE_AUTHORITY_DRIFT';end if;",
 ...functionSpecs.map(([name,args,tag])=>inverse?priorCheck(name+'('+args+')','postgres',extract(component,name,tag).body):
 "if to_regprocedure('"+name+'('+args+")') is not null then raise exception 'RM_SUGGESTION_FENCE_OBJECT_COLLISION';end if;"),
 ...triggers.map(([table,name,fn,type])=>"if "+(inverse?'not ':'')+"exists(select from pg_trigger where tgrelid='public."+table+"'::regclass and tgname='"+name+"'"+
  (inverse?" and tgfoid='ga_private."+fn+"()'::regprocedure and tgtype="+type+" and tgenabled='A' and not tgisinternal":"")+
  ") then raise exception 'RM_SUGGESTION_FENCE_TRIGGER_DRIFT';end if;")
].join('\n');
function wrap(body,inverse){
 return ["begin;","set local search_path='';","set local lock_timeout='3s';","set local statement_timeout='30s';",
 "lock table public.akatsuki_requests,public.roadmap_suggestions,public.roadmap_suggestion_answers in access exclusive mode;",
 "do $guard$ begin",checks(inverse),"end $guard$;",body,"commit;"].join('\n');
}
export const fenceForward=()=>wrap(component+'\n'+modified,false);
// Synthetic pre-admission inverse only. Never remove protection after
// any checked command/receipt exists; no table or row is dropped.
export const fenceInverse=()=>wrap([
 original.sql.replace('create function','create or replace function'),
 ...triggers.map(([table,name])=>'drop trigger '+name+' on public.'+table+' restrict;'),
 ...functionSpecs.slice().reverse().map(([name,args])=>'drop function '+name+'('+args+') restrict;')
].join('\n'),true);
export const fenceWitnessSql="select jsonb_build_object('routines',(select coalesce(jsonb_agg(to_jsonb(p) order by p.oid),'[]') from pg_proc p where p.oid=to_regprocedure('"+guardSig+"') or p.proname in ("+
 functionSpecs.map(x=>"'"+x[0].split('.')[1]+"'").join(',')+")),'triggers',(select coalesce(jsonb_agg(jsonb_build_array(t.tgrelid,t.tgname,t.tgfoid,t.tgtype,t.tgenabled,pg_get_triggerdef(t.oid)) order by t.tgrelid,t.tgname),'[]') from pg_trigger t where t.tgname in ("+
 triggers.map(x=>"'"+x[1]+"'").join(',')+")));";
