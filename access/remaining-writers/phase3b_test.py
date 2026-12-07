import copy
import unittest
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parent))
import phase3b as b
import resolve as r

review=r.local_review()
authority=review.module("minimum-closure/Roadmap_RM_A5C_final_authority.py","phase3b_test_authority")
assembly=review.module("minimum-closure/Roadmap_RM_A5C_consolidated_assembly.py","phase3b_test_assembly")

def role_fixture():
    names=b.ACTORS|{"postgres","delegate",'Odd"role'}
    roles=[dict(name=n,**{k:False for k in authority.ROLE_FIELDS}) for n in names]
    memberships=[dict(role="delegate",member="authenticated",grantor="postgres",
                      admin_option=False,inherit_option=False,set_option=True)]
    catalog=dict(roles=roles,memberships=memberships)
    return authority.role_binding(catalog,catalog)

def routine(name,body,*,source_only=False,owner="postgres",acl=None,execute=()):
    definition="CREATE FUNCTION public."+name+"() RETURNS void AS $$"+body+"$$"
    return dict(schema="public",name=name,types="",owner=owner,definer=True,
                language="plpgsql",extension=None,acl=acl,execute_roles=list(execute),
                body_sha256=r.sha(body),definition_sha256=r.sha(definition),
                exact_definition=None if source_only else definition,
                definition_provenance="source_only" if source_only else "fresh_canonical")

def candidates_fixture():
    rels=[]
    for table in sorted({x[1] for x in b.CANDIDATES}):
        seq=table.endswith("_seq")
        rels.append(dict(schema="public",name=table,kind="S" if seq else "r",
                         partition=False,owner="postgres",
                         acl=["postgres=rwU/postgres","anon=w/postgres","authenticated=w/postgres"] if seq else
                             ["postgres=arwdDxtm/postgres","authenticated=Dxtm/postgres"]))
    matrix=[]
    for role,table,priv in sorted(b.CANDIDATES):
        if any(x["role"]==role and x["name"]==table for x in matrix):continue
        seq=table.endswith("_seq")
        matrix.append(dict(role=role,name=table,kind="S" if seq else "r",owner="postgres",
                           sequence_privileges=["UPDATE"] if seq else [],
                           table_privileges=[] if seq else ["TRUNCATE","REFERENCES","TRIGGER","MAINTAIN"],
                           can_set_owner=False,inherits_owner=False,member_of_owner=False,schema_create=False))
    fresh=dict(relations=rels,acl_cells=matrix,
               columns=[dict(schema="public",relation="roadmap_suggestions",name="id",dropped=False,acl=None)],
               sequence_links=[dict(sequence="roadmap_suggestion_answers_id_seq",target_schema="public",
                                    target_relation="roadmap_suggestion_answers",target_column="id",deptype="a")])
    prior=dict(reviewed_prior_acl_changes=[dict(role="authenticated",relation="prior"+str(i),privilege="TRUNCATE") for i in range(30)])
    findings=dict(candidate_additional_scoped_removals=sorted(b.CANDIDATES))
    return fresh,prior,findings

class ExpandedReviewTests(unittest.TestCase):
    def test_recompute_set_only_authority_without_claiming_api_exposure(self):
        roles,paths=role_fixture()
        row=routine("f","begin return; end",acl=["delegate=X/postgres"])
        rows,roots=b.role_inventory({"routines":[row]},roles,paths,authority)
        self.assertIn(r.ident(row),roots)
        actor=next(x for x in rows[0]["access"] if x["actor"]=="authenticated")
        self.assertFalse(actor["observed_execute"])
        self.assertFalse(actor["explicit_initial_acl_model"])
        self.assertTrue(actor["after_set_acl_lead"])
        self.assertFalse(actor["schema_usage_and_api_exposure_proven"])
        self.assertFalse(rows[0]["semantic_closure_verified"])
        # NULL ACL is PostgreSQL's default PUBLIC EXECUTE, not an empty ACL.
        default=routine("g","begin return; end",acl=None)
        result,_=b.role_inventory({"routines":[default]},roles,paths,authority)
        self.assertTrue(all(x["explicit_initial_acl_model"] for x in result[0]["access"]))
    def test_exact_ten_descriptors_keep_inverse_and_hold(self):
        roles,paths=role_fixture();fresh,prior,findings=candidates_fixture()
        result=b.review_candidates(fresh,prior,findings,roles,paths,authority)
        self.assertEqual(len(result),10)
        self.assertEqual({x["status"] for x in result},{"HOLD_EXACT_DIRECT_CELL_REHEARSAL"})
        for x in result:
            self.assertEqual(x["candidate_remove_cell"],x["candidate_restore_cell"])
            self.assertFalse(x["execution_authorized"])
            self.assertFalse(x["post_revoke_effective_verified"])
            self.assertFalse(x["grant_dependency_verified"])
    def test_residual_grants_custody_and_sequence_holds(self):
        roles,paths=role_fixture();fresh,prior,findings=candidates_fixture()
        rel=next(x for x in fresh["relations"] if x["name"]=="roadmap_suggestions")
        rel["acl"]+=["=D/postgres","delegate=x/postgres"]
        rel["acl"][1]="authenticated=D*xtm/postgres"
        fresh["columns"][0]["acl"]=["delegate=x/postgres"]
        fresh["sequence_links"]=[]
        cell=next(x for x in fresh["acl_cells"] if x["name"]=="roadmap_suggestion_answers")
        cell["can_set_owner"]=True
        result=b.review_candidates(fresh,prior,findings,roles,paths,authority)
        by={(x["role"],x["relation"],x["privilege"]):x for x in result}
        flags=by[("authenticated","roadmap_suggestions","TRUNCATE")]["review_flags"]
        self.assertIn("DIRECT_EXACT_NON_GRANTABLE_CELL_NOT_BOUND",flags)
        self.assertIn("PUBLIC_OR_INHERITED_RESIDUAL",flags)
        ref=by[("authenticated","roadmap_suggestions","REFERENCES")]
        self.assertIn("PUBLIC_OR_INHERITED_RESIDUAL",ref["review_flags"])
        self.assertIn("COLUMN_REFERENCES_RESIDUAL",ref["review_flags"])
        self.assertIn("OWNER_OR_ADMIN_PATH",by[("authenticated","roadmap_suggestion_answers","TRIGGER")]["review_flags"])
        self.assertIn("SEQUENCE_DEPENDENCY_NOT_BOUND",by[("anon","roadmap_suggestion_answers_id_seq","UPDATE")]["review_flags"])
    def test_unexpected_candidate_and_acl_format_refuse(self):
        roles,paths=role_fixture();fresh,prior,findings=candidates_fixture()
        a=copy.deepcopy(findings);a["candidate_additional_scoped_removals"].pop()
        with self.assertRaises(r.Hold):b.review_candidates(fresh,prior,a,roles,paths,authority)
        a=copy.deepcopy(fresh);a["relations"][0]["acl"].append("authenticated=Z/postgres")
        with self.assertRaises(r.Hold):b.review_candidates(a,prior,findings,roles,paths,authority)
        a=copy.deepcopy(prior);a["reviewed_prior_acl_changes"][0]=dict(role="anon",relation="roadmap_suggestion_answers_id_seq",privilege="UPDATE")
        with self.assertRaises(r.Hold):b.review_candidates(fresh,a,findings,roles,paths,authority)
        self.assertEqual(b.acl_cells(['"Odd""role"=x/postgres'],roles,authority,"arwx"),[('Odd"role',"x","postgres",False)])
    def test_graph_transitive_cycle_trigger_cascade_and_column_entry(self):
        root=routine("root","begin perform public.helper(); end")
        body="begin perform public.root(); update public.roadmap_tasks set title='x'; execute 'select 1'; end"
        helper=routine("helper",body,source_only=True)
        opaque=routine("opaque","",source_only=True)
        opaque.update(language="c",extension="opaque",definition_provenance="unbound")
        relations=[dict(schema="public",name=t) for t in ("roadmap_tasks","roadmap_suggestion_answers","weekly_focus_entries")]
        old=dict(relations=copy.deepcopy(relations),rules=[],columns=[])
        fresh=dict(relations=relations,routines=[root,helper,opaque],
                   triggers=[dict(schema="public",relation="roadmap_tasks",name="history",function_schema="public",
                                  function_name="opaque",function_types="",function_body_sha256=opaque["body_sha256"])],
                   foreign_keys=[dict(schema="public",relation="roadmap_suggestion_answers",target_schema="public",
                                      target_relation="roadmap_tasks",delete_action="c",update_action="a")],
                   rules=[dict(schema="public",relation="roadmap_tasks",name="rule",definition_sha256="a"*64)],
                   columns=[dict(schema="public",relation="weekly_focus_entries",name="payload",default_sha256="b"*64,generated="")],
                   policies=[dict(schema="public",relation="weekly_focus_entries",name="own",
                                  using_expression="public.root()",using_sha256=r.sha("public.root()"),check_expression=None,check_sha256=None)],
                   acl_cells=[],column_cells=[dict(role="authenticated",relation="weekly_focus_entries",name="payload",privileges=["UPDATE"])])
        edges,gaps,dyn,prov,direct=b.build_graph(old,fresh,{r.ident(helper):{"body":body}},assembly)
        a=b.reachable(b.routine_node(r.ident(root)),edges,gaps,dyn)
        self.assertEqual(a["protected_relation_leads"],[("relation","public","roadmap_suggestion_answers"),("relation","public","roadmap_tasks")])
        self.assertGreater(a["dynamic_lead_count"],0)
        self.assertIn(b.routine_node(r.ident(opaque)),a["review_nodes"])
        self.assertIn("CANONICAL_DEFINITION_AND_CONFIGURATION_NOT_BOUND",gaps[b.routine_node(r.ident(helper))])
        wf=("relation","public","weekly_focus_entries")
        self.assertIn(("authenticated","UPDATE","payload"),direct[wf])
        self.assertIn("DEFAULT_EXACT_TEXT_NOT_BOUND:payload",gaps[wf])
        self.assertEqual(prov[b.routine_node(r.ident(helper))],"source_only")
        self.assertFalse(a["semantic_closure_verified"])
        a=copy.deepcopy(fresh);a["policies"][0]["using_sha256"]="c"*64
        with self.assertRaises(r.Hold):b.build_graph(old,a,{r.ident(helper):{"body":body}},assembly)
        a=copy.deepcopy(fresh);a["routines"][0]["exact_definition"]+=" "
        with self.assertRaises(r.Hold):b.build_graph(old,a,{r.ident(helper):{"body":body}},assembly)

if __name__=="__main__":unittest.main()
