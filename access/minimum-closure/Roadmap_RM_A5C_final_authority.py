#!/usr/bin/env python3
"""Bind the already retained RM-A5C authority evidence. No DB/network/SQL execution.
Run --self-test in CI; actual binding stays on the owner's PC, with private output.
This is not an installer, and even a clean binding is not production approval.
"""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import tempfile

BASE_REV = "2435c4f01580a55413c5d4aaa3369fd0eec045b6"
ROOT = Path.home() / "private-recovery/General_apps/rm-a5c-recovery-47z0b_ex"
ASSEMBLY = ROOT / "focused-recovery-c6qurwev/install-draft-zxy4ovhc/consolidated-assembly-b9ymb3us"
PINS = {
    "original": "0c4b7997674b47b31870ece0f3e22c290b9d616f9efd73a687d6f225bc15c7bc",
    "final": "e3fa45c0270e19e0060f32ac1a55ef9114e18ce9f14243ed2b5c119913814ba1",
    "query": "1c3ee430a1ffa59a31cd8c6af337bbf0ee6d393f5e5925d82aa0895659bbdeac",
}
# Original consolidated_recovery routine SELECT explicitly queried these 3.
# Its separate effective_routine_privileges collection queried all roles for
# the bounded wanted + browser-definer-root set. Do not extrapolate that set.
OLD_ACTORS = {"anon", "authenticated", "service_role"}
NEW_ACTORS = OLD_ACTORS | {"authenticator", "cp_excel_owner"}
DEFAULT_SCOPES = {"*", "public", "ga_private", "auth", "cp_excel_private", "cp_excel_rpc_private"}
EXPECTED_EVENTS = {"issue_graphql_placeholder", "issue_pg_cron_access",
    "issue_pg_graphql_access", "issue_pg_net_access", "pgrst_ddl_watch", "pgrst_drop_watch"}
ROLE_FIELDS = ("superuser", "inherit", "login", "create_role", "bypass_rls", "replication")
MEMBER_FIELDS = ("role", "member", "grantor", "admin_option", "inherit_option", "set_option")

class Hold(Exception):
    pass

def need(condition, code):
    if not condition:
        raise Hold(code)

def sha(b):
    return hashlib.sha256(b).hexdigest()

def read(path):
    need(not any(p.is_symlink() for p in (path, *path.parents)), "SYMLINK_HOLD")
    need(path.is_file() and path.stat().st_size <= 32 * 1024 * 1024, "INPUT_HOLD")
    return path.read_bytes()

def strict_json(b):
    def object_pairs(pairs):
        out = {}
        for k, v in pairs:
            need(k not in out, "DUPLICATE_JSON_KEY")
            out[k] = v
        return out
    return json.loads(b, object_pairs_hook=object_pairs)

def index(rows, key):
    need(isinstance(rows, list), "COLLECTION_HOLD")
    result = {key(r): r for r in rows}
    need(len(result) == len(rows), "DUPLICATE_IDENTITY_HOLD")
    return result

def routine_key(r):
    return (r["schema"], r["name"], r["types"])

def default_key(r):
    return (r["owner"], r["schema"], r["kind"])

# aclitem::text (already individually serialized as a JSON string). It is NOT
# an array literal or a SQL identifier to lowercase. Preserve case, doubled
# quotes, the exact grantor, and grantability. Empty grantee denotes PUBLIC,
# distinct from a literal role named "PUBLIC". Only FUNCTION privilege X is
# accepted here; other object types must not pass through this parser.
ID = r'(?:[A-Za-z0-9_$]+|"(?:[^"\x00]|"")+")'
FUNCTION_ACL = re.compile(r"(?P<grantee>" + ID + r"|)=(?P<priv>X\*?)/(?P<grantor>" + ID + r")")
def identifier(s):
    return s[1:-1].replace('""', '"') if s.startswith('"') else s

def function_cells(acl, roles):
    need(isinstance(acl, list), "FUNCTION_ACL_NOT_EXPLICIT_ARRAY")
    cells = []
    for entry in acl:
        need(isinstance(entry, str), "ACL_ITEM_TYPE_HOLD")
        m = FUNCTION_ACL.fullmatch(entry)
        need(m is not None, "FUNCTION_ACL_ITEM_HOLD")
        g = identifier(m["grantee"]) if m["grantee"] else None
        by = identifier(m["grantor"])
        grant = m["priv"] == "X*"
        need(by in roles and (g is None or g in roles), "ACL_UNKNOWN_ROLE_HOLD")
        need(not (g is None and grant), "PUBLIC_GRANT_OPTION_HOLD")
        cells.append((g, by, grant))
    need(len({(g, by) for g, by, _ in cells}) == len(cells), "DUPLICATE_FUNCTION_ACL_CELL")
    return cells

def default_binding(old, cur, roles):
    original = index(old["default_acls"], default_key)
    latest = index(cur["default_acls"], default_key)
    common = {k: r for k, r in original.items() if k[1] in DEFAULT_SCOPES}
    need(set(common) == set(latest), "DEFAULT_SCOPE_IDENTITY_DRIFT")
    for k in common:
        a, b = common[k]["acl"], latest[k]["acl"]
        need(isinstance(a, list) and isinstance(b, list) and sorted(a) == sorted(b),
             "DEFAULT_ACL_DRIFT")
    records = []
    for k, r in sorted(latest.items()):
        if k[2] == "f":
            records.append({"key": k, "raw": r["acl"], "cells": function_cells(r["acl"], roles)})
    # PostgreSQL uses the hard-wired function ACL only if the global row does
    # not exist. An explicitly empty global row is not that default.
    # A per-schema default can add privileges, not undo a global grant.
    # Preserve both scopes separately; never merge away a grantor.
    global_key = ("postgres", "*", "f")
    default_rows = {tuple(r["key"]): r for r in records}
    global_cells = (default_rows[global_key]["cells"] if global_key in default_rows
                    else [(None, "postgres", False), ("postgres", "postgres", False)])
    creation = {}
    for schema in ("public", "ga_private"):
        row = default_rows.get(("postgres", schema, "f"))
        creation[schema] = {"global_source": "explicit" if global_key in default_rows else "builtin",
                            "global_cells": global_cells, "schema_cells": row["cells"] if row else [],
                            "schema_row_present": row is not None}
    return {"common_rows": len(common), "excluded_old_rows": len(original) - len(common),
            "function_defaults": records, "postgres_creation_defaults": creation}

def role_binding(old, cur):
    a, b = (index(x["roles"], lambda r: r["name"]) for x in (old, cur))
    need(set(a) == set(b) and NEW_ACTORS | {"postgres"} <= set(b), "ROLE_IDENTITY_DRIFT")
    for name in b:
        for f in ROLE_FIELDS:
            need(type(a[name][f]) is bool and type(b[name][f]) is bool and a[name][f] == b[name][f],
                 "ROLE_ATTRIBUTE_DRIFT")
    def membership_rows(x):
        keys = []
        for r in x["memberships"]:
            edge = tuple(r[f] for f in MEMBER_FIELDS)
            need(all(n in b for n in edge[:3]) and all(type(v) is bool for v in edge[3:]),
                 "MEMBERSHIP_FORMAT_HOLD")
            keys.append(edge)
        need(len(keys) == len(set(keys)), "MEMBERSHIP_DUPLICATE_HOLD")
        return set(keys)
    ma, mb = membership_rows(old), membership_rows(cur)
    need(ma == mb, "MEMBERSHIP_DRIFT")
    # These are *explicit* membership paths only. SET and INHERIT are not
    # interchangeable. ADMIN custody is an additional authority relationship.
    # No inference about superuser, implicit pg_database_owner, external SQL,
    # or JWT claims from a lack of an explicit edge.
    def closure(actor, option):
        reachable = {actor}
        while True:
            more = {role for role, member, grantor, admin, inherit, can_set in mb
                    if member in reachable and (inherit if option == "inherit" else can_set)}
            if more <= reachable:
                return reachable
            reachable |= more
    actors = {}
    for actor in sorted(NEW_ACTORS | {"postgres"}):
        can_set = closure(actor, "set")
        inherits = closure(actor, "inherit")
        admin_targets = {role for role, member, _, admin, _, _ in mb
                         if member in can_set and admin}
        # A session can SET a role, then use privileges inherited by that
        # role; distinguish that from privileges of its initial role.
        after_set = set().union(*(closure(x, "inherit") for x in can_set))
        actors[actor] = {"initial_inherit": sorted(inherits), "set_roles": sorted(can_set),
                         "inherit_after_set": sorted(after_set), "admin_leads": sorted(admin_targets)}
    return b, {"memberships": sorted(mb), "explicit_paths": actors,
               "future_writer_grantor_observed": False,
               "required_future_custody": {"role": "rm_min_writer", "member": "postgres",
                    "admin_option": True, "inherit_option": False, "set_option": False,
                    "grantor": None, "requires_explicit_acceptance": True}}

def execution_binding(old, cur, roles, role_review):
    a, b = (index(x["routines"], routine_key) for x in (old, cur))
    need(set(a) == set(b), "ROUTINE_IDENTITY_DRIFT")
    historical = index(old["effective_routine_privileges"], lambda r: (r["role"], *routine_key(r)))
    stats = {role: Counter() for role in sorted(NEW_ACTORS)}
    details = []
    for k, r in sorted(b.items()):
        orig = a[k]
        for f in ("body_sha256", "definition_sha256", "owner", "definer"):
            need(orig[f] == r[f], "ROUTINE_METADATA_DRIFT")
        acl_before, acl_now = orig["acl"], r["acl"]
        need((acl_before is None and acl_now is None) or
             (isinstance(acl_before, list) and isinstance(acl_now, list)
              and sorted(acl_before) == sorted(acl_now)), "ROUTINE_ACL_DRIFT")
        before, now = orig["execute_roles"], r["execute_roles"]
        need(isinstance(before, list) and isinstance(now, list) and
             len(before) == len(set(before)) and len(now) == len(set(now)) and
             set(before) <= OLD_ACTORS and set(now) <= NEW_ACTORS, "EXECUTION_SCOPE_HOLD")
        # NULL proacl means the built-in FUNCTION ACL, not no EXECUTE.
        cells = ([(None, r["owner"], False), (r["owner"], r["owner"], False)]
                 if acl_now is None else function_cells(acl_now, roles))
        for actor in sorted(NEW_ACTORS):
            observed = actor in now
            prior_row = historical.get((actor, *k))
            prior = None
            if actor in OLD_ACTORS:
                prior = actor in before
            if prior_row is not None:
                need(type(prior_row["execute_allowed"]) is bool, "HISTORICAL_EFFECTIVE_FORMAT_HOLD")
                if prior is not None:
                    need(prior == prior_row["execute_allowed"], "HISTORICAL_MATRIX_CONTRADICTION")
                prior = prior_row["execute_allowed"]
            if prior is None:
                category = "newly_measured_execute" if observed else "newly_measured_no_execute"
            elif prior == observed:
                category = "historically_confirmed_execute" if observed else "historically_confirmed_no_execute"
            else:
                category = "observed_execute_change"
            stats[actor][category] += 1
            # Explicit ACL and membership paths only; compare with actual
            # measured privileges without treating a model match as proof.
            paths = role_review["explicit_paths"][actor]
            acl_grantees = {g for g, _, _ in cells}
            initial = roles[actor]["superuser"] or None in acl_grantees or bool(
                acl_grantees.intersection(paths["initial_inherit"]))
            after_set = None in acl_grantees or bool(acl_grantees.intersection(paths["inherit_after_set"]))
            stats[actor]["explicit_model_matches" if initial == observed else "explicit_model_unexplained"] += 1
            if after_set and not observed:
                stats[actor]["additional_set_path_leads"] += 1
            details.append({"identity": k, "actor": actor, "historical_execute": prior,
                            "historical_matrix_present": prior_row is not None,
                            "current_execute": observed, "comparison": category,
                            "explicit_initial_acl_model": initial, "after_set_acl_lead": after_set})
    return {"routines": len(b), "by_role": {k: dict(v) for k, v in stats.items()}, "comparisons": details}

def event_binding(old, cur):
    rows = index(cur["event_triggers"], lambda r: r["name"])
    need(set(rows) == EXPECTED_EVENTS, "EVENT_SCOPE_HOLD")
    results = []
    for name, e in sorted(rows.items()):
        need(e["enabled"] in {"O", "A", "R"}, "EVENT_ENABLED_HOLD")
        matches = [r for r in old["routines"] if
                   (r["schema"], r["name"]) == (e["routine_schema"], e["routine"]) and
                   r["body_sha256"] == e["routine_body_sha256"]]
        need(len(matches) == 1, "EVENT_BODY_FINGERPRINT_HOLD")
        results.append({"metadata": e, "retained_body_fingerprint_match": True,
                        "external_effects_verified": False,
                        "must_remain_enabled": True, "actual_ddl_postcondition_required": True})
    return results

def load():
    old = read(ROOT / "source-catalog.private.json")
    need(sha(old) == PINS["original"], "ORIGINAL_PIN_HOLD")
    matches = []
    for d in sorted(ASSEMBLY.glob("final-preflight-*")):
        if d.is_symlink() or not d.is_dir():
            continue
        p = d / "metadata-PRIVATE.json"
        if p.is_symlink() or not p.is_file():
            continue
        v = read(p)
        if sha(v) == PINS["final"]:
            matches.append((d, v))
    need(len(matches) == 1, "FINAL_PIN_NOT_UNIQUE")
    d, final = matches[0]
    need(sha(read(d / "query-PRIVATE.sql")) == PINS["query"], "QUERY_PIN_HOLD")
    return strict_json(old), strict_json(final)

def bind(old, cur):
    a = cur["authority"]
    need(a["server_version"] == "170006" and a["transaction_read_only"] == "on" and
         a["transaction_isolation"] == "repeatable read" and all(
             a[k] is True for k in ("database_matches", "current_user_matches", "session_user_matches")),
         "CAPTURE_TARGET_HOLD")
    roles, role_review = role_binding(old, cur)
    defaults = default_binding(old, cur, roles)
    execution = execution_binding(old, cur, roles, role_review)
    events = event_binding(old, cur)
    return {"status": "HOLD_AUTHORITY_EVIDENCE_BOUND", "source_revision": BASE_REV,
            "pins": PINS, "defaults": defaults, "roles": role_review, "execution": execution,
            "events": events, "production_qualified": False, "installation_authorized": False,
            "actual_creator_grantor_verified": False, "signed_hosted_caller_verified": False,
            "actual_managed_event_effects_verified": False, "installed_writer_closure_verified": False}

def self_test():
    actors = OLD_ACTORS | NEW_ACTORS | {"postgres", "parent", "admin", 'Odd"role', "PUBLIC"}
    assert function_cells(["=X/postgres", '"Odd""role"=X*/postgres', '"PUBLIC"=X/postgres'], actors) == [
        (None, "postgres", False), ('Odd"role', "postgres", True), ("PUBLIC", "postgres", False)]
    assert function_cells([], actors) == []
    for bad in (None, ["anon=r/postgres"], ["=X*/postgres"], ["anon=X/unknown"],
                ["anon=X/postgres", "anon=X*/postgres"], ["anon=X**/postgres"]):
        try:
            function_cells(bad, actors)
        except Hold:
            pass
        else:
            raise AssertionError("bad ACL accepted")
    row = {"owner": "postgres", "schema": "*", "kind": "f", "acl": ["anon=X/postgres"]}
    original = {"default_acls": [row, {"owner": "postgres", "schema": "storage", "kind": "f", "acl": []}]}
    latest = {"default_acls": [row]}
    result = default_binding(original, latest, actors)
    assert result["excluded_old_rows"] == 1
    assert result["postgres_creation_defaults"]["ga_private"]["global_cells"] == [("anon", "postgres", False)]
    empty = {"default_acls": [dict(row, acl=[])]}
    assert default_binding(empty, empty, actors)["postgres_creation_defaults"]["public"]["global_cells"] == []
    absent = {"default_acls": []}
    assert default_binding(absent, absent, actors)["postgres_creation_defaults"]["public"]["global_cells"][0][0] is None
    role_rows = [dict(name=n, **{f: False for f in ROLE_FIELDS}) for n in actors]
    memberships = [
        dict(role="parent", member="authenticator", grantor="postgres", admin_option=False, inherit_option=False, set_option=True),
        dict(role="admin", member="parent", grantor="postgres", admin_option=True, inherit_option=True, set_option=False)]
    auth = {"roles": role_rows, "memberships": memberships}
    roles, paths = role_binding(auth, auth)
    p = paths["explicit_paths"]["authenticator"]
    assert "parent" in p["set_roles"] and "parent" not in p["initial_inherit"]
    assert "admin" in p["inherit_after_set"] and "admin" not in p["set_roles"] and "admin" in p["admin_leads"]
    routine = dict(schema="public", name="example", types="", owner="postgres", definer=True,
                   body_sha256="a", definition_sha256="b", acl=["anon=X/postgres", "authenticator=X/postgres",
                    "cp_excel_owner=X/postgres"], execute_roles=["anon"])
    prior = {"routines": [routine], "effective_routine_privileges": [
        dict(schema="public", name="example", types="", role="authenticator", execute_allowed=True)]}
    current = {"routines": [dict(routine, execute_roles=["anon", "authenticator", "cp_excel_owner"])]}
    e = execution_binding(prior, current, roles, paths)["by_role"]
    assert e["authenticator"]["historically_confirmed_execute"] == 1
    assert e["cp_excel_owner"]["newly_measured_execute"] == 1
    changed = {"routines": [dict(routine, execute_roles=["anon", "cp_excel_owner"])]}
    assert execution_binding(prior, changed, roles, paths)["by_role"]["authenticator"]["observed_execute_change"] == 1
    for bad in ({"routines": [dict(routine, acl=[])]}, {"routines": [dict(routine, body_sha256="changed")]}):
        try:
            execution_binding(prior, bad, roles, paths)
        except Hold:
            pass
        else:
            raise AssertionError("routine drift accepted")
    print("PASS: FUNCTION X/X* ACLs, quoted roles, grantor custody, explicit defaults, scoped historical EXECUTE and SET/INHERIT/ADMIN distinction")

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        self_test()
        return
    os.umask(0o077)
    print("OFFLINE ONLY: bind retained exact authority metadata; no new capture.", flush=True)
    packet = bind(*load())
    payload = (json.dumps(packet, ensure_ascii=False, sort_keys=True, indent=2) + "\n").encode()
    # Private output remains adjacent to the pinned existing assembly.
    out = Path(tempfile.mkdtemp(prefix="authority-binding-", dir=ASSEMBLY))
    with (out / "authority-PRIVATE.json").open("xb") as f:
        f.write(payload)
    d = packet["defaults"]
    print("=== SHAREABLE SUMMARY ONLY ===")
    print(json.dumps({"status": packet["status"], "source_revision": BASE_REV,
        "private_packet_sha256": sha(payload), "default_rows_common": d["common_rows"],
        "default_rows_excluded_by_query_scope": d["excluded_old_rows"],
        "function_default_rows_parsed": len(d["function_defaults"]),
        "function_default_cells_parsed": sum(len(x["cells"]) for x in d["function_defaults"]),
        "unparsed_function_default_cells": 0,
        "routine_identities": packet["execution"]["routines"], "execution_comparison": packet["execution"]["by_role"],
        "retained_memberships": len(packet["roles"]["memberships"]), "managed_events_bound": len(packet["events"]),
        "future_creator_grantor_verified": False, "signed_hosted_caller_verified": False,
        "managed_event_external_effects_verified": False, "production_qualified": False,
        "installation_authorized": False, "database_connected": False, "sql_executed": False,
        "production_changes": False, "executable_sql_emitted": False}, indent=2, sort_keys=True))

if __name__ == "__main__":
    try:
        main()
    except Hold as e:
        print(json.dumps({"status": "HOLD_AUTHORITY_BINDING_STOPPED", "reason": str(e),
                          "database_connected": False, "installation_authorized": False}))
        sys.exit(1)
    except (OSError, KeyError, TypeError, ValueError):
        print(json.dumps({"status": "HOLD_AUTHORITY_BINDING_STOPPED", "reason": "PRIVATE_EVIDENCE_FORMAT_OR_PATH_HOLD",
                          "database_connected": False, "installation_authorized": False}))
        sys.exit(1)
