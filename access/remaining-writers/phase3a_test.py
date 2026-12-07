import copy
from pathlib import Path
import re
import sys
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parent))
import phase3a as m
import resolve as r

def synthetic():
    old=[];fresh=[]
    for e in m.manifest()["routines"]:
        roles=(["authenticated"] if e["schema"]=="public" and e["browser_execute"]
               else ["anon"] if e["schema"]=="cp_excel_rpc_private" and e["browser_execute"] else [])
        if e["owner"]=="cp_excel_owner": roles.append("cp_excel_owner")
        acl=["cp_excel_owner=X/cp_excel_owner",e["grantee"]+"=X/cp_excel_owner"] if e["before"] is None else []
        row={f:e[f] for f in ("schema","name","types","owner","language")}
        row.update(kind="f",definer=True,volatility="v",default_count=0,extension=None,
                   acl=acl,execute_roles=roles,body_sha256=e["after"],definition_sha256="a"*64)
        fresh.append(row)
        if e["before"] is not None:
            old.append(dict(row,body_sha256=e["before"],definition_sha256="b"*64))
    # Unrelated routine remains identical and is not admitted by name alone.
    ordinary=dict(old[0],schema="public",name="unrelated",types="",body_sha256="c"*64)
    old.append(copy.deepcopy(ordinary));fresh.append(copy.deepcopy(ordinary))
    return {"routines":old},{"routines":fresh}

def parts(d):
    match=re.search(r"\bAS\s+(\$\$)",d)
    if not match:return None
    return d[:match.end()],d[match.end():d.rfind("$$")],d[d.rfind("$$"):]

class Phase3ATests(unittest.TestCase):
    def test_exact_manifest(self):
        old,fresh=synthetic()
        drift=m.check_routine_drift(old,fresh,m.manifest())
        self.assertEqual((len(drift["added"]),len(drift["changed"]),len(drift["missing"])),(4,10,0))
    def test_refuse_unknown_changes_and_missing(self):
        old,fresh=synthetic()
        variants=[]
        a=copy.deepcopy(fresh);a["routines"][-1]["body_sha256"]="d"*64;variants.append(a)
        a=copy.deepcopy(fresh);a["routines"].pop();variants.append(a)
        a=copy.deepcopy(fresh);a["routines"].append(dict(a["routines"][0],name="another"));variants.append(a)
        a=copy.deepcopy(fresh);a["routines"].append(copy.deepcopy(a["routines"][0]));variants.append(a)
        for a in variants:
            with self.assertRaises(r.Hold):m.check_routine_drift(old,a,m.manifest())
    def test_refuse_hash_authority_or_acl_drift(self):
        old,fresh=synthetic()
        for i,key,value in [(0,"body_sha256","0"*64),(0,"acl",["=X/cp_excel_owner"]),
                            (0,"execute_roles",["cp_excel_owner","anon"]),(0,"owner","postgres"),
                            (4,"acl",["anon=X/cp_excel_owner"]),(4,"volatility","s"),
                            (4,"definition_sha256","b"*64),(9,"execute_roles",["authenticated"])]:
            a=copy.deepcopy(fresh);a["routines"][i][key]=value
            with self.assertRaises(r.Hold,msg=f"{i}:{key}"):m.check_routine_drift(old,a,m.manifest())
        b=copy.deepcopy(old);b["routines"][0]["body_sha256"]="0"*64
        with self.assertRaises(r.Hold):m.check_routine_drift(b,fresh,m.manifest())
    def test_rebind_without_stale_canonical(self):
        prev="CREATE FUNCTION x() RETURNS text AS $$old$$"
        nxt="CREATE FUNCTION x() RETURNS text AS $$new$$"
        rows=[dict(schema="public",name="r"+str(i),types="",kind="f",language="sql",extension=None,
                   body_sha256=r.sha("old"),definition_sha256=r.sha(prev),exact_definition=None) for i in range(524)]
        cur={"routines":copy.deepcopy(rows)};old={"routines":copy.deepcopy(rows)}
        prior={"routine_dispositions":[{"identity":list(r.ident(x)),"exact_definition":None} for x in rows]}
        prior["routine_dispositions"][0]["exact_definition"]=prev
        prior["routine_dispositions"][1]["exact_definition"]=prev
        fresh={"routines":copy.deepcopy(rows)}
        fresh["routines"][1].update(body_sha256=r.sha("new"),definition_sha256=r.sha(nxt))
        fresh["routines"][2].update(exact_definition=prev)
        source={r.ident(rows[1]):{"body":"new"}}
        bound,counts=m.bind_definitions(old,cur,fresh,prior,source,parts)
        self.assertEqual(counts,{"retained_canonical":1,"fresh_canonical":1,"source_only":1,"unbound":521})
        self.assertIsNone(bound[1]["exact_definition"])
        self.assertEqual(bound[1]["definition_provenance"],"source_only")
        self.assertEqual(bound[0]["exact_definition"],prev)
        self.assertEqual(bound[2]["exact_definition"],prev)
        a=copy.deepcopy(fresh);a["routines"][2]["exact_definition"]=nxt
        with self.assertRaises(r.Hold):m.bind_definitions(old,cur,a,prior,source,parts)
        a=copy.deepcopy(fresh);a["routines"][0]["exact_definition"]=prev
        with self.assertRaises(r.Hold):m.bind_definitions(old,cur,a,prior,source,parts)
    def test_proof_must_match_and_never_claim_closure(self):
        manifest=m.manifest()
        bad=dict(manifest,semantic_closure_verified=True,installation_authorized=False,activation_authorized=False)
        with self.assertRaises(r.Hold):m.verify_proof(manifest,bad)

if __name__=="__main__":unittest.main()
