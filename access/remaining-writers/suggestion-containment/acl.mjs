// Ten exact fixture privilege cells. No hosted installer.
import assert from 'node:assert/strict';
export const candidates=[
 ...['roadmap_suggestions','roadmap_suggestion_answers'].flatMap(relation=>
 ['TRUNCATE','TRIGGER','REFERENCES','MAINTAIN'].map(privilege=>({relation,privilege,role:'authenticated',kind:'table'}))),
 ...['anon','authenticated'].map(role=>({relation:'roadmap_suggestion_answers_id_seq',privilege:'UPDATE',role,kind:'sequence'}))
];
assert.equal(candidates.length,10);
const lit=s=>"'"+s.replaceAll("'","''")+"'";
const sig=c=>lit('public.'+c.relation);
const privCall=c=>'has_'+c.kind+'_privilege('+[lit(c.role),sig(c),lit(c.privilege)].join(',')+')';
const tuple=c=>'('+[lit(c.relation),lit(c.role),lit(c.privilege)].join(',')+')';
const scope="n.nspname='public' and c.relname in ('roadmap_suggestions','roadmap_suggestion_answers','roadmap_suggestion_answers_id_seq')";
const exactCell=c=>"select count(*) from pg_class c cross join lateral aclexplode(c.relacl) a where c.oid="+sig(c)+"::regclass"+
 " and a.grantee="+lit(c.role)+"::regrole and a.grantor='postgres'::regrole and a.privilege_type="+lit(c.privilege)+" and not a.is_grantable";
const tableWitness="select coalesce(jsonb_agg(jsonb_build_array(c.relname,a.grantor,a.grantee,a.privilege_type,a.is_grantable) order by c.relname,a.grantor,a.grantee,a.privilege_type,a.is_grantable),'[]'::jsonb)"+
 " from pg_class c join pg_namespace n on n.oid=c.relnamespace cross join lateral aclexplode(c.relacl) a where "+scope;
const expectedRemoved="select coalesce(jsonb_agg(jsonb_build_array(v.relation,'postgres'::regrole::oid,v.role::regrole::oid,v.privilege,false)),'[]'::jsonb)"+
 " from (values "+candidates.map(tuple).join(',')+") v(relation,role,privilege)";
const columnWitness="select coalesce(jsonb_agg(jsonb_build_array(c.relname,a.attname,a.attacl) order by c.relname,a.attnum),'[]'::jsonb)"+
 " from pg_class c join pg_namespace n on n.oid=c.relnamespace join pg_attribute a on a.attrelid=c.oid and a.attnum>0 and not a.attisdropped where "+scope;
const guard=[
 "if current_database()<>'rm_min_fixture' or current_user<>'postgres' or session_user<>'postgres'",
 " or current_setting('server_version_num')::int<>170006",
 " or current_setting('rm_suggestion_containment.fixture',true) is distinct from 'synthetic-only'",
 " or to_regclass('ga_private.rm_min_suggestion_receipts') is null",
 " or to_regclass('ga_private.rm_wf_server_receipts') is null",
 " or exists(select from ga_private.rm_min_commands)",
 " or exists(select from ga_private.rm_min_suggestion_receipts)",
 " or exists(select from ga_private.rm_wf_server_receipts)",
 " then raise exception 'RM_SUGGESTION_ACL_DISPOSABLE_ONLY';end if;",
 " if (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where "+scope,
 "  and c.relowner='postgres'::regrole and c.relacl is not null and not c.relispartition",
 "  and ((c.relkind='r' and c.relrowsecurity) or c.relkind='S'))<>3",
 " or pg_get_serial_sequence('public.roadmap_suggestion_answers','id') is distinct from 'public.roadmap_suggestion_answers_id_seq'",
 " or not exists(select from pg_depend d join pg_attribute a on a.attrelid=d.refobjid and a.attnum=d.refobjsubid",
 " where d.classid='pg_class'::regclass and d.refclassid='pg_class'::regclass",
 " and d.objid='public.roadmap_suggestion_answers_id_seq'::regclass",
 " and d.refobjid='public.roadmap_suggestion_answers'::regclass and a.attname='id' and d.deptype='i')",
 " then raise exception 'RM_SUGGESTION_ACL_RELATION_DRIFT';end if;",
 " if exists(select from (values ('anon'),('authenticated')) x(role)",
 " where pg_has_role(x.role,'postgres','SET') or pg_has_role(x.role,'postgres','USAGE')",
 " or has_schema_privilege(x.role,'public','CREATE')) then raise exception 'RM_SUGGESTION_ACL_OWNER_PATH';end if;"
].join('\n');
const directBefore=candidates.map(c=>'if ('+exactCell(c)+')<>1 or not '+privCall(c)+' then raise exception \'RM_SUGGESTION_ACL_BEFORE_DRIFT\';end if;').join('\n');
const directAfter=candidates.map(c=>'if ('+exactCell(c)+')<>0 or '+privCall(c)+' then raise exception \'RM_SUGGESTION_ACL_RESIDUAL\';end if;').join('\n');
const columnAfter=['roadmap_suggestions','roadmap_suggestion_answers'].map(t=>
 "if has_any_column_privilege('authenticated','public."+t+"','REFERENCES') then raise exception 'RM_SUGGESTION_ACL_COLUMN_RESIDUAL';end if;").join('\n');
const statements=inverse=>candidates.map(c=>lit(inverse?
 "grant "+c.privilege+" on "+c.kind+" public."+c.relation+" to "+c.role:
 "revoke "+c.privilege+" on "+c.kind+" public."+c.relation+" from "+c.role+" restrict")).map(s=>'execute '+s+';').join('\n');
function render(inverse){
 const left=inverse?"after_acl":"before_acl",right=inverse?"before_acl||removed":"after_acl||removed";
 return [
 "begin;",
 "set local search_path='';",
 "set local lock_timeout='3s';",
 "set local statement_timeout='30s';",
 "lock table public.roadmap_suggestions,public.roadmap_suggestion_answers in access exclusive mode;",
 "do $acl$ declare before_acl jsonb;after_acl jsonb;removed jsonb;before_columns jsonb;after_columns jsonb;",
 "begin",guard,inverse?directAfter+'\n'+columnAfter:directBefore,
 "before_acl:=("+tableWitness+");","before_columns:=("+columnWitness+");","removed:=("+expectedRemoved+");",
 statements(inverse),inverse?directBefore:directAfter+'\n'+columnAfter,
 "after_acl:=("+tableWitness+");","after_columns:=("+columnWitness+");",
 "if after_columns is distinct from before_columns then raise exception 'RM_SUGGESTION_ACL_COLUMN_CHANGED';end if;",
 "if exists(select value from jsonb_array_elements("+left+") except select value from jsonb_array_elements("+right+"))",
 " or exists(select value from jsonb_array_elements("+right+") except select value from jsonb_array_elements("+left+"))",
 " or jsonb_array_length(after_acl)<>jsonb_array_length(before_acl)"+(inverse?'+':'-')+"10",
 " then raise exception 'RM_SUGGESTION_ACL_UNRELATED_CHANGE';end if;",
 "end $acl$;","commit;"
 ].join('\n');
}
export const aclForward=()=>render(false);
export const aclInverse=()=>render(true);
export const aclWitnessSql="select jsonb_build_object('acl',("+tableWitness+"),'columns',("+columnWitness+"),"+
 " 'effective',(select jsonb_agg(jsonb_build_array(role,relation,privilege,case when relation like '%_seq' then has_sequence_privilege(role,'public.'||relation,privilege) else has_table_privilege(role,'public.'||relation,privilege) end) order by role,relation,privilege)"+
 " from (values "+candidates.map(tuple).join(',')+") x(relation,role,privilege)),"+
 " 'seq',(select jsonb_build_array(last_value,is_called) from public.roadmap_suggestion_answers_id_seq));";
