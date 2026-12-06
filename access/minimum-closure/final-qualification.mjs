// Final RM-A5C transaction preparation. Offline only. The private hosted
// draft retains an unconditional refusal. Only the test adapter executes,
// and only in the owned network-isolated synthetic PostgreSQL fixture.
import {createHash} from 'node:crypto';
import {readFile,lstat,mkdtemp,writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join,dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const priorPin='fe965e0e2acc70202c808832d1f8afb1607dc6562e072e1dc3240e14732da97b';
const priorForward='9d9df21b94ed97f79eb3b64102213dc03b53a316c7c7fe2dbcbf61ebe6d93400';
const priorInverse='6f31656acf6da14ba6ce0edd244cdc740fb526fec9a62db056110a21d2281e55';
const baseRevision='07f66ef2ef8d2201e516ce43f5ed01bc193f95da';
const root=join(homedir(),'private-recovery/General_apps/rm-a5c-recovery-47z0b_ex/focused-recovery-c6qurwev/install-draft-zxy4ovhc/consolidated-assembly-b9ymb3us/integrated-candidate-k2ku4g3q/production-shaped-review-gX9baE');
const sha=x=>createHash('sha256').update(x).digest('hex');
const lit=x=>"'"+String(x).replaceAll("'","''")+"'";
const need=(ok,code)=>{if(!ok)throw Error(code)};
const exact=(s,a,b)=>{need(s.split(a).length===2,'RM_QUALIFY_ANCHOR_DRIFT');return s.replace(a,()=>b)};
const check=(expr,code)=>"if not coalesce(("+expr+"),false) then raise exception "+lit(code)+";end if;\n";
const refusal="do $hold$ begin raise exception 'RM_A5C_REVIEW_ONLY_NOT_APPROVED';end $hold$;";
const privateTables=['rm_min_roots','rm_min_sources','rm_min_permits','rm_min_pairs','rm_min_receipts'];
const writerTables=['roadmap_tasks','akatsuki_links','akatsuki_requests','akatsuki_cursors'];
function keyConstraint(table,kind,columns){
 return "exists(select from pg_constraint k join pg_index i on i.indexrelid=k.conindid where k.conrelid="+lit('ga_private.'+table)+"::regclass and k.contype="+lit(kind)+
 " and k.convalidated and not k.condeferrable and i.indisunique and i.indisvalid and i.indisready and i.indimmediate and i.indpred is null and i.indnkeyatts="+columns.length+
 " and array(select a.attname::text from unnest(k.conkey) with ordinality c(num,pos) join pg_attribute a on a.attrelid=k.conrelid and a.attnum=c.num order by c.pos)=array["+columns.map(lit).join(',')+"])";
}
// Check identity-bearing constraints and policies, not unrelated applications.
export function invariantGuard(){
 let s='';
 for(const [t,k,cols] of [
 ['rm_min_roots','p',['root_id']],['rm_min_sources','p',['id']],['rm_min_sources','u',['owner_id','first_seq']],
 ['rm_min_permits','p',['owner_id','seq']],['rm_min_pairs','p',['source_id']],['rm_min_pairs','u',['task_id']],
 ['rm_min_receipts','p',['owner_id','seq']]])s+=check(keyConstraint(t,k,cols),'RM_QUALIFY_IDENTITY_CONSTRAINT');
 const expr=['board_id','item_key','sub_id'].map((v,i)=>
  "regexp_replace(pg_get_indexdef(i.indexrelid,"+(i+2)+",true),'[[:space:]()]','','g')="+lit("address->>'"+v+"'::text")).join(' and ');
 s+=check("exists(select from pg_index i join pg_class c on c.oid=i.indexrelid join pg_namespace n on n.oid=c.relnamespace join pg_am a on a.oid=c.relam where n.nspname='ga_private' and c.relname='rm_min_source_tuple' and a.amname='btree' and i.indrelid='ga_private.rm_min_sources'::regclass and i.indisunique and i.indisvalid and i.indisready and i.indimmediate and i.indpred is null and i.indnkeyatts=4 and i.indnatts=4 and pg_get_indexdef(i.indexrelid,1,true)='owner_id' and "+expr+")","RM_QUALIFY_SOURCE_TUPLE_INDEX");
 for(const t of ['roadmap_tasks','roadmap_study_sessions']){
  const expected=lit('^[(]+SELECTga_private[.]rm_native_actor_ok[(][)](ASrm_native_actor_ok)?[)]+$');
  s+=check("exists(select from pg_policy where polrelid="+lit('public.'+t)+"::regclass and polname='rm_native_confirmed_actor' and not polpermissive and polcmd='*' and polroles=array['authenticated'::regrole::oid] and regexp_replace(pg_get_expr(polqual,polrelid),'[[:space:]]','','g') ~* "+expected+" and regexp_replace(pg_get_expr(polwithcheck,polrelid),'[[:space:]]','','g') ~* "+expected+")","RM_QUALIFY_NATIVE_POLICY_EXPRESSION");
 }
 for(const t of privateTables.slice(0,3))for(const [name,type] of [['rm_min_review_guard',27],['rm_min_review_truncate',34]]){
  s+=check("exists(select from pg_trigger where tgrelid="+lit('ga_private.'+t)+"::regclass and tgname="+lit(name)+" and tgenabled='O' and not tgisinternal and tgtype="+type+" and tgfoid='ga_private.rm_min_review_guard()'::regprocedure)","RM_QUALIFY_PRIVATE_REVIEW_TRIGGER");
 }
 const tables=privateTables.map(x=>lit('ga_private.'+x)+'::regclass').join(',');
 s+=check("(select count(*)=6 from pg_trigger where tgrelid in ("+tables+") and not tgisinternal) and (select count(*)=5 from pg_policy where polrelid in ("+tables+"))","RM_QUALIFY_PRIVATE_OBJECT_SCOPE");
 for(const t of writerTables){
  const name=lit('public.'+t);
  for(const p of ['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']){
   s+=check((['SELECT','INSERT','UPDATE'].includes(p)?'':'not ')+"has_table_privilege('rm_min_writer',"+name+","+lit(p)+")","RM_QUALIFY_WRITER_EFFECTIVE_SCOPE");
   s+=check("not has_table_privilege('rm_min_writer',"+name+","+lit(p+' WITH GRANT OPTION')+")","RM_QUALIFY_WRITER_GRANT_OPTION");
  }
  s+=check("not has_any_column_privilege('rm_min_writer',"+name+",'SELECT WITH GRANT OPTION,INSERT WITH GRANT OPTION,UPDATE WITH GRANT OPTION,REFERENCES WITH GRANT OPTION')","RM_QUALIFY_WRITER_COLUMN_GRANT_OPTION");
 }
 return "do $rm_invariant$ begin\n"+s+"end $rm_invariant$;\n";
}
function checkBoundary(s,end){
 need((s.match(/^begin;$/gm)||[]).length===1&&(s.match(new RegExp('^'+end+';$','gm'))||[]).length===1&&
  !new RegExp('^'+(end==='commit'?'rollback':'commit')+';$','m').test(s)&&s.includes(refusal)&&
  s.indexOf(refusal)<s.indexOf('do $rm_target$'),'RM_QUALIFY_TRANSACTION_BOUNDARY');
}
// Reuse the completed production-shaped review. Never remove its refusal
// in the local preparation path, even when shaping the final COMMIT bytes.
// The legacy SQL bodies use unqualified public relation names. Validate
// CREATE OR REPLACE under a bounded path, without changing the stored
// definition, and immediately restore the empty path used by all witnesses.
function legacyCreationContext(sql){
 const re=/^CREATE OR REPLACE FUNCTION public\.(akatsuki_consume|akatsuki_replies|roadmap_start_session|roadmap_complete_session)\(/gm;
 const matches=[...sql.matchAll(re)];
 need(matches.length===4&&new Set(matches.map(m=>m[1])).size===4,'RM_QUALIFY_LEGACY_DDL_SCOPE');
 for(const m of matches.reverse()){
  const start=m.index,open=/\bAS\s+(\$[A-Za-z_0-9]*\$)/i.exec(sql.slice(start));
  need(open,'RM_QUALIFY_LEGACY_DELIMITER');
  const bodyStart=start+open.index+open[0].length,close=sql.indexOf(open[1],bodyStart);
  need(close>=bodyStart,'RM_QUALIFY_LEGACY_DELIMITER');
  const tail=close+open[1].length,term=/^\s*;/.exec(sql.slice(tail));
  need(term,'RM_QUALIFY_LEGACY_TERMINATOR');
  const end=tail+term[0].length;
  sql=sql.slice(0,start)+"set local search_path=pg_catalog,public;\n"+sql.slice(start,end)+"\nset local search_path='';\n"+sql.slice(end);
 }
 return sql;
}
export function commitShapedDraft(review){
 const result={};
 for(const name of ['f','i']){
  let s=review[name];checkBoundary(s,'rollback');
  s=legacyCreationContext(s);
  s=exact(s,'end $rm_new$;\n','end $rm_new$;\n'+invariantGuard());
  s=exact(s,'\nrollback;\n','\ncommit;\n');
  checkBoundary(s,'commit');result[name]=s;
 }
 need(result.i.includes('RM_MANAGED_INVERSE_NONEMPTY')&&result.i.indexOf('RM_MANAGED_INVERSE_NONEMPTY')<result.i.indexOf('drop trigger rm_min_fence on public.roadmap_tasks restrict;'),'RM_QUALIFY_INVERSE_ORDER');
 return result;
}
// Not a hosted approval mechanism. Refuses any production-shaped profile.
export function fixtureExecutable(draft){
 const guard="do $rm_fixture_execution$ begin if current_database()<>'rm_min_fixture' or current_user<>'postgres' or session_user<>'postgres' or current_setting('rm_min.fixture',true) is distinct from 'synthetic-only' or not exists(select from pg_roles where oid=10 and rolname='rm_fixture_admin' and rolsuper) then raise exception 'RM_QUALIFY_FIXTURE_ONLY';end if;end $rm_fixture_execution$;";
 const result={};
 for(const name of ['f','i']){
  const s=draft[name];checkBoundary(s,'commit');
  need(s.includes("current_database()='rm_min_fixture'")&&s.includes("'rm_fixture_admin'::regrole")&&!s.includes("current_database()='postgres'")&&!s.includes("'supabase_admin'::regrole"),'RM_QUALIFY_FIXTURE_PROFILE');
  result[name]=exact(s,refusal,guard);
 }
 return result;
}
async function localMain(){
 need(process.argv.length===2,'RM_QUALIFY_ARGUMENTS');process.umask(0o077);
 const file=join(root,'production-candidate-PRIVATE.json');
 for(let p=file;p!==dirname(p);p=dirname(p))need(!(await lstat(p)).isSymbolicLink(),'RM_QUALIFY_SYMLINK');
 const st=await lstat(file);need(st.isFile()&&st.size<=32*1024*1024,'RM_QUALIFY_FILE_SIZE');
 const raw=await readFile(file);need(sha(raw)===priorPin,'RM_QUALIFY_PRIVATE_PIN');
 const p=JSON.parse(raw);
 need(p.protocol==='rm.a5c.production-shaped-review.v1'&&p.status==='HOLD'&&p.installation_authorized===false&&p.production_qualified===false&&
  p.forward_review_sha256===priorForward&&p.inverse_review_sha256===priorInverse&&sha(p.forward_review)===priorForward&&sha(p.inverse_review)===priorInverse,'RM_QUALIFY_PRIOR_STATE');
 const {f,i}=commitShapedDraft({f:p.forward_review,i:p.inverse_review});
 const result={protocol:'rm.a5c.final-commit-shaped-draft.v1',base_revision:baseRevision,prior_candidate_sha256:priorPin,
  forward_sha256:sha(f),inverse_sha256:sha(i),forward:f,inverse:i,status:'HOLD',entry_refusal_retained:true,
  installation_authorized:false,activation_authorized:false,exact_hosted_transaction_tested:false,private_semantic_writer_closure_verified:false,
  required:['review remaining private writer dispositions and actual caller transition','confirm current target, quiescence and freshness',
  'separate approval of exact execution bytes','verify signed hosted behavior and schema-cache delivery before admission']};
 const out=await mkdtemp(join(root,'final-commit-shaped-draft-'));
 const bytes=JSON.stringify(result,null,2)+'\n',comment=s=>s.split(/\r\n|\r|\n/).map(l=>'-- '+l).join('\n');
 for(const [name,body] of [['final-draft-PRIVATE.json',bytes],['forward-REVIEW-ONLY.txt',comment(f)],['inverse-REVIEW-ONLY.txt',comment(i)]])await writeFile(join(out,name),body,{flag:'wx',mode:0o600});
 console.log('Private draft directory (keep local): '+out);console.log('=== SHAREABLE SUMMARY ONLY ===');
 console.log(JSON.stringify({status:'HOLD_FINAL_COMMIT_SHAPED_DRAFT_PREPARED',prior_candidate_verified:true,private_draft_sha256:sha(bytes),
  forward_draft_sha256:sha(f),inverse_draft_sha256:sha(i),entry_refusal_retained:true,source_tuple_and_pair_identity_guards:true,
  native_policy_expression_guards:true,private_review_trigger_guards:true,database_connected:false,sql_executed:false,
  installation_authorized:false,activation_authorized:false,production_changes:false},null,2));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{await localMain()}catch(e){console.log(JSON.stringify({status:'HOLD_FINAL_DRAFT_STOPPED',reason:/^RM_QUALIFY_[A-Z_]+$/.test(e.message)?e.message:'RM_QUALIFY_LOCAL_INPUT_HOLD',database_connected:false,installation_authorized:false}));process.exitCode=1}
}
