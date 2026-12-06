import assert from 'node:assert/strict';
import {test} from 'node:test';
import {snapshotBody,disposableSnapshotSql,disposableSnapshotInverse,signature} from './snapshot-contract.mjs';
test('derive one exact read-only route from the prior qualified projection',async()=>{
 const a=await snapshotBody(),b=await snapshotBody();
 assert.deepEqual(a,b);assert.match(a.sha256,/^[a-f0-9]{64}$/);
 assert.deepEqual(a.routes,[signature]);
 assert.match(a.sql,/stable security definer set search_path='' set timezone='UTC'/);
 assert.match(a.sql,/actor uuid:=ga_private.rm_min_actor\(\)/);
 assert.match(a.sql,/where t.user_id=actor/);
 assert.match(a.sql,/where l.user_id=actor/);
 assert.match(a.sql,/where e.user_id=actor/);
 assert.match(a.sql,/event_count>20000/);
 assert.match(a.sql,/jsonb_array_length\(task_rows\)>5000/);
 assert.match(a.sql,/unmatched_link_count/);
 assert.doesNotMatch(a.sql,/auth\.(?:uid|jwt|users)|ga_roadmap_mirror_visibility\(/);
 assert.doesNotMatch(a.sql,/\b(?:insert into|update public\.|delete from|truncate table|create table)\b/i);
 assert.equal(a.sql.match(/create function/g).length,1);
});
test('fixture guard and inverse retain exact writer authority boundaries',async()=>{
 const sql=await disposableSnapshotSql();
 assert.match(sql,/RM_APP_CONTRACT_DISPOSABLE_ONLY/);
 assert.match(sql,/RM_APP_CONTRACT_AUTHORITY_DRIFT/);
 assert.match(sql,/revoke create on schema public from rm_min_writer/);
 assert.match(sql,/revoke rm_min_writer from postgres granted by postgres/);
 assert.match(disposableSnapshotInverse,/drop function public.ga_roadmap_minimum_snapshot\(\) restrict/);
 assert.doesNotMatch(disposableSnapshotInverse,/cascade|drop table|drop role/i);
});
