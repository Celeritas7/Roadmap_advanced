// Exact-source session body changes; callable metadata must stay unchanged.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {join,resolve} from 'node:path';
const hash=s=>createHash('sha256').update(s).digest('hex');
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const quote=s=>"'"+s.replaceAll("'","''")+"'";
const change=(s,a,b)=>{assert.equal(s.split(a).length,2,'Exact session anchor drift: '+a);return s.replace(a,()=>b)};
export async function nativeSafetySql(context){
 const root=resolve(context.commonplaceRoot);
 assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),'d11e95ea77c42dfb2ef7e83ae17d1e4f3e387e8a');
 const source=await readFile(join(root,'platform/tests/shared-access-fixture.sql'),'utf8');
 assert.equal(blob(source),'b58d40ed1a0b15c791a9b6c7ecf7fd4e1cc124a1');
 const gate="  if not ga_private.rm_native_actor_ok() then raise exception 'RM_NATIVE_ACTOR_DENIED' using errcode='42501'; end if;\n";
 const noRow="  if v_id is null then raise exception 'RM_NATIVE_SESSION_OWNER_REQUIRED' using errcode='42501'; end if;\n";
 const plans=[
  ['roadmap_start_session','uuid,text,text',body=>{
   let s=change(body,'begin\n','begin\n'+gate+
    "  if not exists(select from public.roadmap_tasks t where t.id=p_task_id and t.user_id=auth.uid()) then raise exception 'RM_NATIVE_SESSION_TASK_REQUIRED' using errcode='42501'; end if;\n");
   s=change(s,'    set started_at = coalesce(roadmap_study_sessions.started_at, now())\n','    set started_at = coalesce(roadmap_study_sessions.started_at, now())\n    where roadmap_study_sessions.user_id=auth.uid()\n');
   return change(s,'  return v_id;',noRow+'  return v_id;');
  }],
  ['roadmap_complete_session','uuid,text,text,integer,jsonb,text',body=>{
   let s=change(body,'begin\n','begin\n'+gate);
   s=change(s,' or roadmap_study_sessions.user_id is null','');
   return change(s,'  return v_id;',noRow+'  return v_id;');
  }]
 ].map(([name,args,transform])=>{
  const marker='CREATE OR REPLACE FUNCTION public.'+name+'(';
  const start=source.indexOf(marker);assert.ok(start>=0&&source.indexOf(marker,start+1)===-1);
  const delimiter='AS $function$';
  const open=source.indexOf(delimiter,start),end=source.indexOf('$function$',open+delimiter.length);
  assert.ok(open>start&&end>open);
  const body=source.slice(open+delimiter.length,end),next=transform(body);
  return {signature:'public.'+name+'('+args+')',body,next};
 });
 const values=plans.map(p=>'('+[quote(p.signature),quote(p.body),quote(p.next)].join(',')+')').join(',\n');
 const rewrite="\ndo $rewrite$ declare r record;p pg_proc;q pg_proc;ddl text;meta jsonb;\n"+
 "begin\n for r in select * from (values\n"+values+"\n ) v(signature,before_body,after_body) loop\n"+
 "  select * into p from pg_proc where oid=to_regprocedure(r.signature);\n"+
 "  if not found or p.prosrc is distinct from r.before_body or pg_get_userbyid(p.proowner)<>'postgres'"+
 " or not p.prosecdef or p.prokind<>'f' or p.provolatile<>'v' or p.procost<>100 or p.prorows<>0 or p.prosupport<>0 or p.proparallel<>'u'"+
 " then raise exception 'RM_NATIVE_SESSION_SOURCE_DRIFT: %',r.signature;end if;\n"+
 "  ddl:=pg_get_functiondef(p.oid);meta:=to_jsonb(p)-'prosrc';\n"+
 "  if length(ddl)-length(replace(ddl,p.prosrc,''))<>length(p.prosrc) then raise exception 'RM_NATIVE_SESSION_BODY_AMBIGUOUS';end if;\n"+
 "  execute replace(ddl,p.prosrc,r.after_body);\n"+
 "  select * into q from pg_proc where oid=p.oid;\n"+
 "  if (to_jsonb(q)-'prosrc') is distinct from meta or q.prosrc is distinct from r.after_body then raise exception 'RM_NATIVE_SESSION_METADATA_DRIFT: %',r.signature;end if;\n"+
 " end loop;\nend $rewrite$;\ncommit;\n";
 return {sql:(await readFile(new URL('./native-safety-fixture.sql',import.meta.url),'utf8'))+rewrite,
  source:'b58d40ed1a0b15c791a9b6c7ecf7fd4e1cc124a1',
  routines:plans.map(p=>({signature:p.signature,before:hash(p.body),after:hash(p.next)}))};
}
