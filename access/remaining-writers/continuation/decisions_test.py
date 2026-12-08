"""Synthetic graph/disposition tests; ACL arithmetic has its own regressions."""
from collections import Counter, deque
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import unittest
from unittest.mock import patch

import decisions


def sha(value):
    return hashlib.sha256(value.encode()).hexdigest()


def reference_reachable(root, graph):
    """Test fixture construction, independent of the compiler's implementation."""
    by = {tuple(row["node"]): row for row in graph}
    pending, seen = [tuple(root)], set()
    while pending:
        current = pending.pop()
        if current in seen:
            continue
        seen.add(current)
        pending += [tuple(edge) for edge in by[current]["edges"]]
    return {"root": list(root), "reachable_node_count": len(seen),
        "protected_relation_leads": [list(node) for node in sorted(seen)
            if node[0] == "relation" and node[1] == "public" and node[2] in decisions.PROTECTED],
        "unbound_or_review_lead_count": sum(len(by[node]["gaps"]) for node in seen),
        "dynamic_lead_count": sum(len(by[node]["dynamic"]) for node in seen),
        "review_nodes": [list(node) for node in sorted(seen) if by[node]["gaps"]],
        "dynamic_nodes": [list(node) for node in sorted(seen) if by[node]["dynamic"]],
        "semantic_closure_verified": False}


def fixture():
    """Explicitly synthetic 524-record predecessor, nine bindings and five controls."""
    rows, graph, expanded = [], [], []
    bindings, controls = [], []
    for number in range(528):
        source = number < 14
        name = ("source_" if source else "retained_") + str(number).zfill(3)
        body = "\nbegin\n -- synthetic " + name + "\n return;\nend;\n"
        definition = "CREATE OR REPLACE FUNCTION public." + name + "()\n RETURNS void\n LANGUAGE plpgsql\nAS $function$" + body + "$function$\n"
        provenance = "source_only" if number < 9 else "fresh_canonical" if source else "retained_canonical"
        row = {"schema": "public", "name": name, "types": "", "kind": "f", "language": "plpgsql",
            "owner": "postgres", "definer": number < 82, "volatility": "v", "default_count": 0,
            "body_sha256": sha(body), "definition_sha256": sha(definition), "acl": None,
            "extension": None, "execute_roles": sorted(decisions.ACTORS), "definition_provenance": provenance,
            "exact_definition": None if provenance == "source_only" else definition}
        if number in (14, 15, 16):
            row.update(definition_provenance="unbound", exact_definition=None)
        if number == 14:
            row.update(language="c", extension="private_extension_name", execute_roles=[], acl=[])
        if number == 15:
            row.update(language="private_unknown_language", extension=None)
        if number == 16:
            row.update(language="sql", extension=None)
        access = [{"actor": actor, "observed_execute": actor in row["execute_roles"],
            "explicit_initial_acl_model": actor in row["execute_roles"],
            "after_set_acl_lead": actor in row["execute_roles"], "owner_or_admin_lead": False,
            "model_discrepancy": False, "schema_usage_and_api_exposure_proven": False}
            for actor in sorted(decisions.ACTORS)]
        expanded.append({"identity": ["public", name, ""], **{field: row[field] for field in (
            "body_sha256", "definition_sha256", "owner", "definer", "definition_provenance")},
            "access": access, "semantic_closure_verified": False})
        gaps = []
        if row["definition_provenance"] == "source_only":
            gaps.append("CANONICAL_DEFINITION_AND_CONFIGURATION_NOT_BOUND")
        if row["definition_provenance"] == "unbound":
            gaps.append("EXACT_BODY_NOT_BOUND")
        if row["extension"] is not None or row["language"] not in {"sql", "plpgsql"}:
            gaps.append("EXTENSION_OR_OPAQUE_LANGUAGE")
        if row["definer"]:
            gaps.append("DEFINER_CALLER_AND_CONFIG_REVIEW")
        graph.append({"node": ["routine", "public", name, ""], "edges": [], "gaps": gaps,
            "dynamic": [], "direct_authority": [], "definition_provenance": row["definition_provenance"]})
        rows.append(row)
        if number < 9:
            bindings.append({"identity": ["public", name, ""], "body_sha256": row["body_sha256"],
                "definition_sha256": row["definition_sha256"], "canonical_definition": definition,
                "definition_provenance": "reconstructed_canonical_hash_match",
                "configuration_authority": "whole_definition_digest_match",
                "hosted_definition_retrieved": False, "semantic_closure_verified": False})
        elif source:
            controls.append({"identity": ["public", name, ""], "definition_sha256": row["definition_sha256"]})
    relations = [{"schema": "public", "name": name} for name in (
        "roadmap_suggestions", "roadmap_suggestion_answers", "roadmap_suggestion_answers_id_seq")]
    for relation in relations:
        graph.append({"node": ["relation", "public", relation["name"]], "edges": [], "gaps": [],
            "dynamic": [], "direct_authority": [["authenticated", "UPDATE", None]], "definition_provenance": None})
    # A cycle, an indirect opaque callee and a protected relation are all
    # preserved. The opaque callee has no direct execution entry itself.
    graph[0]["edges"] = [graph[1]["node"], graph[-3]["node"]]
    graph[1]["edges"] = [graph[0]["node"], graph[14]["node"]]
    graph[1]["dynamic"] = ["execute", "private_dynamic_marker"]
    graph[-3]["gaps"] = ["TRIGGER_EVENT_AND_WHEN_REVIEW:private_trigger_name", "PRIVATE_REASON:private_definition_text"]
    counts = dict(Counter(row["definition_provenance"] for row in rows))
    old_rows = []
    for index, row in enumerate(rows[4:]):
        old_rows.append({"identity": [row["schema"], row["name"], row["types"]],
            **{field: deepcopy(row[field]) for field in ("body_sha256", "definition_sha256", "owner", "definer", "acl")},
            "browser_definer_root": index < 68, "disposition": "HOLD_SYNTHETIC_PRIOR_CANDIDATE",
            "rationale": "Synthetic historical rationale", "semantic_closure_verified": False, "execution_authorized": False})
    prior = {"protocol": "rm.a5c.private-writer-dispositions.v1", "status": "HOLD",
        "routine_dispositions": old_rows, "reviewed_prior_replacements": [{"synthetic_replacement": i} for i in range(4)],
        "reviewed_prior_acl_changes": [{"synthetic_acl_cell": i} for i in range(30)],
        "private_semantic_writer_closure_verified": False, "installation_authorized": False, "activation_authorized": False}
    overlay = {"protocol": "rm.a5c.cross-app-successor-overlay.v1", "status": "HOLD_PHASE3B_REQUIRED",
        "capture_sha256": "a" * 64, "prior_dispositions_sha256": "b" * 64, "prior_successor_sha256": "c" * 64,
        "definition_counts": counts, "catalog_overlay": {"routines": rows, "relations": relations},
        "private_semantic_writer_closure_verified": False, "installation_authorized": False, "activation_authorized": False}
    roots = [row["node"] for index, row in enumerate(graph) if index != 14]
    review = {"protocol": "rm.a5c.expanded-writer-review.v1", "status": "HOLD_PHASE3B_WRITER_CONTAINMENT_REQUIRED",
        "overlay_sha256": "d" * 64, "capture_sha256": "a" * 64, "prior_dispositions_sha256": "b" * 64,
        "prior_successor_sha256": "c" * 64, "definition_counts": deepcopy(counts),
        "historical_review_counts": {"routine_dispositions": 524, "browser_definer_roots": 68, "replacements": 4, "acl_changes": 30},
        "expanded_routines": expanded, "graph": graph, "root_leads": [reference_reachable(root, graph) for root in roots],
        "candidate_privilege_reviews": [{"synthetic_candidate": i} for i in range(10)],
        "gates": ["HOLD_ACTUAL_CALLER_COMPATIBILITY"], "graph_is_lexical_not_semantic": True,
        "private_semantic_writer_closure_verified": False, "installation_authorized": False, "activation_authorized": False}
    binding = {"protocol": "rm.a5c.canonical-source-binding.v1", "status": "HOLD_CANONICAL_CANDIDATES_BOUND_OTHER_GATES_REQUIRED",
        "overlay_sha256": "d" * 64, "review_sha256": "e" * 64, "candidate_sha256": "f" * 64, "capture_sha256": "a" * 64,
        "bindings": bindings, "fresh_canonical_controls": controls, "source_only_bound": 9, "controls_verified": 5,
        "unbound_routines_unchanged": 3, "prior_definition_counts": deepcopy(counts), "sealed_inputs_modified": False,
        "private_semantic_writer_closure_verified": False, "installation_authorized": False, "activation_authorized": False}
    return overlay, review, binding, prior


class DecisionTests(unittest.TestCase):
    def setUp(self):
        self.inputs = fixture()
        self.acl_result = {"status": "HOLD_SYNTHETIC_ACL_DESCRIPTOR", "actual_post_revoke_verified": False,
            "captured_acl_model_bound": True, "candidate_count": 10}
        self.acl_patch = patch.object(decisions, "bind_acl", return_value=self.acl_result)
        self.acl_mock = self.acl_patch.start()
        self.addCleanup(self.acl_patch.stop)

    def compile(self):
        return decisions.compile_decisions(*self.inputs)

    def rejects(self, reason):
        with self.assertRaisesRegex(decisions.DecisionHold, "^" + reason + "$"):
            self.compile()

    def test_only_nine_canonical_gaps_change_and_inputs_remain_identical(self):
        before = deepcopy(self.inputs)
        packet = self.compile()
        self.assertEqual(self.inputs, before)
        original = {tuple(row["node"]): row for row in self.inputs[1]["graph"]}
        matched = {("routine", *row["identity"]) for row in self.inputs[2]["bindings"]}
        for node in packet["graph"]:
            key = tuple(node["node"])
            expected = deepcopy(original[key])
            if key in matched:
                expected["gaps"].remove("CANONICAL_DEFINITION_AND_CONFIGURATION_NOT_BOUND")
                expected["definition_provenance"] = "reconstructed_canonical_hash_match"
            self.assertEqual(node, expected)
        self.assertEqual(packet["canonical_gaps_removed"], 9)
        self.assertEqual(packet["reviewed_prior_replacements"], self.inputs[3]["reviewed_prior_replacements"])
        self.assertEqual(packet["reviewed_prior_acl_changes"], self.inputs[3]["reviewed_prior_acl_changes"])
        self.acl_mock.assert_called_once_with(self.inputs[0], self.inputs[1], self.inputs[3])
        self.assertEqual(packet["acl_binding"], self.acl_result)

    def test_cycles_indirect_opaque_nodes_and_dynamic_leads_remain_held(self):
        packet = self.compile()
        root = next(row for row in packet["root_leads"] if row["root"] == ["routine", "public", "source_000", ""])
        self.assertEqual(root["reachable_node_count"], 4)
        self.assertEqual(root["protected_relation_leads"], [["relation", "public", "roadmap_suggestions"]])
        self.assertEqual(root["dynamic_lead_count"], 2)
        self.assertGreater(root["unbound_or_review_lead_count"], 0)
        missing = next(row for row in packet["missing_definition_dossiers"] if row["identity"][1] == "retained_014")
        self.assertFalse(missing["browser_entry_lead"])
        self.assertTrue(missing["reachable_from_browser_lead"])
        self.assertTrue(missing["reachable_from_protected_root"])
        self.assertFalse(missing["semantic_closure_verified"])

    def test_missing_edge_and_duplicate_graph_nodes_are_rejected(self):
        self.inputs[1]["graph"][0]["edges"].append(["routine", "private", "absent", ""])
        self.rejects("CONTINUATION_GRAPH_EDGE_HOLD")
        self.inputs = fixture()
        self.inputs[1]["graph"].append(deepcopy(self.inputs[1]["graph"][0]))
        self.rejects("CONTINUATION_DUPLICATE_IDENTITY_HOLD")

    def test_duplicate_edges_and_missing_roots_are_rejected(self):
        self.inputs[1]["graph"][0]["edges"].append(deepcopy(self.inputs[1]["graph"][0]["edges"][0]))
        self.rejects("CONTINUATION_GRAPH_EDGE_HOLD")
        self.inputs = fixture()
        self.inputs[1]["root_leads"].pop()
        self.rejects("CONTINUATION_ROOT_SCOPE_HOLD")

    def test_original_root_witness_must_reproduce(self):
        self.inputs[1]["root_leads"][0]["reachable_node_count"] += 1
        self.rejects("CONTINUATION_ORIGINAL_ROOT_WITNESS_HOLD")

    def test_graph_must_include_catalog_routines_and_consistent_access(self):
        self.inputs[1]["graph"].pop(50)
        self.rejects("CONTINUATION_GRAPH_CATALOG_HOLD")
        self.inputs = fixture()
        self.inputs[1]["expanded_routines"][0]["access"][0]["observed_execute"] = False
        self.rejects("CONTINUATION_ACCESS_CELL_HOLD")

    def test_stale_prior_disposition_is_not_carried_forward(self):
        old = self.inputs[3]["routine_dispositions"][20]
        old["body_sha256"] = "0" * 64
        packet = self.compile()
        row = next(row for row in packet["routine_candidates"] if row["identity"] == old["identity"])
        self.assertEqual(row["candidate_state"], "changed_held")
        self.assertEqual(row["changed_fields"], ["body_sha256"])
        self.assertIsNone(row["retained_candidate"])
        self.assertFalse(row["semantic_closure_verified"])

    def test_null_acl_is_not_equivalent_to_explicit_empty_acl(self):
        old = self.inputs[3]["routine_dispositions"][25]
        old["acl"] = []
        packet = self.compile()
        row = next(row for row in packet["routine_candidates"] if row["identity"] == old["identity"])
        self.assertEqual(row["candidate_state"], "changed_held")
        self.assertEqual(row["changed_fields"], ["acl"])
        self.assertIsNone(row["retained_candidate"])

    def test_nine_binding_scope_and_whole_definition_are_required(self):
        self.inputs[2]["bindings"].pop()
        self.rejects("CONTINUATION_CANONICAL_SCOPE_HOLD")
        self.inputs = fixture()
        self.inputs[2]["bindings"][0]["canonical_definition"] += "\n"
        self.rejects("CONTINUATION_CANONICAL_MATCH_HOLD")

    def test_unknown_languages_remain_held_and_summary_never_exposes_names(self):
        packet = self.compile()
        summary = decisions.summarize(packet)
        self.assertEqual(set(summary), decisions.SUMMARY_KEYS)
        for key, allowed in decisions.SUMMARY_COUNTER_KEYS.items():
            self.assertEqual(set(summary[key]), set(allowed))
            self.assertTrue(all(type(value) is int and value >= 0 for value in summary[key].values()))
        self.assertEqual(summary["missing_definition_buckets"]["extension"], 1)
        self.assertEqual(summary["missing_definition_buckets"]["opaque_language"], 1)
        self.assertEqual(summary["missing_definition_buckets"]["sql_or_plpgsql_without_extension"], 1)
        self.assertEqual(summary["remaining_gap_counts"]["OTHER_RETAINED_GAP"], 1)
        self.assertEqual(summary["dynamic_lead_counts"]["other"], 1)
        self.assertEqual(summary["captured_acl_model_bound_count"], 10)
        self.assertEqual(summary["protected_known_source_counts"]["unknown_identity_held"], 2)
        serialized = json.dumps(summary)
        for secret in ("private_trigger_name", "private_definition_text", "private_extension_name", "private_unknown_language", "source_000", "postgres"):
            self.assertNotIn(secret, serialized)
        missing = next(row for row in packet["missing_definition_dossiers"] if row["language"] == "private_unknown_language")
        self.assertEqual(missing["status"], "HOLD_UNBOUND_ROUTINE_EFFECTS")
        self.assertFalse(missing["semantic_closure_verified"])

    def test_prior_cannot_supply_semantic_or_execution_approval(self):
        self.inputs[3]["routine_dispositions"][0]["execution_authorized"] = True
        self.rejects("CONTINUATION_PRIOR_RECORD_HOLD")

    def test_static_acl_reason_is_preserved_and_private_details_are_removed(self):
        self.acl_mock.side_effect = decisions.AclBindingHold("ACL_BINDING_OBSERVED_INITIAL_RELATION_PARITY_HOLD")
        self.rejects("CONTINUATION_ACL_BINDING_OBSERVED_INITIAL_RELATION_PARITY_HOLD")
        self.acl_mock.side_effect = decisions.AclBindingHold("ACL_BINDING_HOLD: private relation name")
        self.rejects("CONTINUATION_ACL_BINDING_HOLD")

    def test_public_identity_allowlist_matches_exact_pinned_sources(self):
        access = Path(__file__).resolve().parents[2]
        files = {
            "remaining-writers/references.json": "375ffe3a43337482596b96c0818de9d00d1409676909d8bde7a6ab5ebc061a78",
            "private-writer-dispositions/references.json": "4e983a49838206881711dbac3aa2b9f55f45669e27a15d7a82f2eb940dfd7b61",
            "remaining-writers/phase3a-sources.json": "81c9d19b3fb3561e9edca9ce20dd23f58bd97d354776d3d6d0f3158e24cd2652",
        }
        documents = []
        for relative, expected in files.items():
            raw = (access / relative).read_bytes()
            self.assertEqual(hashlib.sha256(raw).hexdigest(), expected)
            documents.append(json.loads(raw))
        expected = {("public", row["name"], row["types"]) for row in documents[0]}
        expected |= {tuple(row["identity"]) for source in documents[1]["sources"] for row in source["entries"]}
        expected |= {(row["schema"], row["name"], row["types"]) for row in documents[2]["routines"]}
        self.assertEqual(decisions.PUBLIC_SOURCE_IDENTITIES, expected)
        self.assertEqual(len(expected), 50)

    def test_protected_known_source_summary_uses_only_fixed_public_labels(self):
        packet = self.compile()
        # Exercise the summary projection with one public and one unknown ID;
        # its input compiler already verifies the complete graph separately.
        packet["protected_path_dossiers"] = [
            {"root": ["routine", "public", "ga_roadmap_prepare_done", "uuid, uuid, text"]},
            {"root": ["routine", "private_schema", "private_routine", "private_type"]},
        ]
        summary = decisions.summarize(packet)
        counts = summary["protected_known_source_counts"]
        self.assertEqual(counts["public.ga_roadmap_prepare_done(uuid, uuid, text)"], 1)
        self.assertEqual(counts["unknown_identity_held"], 1)
        self.assertEqual(sum(counts.values()), 2)
        for secret in ("private_schema", "private_routine", "private_type"):
            self.assertNotIn(secret, json.dumps(summary))


if __name__ == "__main__":
    unittest.main()
