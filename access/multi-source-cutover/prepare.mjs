// Exact predecessor bodies, fixture-only. Preserve original SQL and CI pins.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pinned} from '../focused-cutover/pins.mjs';
const replace=(s,a,b)=>{assert.equal(s.split(a).length,2,'Unexpected anchor: '+a);return s.replace(a,()=>b)};
const body=(s,tag)=>{const open='as $'+tag+'$',close='$'+tag+'$;';assert.equal(s.split(open).length,2);const i=s.indexOf(open)+open.length,j=s.indexOf(close,i);assert.ok(j>i);return s.slice(i,j)};
const quote=(s,tag)=>{assert.ok(!s.includes('$'+tag+'$'));return '$'+tag+'$'+s+'$'+tag+'$'};
export async function renderCohortPrototype(){
 const prior=await pinned('mirror-compatibility/prototype.sql');
 const stream=await pinned('stream-compatibility/prototype.sql');
 await pinned('stream-compatibility/prepare.mjs');
 const digest=body(prior,'scope');
 const newDigest=replace(digest,
 "where l.user_id=p_owner and l.a_app='wf' and l.b_app='rm' and l.a_addr is distinct from p_address),",
 "where l.user_id=p_owner and l.a_app='wf' and l.b_app='rm' and l.a_addr is distinct from p_address"+
 " and not exists(select from ga_private.rm_a5c_fresh_cohorts c"+
 " join ga_private.rm_a5b_event_permits permit on permit.owner_id=c.owner_id and permit.mode='fresh' and permit.source_address=l.a_addr"+
 " join ga_private.roadmap_mirror_pairs pair on pair.auth_user_id=c.owner_id and pair.address=l.a_addr"+
 " join ga_private.roadmap_hub_acknowledged a on a.auth_user_id=c.owner_id and a.seq=l.seq"+
 " where c.owner_id=p_owner and exists(select from jsonb_array_elements(c.sources) s(addr) where s.addr=l.a_addr)"+
 " and l.b_addr=jsonb_build_object('id',pair.task_id) and l.seq<=pair.last_seq"+
 " and a.result->'address'=l.a_addr and a.result->>'status'='delivered' and a.result->>'outcome' in ('paired','orphaned'))),");
 const review=replace(body(prior,'review'),' if not found then return null;end if;\n if v.event_seq',
  ' if not found then return null;end if;\n if exists(select from ga_private.rm_a5b_stream_reviews where owner_id=p_owner) then\n  perform ga_private.rm_a5b_stream_event(v,p_seq,p_address,p_payload);return v;\n end if;\n if v.event_seq');
 let newReview=replace(review,' select * into v from ga_private.rm_a5b_event_permits where owner_id=p_owner for share;\n if not found then return null;end if;',
  " perform ga_private.rm_a5c_require_cohort(p_owner);\n select * into v from ga_private.rm_a5b_event_permits where owner_id=p_owner and source_address=p_address for share;\n"+
  " if not found then\n  if exists(select from ga_private.rm_a5b_event_permits where owner_id=p_owner) then raise exception 'RM_COHORT_EXACT_SOURCE_REQUIRED' using errcode='40001';end if;\n  return null;\n end if;");
 newReview=replace(newReview,'exists(select from ga_private.rm_a5b_stream_reviews where owner_id=p_owner)',
  'exists(select from ga_private.rm_a5b_stream_reviews where owner_id=p_owner and source_address=p_address)');
 const event=body(stream,'stream');
 const newEvent=replace(event,'where owner_id=v.owner_id for share;',
  'where owner_id=v.owner_id and source_address=p_address for share;');
 const queue=body(stream,'queue');
 let newQueue=replace(queue,' select * into v from ga_private.rm_a5b_event_permits where owner_id=actor for share;',
  " perform ga_private.rm_a5c_require_cohort(actor);\n"+
  " select permit.* into v from ga_private.rm_a5b_event_permits permit"+
  " left join ga_private.rm_a5b_stream_reviews rv on rv.owner_id=permit.owner_id and rv.source_address=permit.source_address"+
  " where permit.owner_id=actor and (rv.owner_id is null or rv.enabled)"+
  " order by (select min(q.seq) from public.akatsuki_requests q where q.user_id=actor and q.from_app='wf' and q.to_app='rm'"+
  " and q.kind='task.upsert' and q.status='pending' and q.src_addr=permit.source_address"+
  " and ((rv.owner_id is null and q.seq=permit.event_seq) or (rv.owner_id is not null and q.seq>=rv.anchor_seq))) nulls last,"+
  " permit.event_seq limit 1 for share of permit;");
 newQueue=replace(newQueue,'select * into r from ga_private.rm_a5b_stream_reviews where owner_id=actor for share;',
  'select * into r from ga_private.rm_a5b_stream_reviews where owner_id=actor and source_address=v.source_address for share;');
 const changes=[
  ['ga_private.rm_a5b_preserved_digest(uuid,jsonb,uuid)',digest,newDigest],
  ['ga_private.rm_a5b_reviewed_event(uuid,bigint,jsonb,jsonb)',review,newReview],
  ['ga_private.rm_a5b_stream_event(ga_private.rm_a5b_event_permits,bigint,jsonb,jsonb)',event,newEvent],
  ['public.ga_roadmap_stream_next()',queue,newQueue]
 ];
 const entries=changes.map(([sig,a,b],i)=>"('"+sig+"',"+quote(a,'before'+i)+","+quote(b,'after'+i)+")").join(',\n');
 return (await readFile(new URL('./cohort-fixture.sql',import.meta.url),'utf8'))+
 "\ndo $delta$ declare e record;p pg_proc;q pg_proc;ddl text;meta jsonb;begin\n"+
 " for e in select * from (values\n"+entries+"\n ) v(signature,old_body,new_body) loop\n"+
 "  select * into p from pg_proc where oid=to_regprocedure(e.signature);\n"+
 "  if not found or p.prosrc is distinct from e.old_body or pg_get_userbyid(p.proowner)<>'postgres'"+
 " or p.prokind<>'f' or p.proconfig is distinct from array['search_path=\"\"','TimeZone=UTC']"+
 " or p.prosecdef is distinct from (e.signature='public.ga_roadmap_stream_next()')"+
 " then raise exception 'RM_COHORT_SOURCE_DRIFT: %',e.signature;end if;\n"+
 "  ddl:=pg_get_functiondef(p.oid);meta:=to_jsonb(p)-'prosrc';\n"+
 "  if length(ddl)-length(replace(ddl,p.prosrc,''))<>length(p.prosrc) then raise exception 'RM_COHORT_BODY_NOT_UNIQUE';end if;\n"+
 "  execute replace(ddl,p.prosrc,e.new_body);select * into q from pg_proc where oid=p.oid;\n"+
 "  if (to_jsonb(q)-'prosrc') is distinct from meta or q.prosrc is distinct from e.new_body then raise exception 'RM_COHORT_ROUTINE_DRIFT';end if;\n"+
 " end loop;\nend $delta$;\ncommit;\n";
}
