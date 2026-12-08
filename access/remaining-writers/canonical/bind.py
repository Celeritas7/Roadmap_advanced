"""Offline canonical candidate binding; no database, subprocess, or output write.

Call bind_candidates with the original bytes and independently retained SHA-256
pins for the Phase3A overlay, Phase3B review and reviewed candidate packet. Do
not manufacture expected pins by hashing untrusted current inputs. The return
value is a separate held binding, never a replacement of any sealed input.
"""
from collections import Counter
import hashlib
import json
from pathlib import Path
import re

MANIFEST_SHA256 = "81c9d19b3fb3561e9edca9ce20dd23f58bd97d354776d3d6d0f3158e24cd2652"
VERIFIER_SHA256 = "5156b614c568400115caea316c6f90029a8d8d4479fd2364d961c4ab82aa797f"
CAP = 32 * 1024 * 1024
PROVENANCES = {"retained_canonical", "fresh_canonical", "source_only", "unbound"}


class CanonicalHold(Exception):
    """A sanitized reason code; never include definition bytes in the error."""


def need(ok, reason):
    if not ok:
        raise CanonicalHold(reason)


def sha(value):
    return hashlib.sha256(value.encode("utf-8") if isinstance(value, str) else value).hexdigest()


def identity(row):
    return (row["schema"], row["name"], row["types"])


def indexed(rows, key=identity):
    need(isinstance(rows, list), "CANONICAL_COLLECTION_HOLD")
    result = {key(row): row for row in rows}
    need(len(result) == len(rows), "CANONICAL_DUPLICATE_IDENTITY_HOLD")
    return result


def pinned_json(raw, expected):
    need(isinstance(raw, bytes) and len(raw) <= CAP and isinstance(expected, str)
         and re.fullmatch(r"[a-f0-9]{64}", expected) is not None,
         "CANONICAL_INPUT_FORMAT_HOLD")
    need(sha(raw) == expected, "CANONICAL_INPUT_PIN_HOLD")

    def pairs(items):
        result = {}
        for key, value in items:
            need(key not in result, "CANONICAL_DUPLICATE_JSON_KEY_HOLD")
            result[key] = value
        return result

    return json.loads(raw, object_pairs_hook=pairs)


def body_parts(definition):
    need(isinstance(definition, str), "CANONICAL_DEFINITION_FORMAT_HOLD")
    match = re.search(r"\bAS\s+(\$[a-z_0-9]*\$)", definition, re.I)
    need(match is not None, "CANONICAL_DEFINITION_FORMAT_HOLD")
    end = definition.rfind(match[1])
    need(end >= match.end() and re.fullmatch(re.escape(match[1]) + r"\s*;?\s*", definition[end:]),
         "CANONICAL_DEFINITION_FORMAT_HOLD")
    return definition[:match.end()], definition[match.end():end]


def _bind(overlay_raw, overlay_sha256, review_raw, review_sha256, candidate_raw, candidate_sha256):
    manifest_raw = (Path(__file__).resolve().parent.parent / "phase3a-sources.json").read_bytes()
    manifest = pinned_json(manifest_raw, MANIFEST_SHA256)
    expected = indexed(manifest["routines"])
    need(manifest["protocol"] == "rm.a5c.cross-app-drift.v1" and len(expected) == 14,
         "CANONICAL_MANIFEST_SCOPE_HOLD")
    overlay = pinned_json(overlay_raw, overlay_sha256)
    review = pinned_json(review_raw, review_sha256)
    candidate = pinned_json(candidate_raw, candidate_sha256)
    need(overlay["protocol"] == "rm.a5c.cross-app-successor-overlay.v1"
         and overlay["status"] == "HOLD_PHASE3B_REQUIRED"
         and overlay["source_manifest_sha256"] == MANIFEST_SHA256
         and all(overlay[key] is False for key in (
             "transitive_dependency_closure_verified", "private_semantic_writer_closure_verified",
             "old_authority_recomputed", "database_connected", "hosted_writes",
             "installation_authorized", "activation_authorized")), "CANONICAL_OVERLAY_STATE_HOLD")
    need(review["protocol"] == "rm.a5c.expanded-writer-review.v1"
         and review["status"] == "HOLD_PHASE3B_WRITER_CONTAINMENT_REQUIRED"
         and review["overlay_sha256"] == overlay_sha256
         and all(review[key] == overlay[key] for key in (
             "capture_sha256", "prior_dispositions_sha256", "prior_successor_sha256", "definition_counts"))
         and review["historical_review_counts"] == {
             "routine_dispositions": 524, "browser_definer_roots": 68, "replacements": 4, "acl_changes": 30}
         and review["graph_is_lexical_not_semantic"] is True
         and all(review[key] is False for key in (
             "private_semantic_writer_closure_verified", "database_connected", "hosted_writes",
             "installation_authorized", "activation_authorized")), "CANONICAL_REVIEW_BINDING_HOLD")
    need(candidate["protocol"] == "rm.a5c.canonical-source-candidates.v1"
         and candidate["status"] == "CANDIDATE_ONLY_NO_HOSTED_MATCH_CLAIMED"
         and candidate["source_manifest_sha256"] == MANIFEST_SHA256
         and candidate["source_verifier_sha256"] == VERIFIER_SHA256
         and candidate["reconstruction"] == {
             "server_version_num": "170006", "network": "none", "search_path": "", "timezone": "UTC",
             "check_function_bodies": False, "application_routines_invoked": False, "application_rows_created": False}
         and all(candidate[key] is False for key in (
             "hosted_catalog_observed", "private_semantic_writer_closure_verified",
             "installation_authorized", "activation_authorized")), "CANONICAL_CANDIDATE_STATE_HOLD")
    proof = overlay["source_proof"]
    need(proof["protocol"] == manifest["protocol"]
         and all(proof[key] is False for key in (
             "semantic_closure_verified", "installation_authorized", "activation_authorized"))
         and all(candidate[key] == proof[key] == manifest[key] for key in ("commonplace", "akatsuki")),
         "CANONICAL_SOURCE_PROOF_HOLD")
    sources = indexed(proof["routines"])
    candidates = indexed(candidate["routines"])
    need(set(sources) == set(candidates) == set(expected), "CANONICAL_SOURCE_SCOPE_HOLD")
    catalog = indexed(overlay["catalog_overlay"]["routines"])
    expanded = indexed(review["expanded_routines"], lambda row: tuple(row["identity"]))
    counts = Counter(row["definition_provenance"] for row in catalog.values())
    need(set(counts) <= PROVENANCES and dict(counts) == {
        key: value for key, value in overlay["definition_counts"].items() if value}
        and set(expanded) == set(catalog), "CANONICAL_CATALOG_SCOPE_HOLD")
    for key, row in catalog.items():
        need(all(expanded[key][field] == row[field] for field in (
            "body_sha256", "definition_sha256", "owner", "definer", "definition_provenance")),
            "CANONICAL_EXPANDED_ROW_HOLD")
    source_only = {key for key, row in catalog.items() if row["definition_provenance"] == "source_only"}
    requested = {key for key, row in expected.items() if row["before"] is None or row["schema"] == "public"}
    controls = set(expected) - requested
    need(source_only == requested and len(requested) == 9 and len(controls) == 5,
         "CANONICAL_NINE_AND_FIVE_SCOPE_HOLD")
    bindings = []
    control_hashes = []
    for key in sorted(expected):
        source, record, local, expected_source = sources[key], catalog[key], candidates[key], expected[key]
        need(all(source.get(field) == value for field, value in expected_source.items())
             and isinstance(source["body"], str) and isinstance(source["source_header"], str)
             and source["dynamic_lexical_lead"] is False,
             "CANONICAL_SOURCE_PROOF_HOLD")
        need(local["provenance"] == "locally_reconstructed_candidate"
             and local["source_header_sha256"] == sha(source["source_header"])
             and all(local[field] == record[field] for field in (
                 "kind", "language", "owner", "definer", "volatility", "default_count"))
             and local["kind"] == "f" and local["language"] == source["language"]
             and local["owner"] == source["owner"] and local["definer"] is True
             and record["extension"] is None,
             "CANONICAL_RECONSTRUCTED_METADATA_HOLD")
        config = local["reconstruction_proconfig"]
        need(config is None or (isinstance(config, list) and all(isinstance(value, str) for value in config)),
             "CANONICAL_CONFIGURATION_FORMAT_HOLD")
        _, body = body_parts(local["canonical_definition"])
        need(sha(body.replace("\r", "")) == local["body_sha256"] == record["body_sha256"] == source["after"]
             and body.replace("\r", "") == source["body"].replace("\r", ""), "CANONICAL_BODY_HASH_HOLD")
        # The whole definition is the captured authority for configuration,
        # attributes and argument shape, not the source body or local proconfig.
        need(sha(local["canonical_definition"]) == local["definition_sha256"] == record["definition_sha256"],
             "CANONICAL_WHOLE_DEFINITION_HASH_HOLD")
        if key in controls:
            need(record["definition_provenance"] == "fresh_canonical"
                 and record["exact_definition"] == local["canonical_definition"], "CANONICAL_CONTROL_HOLD")
            control_hashes.append({"identity": list(key), "definition_sha256": record["definition_sha256"]})
        else:
            need(record["exact_definition"] is None, "CANONICAL_SOURCE_ONLY_STATE_HOLD")
            bindings.append({"identity": list(key), "body_sha256": record["body_sha256"],
                "definition_sha256": record["definition_sha256"], "canonical_definition": local["canonical_definition"],
                "definition_provenance": "reconstructed_canonical_hash_match",
                "reconstruction_proconfig": config, "configuration_authority": "whole_definition_digest_match",
                "hosted_definition_retrieved": False, "semantic_closure_verified": False})
    return {"protocol": "rm.a5c.canonical-source-binding.v1",
        "status": "HOLD_CANONICAL_CANDIDATES_BOUND_OTHER_GATES_REQUIRED",
        "overlay_sha256": overlay_sha256, "review_sha256": review_sha256, "candidate_sha256": candidate_sha256,
        "capture_sha256": overlay["capture_sha256"], "source_manifest_sha256": MANIFEST_SHA256,
        "bindings": bindings, "fresh_canonical_controls": control_hashes,
        "source_only_bound": len(bindings), "controls_verified": len(control_hashes),
        "unbound_routines_unchanged": counts.get("unbound", 0), "prior_definition_counts": overlay["definition_counts"],
        "sealed_inputs_modified": False, "database_connected": False, "hosted_writes": False,
        "private_semantic_writer_closure_verified": False, "installation_authorized": False, "activation_authorized": False}


def bind_candidates(overlay_raw, overlay_sha256, review_raw, review_sha256, candidate_raw, candidate_sha256):
    """Return a separate binding or raise CanonicalHold with a sanitized code."""
    try:
        return _bind(overlay_raw, overlay_sha256, review_raw, review_sha256, candidate_raw, candidate_sha256)
    except CanonicalHold:
        raise
    except (KeyError, TypeError, ValueError, OSError, UnicodeError):
        raise CanonicalHold("CANONICAL_PRIVATE_INPUT_OR_SOURCE_HOLD") from None
