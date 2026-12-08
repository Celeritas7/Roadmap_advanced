"""Synthetic packets for the grouped runner's real PostgreSQL CI test.

The only real definitions are already-public source candidates. Catalog rows,
prior decisions, ACL observations, and graph roots below are synthetic. This
module never reads an owner capture or executes an application routine.
"""
from collections import Counter
from copy import deepcopy
import hashlib
import importlib.util
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import phase3b as b


def load(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def encoded(value):
    return (json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":")) + "\n").encode()


def sha(value):
    return hashlib.sha256(value.encode() if isinstance(value, str) else value).hexdigest()


def packets(candidate, proof):
    acl_fixture = load(HERE / "acl_binding_test.py", "continuation_acl_fixture")
    manifest = json.loads((HERE.parent / "phase3a-sources.json").read_bytes())
    source = {b.r.ident(row): row for row in proof["routines"]}
    expected = {b.r.ident(row): row for row in manifest["routines"]}
    assert set(source) == set(expected) and len(source) == 14
    catalog = acl_fixture.synthetic_catalog("a")
    for name in ("cp_excel_admin", "cp_excel_delivery"):
        catalog["roles"].append({"name": name, **{field: False for field in (
            "superuser", "create_role", "create_database", "login", "inherit", "replication", "bypass_rls")}})
    catalog.update(routines=[], triggers=[], foreign_keys=[], policies=[], rules=[])
    prior = acl_fixture.synthetic_prior()
    prior.update(protocol="rm.a5c.private-writer-dispositions.v1", status="HOLD",
                 routine_dispositions=[], reviewed_prior_replacements=[], inbound_fk_beforeimages=[],
                 required_decisions=[{"id": "SYNTHETIC_RETAIN_ALL_OTHER_GATES"}],
                 private_semantic_writer_closure_verified=False, installed_writer_closure_verified=False,
                 production_qualified=False, installation_authorized=False, activation_authorized=False,
                 database_connected=False, sql_executed=False, backup_recaptured=False)

    def retained(row, browser=False):
        return {"identity": list(b.r.ident(row)), **{field: deepcopy(row[field]) for field in (
            "definition_sha256", "body_sha256", "owner", "definer", "acl")},
            "browser_definer_root": browser, "exact_definition": row["exact_definition"],
            "disposition": "HOLD_SYNTHETIC_PRIOR_CANDIDATE", "priority": 1,
            "rationale": "PRIVATE_FIXTURE_SENTINEL_DO_NOT_PRINT",
            "matching_source_versions": [], "lead_report": None, "direct_scan": None,
            "semantic_closure_verified": False, "execution_authorized": False}

    for local in candidate["routines"]:
        key = b.r.ident(local)
        original = expected[key]
        row = {field: deepcopy(local[field]) for field in (
            "schema", "name", "types", "kind", "language", "owner", "definer", "volatility",
            "default_count", "body_sha256", "definition_sha256")}
        browser = "authenticated" if original["schema"] == "public" else "anon"
        grantees = [row["owner"]]
        if original["browser_execute"]:
            grantees.append(browser)
        if original.get("grantee"):
            grantees.append(original["grantee"])
        row["acl"] = [name + "=X/" + row["owner"] for name in sorted(set(grantees))]
        row["execute_roles"] = sorted(set(grantees) & b.ACTORS)
        requested = original["before"] is None or key[0] == "public"
        row.update(extension=None, definition_provenance="source_only" if requested else "fresh_canonical",
                   exact_definition=None if requested else local["canonical_definition"])
        catalog["routines"].append(row)
        if original["before"] is not None:
            old = retained(row, original["schema"] == "public" and original["browser_execute"])
            old.update(body_sha256=original["before"], definition_sha256=sha("synthetic prior " + repr(key)),
                       exact_definition=None)
            prior["routine_dispositions"].append(old)

    # 10 prior source identities + 514 other identities = the sealed historical
    # 524-entry scope. The four actual source additions remain separate.
    for index in range(514):
        name = "fixture_missing_body" if index == 64 else "fixture_preserved_%03d" % index
        supported = index <= 64
        body = "begin return; end;"
        if index == 0:
            body = "begin perform public.fixture_missing_body(); update public.roadmap_suggestions set title='synthetic'; return; end;"
        elif index == 1:
            body = "begin perform cp_excel_private.package_snapshot(); return; end;"
        if not supported:
            body = "fixture_opaque_symbol_%03d" % index
        definition = "CREATE OR REPLACE FUNCTION public." + name + "() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $function$" + body + "$function$\n"
        row = {"schema": "public", "name": name, "types": "", "kind": "f",
               "language": "plpgsql" if supported else "c", "owner": "postgres", "definer": supported,
               "volatility": "v", "default_count": 0, "body_sha256": sha(body),
               "definition_sha256": sha(definition), "acl": ["postgres=X/postgres"],
               "execute_roles": [], "extension": None if supported else "fixture_opaque_extension",
               "exact_definition": definition if index < 64 else None,
               "definition_provenance": "retained_canonical" if index < 64 else "unbound"}
        if index < 64:
            row["acl"].append("anon=X/postgres")
            row["execute_roles"].append("anon")
        catalog["routines"].append(row)
        prior["routine_dispositions"].append(retained(row, index < 64))
        if index < 4:
            prior["reviewed_prior_replacements"].append({"signature": "public." + name + "()",
                "before": definition, "after": "SYNTHETIC_REVIEW_ONLY_NOT_EXECUTABLE"})
    missing = next(row for row in catalog["routines"] if row["name"] == "fixture_missing_body")
    catalog["triggers"].append({"schema": "public", "relation": "roadmap_suggestions", "name": "fixture_history",
        "function_schema": "public", "function_name": missing["name"], "function_types": "",
        "function_body_sha256": missing["body_sha256"]})
    assert len(prior["routine_dispositions"]) == 524
    assert sum(row["browser_definer_root"] for row in prior["routine_dispositions"]) == 68
    assert len(catalog["routines"]) == 528

    prior_raw = encoded(prior)
    counts = Counter(row["definition_provenance"] for row in catalog["routines"])
    findings = {"candidate_additional_scoped_removals": [list(cell) for cell in sorted(b.CANDIDATES)]}
    overlay = {"protocol": "rm.a5c.cross-app-successor-overlay.v1", "status": "HOLD_PHASE3B_REQUIRED",
        "capture_sha256": sha("synthetic capture"), "transport_sha256": sha("synthetic transport"),
        "decisions_sha256": sha("synthetic prior decisions"), "prior_dispositions_sha256": sha(prior_raw),
        "prior_successor_sha256": sha("synthetic retained successor"),
        "source_manifest_sha256": sha((HERE.parent / "phase3a-sources.json").read_bytes()),
        "source_proof": proof, "catalog_overlay": catalog, "definition_counts": dict(counts),
        "relation_findings": findings,
        "transitive_dependency_closure_verified": False, "private_semantic_writer_closure_verified": False,
        "old_authority_recomputed": False, "database_connected": False, "hosted_writes": False,
        "installation_authorized": False, "activation_authorized": False}
    review_module = b.r.local_review()
    authority = review_module.module("minimum-closure/Roadmap_RM_A5C_final_authority.py", "continuation_fixture_authority")
    assembly = review_module.module("minimum-closure/Roadmap_RM_A5C_consolidated_assembly.py", "continuation_fixture_assembly")
    roles, paths = authority.role_binding(catalog, catalog)
    expanded, root_keys = b.role_inventory(catalog, roles, paths, authority)
    candidates = b.review_candidates(catalog, prior, findings, roles, paths, authority)
    edges, gaps, dynamic, provenance, direct = b.build_graph(catalog, catalog, source, assembly)
    roots = {b.routine_node(key) for key in root_keys} | set(direct)
    roots.update(b.relation_node((row["schema"], row["name"])) for row in catalog["relations"])
    graph = [{"node": node, "edges": sorted(edges.get(node, ())), "gaps": sorted(gaps.get(node, ())),
              "dynamic": sorted(dynamic.get(node, ())), "definition_provenance": provenance.get(node),
              "direct_authority": [list(cell) for cell in sorted(direct.get(node, ()), key=lambda cell: (cell[0], cell[1], cell[2] or ""))]}
             for node in sorted(set(edges) | set(gaps) | set(dynamic) | set(direct))]
    overlay_raw = encoded(overlay)
    review = {"protocol": "rm.a5c.expanded-writer-review.v1", "status": "HOLD_PHASE3B_WRITER_CONTAINMENT_REQUIRED",
        "overlay_sha256": sha(overlay_raw), "capture_sha256": overlay["capture_sha256"],
        "prior_dispositions_sha256": sha(prior_raw), "prior_successor_sha256": overlay["prior_successor_sha256"],
        "definition_counts": dict(counts), "historical_review_counts": {
            "routine_dispositions": 524, "browser_definer_roots": 68, "replacements": 4, "acl_changes": 30},
        "expanded_authority_paths": paths, "expanded_routines": expanded, "candidate_privilege_reviews": candidates,
        "graph": graph, "root_leads": [b.reachable(root, edges, gaps, dynamic) for root in sorted(roots)],
        "gates": ["HOLD_SYNTHETIC_ACTUAL_DEPENDENCIES_AND_CALLERS"], "graph_is_lexical_not_semantic": True,
        "private_semantic_writer_closure_verified": False, "database_connected": False, "hosted_writes": False,
        "installation_authorized": False, "activation_authorized": False}
    return {"overlay": overlay_raw, "review": encoded(review), "prior-dispositions": prior_raw}


def main():
    if len(sys.argv) != 5 or sys.argv[1] != "--synthetic-fixture-only":
        raise SystemExit("CONTINUATION_FIXTURE_ARGUMENT_HOLD")
    candidate_path, proof_path, output_path = map(Path, sys.argv[2:])
    output_path.mkdir(mode=0o700, exist_ok=False)
    values = packets(json.loads(candidate_path.read_bytes()), json.loads(proof_path.read_bytes()))
    descriptors = {}
    for name, data in values.items():
        path = output_path / (name + "-SYNTHETIC.json")
        with path.open("xb") as handle:
            handle.write(data)
        path.chmod(0o600)
        descriptors[name] = {"path": str(path), "sha256": sha(data)}
    (output_path / "inputs.json").write_bytes(encoded(descriptors))
    (output_path / "inputs.json").chmod(0o600)
    print(json.dumps({"status": "PASS_SYNTHETIC_CONTINUATION_INPUTS", "routines": 528, "prior_dispositions": 524}))


if __name__ == "__main__":
    main()
