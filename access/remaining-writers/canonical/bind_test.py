"""Synthetic evidence tests; real source reconstruction is exercised by run.mjs."""
from copy import deepcopy
import importlib.util
import json
from pathlib import Path
import unittest
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("canonical_binding", HERE / "bind.py")
binding = importlib.util.module_from_spec(spec)
spec.loader.exec_module(binding)


def encoded(value):
    return (json.dumps(value, sort_keys=True, separators=(",", ":")) + "\n").encode()


class BindingTests(unittest.TestCase):
    def setUp(self):
        self.manifest = json.loads((HERE.parent / "phase3a-sources.json").read_bytes())
        sources, candidates, rows = [], [], []
        for expected in self.manifest["routines"]:
            key = (expected["schema"], expected["name"], expected["types"])
            # Synthetic bodies deliberately do not stand in for actual hosted
            # definitions. Patch only the test manifest's expected source pins.
            body = "\n-- synthetic " + ".".join(key[:2]) + "\n"
            body += "select null::jsonb;\n" if expected["language"] == "sql" else "begin return null; end;\n"
            expected["after"] = binding.sha(body)
            header = "create function " + ".".join(key[:2]) + "(" + key[2] + ") returns jsonb\n"
            header += "language " + expected["language"] + " security definer set search_path='' as $source$"
            definition = "CREATE OR REPLACE FUNCTION " + ".".join(key[:2]) + "(" + key[2] + ")\n"
            definition += " RETURNS jsonb\n LANGUAGE " + expected["language"] + "\n SECURITY DEFINER\n SET search_path TO ''\nAS $function$"
            definition += body + "$function$\n"
            source = dict(expected, body=body, source_header=header, dynamic_lexical_lead=False,
                          qualified_reference_leads=[])
            local = {field: expected[field] for field in ("schema", "name", "types", "language", "owner")}
            local.update(kind="f", definer=True, volatility="v", default_count=0,
                         body_sha256=binding.sha(body), definition_sha256=binding.sha(definition),
                         canonical_definition=definition, reconstruction_proconfig=['search_path=""'],
                         source_header_sha256=binding.sha(header), provenance="locally_reconstructed_candidate")
            source_only = expected["before"] is None or expected["schema"] == "public"
            record = {field: local[field] for field in (
                "schema", "name", "types", "kind", "language", "owner", "definer", "volatility",
                "default_count", "body_sha256", "definition_sha256")}
            record.update(extension=None, definition_provenance="source_only" if source_only else "fresh_canonical",
                          exact_definition=None if source_only else definition)
            sources.append(source)
            candidates.append(local)
            rows.append(record)
        self.manifest_raw = encoded(self.manifest)
        self.manifest_hash = binding.sha(self.manifest_raw)
        self.candidate = {
            "protocol": "rm.a5c.canonical-source-candidates.v1",
            "status": "CANDIDATE_ONLY_NO_HOSTED_MATCH_CLAIMED", "source_manifest_sha256": self.manifest_hash,
            "source_verifier_sha256": binding.VERIFIER_SHA256,
            "commonplace": self.manifest["commonplace"], "akatsuki": self.manifest["akatsuki"],
            "reconstruction": {"server_version_num": "170006", "network": "none", "search_path": "", "timezone": "UTC",
                               "check_function_bodies": False, "application_routines_invoked": False, "application_rows_created": False},
            "routines": candidates, "hosted_catalog_observed": False, "private_semantic_writer_closure_verified": False,
            "installation_authorized": False, "activation_authorized": False}
        self.overlay = {
            "protocol": "rm.a5c.cross-app-successor-overlay.v1", "status": "HOLD_PHASE3B_REQUIRED",
            "source_manifest_sha256": self.manifest_hash, "capture_sha256": "a" * 64,
            "prior_dispositions_sha256": "b" * 64, "prior_successor_sha256": "c" * 64,
            "definition_counts": {"retained_canonical": 0, "fresh_canonical": 5, "source_only": 9, "unbound": 0},
            "source_proof": {"protocol": self.manifest["protocol"], "commonplace": self.manifest["commonplace"],
                "akatsuki": self.manifest["akatsuki"], "routines": sources, "semantic_closure_verified": False,
                "installation_authorized": False, "activation_authorized": False},
            "catalog_overlay": {"routines": rows}, "transitive_dependency_closure_verified": False,
            "private_semantic_writer_closure_verified": False, "old_authority_recomputed": False,
            "database_connected": False, "hosted_writes": False, "installation_authorized": False, "activation_authorized": False}
        self.review = {
            "protocol": "rm.a5c.expanded-writer-review.v1", "status": "HOLD_PHASE3B_WRITER_CONTAINMENT_REQUIRED",
            "capture_sha256": "a" * 64, "prior_dispositions_sha256": "b" * 64, "prior_successor_sha256": "c" * 64,
            "definition_counts": deepcopy(self.overlay["definition_counts"]),
            "historical_review_counts": {"routine_dispositions": 524, "browser_definer_roots": 68, "replacements": 4, "acl_changes": 30},
            "expanded_routines": [self.expanded(row) for row in rows], "graph_is_lexical_not_semantic": True,
            "private_semantic_writer_closure_verified": False, "database_connected": False, "hosted_writes": False,
            "installation_authorized": False, "activation_authorized": False}

    @staticmethod
    def expanded(row):
        return {"identity": list(binding.identity(row)), **{field: row[field] for field in (
            "body_sha256", "definition_sha256", "owner", "definer", "definition_provenance")}}

    def inputs(self):
        overlay_raw = encoded(self.overlay)
        self.review["overlay_sha256"] = binding.sha(overlay_raw)
        review_raw, candidate_raw = encoded(self.review), encoded(self.candidate)
        return [overlay_raw, binding.sha(overlay_raw), review_raw, binding.sha(review_raw),
                candidate_raw, binding.sha(candidate_raw)]

    def run_binding(self, inputs=None):
        inputs = self.inputs() if inputs is None else inputs
        with patch.object(binding, "MANIFEST_SHA256", self.manifest_hash), \
             patch.object(Path, "read_bytes", return_value=self.manifest_raw):
            return binding.bind_candidates(*inputs)

    def rejects(self, reason, inputs=None):
        with self.assertRaisesRegex(binding.CanonicalHold, "^" + reason + "$"):
            self.run_binding(inputs)

    def test_nine_matches_five_controls_and_unchanged_inputs(self):
        inputs = self.inputs()
        before = deepcopy(inputs)
        result = self.run_binding(inputs)
        self.assertEqual(inputs, before)
        self.assertEqual(result["source_only_bound"], 9)
        self.assertEqual(result["controls_verified"], 5)
        self.assertTrue(all(row["definition_provenance"] == "reconstructed_canonical_hash_match" for row in result["bindings"]))
        for field in ("sealed_inputs_modified", "database_connected", "hosted_writes",
                      "private_semantic_writer_closure_verified", "installation_authorized", "activation_authorized"):
            self.assertIs(result[field], False)

    def test_whole_definition_drift_with_same_body_is_held(self):
        row = self.candidate["routines"][0]
        row["canonical_definition"] += "\n"
        row["definition_sha256"] = binding.sha(row["canonical_definition"])
        self.rejects("CANONICAL_WHOLE_DEFINITION_HASH_HOLD")

    def test_configuration_drift_with_same_body_is_held(self):
        row = self.candidate["routines"][0]
        row["canonical_definition"] = row["canonical_definition"].replace("SET search_path TO ''", "SET search_path TO 'public'")
        row["reconstruction_proconfig"] = ["search_path=public"]
        row["definition_sha256"] = binding.sha(row["canonical_definition"])
        self.rejects("CANONICAL_WHOLE_DEFINITION_HASH_HOLD")

    def test_body_drift_even_with_self_consistent_local_hashes_is_held(self):
        row = self.candidate["routines"][0]
        row["canonical_definition"] = row["canonical_definition"].replace("-- synthetic", "-- modified synthetic")
        row["body_sha256"] = binding.sha(binding.body_parts(row["canonical_definition"])[1])
        row["definition_sha256"] = binding.sha(row["canonical_definition"])
        self.rejects("CANONICAL_BODY_HASH_HOLD")

    def test_independent_pins_are_required_for_every_input(self):
        for index in (1, 3, 5):
            with self.subTest(index=index):
                inputs = self.inputs()
                inputs[index] = "0" * 64
                self.rejects("CANONICAL_INPUT_PIN_HOLD", inputs)

    def test_review_must_bind_exact_overlay(self):
        inputs = self.inputs()
        review = json.loads(inputs[2])
        review["overlay_sha256"] = "0" * 64
        inputs[2] = encoded(review)
        inputs[3] = binding.sha(inputs[2])
        self.rejects("CANONICAL_REVIEW_BINDING_HOLD", inputs)

    def test_missing_and_duplicate_candidates_are_held(self):
        original = deepcopy(self.candidate["routines"])
        self.candidate["routines"].pop()
        self.rejects("CANONICAL_SOURCE_SCOPE_HOLD")
        self.candidate["routines"] = original + [deepcopy(original[0])]
        self.rejects("CANONICAL_DUPLICATE_IDENTITY_HOLD")

    def test_canonical_control_must_match_exact_retained_bytes(self):
        row = next(row for row in self.overlay["catalog_overlay"]["routines"] if row["definition_provenance"] == "fresh_canonical")
        row["exact_definition"] += "\n"
        self.rejects("CANONICAL_CONTROL_HOLD")

    def test_owner_or_metadata_drift_is_held(self):
        self.candidate["routines"][0]["owner"] = "postgres"
        self.rejects("CANONICAL_RECONSTRUCTED_METADATA_HOLD")

    def test_candidate_cannot_assert_hosted_observation(self):
        self.candidate["hosted_catalog_observed"] = True
        self.rejects("CANONICAL_CANDIDATE_STATE_HOLD")

    def test_unknown_routines_are_retained_and_not_cleared(self):
        row = {"schema": "opaque", "name": "unreviewed", "types": "", "body_sha256": "d" * 64,
               "definition_sha256": "e" * 64, "owner": "postgres", "definer": True, "definition_provenance": "unbound"}
        self.overlay["catalog_overlay"]["routines"].append(row)
        self.overlay["definition_counts"]["unbound"] = 1
        self.review["definition_counts"]["unbound"] = 1
        self.review["expanded_routines"].append(self.expanded(row))
        result = self.run_binding()
        self.assertEqual(result["unbound_routines_unchanged"], 1)
        self.assertEqual(len(result["bindings"]), 9)
        self.assertIs(result["private_semantic_writer_closure_verified"], False)

    def test_duplicate_json_keys_are_held(self):
        inputs = self.inputs()
        inputs[4] = b'{"protocol":"one","protocol":"two"}'
        inputs[5] = binding.sha(inputs[4])
        self.rejects("CANONICAL_DUPLICATE_JSON_KEY_HOLD", inputs)


if __name__ == "__main__":
    unittest.main()
