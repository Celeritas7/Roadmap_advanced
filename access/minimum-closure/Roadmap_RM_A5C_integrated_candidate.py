#!/usr/bin/env python3
"""RM-A5C combined private candidate review. No DB, network or SQL execution.
Reuse the sealed original/final metadata and retained assembly, do not recapture.
The two supporting reviewed source files must be alongside this script.
"""
import argparse
from collections import Counter
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import tempfile
import types

REV = "f6e4e095970d4f5500ab7c9ef78ceee5336b852b"
SOURCE_PINS = {
    "Roadmap_RM_A5C_final_authority.py": "2f06ba648be85fbe2f5b81ddb0f2b8cb8e3bb02d",
    "Roadmap_RM_A5C_consolidated_assembly.py": "c6902d99a170dfd111aea9db2265575ac80c7cc7",
}
REVIEWED_IMPLEMENTATION = {
    "receiver_renderer": "ad4c0ca4bf2e6e207b4b314d155bbc491d5f3db9",
    "native_additions": "47fdc658a40b15ed442f3edc1cc2088d6c3e5481",
    "integrated_fixture": "acab95a02795836e2b1c6a31c5da75bb13154243",
    "managed_inverse": "466737c1ad82d5a4b832db19bdb8854301500965",
    "observed_postconditions": "4311e15cf88f1b5f988e8dd1584e8a709003caec",
}
DEPENDENCIES = {"roadmap_comparisons", "roadmap_daily_logs", "roadmap_suggestions", "roadmap_task_resources"}
# Existing fixture has 6 inbound actions, including task parent and sessions.
HOLD_CODES = [
    "PRIVATE_SEMANTIC_WRITER_CLOSURE_NOT_ESTABLISHED",
    "ACTUAL_MANAGED_EVENT_BODIES_AND_EXTERNAL_EFFECTS_NOT_ESTABLISHED",
    "ACTUAL_CREATOR_CUSTODY_AND_ADMIN_EXCEPTION_NOT_ACCEPTED",
    "PRODUCTION_PRE_POSTCONDITION_RENDERER_NOT_QUALIFIED",
    "HOSTED_CALLERS_AND_QUIESCENCE_NOT_VERIFIED",
    "FRESHNESS_AND_EXACT_INSTALLATION_APPROVAL_REQUIRED",
]

class Hold(Exception):
    pass

def need(ok, code):
    if not ok:
        raise Hold(code)

def sha(b):
    return hashlib.sha256(b.encode("utf-8") if isinstance(b, str) else b).hexdigest()

def git_blob(b):
    return hashlib.sha1(("blob %d\0" % len(b)).encode() + b).hexdigest()

def module(path, pin, name):
    need(path.is_file() and not path.is_symlink() and path.stat().st_size <= 1024 * 1024,
         "PINNED_SOURCE_MISSING")
    b = path.read_bytes()
    need(git_blob(b) == pin, "PINNED_SOURCE_MISMATCH")
    # Compile only exact source bytes from the two reviewed public modules,
    # never strings from private JSON or user-provided executable inputs.
    m = types.ModuleType(name)
    m.__file__ = str(path)
    exec(compile(b, str(path), "exec"), m.__dict__)
    return m

def sources():
    root = Path(__file__).resolve().parent
    return tuple(module(root / name, pin, "rm_bound_" + str(i))
                 for i, (name, pin) in enumerate(SOURCE_PINS.items()))

def index(rows, fn):
    d = {fn(r): r for r in rows}
    need(len(d) == len(rows), "DUPLICATE_IDENTITY")
    return d

def signature(k):
    return k[0] + "." + k[1] + "(" + k[2] + ")"

def stable_acl(x):
    return None if x is None else sorted(x)

def bind_legacy(packet, old, cur, assembly, pinned_draft):
    entries = index(packet["legacy"], lambda r: r["signature"])
    required = {signature(k) for k in assembly.REPLACEMENTS}
    need(set(entries) == required, "LEGACY_SIGNATURES_MISMATCH")
    a, b = (index(c["routines"], assembly.key) for c in (old, cur))
    # Compare actual exact definitions to the retained source catalog and
    # current definition fingerprint. Re-derive the reviewed transform; do
    # not take an assembly flag or a stale draft's SQL on trust.
    draft_strings = list(assembly.bounded_strings(pinned_draft))
    result = []
    for k in sorted(assembly.REPLACEMENTS):
        r = entries[signature(k)]
        before = a[k]["exact_definition"]
        need(sha(before) == a[k]["definition_sha256"] == b[k]["definition_sha256"],
             "LEGACY_CURRENT_DEFINITION_DRIFT")
        need(a[k]["body_sha256"] == b[k]["body_sha256"] and
             a[k]["owner"] == b[k]["owner"] == "postgres" and
             stable_acl(a[k]["acl"]) == stable_acl(b[k]["acl"]),
             "LEGACY_CURRENT_METADATA_DRIFT")
        after = assembly.transform_legacy(k, before, a[k]["body_sha256"])
        need(r["before"] == before and r["after"] == after and
             r["before_sha256"] == sha(before) and r["after_sha256"] == sha(after),
             "LEGACY_COMPONENT_BYTES_MISMATCH")
        need(r["retained_packet_match"] is True, "LEGACY_RETAINED_PAIR_HELD")
        # The old assembly may have matched an adjacent retained file rather
        # than both strings in the sealed packet. Report the distinction.
        direct = all(any(s in x for x in draft_strings) for s in (before, after))
        result.append(dict(r, independently_rederived=True, current_fingerprint_bound=True,
                           both_definitions_in_sealed_draft=direct, original_acl=b[k]["acl"]))
    return result

ACL_STATEMENT = re.compile(r'revoke (TRUNCATE|TRIGGER|MAINTAIN|REFERENCES|UPDATE) on (TABLE|SEQUENCE) "public"\."([a-z_]+)" from "(anon|authenticated)" restrict;')
def bind_acl(packet, old, cur, assembly):
    forward, inverse = assembly.acl_plan(old)
    need(packet["forward_privileges"] == forward and packet["inverse_privileges"] == inverse,
         "ACL_COMPONENT_MISMATCH")
    before, now = (index(c["relations"], lambda r: (r["schema"], r["name"])) for c in (old, cur))
    matrix = index(cur["acl_cells"], lambda r: (r["role"], r["name"]))
    changes = []
    for sql in forward:
        m = ACL_STATEMENT.fullmatch(sql)
        need(m is not None, "ACL_STATEMENT_SHAPE")
        privilege, kind, relation, role = m.groups()
        a, b = before[("public", relation)], now[("public", relation)]
        need(a["owner"] == b["owner"] == "postgres" and a["kind"] == b["kind"] and
             a["partition"] is b["partition"] is False and
             stable_acl(a["acl"]) == stable_acl(b["acl"]), "CURRENT_RELATION_ACL_DRIFT")
        e = matrix[(role, relation)]
        need(e["owner"] == "postgres" and e["kind"] == b["kind"] and
             privilege in e["sequence_privileges" if kind == "SEQUENCE" else "table_privileges"] and
             e["inherits_owner"] is False and e["can_set_owner"] is False,
             "CURRENT_EFFECTIVE_ACL_DRIFT")
        changes.append({"role": role, "relation": relation, "kind": kind, "privilege": privilege,
                        "grantor": "postgres", "grant_option": False, "current_effective_before": True})
    need(len(changes) == len(inverse) == 30, "ACL_COUNT")
    return forward, inverse, changes

def bind_fk(old, cur, assembly):
    def selected(c):
        return index([r for r in c["foreign_keys"]
                      if r["target_schema"] == "public" and r["target_relation"] == "roadmap_tasks"],
                     lambda r: (r["schema"], r["relation"], r["name"]))
    a, b = selected(old), selected(cur)
    need(set(a) == set(b) and len(b) == 6, "INBOUND_FK_SCOPE_DRIFT")
    # Original foreign_keys captured actions and definition, not column
    # arrays. Deferral flags are in the original constraints collection.
    # Retain final column arrays without inventing a prior comparison.
    constraints = index(old["constraints"], lambda r: (r["schema"], r["relation"], r["name"]))
    fields = ("target_schema", "target_relation", "delete_action", "update_action", "validated")
    for k in b:
        need(all(f in a[k] and f in b[k] and a[k][f] == b[k][f] for f in fields),
             "INBOUND_FK_ACTION_DRIFT")
        c = constraints[k]
        need(c["type"] == "f" and c["definition"] == a[k]["definition"] and
             c["validated"] == b[k]["validated"] and
             c["deferrable"] == b[k]["deferrable"] and c["initially_deferred"] == b[k]["initially_deferred"],
             "INBOUND_FK_CONSTRAINT_DRIFT")
        need(isinstance(b[k]["columns"], list) and isinstance(b[k]["target_columns"], list) and
             len(b[k]["columns"]) == len(b[k]["target_columns"]) > 0, "INBOUND_FK_COLUMN_SHAPE")
    outside = {r["relation"] for r in b.values() if r["relation"] not in assembly.CORE}
    need(outside == DEPENDENCIES, "EXTERNAL_DEPENDENCY_SCOPE_DRIFT")
    need(Counter(r["delete_action"] for r in b.values()) == {"c": 3, "n": 3} and
         all(r["update_action"] == "a" for r in b.values()), "INBOUND_FK_ACTION_DRIFT")
    return [{"current": b[k], "original_definition": a[k]["definition"],
             "common_actions_and_deferral_match": True,
             "historical_column_array_comparison_available": False} for k in sorted(b)]

def single_transaction(sql):
    # Reviewed components have exactly one top-level literal 'begin;' and
    # one final 'commit;'. Do not split PL/pgSQL bodies on semicolons.
    need(len(re.findall(r"(?m)^begin;$", sql)) == 1 and
         len(re.findall(r"(?m)^commit;$", sql)) == 1 and
         re.search(r"(?m)^commit;\s*\Z", sql) is not None,
         "TRANSACTION_BOUNDARY_MISMATCH")
    return re.sub(r"(?m)^commit;\s*\Z", "", sql)

def inner_native(sql):
    need(len(re.findall(r"(?m)^begin;$", sql)) == 1 and
         not re.search(r"(?m)^commit;$", sql), "NATIVE_COMPONENT_BOUNDARY")
    return re.sub(r"(?m)^begin;\n", "", sql, count=1)

def statement(defn):
    # pg_get_functiondef may omit the outer terminating semicolon.
    return defn.rstrip() + ("\n" if defn.rstrip().endswith(";") else "\n;\n")

def transactions(assembly, legacy, forward, inverse):
    receiver, native, additive = assembly.RECEIVER, assembly.NATIVE, assembly.ADDITIVE_INVERSE
    need("RM_MIN_DISPOSABLE_ONLY" in receiver and "RM_NATIVE_DISPOSABLE_ONLY" in native and
         "RM_MANAGED_INVERSE_DISPOSABLE_ONLY" in additive and "RM_MANAGED_INVERSE_NONEMPTY" in additive,
         "DISPOSABLE_GUARD_LOST")
    # Actual legacy definitions are not fixture substitutes. Preserve exact
    # definitions inside the JSON even though the human review normalizes
    # display line endings. The displayed transaction is NOT runnable.
    # Even uncommenting the text leaves an unconditional refusal at entry.
    refuse = "\ndo $hold$ begin raise exception 'RM_A5C_REVIEW_ONLY_NOT_APPROVED';end $hold$;\n"
    f = single_transaction(receiver)
    f = f.replace("\nbegin;\n", "\nbegin;\n" + refuse, 1)
    need(refuse in f, "FORWARD_REFUSAL_NOT_INSERTED")
    f += "\nset local rm_native_safety.fixture='synthetic-only';\n" + inner_native(native)
    f += "\nset local search_path='';\n"
    f += "".join(statement(r["after"]) for r in legacy)
    f += "\n" + "\n".join(forward)
    f += "\n-- STOP: production precommit postconditions and separate approval not bound.\nrollback;\n"
    inv = single_transaction(additive)
    need(inv.startswith("begin;\n"), "INVERSE_BEGIN_DRIFT")
    inv = inv.replace("begin;\n", "begin;\n" + refuse, 1)
    anchor = "drop trigger rm_min_fence on public.roadmap_tasks restrict;"
    need(inv.count(anchor) == 1 and inv.index("RM_MANAGED_INVERSE_NONEMPTY") < inv.index(anchor),
         "INVERSE_EMPTY_GUARD_ORDER")
    restoration = ("\n-- STOP: verify all four installed definitions and exact installed metadata before inverse.\n"
                   "set local search_path='';\n" + "".join(statement(r["before"]) for r in legacy) +
                   assembly.NATIVE_INVERSE + "\n")
    inv = inv.replace(anchor, restoration + anchor, 1)
    inv += "\n" + "\n".join(inverse)
    inv += "\n-- STOP: verify original ACL grantors and all preservation witnesses.\nrollback;\n"
    for sql in (f, inv):
        need(len(re.findall(r"(?m)^begin;$", sql)) == 1 and
             len(re.findall(r"(?m)^rollback;$", sql)) == 1 and
             not re.search(r"(?m)^commit;$", sql), "REVIEW_TRANSACTION_NOT_INERT")
    return f, inv

def comments(text):
    # Entire review is comment-only; additionally transaction refusal above.
    return "\n".join("-- " + line for line in text.splitlines()) + "\n"

def event_gap_query():
    # Prepared but NOT executed. Only six already observed event triggers
    # and bootstrap-role identity; no application rows or Auth rows.
    names = ("'issue_graphql_placeholder','issue_pg_cron_access','issue_pg_graphql_access',"
             "'issue_pg_net_access','pgrst_ddl_watch','pgrst_drop_watch'")
    return """-- Requires separate approval; no production connection made.
begin transaction isolation level repeatable read read only;
set local search_path='';
set local statement_timeout='15s';
select e.evtname, e.evtevent, e.evtenabled, e.evttags,
 pg_catalog.pg_get_userbyid(e.evtowner) as event_owner,
 n.nspname as routine_schema,p.proname as routine,
 pg_catalog.pg_get_userbyid(p.proowner) as routine_owner,
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.replace(p.prosrc,pg_catalog.chr(13),''),'UTF8')),'hex') as body_sha256,
 pg_catalog.pg_get_functiondef(p.oid) as definition
 from pg_catalog.pg_event_trigger e join pg_catalog.pg_proc p on p.oid=e.evtfoid
 join pg_catalog.pg_namespace n on n.oid=p.pronamespace
 where e.evtname in (""" + names + """) order by e.evtname;
select rolname,rolsuper from pg_catalog.pg_roles where oid=10;
rollback;
"""

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    authority, assembly = sources()
    if args.self_test:
        self_test(authority, assembly)
        return
    os.umask(0o077)
    print("OFFLINE ONLY: bind the retained private candidate and authority evidence in one operation.", flush=True)
    try:
        old, cur = authority.load()
        bound = authority.bind(old, cur)
    except authority.Hold as e:
        raise Hold("AUTHORITY_" + str(e)) from None
    raw = authority.read(authority.ASSEMBLY / "assembly-components-PRIVATE.json")
    packet = authority.strict_json(raw)
    need(packet["protocol"] == "rm.a5c.consolidated-assembly-review.v1" and
         packet["status"] == "HOLD" and packet["source_revision"] == assembly.REV and
         packet["retained_pins"] == assembly.PINS and packet["executable_sql_emitted"] is False,
         "ASSEMBLY_PACKET_IDENTITY")
    expected = {"receiver": assembly.RECEIVER, "native": assembly.NATIVE,
                "managed_inverse": assembly.ADDITIVE_INVERSE}
    need(packet["exact_fixture_components"] == expected and
         packet["native_inverse_review"] == assembly.NATIVE_INVERSE, "ASSEMBLY_FIXTURE_BYTES")
    # Reuse sealed legacy draft and recovery summary. No archive or row read.
    cd = authority.ASSEMBLY.parent
    try:
        _, draft = assembly.find_pin(assembly.pin_candidates([cd]), assembly.PINS["draft"],
                                     "SEALED_DRAFT_NOT_UNIQUE", authority.ROOT)
        _, recovery = assembly.find_pin(
            assembly.pin_candidates(cd.parent.glob("actual-row-rehearsal-*")),
            assembly.PINS["actual_rehearsal"], "RECOVERY_SUMMARY_NOT_UNIQUE", authority.ROOT)
        legacy = bind_legacy(packet, old, cur, assembly, draft)
        forward, inverse, changes = bind_acl(packet, old, cur, assembly)
    except assembly.Hold as e:
        raise Hold("ASSEMBLY_" + str(e)) from None
    fks = bind_fk(old, cur, assembly)
    f, i = transactions(assembly, legacy, forward, inverse)
    gates = {
        "required_before_production": HOLD_CODES,
        "preconditions": ["exact project and postgres 17.6 operator; no collisions",
                          "fresh catalog comparison including actual default ACLs and event triggers",
                          "approved actual creator grantor; no browser/Excel role path to writer",
                          "quiesce Roadmap, Weekly Focus, Akatsuki and coordinated Commonplace work",
                          "bounded locks on changed tables and existing dependent tables",
                          "preserve current rows, six FK actions, original ACL grantors and device queues"],
        "postconditions_before_commit": [
            "exact new object, role, ownership, policy, fence and ACL manifests",
            "all 30 intended effective removals; original unrelated ACL and defaults preserved",
            "four rewritten routine bodies only, callable metadata unchanged",
            "all unrelated routine, schema, role, event, trigger and FK metadata preserved",
            "five private tables empty; no admission, no genuine receipts; no application row changes"],
        "postcommit_before_resuming": [
            "actual schema-cache delivery; signed hosted caller verification with owner",
            "Excel learner and ordinary Roadmap access preserved",
            "no old response in flight; no cleared device queues",
            "separate genuine source approval, then one supervised receive/retry/ACK"],
        "postadmission_containment": [
            "stop further admissions; quiesce old and checked callers",
            "preserve genuine pairs, receipts, all queued intent and historical rows",
            "review exact source-disable path separately; do not drop private state",
            "no automatic inverse, stale full restore, legacy writer reopening or cleanup"],
    }
    final = {"protocol": "rm.a5c.integrated-private-review.v1", "status": "HOLD",
             "base_revision": REV, "supporting_source_blobs": SOURCE_PINS,
             "reviewed_implementation_blobs": REVIEWED_IMPLEMENTATION,
             "retained_assembly_sha256": sha(raw), "sealed_draft_sha256": sha(draft),
             "focused_recovery_summary_sha256": sha(recovery), "authority": bound,
             "legacy": legacy, "acl_changes": changes, "inbound_fk_beforeimages": fks,
             "external_dependency_tables": sorted(DEPENDENCIES), "gates": gates,
             "forward_review_transaction_sha256": sha(f), "inverse_review_transaction_sha256": sha(i),
             "forward_review_transaction": f, "inverse_review_transaction": i,
             "exact_managed_event_gap_query": event_gap_query(),
             "production_qualified": False, "installation_authorized": False,
             "executable_sql_emitted": False, "postadmission_inverse_authorized": False}
    out = Path(tempfile.mkdtemp(prefix="integrated-candidate-", dir=authority.ASSEMBLY))
    payload = (json.dumps(final, ensure_ascii=False, indent=2, sort_keys=True) + "\n").encode()
    for name, content in (
        ("integrated-candidate-PRIVATE.json", payload),
        ("forward-REVIEW-ONLY.txt", comments(f).encode()),
        ("inverse-REVIEW-ONLY.txt", comments(i).encode()),
        ("event-gap-REVIEW-ONLY.txt", comments(event_gap_query()).encode()),
    ):
        with (out / name).open("xb") as file:
            file.write(content)
    summary = {"status": "HOLD_INTEGRATED_CANDIDATE_REVIEW_PREPARED",
               "base_revision": REV, "private_candidate_sha256": sha(payload),
               "forward_review_sha256": sha(f), "inverse_review_sha256": sha(i),
               "legacy_replacements_and_inverses_bound": len(legacy),
               "legacy_pairs_directly_in_sealed_draft": sum(r["both_definitions_in_sealed_draft"] for r in legacy),
               "current_acl_cells_bound": len(changes), "inbound_fk_actions_bound": len(fks),
               "historical_fk_column_array_comparison_available": False,
               "external_dependency_tables_bound": len(DEPENDENCIES),
               "function_default_cells_parsed": sum(len(x["cells"]) for x in bound["defaults"]["function_defaults"]),
               "execution_comparison": bound["execution"]["by_role"],
               "managed_event_fingerprints_bound": len(bound["events"]),
               "focused_recovery_summary_verified": True, "remaining_gates": HOLD_CODES,
               "hosted_read_attempted": False, "database_connected": False, "backup_recaptured": False,
               "sql_executed": False, "production_changes": False, "installation_authorized": False,
               "executable_sql_emitted": False}
    print("Private candidate directory (keep local):", out)
    print("=== SHAREABLE SUMMARY ONLY ===")
    print(json.dumps(summary, indent=2, sort_keys=True))

def self_test(authority, assembly):
    # Supporting source bytes were checked before loading. The prior module's
    # tests remain in CI; these exercise only the new integration.
    legacy = [{"before": "CREATE OR REPLACE FUNCTION public.test() RETURNS int AS $$select 1$$ LANGUAGE sql\n",
               "after": "CREATE OR REPLACE FUNCTION public.test() RETURNS int AS $$select 2$$ LANGUAGE sql\n"}]
    f, i = transactions(assembly, legacy, ["revoke UPDATE on SEQUENCE public.s from anon restrict;"],
                        ["grant UPDATE on SEQUENCE public.s to anon;"])
    assert "RM_A5C_REVIEW_ONLY_NOT_APPROVED" in f and "RM_A5C_REVIEW_ONLY_NOT_APPROVED" in i
    assert f.index("RM_A5C_REVIEW_ONLY_NOT_APPROVED") < f.index("create role rm_min_writer")
    assert i.index("RM_MANAGED_INVERSE_NONEMPTY") < i.index(legacy[0]["before"].strip())
    assert f.index(legacy[0]["after"].strip()) < f.index("revoke UPDATE on SEQUENCE public.s")
    assert i.index(legacy[0]["before"].strip()) < i.index("drop function ga_private.rm_native_actor_ok()")
    assert all(x.startswith("-- ") for x in comments(f).splitlines())
    assert "read only" in event_gap_query() and "auth.users" not in event_gap_query()
    for bad in ("begin;\ncommit;\ncommit;", "begin;\nselect 1;"):
        try:
            single_transaction(bad)
        except Hold:
            pass
        else:
            raise AssertionError("unexpected transaction accepted")
    # Actual-catalog-shaped synthetic FK comparison and negative control.
    rows = []
    for n, relation in enumerate(["roadmap_tasks", "roadmap_study_sessions"] + sorted(DEPENDENCIES)):
        rows.append(dict(schema="public", relation=relation, name="fk" + str(n),
                         target_schema="public", target_relation="roadmap_tasks",
                         delete_action="c" if n < 3 else "n", update_action="a",
                         columns=[1], target_columns=[1], validated=True, deferrable=False,
                         initially_deferred=False))
    # Exercise the real historical/final projection difference.
    original = {"foreign_keys": [dict({k: v for k, v in r.items() if k not in
                                      ("columns", "target_columns", "deferrable", "initially_deferred")},
                                     definition="FOREIGN KEY (x) REFERENCES roadmap_tasks(id)") for r in rows],
                "constraints": [dict(schema=r["schema"], relation=r["relation"], name=r["name"],
                                     type="f", validated=True, deferrable=False, initially_deferred=False,
                                     definition="FOREIGN KEY (x) REFERENCES roadmap_tasks(id)") for r in rows]}
    fixture = {"foreign_keys": rows}
    assert len(bind_fk(original, fixture, assembly)) == 6
    changed = {"foreign_keys": [dict(rows[0], delete_action="a")] + rows[1:]}
    try:
        bind_fk(original, changed, assembly)
    except Hold:
        pass
    else:
        raise AssertionError("changed FK accepted")
    print("PASS: exact module pins, single inert forward/inverse boundaries, refusal and empty-state order, FK shape drift rejection, narrow event evidence query")

if __name__ == "__main__":
    try:
        main()
    except Hold as e:
        print(json.dumps({"status": "HOLD_INTEGRATED_CANDIDATE_STOPPED", "reason": str(e),
                          "database_connected": False, "installation_authorized": False}))
        sys.exit(1)
    except (OSError, KeyError, TypeError, ValueError):
        print(json.dumps({"status": "HOLD_INTEGRATED_CANDIDATE_STOPPED",
                          "reason": "PRIVATE_EVIDENCE_FORMAT_OR_PATH_HOLD",
                          "database_connected": False, "installation_authorized": False}))
        sys.exit(1)
