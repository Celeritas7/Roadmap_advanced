// Exact predecessor bytes; disposable fixture SQL only.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {renderProspectivePrototype,changedSignatures} from '../mirror-compatibility/prepare.mjs';
export const predecessorPins=Object.freeze({
 'mirror-compatibility/prepare.mjs':'df84bc3fe7be15ac6b9c3a1a96c1a353e4c7b071',
 'mirror-compatibility/prototype.sql':'8188c13b1967ec48fe084934085818561b3b92b3',
 'tests/prospective-mirror-compatibility.test.mjs':'79c4f6eb924d9a27d779c344cb461a6d5d63f88f',
 'staging/mirror-contract.ts':'0800368cb001fc27a79422d76a9c5b1e44864fdf',
 'client/account-lifecycle.ts':'3b4c32c2ac0aada59374ce6befb2c5ff22afad08',
 'mirror-visibility/prepare.mjs':'ccb11f7db13384d09b75727557b0073b1ee7ad17'
});
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
export async function pinnedSource(path){
 assert.ok(Object.hasOwn(predecessorPins,path),'Unknown predecessor source');
 const s=await readFile(new URL('../'+path,import.meta.url),'utf8');
 assert.equal(blob(s),predecessorPins[path],path+' changed');return s;
}
const between=(s,open,close)=>{assert.equal(s.split(open).length,2);const i=s.indexOf(open)+open.length,j=s.indexOf(close,i);assert.ok(j>i);return s.slice(i,j)};
const quote=(s,tag)=>{assert.ok(!s.includes('$'+tag+'$'));return '$'+tag+'$'+s+'$'+tag+'$'};
export async function renderStreamPrototype(checkout){
 await pinnedSource('mirror-compatibility/prepare.mjs');
 const prior=await pinnedSource('mirror-compatibility/prototype.sql');
 const oldSql=await renderProspectivePrototype(checkout);
 const before=between(prior,'as $review$','$review$;');
 const anchor=' if not found then return null;end if;\n if v.event_seq';
 assert.equal(before.split(anchor).length,2);
 const after=before.replace(anchor,()=> ' if not found then return null;end if;\n if exists(select from ga_private.rm_a5b_stream_reviews where owner_id=p_owner) then\n  perform ga_private.rm_a5b_stream_event(v,p_seq,p_address,p_payload);return v;\n end if;\n if v.event_seq');
 const entries=changedSignatures.map((signature,i)=>{
  const tag='$new'+i+'$';assert.equal(oldSql.split(tag).length,3);
  return "('"+signature+"',"+quote(oldSql.split(tag)[1],'expected'+i)+")";
 }).join(',\n');
 const check="\ndo $delta$ declare e record;p pg_proc;q pg_proc;ddl text;meta jsonb;old_body text:="+quote(before,'previous_review')+";new_body text:="+quote(after,'continued_review')+";\nbegin\n"+
 " for e in select * from (values\n"+entries+"\n ) v(signature,body) loop\n"+
 "  select * into p from pg_proc where oid=to_regprocedure(e.signature);\n"+
 "  if not found or replace(p.prosrc,chr(13),'') is distinct from e.body or not p.prosecdef or pg_get_userbyid(p.proowner)<>'postgres'\n"+
 "   or p.proconfig is distinct from array['search_path=\"\"','TimeZone=UTC'] then raise exception 'RM_STREAM_PREDECESSOR_ROUTINE_CHANGED: %',e.signature;end if;\n end loop;\n"+
 " select * into p from pg_proc where oid=to_regprocedure('ga_private.rm_a5b_reviewed_event(uuid,bigint,jsonb,jsonb)');\n"+
 " if not found or p.prosrc is distinct from old_body or p.prosecdef or pg_get_userbyid(p.proowner)<>'postgres'\n"+
 " or p.proconfig is distinct from array['search_path=\"\"','TimeZone=UTC'] then raise exception 'RM_STREAM_PREDECESSOR_REVIEW_CHANGED';end if;\n"+
 " ddl:=pg_get_functiondef(p.oid);meta:=to_jsonb(p)-'prosrc';\n if length(ddl)-length(replace(ddl,p.prosrc,''))<>length(p.prosrc) then raise exception 'RM_STREAM_PREDECESSOR_BODY_NOT_UNIQUE';end if;\n"+
 " execute replace(ddl,p.prosrc,new_body);select * into q from pg_proc where oid=p.oid;\n"+
 " if (to_jsonb(q)-'prosrc') is distinct from meta or q.prosrc is distinct from new_body then raise exception 'RM_STREAM_ROUTINE_DRIFT';end if;\nend $delta$;\ncommit;\n";
 return (await readFile(new URL('./prototype.sql',import.meta.url),'utf8'))+check;
}
