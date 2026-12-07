import unittest
from review import *

def routine(k,body="a"*64,definer=True,language="plpgsql"):
    return {"schema":k[0],"name":k[1],"types":k[2],"body_sha256":body,"definition_sha256":"b"*64,
            "owner":"postgres","definer":definer,"language":language,"acl":[]}

class DispositionTests(unittest.TestCase):
    def test_pins(self):
        verify_local_sources()
        m=manifest();self.assertEqual(sum(len(s["entries"]) for s in m["sources"]),39)
    def test_exact_source_and_drift(self):
        refs=references(manifest())
        k=("public","akatsuki_ack","text, bigint, jsonb, jsonb, text")
        e=refs[k][0];r=routine(k,e["body_sha256"],e["definer"],e["language"])
        d=disposition(r,None,None,refs,set(),[])
        self.assertEqual(d["disposition"],"RETAIN_BOUNDED_HUB_LANE")
        self.assertFalse(d["semantic_closure_verified"])
        for edit in ({"body_sha256":"f"*64},{"owner":"unknown"},{"definer":not e["definer"]}):
            changed=disposition({**r,**edit},None,None,refs,set(),[])
            self.assertEqual(changed["disposition"],"HOLD_KNOWN_IDENTITY_BODY_DRIFT")
        overload=disposition({**r,"types":"text"},None,None,refs,set(),[])
        self.assertEqual(overload["disposition"],"HOLD_EXACT_BODY_NOT_REBOUND")
    def test_suggestion_and_reminder_decisions(self):
        refs=references(manifest())
        for k,expected in [(("public","ga_roadmap_answer_suggestion","jsonb, uuid"),"HOLD_LEGACY_SUGGESTION_WRITER"),
                           (("public","akatsuki_task_register","text, text, text, text, text, uuid"),"PRESERVE_REMINDER_SCOPE_REVIEW")]:
            e=refs[k][0];self.assertEqual(disposition(routine(k,e["body_sha256"],e["definer"],e["language"]),None,None,refs,set(),[])["disposition"],expected)
    def test_unknown_is_never_clear(self):
        k=("public","unknown","")
        for detail,expected in [(None,"HOLD_EXACT_BODY_NOT_REBOUND"),
              ({"body_rebound":True,"writes":["roadmap_suggestions"],"dynamic":[]},"HOLD_PROTECTED_WRITE_EFFECT"),
              ({"body_rebound":True,"writes":[],"dynamic":["execute"]},"HOLD_DYNAMIC_OR_UNBOUND_EFFECT"),
              ({"body_rebound":True,"writes":[],"dynamic":[]},"REVIEW_PRESERVE_OTHER_OR_READ_PATH")]:
            d=disposition(routine(k),None,detail,{},set(),[])
            self.assertEqual(d["disposition"],expected);self.assertFalse(d["execution_authorized"]);self.assertFalse(d["semantic_closure_verified"])
    def test_replacement_and_collision(self):
        k=("public","roadmap_start_session","uuid, text, text")
        self.assertEqual(disposition(routine(k),None,None,{}, {k},[])["disposition"],"BOUND_EXACT_REPLACEMENT")
        k=("public","ga_roadmap_minimum_snapshot","")
        self.assertEqual(disposition(routine(k),None,None,{},set(),[])["disposition"],"HOLD_NEW_OBJECT_COLLISION")
    def test_narrow_direct_scope(self):
        bound={("authenticated","akatsuki_requests","TRUNCATE")}
        self.assertEqual(privilege_disposition("authenticated","akatsuki_requests","TRUNCATE",bound),"BOUND_30_CELL_REMOVAL")
        self.assertEqual(privilege_disposition("authenticated","roadmap_tasks","UPDATE",bound),"BOUND_PROTECTED_ROW_FENCE_ONLY")
        self.assertEqual(privilege_disposition("authenticated","roadmap_suggestion_answers","DELETE",bound),"HOLD_LEGACY_SUGGESTION_AUTHORITY")
        self.assertEqual(privilege_disposition("authenticated","weekly_focus_entries","INSERT",bound),"HOLD_JOURNAL_AUTHORITY")
        self.assertEqual(privilege_disposition("authenticated","akatsuki_cursors","UPDATE",bound),"REVIEW_CURSOR_WRITE")
        self.assertEqual(privilege_disposition("service_role","akatsuki_requests","UPDATE",bound),"REVIEW_PRIVILEGED_OR_INHERITED_PATH")
    def test_missing_cells_are_not_denials(self):
        changes=[{"role":"authenticated","relation":"synthetic"+str(i),"privilege":"TRUNCATE"} for i in range(30)]
        rs=privilege_rows({"relations":[],"effective_relation_privileges":[],"columns":[]},{"relations":[],"acl_cells":[],"columns":[]},changes)
        self.assertTrue(all(not r["metadata_matched"] for r in rs))
        self.assertTrue(all(c["latest_matrix_missing"] and c["latest_effective"] is None for r in rs for c in r["cells"]))
    def test_private_report_escapes_definitions(self):
        plan={"required_decisions":[],"routine_dispositions":[{"priority":0,"identity":["public","x",""],"disposition":"HOLD",
              "rationale":"<script>","exact_definition":"</pre><script>bad</script>"}],"relation_dispositions":[],
              "reviewed_prior_replacements":[],"reviewed_prior_acl_changes":[]}
        result=report(plan);self.assertNotIn("<script>",result);self.assertIn("&lt;script&gt;",result)

if __name__=="__main__":unittest.main()
