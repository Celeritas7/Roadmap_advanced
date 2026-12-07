import importlib.util
from pathlib import Path
import unittest

path=Path(__file__).with_name("resolve.py")
spec=importlib.util.spec_from_file_location("remaining_writers",path)
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

class RemainingWriterTests(unittest.TestCase):
    def test_retained_pin(self):
        m.local_review()
    def test_query_scope_and_guard(self):
        target={str(i) for i in range(24)}
        q=m.build_query([dict(schema="public",name="o'ne",types="",need_body=True)],target)
        self.assertTrue(q.lstrip().startswith("-- Metadata-only"))
        self.assertIn("begin transaction isolation level repeatable read read only;",q)
        self.assertIn("o''ne",q)
        self.assertIn("and transaction_isolation='repeatable read' and (tls or false)",q)
        self.assertIn("and (tls or true)",m.build_query([],target,True))
        self.assertIn("p.extension is null",q)
        self.assertIn("n.nspname in ('public','ga_private','cp_excel_private','cp_excel_rpc_private')",q)
        self.assertIn("from wanted w where (w.schema,w.name,w.types)",q)
        self.assertNotIn("n.nspname in (select schema from wanted",q)
        self.assertTrue(q.rstrip().endswith("rollback;"))
        self.assertNotIn("/*__",q)
        self.assertNotIn("from public.weekly_focus_entries",q.lower())
        with self.assertRaises(m.Hold):m.build_query([],{"x"})
    def test_missing_and_changed_are_not_success(self):
        old=[{"name":"a","acl":None},{"name":"b","acl":["x","y"]}]
        now=[{"name":"b","acl":["y","x"]},{"name":"c","acl":[]}]
        self.assertEqual(m.compare(old,now,lambda r:r["name"],("acl",)),{"missing":["a"],"added":["c"],"changed":[]})
        self.assertEqual(m.compare([old[0]],[{"name":"a","acl":[]}],lambda r:r["name"],("acl",))["changed"],["a"])
    def test_missing_field_refuses(self):
        with self.assertRaises(m.Hold):m.compare([{"name":"a","acl":None}],[{"name":"a"}],lambda r:r["name"],("acl",))
    def test_connection(self):
        a=dict(server_version="170006",transaction_read_only="on",transaction_isolation="repeatable read",
               database_matches=True,current_user_matches=True,session_user_matches=True,tls=True)
        proof=dict(client_tls_verified=True,sslmode="verify-full",gssencmode="disable",protocol="TLSv1.3",endpoint_matches=True)
        self.assertTrue(m.connection_ok(a,proof))
        for key in a:
            self.assertFalse(m.connection_ok({k:v for k,v in a.items() if k!=key},proof,True))
        for key in proof:
            self.assertFalse(m.connection_ok(a,{k:v for k,v in proof.items() if k!=key},True))
        pooler=dict(a,tls=False)
        self.assertFalse(m.connection_ok(pooler,proof))
        self.assertTrue(m.connection_ok(pooler,proof,True))
        self.assertFalse(m.connection_ok(pooler,dict(proof,sslmode="require"),True))
        self.assertFalse(m.connection_ok(pooler,dict(proof,client_tls_verified=False),True))
        self.assertFalse(m.connection_ok(dict(pooler,transaction_read_only="off"),proof,True))
        self.assertFalse(m.connection_ok(dict(pooler,session_user_matches=False),proof,True))
    def test_reference_mismatch_remains_held(self):
        self.assertEqual(len(m.supplement()),5)
        r=m.reference_decisions({"routines":[]})
        self.assertEqual({x["decision"] for x in r},{"HOLD_REFERENCE_DRIFT"})
        self.assertTrue(all(not x["semantic_closure_verified"] for x in r))
    def test_bound_body_requests_only(self):
        prior={"routine_dispositions":[{"identity":["public","r"+str(i),""],"exact_definition":None} for i in range(524)]}
        prior["routine_dispositions"][0]["exact_definition"]="old"
        rows=[dict(schema="public",name="r"+str(i),types="",kind="f",language="sql",extension=None) for i in range(524)]
        rows[1]["extension"]="vector";rows[2]["language"]="c";rows[3]["kind"]="a"
        requests=m.want_rows({"routines":rows},prior)
        self.assertEqual([r["need_body"] for r in requests[:5]],[False,False,False,False,True])
    def test_incomplete_matrix_refuses(self):
        with self.assertRaises(m.Hold):m.relation_findings({"relations":[],"acl_cells":[]},[],{"missing"})

if __name__=="__main__":unittest.main()
