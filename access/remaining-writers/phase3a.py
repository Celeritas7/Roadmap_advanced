#!/usr/bin/env python3
"""Bind the existing owner-local capture to reviewed repository sources.
Offline only; creates a new private successor overlay, never SQL or an installer.
"""
import argparse
from pathlib import Path
import re
import json
import os
import subprocess
import sys
import tempfile
import resolve as r

HERE = Path(__file__).resolve().parent
BROWSER = {"anon", "authenticated"}
HASH = re.compile(r"[a-f0-9]{64}\Z")
MUTABLE = {"body_sha256", "definition_sha256"}

def manifest():
    m = r.strict_json(r.read(HERE / "phase3a-sources.json"))
    rows = r.index(m["routines"], r.ident)
    r.need(m["protocol"] == "rm.a5c.cross-app-drift.v1" and len(rows) == 14
           and sum(v["before"] is None for v in rows.values()) == 4
           and sum(v["schema"] == "public" for v in rows.values()) == 5,
           "PHASE3A_MANIFEST_SCOPE")
    return m

def pinned(path, digest):
    r.need(isinstance(digest, str) and HASH.fullmatch(digest), "PHASE3A_DIGEST_FORMAT")
    b = r.read(path)
    r.need(r.sha(b) == digest, "PHASE3A_INPUT_PIN")
    return r.strict_json(b)

def field_value(row, field):
    r.need(field in row, "PHASE3A_METADATA_FIELD")
    value = row[field]
    return sorted(value) if field in {"acl", "execute_roles"} and isinstance(value, list) else value

def check_routine_drift(cur, fresh, m):
    """Only the exact fourteen observed source changes can enter the overlay."""
    expected = r.index(m["routines"], r.ident)
    before = r.index(cur["routines"], r.ident)
    after = r.index(fresh["routines"], r.ident)
    diff = r.compare(cur["routines"], fresh["routines"], r.ident, r.ROUTINE_FIELDS)
    added = {k for k,v in expected.items() if v["before"] is None}
    changed = set(expected) - added
    r.need(not diff["missing"] and set(map(tuple,diff["added"])) == added
           and set(map(tuple,diff["changed"])) == changed, "PHASE3A_UNEXPECTED_ROUTINE_DRIFT")
    for k, e in expected.items():
        a = after[k]
        r.need(a["body_sha256"] == e["after"] and a["owner"] == e["owner"]
               and a["kind"] == "f" and a["language"] == e["language"]
               and a["definer"] is True and a["volatility"] == "v"
               and a["default_count"] == 0 and a["extension"] is None
               and isinstance(a["definition_sha256"],str) and HASH.fullmatch(a["definition_sha256"]),
               "PHASE3A_AFTER_METADATA_HOLD")
        roles = a["execute_roles"]
        r.need(isinstance(roles,list) and len(set(roles)) == len(roles)
               and set(roles) <= r.ACTORS, "PHASE3A_EXECUTE_MATRIX_HOLD")
        expected_browser = ({"authenticated"} if e["schema"] == "public" and e["browser_execute"]
                            else {"anon"} if e["schema"] == "cp_excel_rpc_private" and e["browser_execute"]
                            else set())
        r.need(set(roles) & BROWSER == expected_browser, "PHASE3A_BROWSER_EXECUTE_HOLD")
        if k in added:
            # Source package explicitly revokes public/managed/capability grants,
            # then grants one capability role, under cp_excel_owner custody.
            expected_acl = sorted(["cp_excel_owner=X/cp_excel_owner",
                                  e["grantee"]+"=X/cp_excel_owner"])
            r.need(isinstance(a["acl"],list) and sorted(a["acl"]) == expected_acl
                   and set(roles) == {"cp_excel_owner"}, "PHASE3A_ADDED_ACL_HOLD")
        else:
            b = before[k]
            r.need(b["body_sha256"] == e["before"], "PHASE3A_BEFORE_HASH_HOLD")
            fields = {f for f in r.ROUTINE_FIELDS if field_value(a,f) != field_value(b,f)}
            r.need(fields == MUTABLE, "PHASE3A_NON_BODY_DRIFT_HOLD")
    return diff

def verify_proof(m, proof):
    r.need(all(proof.get(k) == m[k] for k in ("protocol","commonplace","akatsuki"))
           and all(proof.get(k) is False for k in ("semantic_closure_verified","installation_authorized","activation_authorized")),
           "PHASE3A_SOURCE_PROOF_HOLD")
    expected = r.index(m["routines"], r.ident)
    actual = r.index(proof["routines"], r.ident)
    r.need(set(actual) == set(expected), "PHASE3A_SOURCE_SCOPE")
    for k,e in expected.items():
        a = actual[k]
        r.need(all(a.get(f) == v for f,v in e.items()) and isinstance(a["body"],str)
               and r.sha(a["body"].replace("\r","")) == e["after"]
               and isinstance(a["source_header"],str)
               and a["dynamic_lexical_lead"] is False, "PHASE3A_SOURCE_BODY_HOLD")
    return actual

def bind_definitions(old, cur, fresh, prior, source, body_parts):
    """Never reuse an old definition with a different fresh digest.
    Repository body bytes are evidence, not pg_get_functiondef output.
    """
    old_by = r.index(old["routines"],r.ident)
    cur_by = r.index(cur["routines"],r.ident)
    prior_by = r.index(prior["routine_dispositions"],lambda x:tuple(x["identity"]))
    received = {r.ident(x) for x in fresh["routines"] if x.get("exact_definition") is not None}
    requested = {r.ident(x) for x in r.want_rows(cur,prior) if x["need_body"]}
    r.need(received <= requested, "PHASE3A_UNREQUESTED_DEFINITION")
    rows=[]; counts={"retained_canonical":0,"fresh_canonical":0,"source_only":0,"unbound":0}
    for row in fresh["routines"]:
        k = r.ident(row); n = dict(row)
        def checked(d):
            if not isinstance(d,str) or r.sha(d) != row["definition_sha256"]:
                return False
            parts = body_parts(d)
            return parts is not None and r.sha(parts[1].replace("\r","")) == row["body_sha256"]
        current = row.get("exact_definition")
        if current is not None:
            r.need(checked(current), "PHASE3A_FRESH_CANONICAL_HOLD")
            if k in source:
                r.need(body_parts(current)[1].replace("\r","") == source[k]["body"].replace("\r",""),
                       "PHASE3A_CAPTURE_SOURCE_BODY_HOLD")
            provenance="fresh_canonical"
        else:
            candidates=[prior_by.get(k,{}).get("exact_definition"),
                        cur_by.get(k,{}).get("exact_definition"),old_by.get(k,{}).get("exact_definition")]
            current=next((d for d in candidates if checked(d)),None)
            provenance="retained_canonical" if current is not None else ("source_only" if k in source else "unbound")
        counts[provenance]+=1
        n["exact_definition"]=current
        n["definition_provenance"]=provenance
        rows.append(n)
    return rows,counts

def main(argv=None):
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--capture-dir",required=True,type=Path)
    p.add_argument("--capture-sha256",required=True)
    p.add_argument("--transport-sha256",required=True)
    p.add_argument("--decisions-sha256",required=True)
    p.add_argument("--commonplace-root",required=True,type=Path)
    p.add_argument("--akatsuki-root",required=True,type=Path)
    args=p.parse_args(argv)
    os.umask(0o077)
    root=HERE.parent.parent
    rev=subprocess.check_output(["git","rev-parse","HEAD"],cwd=root,text=True).strip()
    r.need(subprocess.run(["git","merge-base","--is-ancestor","448509a8997f24da6ef210070ca19bf2fc59aa2d",rev],cwd=root).returncode==0
           and not subprocess.check_output(["git","status","--porcelain","--untracked-files=no"],cwd=root,text=True).strip(),
           "PHASE3A_CHECKOUT_HOLD")
    review=r.local_review()
    authority=review.module("minimum-closure/Roadmap_RM_A5C_final_authority.py","phase3a_authority")
    assembly=review.module("minimum-closure/Roadmap_RM_A5C_consolidated_assembly.py","phase3a_assembly")
    # The original authority and both private packets remain immutable.
    old,cur=authority.load()
    authority.bind(old,cur)
    cap=args.capture_dir.expanduser().absolute()
    r.need(cap.parent == authority.ASSEMBLY and cap.name.startswith("remaining-writers-"),
           "PHASE3A_CAPTURE_PATH_HOLD")
    fresh=pinned(cap/"capture-PRIVATE.json",args.capture_sha256)
    transport=pinned(cap/"transport-PRIVATE.json",args.transport_sha256)
    report=pinned(cap/"remaining-decisions-PRIVATE.json",args.decisions_sha256)
    r.need(report["protocol"]=="rm.a5c.remaining-writers.v1" and report["status"]=="HOLD"
           and report["private_semantic_writer_closure_verified"] is False
           and report["capture_sha256"]==args.capture_sha256
           and report["transport_sha256"]==args.transport_sha256
           and report["transport"]==transport and transport["capture_sha256"]==args.capture_sha256
           and transport["backend_tls"] is fresh["connection"]["tls"]
           and r.connection_ok(fresh["connection"],transport["proof"],
                               transport["pooler_hop_explicitly_accepted"]),
           "PHASE3A_CAPTURE_ATTESTATION_HOLD")
    prior=r.find_pinned(authority.ASSEMBLY.glob("writer-dispositions-*/dispositions-PRIVATE.json"),
                        report["prior_dispositions_sha256"])
    successor=r.find_pinned((authority.ASSEMBLY/review.DRAFT_DIR).glob("app-contract-successor-*/successor-PRIVATE.json"),
                            report["prior_successor_sha256"])
    r.need(prior["protocol"]=="rm.a5c.private-writer-dispositions.v1" and prior["status"]=="HOLD"
           and len(prior["routine_dispositions"])==524
           and len(prior["reviewed_prior_replacements"])==4
           and len(prior["reviewed_prior_acl_changes"])==30
           and all(prior[k] is False for k in ("private_semantic_writer_closure_verified","installation_authorized","activation_authorized"))
           and successor["protocol"]=="rm.a5c.private-package-successor.v1" and successor["status"]=="HOLD"
           and successor["entryRefusalRetained"] is True and successor["emptyStateInverseOnly"] is True
           and r.sha(successor["forward_review"])==successor["forward"]
           and r.sha(successor["inverse_review"])==successor["inverse"]
           and all(successor[k] is False for k in ("private_semantic_writer_closure_verified","installation_authorized","activation_authorized","sql_executed","database_connected")),
           "PHASE3A_PRIOR_PACKET_HOLD")
    targets=review.TARGETS|{"akatsuki_broadcast_rules"}
    drift=r.freshness(cur,fresh,targets)
    r.need(drift==report["freshness"] and all(r.drift_count(v)==0 for k,v in drift.items() if k!="routines"),
           "PHASE3A_OTHER_CATALOG_DRIFT")
    m=manifest()
    r.need(check_routine_drift(cur,fresh,m)==drift["routines"], "PHASE3A_DRIFT_MISMATCH")
    findings=r.relation_findings(fresh,cur["acl_cells"],targets)
    refs=r.reference_decisions(fresh)
    r.need(json.loads(json.dumps(findings))==report["relation_findings"] and json.loads(json.dumps(refs))==report["supplemental_references"]
           and all(v["matched"] for v in refs) and findings["reminder_view_metadata_matches"],
           "PHASE3A_RELATION_REFERENCE_HOLD")
    proc=subprocess.run(["node",str(HERE/"phase3a-source.mjs"),str(args.commonplace_root.expanduser()),
                         str(args.akatsuki_root.expanduser()),"--private-proof"],
                        stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=90)
    r.need(proc.returncode==0 and len(proc.stdout)<=r.CAP,"PHASE3A_SOURCE_VERIFICATION_HOLD")
    proof=r.strict_json(proc.stdout)
    by=verify_proof(m,proof)
    rows,counts=bind_definitions(old,cur,fresh,prior,by,assembly.body_parts)
    # Keep the entire fresh capture's scope, and both old evidence and exact
    # source provenance. Do not send the older authority/worksheet through a
    # routine-count override: the next review must explicitly rebuild paths.
    overlay=dict(fresh,routines=rows)
    result={"protocol":"rm.a5c.cross-app-successor-overlay.v1","status":"HOLD_PHASE3B_REQUIRED",
            "capture_sha256":args.capture_sha256,"transport_sha256":args.transport_sha256,
            "decisions_sha256":args.decisions_sha256,
            "prior_dispositions_sha256":report["prior_dispositions_sha256"],
            "prior_successor_sha256":report["prior_successor_sha256"],
            "source_manifest_sha256":r.sha(r.read(HERE/"phase3a-sources.json")),
            "source_proof":proof,"catalog_overlay":overlay,"definition_counts":counts,
            "routine_drift":drift["routines"],"relation_findings":findings,
            "source_body_matches":14,"canonical_source_only_requires_review":True,
            "transitive_dependency_closure_verified":False,"private_semantic_writer_closure_verified":False,
            "old_authority_recomputed":False,"database_connected":False,"hosted_writes":False,
            "installation_authorized":False,"activation_authorized":False}
    raw=(json.dumps(result,sort_keys=True,ensure_ascii=False,indent=2)+"\n").encode()
    r.need(len(raw)<=r.CAP,"PHASE3A_OVERLAY_CAP")
    out=Path(tempfile.mkdtemp(prefix="phase3a-successor-",dir=authority.ASSEMBLY))
    r.write(out/"successor-overlay-PRIVATE.json",raw)
    print("Private successor overlay (keep local):",out)
    print(json.dumps({"status":result["status"],"source_body_matches":14,"added":4,"changed":10,
                      "definition_counts":counts,"overlay_sha256":r.sha(raw),
                      "database_connected":False,"hosted_writes":False,
                      "private_semantic_writer_closure_verified":False,
                      "installation_authorized":False,"activation_authorized":False},indent=2))
    return out/"successor-overlay-PRIVATE.json",r.sha(raw)

if __name__=="__main__":
    try: main()
    except Exception as exc:
        reason=str(exc) if isinstance(exc,r.Hold) and re.fullmatch(r"[A-Z0-9_]+",str(exc)) else "PHASE3A_PRIVATE_INPUT_HOLD"
        print(json.dumps({"status":"HOLD_PHASE3A_STOPPED","reason":reason,"database_connected":False,
                          "hosted_writes":False,"installation_authorized":False,"activation_authorized":False}))
        sys.exit(1)
