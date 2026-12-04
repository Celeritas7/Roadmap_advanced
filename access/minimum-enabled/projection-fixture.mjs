// Reuse the reviewed display assessment verbatim except for its explicit
// disposable prerequisite and Auth accessor. This is never a hosted installer.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const originalBlob='8d183800b85d23f906be334af05eafb15db2e58c';
const once=(text,before,after)=>{
 assert.equal(text.split(before).length,2,'Reviewed visibility source changed');
 return text.replace(before,after);
};
export async function minimumProjectionSql(){
 const original=await readFile(new URL('../mirror-visibility/projection-fixture.sql',import.meta.url),'utf8');
 assert.equal(createHash('sha1').update('blob '+Buffer.byteLength(original)+'\0').update(original).digest('hex'),originalBlob);
 let sql=once(original,
  " or current_setting('rm_a5b_mirror.fixture',true) is distinct from 'synthetic-only'\n or to_regprocedure('ga_private.rm_a3b_legacy_fence()') is null",
  " or current_database()<>'rm_min_fixture'\n or current_setting('rm_min.fixture',true) is distinct from 'synthetic-only'\n or to_regprocedure('ga_private.rm_min_fence()') is null\n or to_regclass('ga_private.rm_min_receipts') is null");
 sql=once(sql,"auth.jwt()->>'is_anonymous'","(nullif(current_setting('request.jwt.claims',true),'')::jsonb)->>'is_anonymous'");
 return once(sql,'commit;\n',`
-- STABLE gives both nested assessment and full task read the calling statement's
-- snapshot. The client binds this one response to its current account lease.
create function public.ga_roadmap_minimum_snapshot() returns jsonb
language plpgsql stable security definer set search_path='' set timezone='UTC' as $snapshot$
declare actor uuid:=auth.uid();review jsonb;tasks jsonb;result jsonb;
begin
 review:=public.ga_roadmap_mirror_visibility();
 select coalesce(jsonb_agg(to_jsonb(t) order by t.id),'[]') into tasks
 from (select * from public.roadmap_tasks where user_id=actor order by id limit 5001) t;
 if jsonb_array_length(tasks)>5000 or jsonb_array_length(tasks) is distinct from (review->>'task_count')::int
 then raise exception 'RM_MIN_SNAPSHOT_INCOMPLETE' using errcode='PT409';end if;
 result:=jsonb_build_object('protocol','rm-a5c-minimum-snapshot-v1','owner_id',actor,
  'complete',true,'tasks',tasks,'visibility',review,'productionQualified',false);
 if octet_length(result::text)>4194304 then raise exception 'RM_MIN_SNAPSHOT_INCOMPLETE' using errcode='54000';end if;
 return result;
end $snapshot$;
grant create on schema public to rm_min_writer;
alter function public.ga_roadmap_mirror_visibility() owner to rm_min_writer;
alter function public.ga_roadmap_minimum_snapshot() owner to rm_min_writer;
revoke create on schema public from rm_min_writer;
revoke all on function public.ga_roadmap_minimum_snapshot() from public,anon,authenticated,service_role;
grant execute on function public.ga_roadmap_minimum_snapshot() to authenticated;
commit;
`);
}
