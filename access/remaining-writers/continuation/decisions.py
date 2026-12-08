"""Derive specific held decisions from completed, independently pinned inputs.

No file reads, database operations, subprocesses, source rescan, or input
mutation occur in compile_decisions. The caller verifies original byte pins;
the merged canonical binder supplies the exact nine-definition binding.
"""
from collections import Counter, deque
from copy import deepcopy
import hashlib
import re

from acl_binding import bind_acl, AclBindingHold

ACTORS = frozenset({"anon", "authenticated", "authenticator", "service_role", "cp_excel_owner"})
BROWSER = frozenset({"anon", "authenticated"})
PROTECTED = frozenset({"roadmap_tasks", "roadmap_study_sessions", "akatsuki_links", "akatsuki_requests",
    "akatsuki_cursors", "akatsuki_seq", "weekly_focus_entries", "roadmap_suggestions",
    "roadmap_suggestion_answers", "roadmap_suggestion_answers_id_seq"})
ACCESS_BOOLS = ("observed_execute", "explicit_initial_acl_model", "after_set_acl_lead",
    "owner_or_admin_lead", "model_discrepancy", "schema_usage_and_api_exposure_proven")
ENTRY_BOOLS = ("observed_execute", "after_set_acl_lead", "owner_or_admin_lead", "model_discrepancy")
GAP_CODES = ("CANONICAL_DEFINITION_AND_CONFIGURATION_NOT_BOUND", "EXACT_BODY_NOT_BOUND",
    "EXTENSION_OR_OPAQUE_LANGUAGE", "DEFINER_CALLER_AND_CONFIG_REVIEW", "RELATION_OUTSIDE_FRESH_TARGET_SCOPE",
    "TRIGGER_BODY_NOT_BOUND", "TRIGGER_EVENT_AND_WHEN_REVIEW", "RULE_EXACT_TEXT_NOT_BOUND",
    "DEFAULT_EXACT_TEXT_NOT_BOUND", "GENERATED_COLUMN_EFFECT_REVIEW", "OTHER_RETAINED_GAP")
DYNAMIC_CODES = ("execute", "prepare", "format", "dblink", "http_post", "set_config", "setval", "nextval",
    "session_replication_role", "alter", "drop", "grant", "revoke", "truncate", "create", "copy", "other")
MISSING_BUCKETS = ("extension", "opaque_language", "unsupported_kind", "sql_or_plpgsql_without_extension", "other_metadata")
# Public repository identities only. Tests bind this immutable set to the two
# existing reference files and the fourteen-routine source manifest. A count
# means lexical protected reachability, never a source/body match or clearance.
PUBLIC_SOURCE_IDENTITIES = frozenset({
    ("cp_excel_private", "http_learner_package", "text, text"),
    ("cp_excel_private", "observe_google", "text, text, text"),
    ("cp_excel_private", "package_assign", "uuid, integer, uuid, integer"),
    ("cp_excel_private", "package_publish", "text, integer, text, text, text"),
    ("cp_excel_private", "package_snapshot", ""),
    ("cp_excel_private", "review_signup", "uuid, integer, text"),
    ("cp_excel_private", "signup_window", "integer"),
    ("cp_excel_private", "studio_snapshot", ""),
    ("cp_excel_rpc_private", "invoke", "text, bigint, text, text, text"),
    ("public", "akatsuki_ack", "text, bigint, jsonb, jsonb, text"),
    ("public", "akatsuki_app_task_save", "text, text, text, text, text, text, timestamp with time zone, text, integer, text, uuid, jsonb, uuid"),
    ("public", "akatsuki_broadcast_eligible", "uuid, timestamp with time zone"),
    ("public", "akatsuki_broadcast_feed", ""),
    ("public", "akatsuki_broadcast_push_claim", ""),
    ("public", "akatsuki_broadcast_push_validity", "uuid"),
    ("public", "akatsuki_broadcast_shown", "uuid, timestamp with time zone, text"),
    ("public", "akatsuki_broadcast_snooze_default", "uuid, timestamp with time zone, text"),
    ("public", "akatsuki_conditioned_save", "uuid, uuid, text, text, timestamp with time zone, text, integer, text, text, uuid, jsonb"),
    ("public", "akatsuki_conditions_sweep", "uuid, timestamp with time zone"),
    ("public", "akatsuki_consume", "text, integer"),
    ("public", "akatsuki_contract_dependency_change", "text, integer, jsonb"),
    ("public", "akatsuki_contract_health_report", "integer, jsonb"),
    ("public", "akatsuki_contract_request_change", "text, uuid, integer, jsonb"),
    ("public", "akatsuki_contract_version_change", "text, text, text, text, integer, jsonb"),
    ("public", "akatsuki_contract_version_change_text", "text, text, text, text, integer, text"),
    ("public", "akatsuki_defer", "text, bigint, text"),
    ("public", "akatsuki_place_add", "text, text, text"),
    ("public", "akatsuki_place_edit", "text, jsonb, text"),
    ("public", "akatsuki_place_retire", "text, text"),
    ("public", "akatsuki_publish", "jsonb"),
    ("public", "akatsuki_reminder_settings_set", "integer"),
    ("public", "akatsuki_replies", "text, text, bigint, integer"),
    ("public", "akatsuki_reply", "text, text, text, jsonb, jsonb"),
    ("public", "akatsuki_task_register", "text, text, text, text, text, uuid"),
    ("public", "ga_roadmap_ack_consumer_event", "bigint"),
    ("public", "ga_roadmap_ack_task_event", "bigint"),
    ("public", "ga_roadmap_answer_local_suggestion", "jsonb, uuid"),
    ("public", "ga_roadmap_answer_suggestion", "jsonb, uuid"),
    ("public", "ga_roadmap_prepare_done", "uuid, uuid, text"),
    ("public", "ga_roadmap_publication_write", "text, jsonb, uuid"),
    ("public", "ga_roadmap_receive_study_event", "bigint"),
    ("public", "ga_roadmap_receive_study_report", "bigint"),
    ("public", "ga_roadmap_receive_suggestion_event", "bigint, uuid, text"),
    ("public", "ga_roadmap_receive_task", "jsonb, jsonb, bigint"),
    ("public", "ga_roadmap_receive_task_event", "bigint"),
    ("public", "ga_roadmap_reconcile_done", "uuid"),
    ("public", "ga_roadmap_shared_write", "jsonb, text, jsonb, uuid"),
    ("public", "wf_code_shared_file", "text, text"),
    ("public", "wf_code_shared_list", "text"),
    ("public", "wf_keep_history", ""),
})
PUBLIC_SOURCE_LABELS = {key: key[0] + "." + key[1] + "(" + key[2] + ")" for key in sorted(PUBLIC_SOURCE_IDENTITIES)}
SUMMARY_COUNTER_KEYS = {
    "prior_candidate_counts": ("exact_retained", "changed_held", "no_prior_held"),
    "missing_definition_buckets": MISSING_BUCKETS,
    "protected_root_counts": ("routine", "relation"),
    "root_review_counts": ("total", "with_remaining_gaps", "with_dynamic_leads"),
    "browser_lead_counts": ("routine_entries", "relation_entries", "unbound_entries", "unbound_reachable", "protected_routine_entries"),
    "remaining_gap_counts": GAP_CODES,
    "dynamic_lead_counts": DYNAMIC_CODES,
    "protected_known_source_counts": (*PUBLIC_SOURCE_LABELS.values(), "unknown_identity_held"),
}
SUMMARY_KEYS = frozenset({"status", "inventoried_routines", "historical_dispositions", "canonical_bound",
    "canonical_controls", "canonical_gaps_removed", "unbound_routines_unchanged", "preserved_replacements",
    "preserved_prior_acl_cells", "new_acl_candidates", "captured_acl_model_bound_count", "private_semantic_writer_closure_verified",
    "installation_authorized", "activation_authorized", *SUMMARY_COUNTER_KEYS})
HELD = {"semantic_closure_verified": False, "execution_authorized": False,
    "installation_authorized": False, "activation_authorized": False}


class DecisionHold(Exception):
    """Only fixed uppercase reason codes may reach the public runner."""


def need(ok, reason):
    if not ok:
        raise DecisionHold(reason)


def identity(row):
    return (row["schema"], row["name"], row["types"])


def node_id(value):
    need(isinstance(value, (list, tuple)) and len(value) in (3, 4)
         and all(isinstance(part, str) for part in value), "CONTINUATION_NODE_FORMAT_HOLD")
    node = tuple(value)
    need((node[0] == "routine" and len(node) == 4 or node[0] == "relation" and len(node) == 3)
         and all(node[1:3]), "CONTINUATION_NODE_FORMAT_HOLD")
    return node


def indexed(rows, key):
    need(isinstance(rows, list), "CONTINUATION_COLLECTION_HOLD")
    result = {key(row): row for row in rows}
    need(len(result) == len(rows), "CONTINUATION_DUPLICATE_IDENTITY_HOLD")
    return result


def _visited(root, nodes):
    seen, queue = set(), deque([root])
    while queue:
        node = queue.popleft()
        if node in seen:
            continue
        seen.add(node)
        queue.extend(node_id(edge) for edge in nodes[node]["edges"] if node_id(edge) not in seen)
    return seen


def _reachable(root, nodes):
    """The unchanged phase3b.reachable shape, with JSON-compatible lists."""
    seen = _visited(root, nodes)
    gaps = {(node, reason) for node in seen for reason in nodes[node]["gaps"]}
    dynamic = {(node, reason) for node in seen for reason in nodes[node]["dynamic"]}
    return {"root": list(root), "reachable_node_count": len(seen),
        "protected_relation_leads": [list(node) for node in sorted(seen)
            if node[0] == "relation" and node[1] == "public" and node[2] in PROTECTED],
        "unbound_or_review_lead_count": len(gaps), "dynamic_lead_count": len(dynamic),
        "review_nodes": [list(node) for node in sorted({node for node, _ in gaps})],
        "dynamic_nodes": [list(node) for node in sorted({node for node, _ in dynamic})],
        "semantic_closure_verified": False}


def _sha(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def _body(definition):
    need(isinstance(definition, str), "CONTINUATION_CANONICAL_BODY_HOLD")
    match = re.search(r"\bAS\s+(\$[a-z_0-9]*\$)", definition, re.I)
    need(match is not None, "CONTINUATION_CANONICAL_BODY_HOLD")
    end = definition.rfind(match[1])
    need(end >= match.end() and re.fullmatch(re.escape(match[1]) + r"\s*;?\s*", definition[end:]),
         "CONTINUATION_CANONICAL_BODY_HOLD")
    return definition[match.end():end].replace("\r", "")


def _missing_bucket(row):
    if row["extension"] is not None:
        return "extension"
    if row["language"] not in {"sql", "plpgsql"}:
        return "opaque_language"
    if row["kind"] not in {"f", "p", "w"}:
        return "unsupported_kind"
    if row["language"] in {"sql", "plpgsql"}:
        return "sql_or_plpgsql_without_extension"
    return "other_metadata"


def _compile(overlay, review, binding, prior):
    need(overlay["protocol"] == "rm.a5c.cross-app-successor-overlay.v1" and overlay["status"] == "HOLD_PHASE3B_REQUIRED"
         and review["protocol"] == "rm.a5c.expanded-writer-review.v1"
         and review["status"] == "HOLD_PHASE3B_WRITER_CONTAINMENT_REQUIRED"
         and review["graph_is_lexical_not_semantic"] is True
         and binding["protocol"] == "rm.a5c.canonical-source-binding.v1"
         and binding["status"] == "HOLD_CANONICAL_CANDIDATES_BOUND_OTHER_GATES_REQUIRED"
         and review["overlay_sha256"] == binding["overlay_sha256"]
         and review["capture_sha256"] == overlay["capture_sha256"] == binding["capture_sha256"]
         and all(review[field] == overlay[field] for field in
             ("prior_dispositions_sha256", "prior_successor_sha256", "definition_counts"))
         and all(packet[field] is False for packet in (overlay, review, binding, prior)
             for field in ("private_semantic_writer_closure_verified", "installation_authorized", "activation_authorized")),
         "CONTINUATION_INPUT_STATE_HOLD")
    need(prior["protocol"] == "rm.a5c.private-writer-dispositions.v1" and prior["status"] == "HOLD"
         and review["historical_review_counts"] == {
             "routine_dispositions": 524, "browser_definer_roots": 68, "replacements": 4, "acl_changes": 30},
         "CONTINUATION_PRIOR_STATE_HOLD")
    catalog = overlay["catalog_overlay"]
    routines = indexed(catalog["routines"], identity)
    relations = indexed(catalog["relations"], lambda row: (row["schema"], row["name"]))
    expanded = indexed(review["expanded_routines"], lambda row: tuple(row["identity"]))
    old = indexed(prior["routine_dispositions"], lambda row: tuple(row["identity"]))
    need(len(old) == 524 and set(old) <= set(routines) and set(expanded) == set(routines)
         and sum(row["browser_definer_root"] is True for row in old.values()) == 68
         and len(prior["reviewed_prior_replacements"]) == 4 and len(prior["reviewed_prior_acl_changes"]) == 30,
         "CONTINUATION_PRIOR_SCOPE_HOLD")
    provenance = Counter(row["definition_provenance"] for row in routines.values())
    need(set(provenance) <= {"retained_canonical", "fresh_canonical", "source_only", "unbound"}
         and all(type(value) is int and value >= 0 for value in overlay["definition_counts"].values())
         and dict(provenance) == {key: value for key, value in overlay["definition_counts"].items() if value},
         "CONTINUATION_DEFINITION_COUNTS_HOLD")
    routine_roots, browser_roots = set(), set()
    for key, row in routines.items():
        current = expanded[key]
        need(all(current[field] == row[field] for field in (
            "body_sha256", "definition_sha256", "owner", "definer", "definition_provenance"))
             and current["semantic_closure_verified"] is False
             and type(row["definer"]) is bool and isinstance(row["kind"], str) and row["kind"]
             and isinstance(row["language"], str) and row["language"]
             and (row["extension"] is None or isinstance(row["extension"], str) and row["extension"]),
             "CONTINUATION_EXPANDED_ROW_HOLD")
        access = indexed(current["access"], lambda value: value["actor"])
        need(set(access) == ACTORS and isinstance(row["execute_roles"], list)
             and len(row["execute_roles"]) == len(set(row["execute_roles"]))
             and set(row["execute_roles"]) <= ACTORS, "CONTINUATION_ACCESS_SCOPE_HOLD")
        for actor, cell in access.items():
            need(all(type(cell[field]) is bool for field in ACCESS_BOOLS)
                 and cell["schema_usage_and_api_exposure_proven"] is False
                 and cell["observed_execute"] == (actor in row["execute_roles"])
                 and cell["model_discrepancy"] == (cell["observed_execute"] != cell["explicit_initial_acl_model"]),
                 "CONTINUATION_ACCESS_CELL_HOLD")
            if any(cell[field] for field in ENTRY_BOOLS):
                routine_roots.add(("routine", *key))
                if actor in BROWSER:
                    browser_roots.add(("routine", *key))
    nodes = indexed(review["graph"], lambda row: node_id(row["node"]))
    need({node[1:] for node in nodes if node[0] == "routine"} == set(routines)
         and all(("relation", *key) in nodes for key in relations), "CONTINUATION_GRAPH_CATALOG_HOLD")
    direct_roots = set()
    for key, node in nodes.items():
        for field in ("edges", "gaps", "dynamic", "direct_authority"):
            need(isinstance(node[field], list), "CONTINUATION_GRAPH_FORMAT_HOLD")
        edges = [node_id(edge) for edge in node["edges"]]
        need(len(edges) == len(set(edges)) and set(edges) <= set(nodes), "CONTINUATION_GRAPH_EDGE_HOLD")
        for field in ("gaps", "dynamic"):
            need(all(isinstance(value, str) and value for value in node[field])
                 and len(node[field]) == len(set(node[field])), "CONTINUATION_GRAPH_MARKER_HOLD")
        authority = []
        for cell in node["direct_authority"]:
            need(isinstance(cell, (list, tuple)) and len(cell) == 3 and isinstance(cell[0], str) and cell[0]
                 and isinstance(cell[1], str) and cell[1] and (cell[2] is None or isinstance(cell[2], str)),
                 "CONTINUATION_DIRECT_AUTHORITY_HOLD")
            authority.append(tuple(cell))
        need(len(authority) == len(set(authority)), "CONTINUATION_DIRECT_AUTHORITY_HOLD")
        if key[0] == "routine":
            need(node["definition_provenance"] == routines[key[1:]]["definition_provenance"]
                 and not authority, "CONTINUATION_GRAPH_PROVENANCE_HOLD")
        else:
            need(node["definition_provenance"] is None and (key[1:] in relations
                 or "RELATION_OUTSIDE_FRESH_TARGET_SCOPE" in node["gaps"]), "CONTINUATION_RELATION_SCOPE_HOLD")
        if authority:
            direct_roots.add(key)
            if any(actor in BROWSER for actor, _, _ in authority):
                browser_roots.add(key)
    root_rows = indexed(review["root_leads"], lambda row: node_id(row["root"]))
    expected_roots = routine_roots | direct_roots | {("relation", *key) for key in relations}
    need(set(root_rows) == expected_roots and set(root_rows) <= set(nodes), "CONTINUATION_ROOT_SCOPE_HOLD")
    for root, recorded in root_rows.items():
        need(recorded == _reachable(root, nodes), "CONTINUATION_ORIGINAL_ROOT_WITNESS_HOLD")
    bound = indexed(binding["bindings"], lambda row: tuple(row["identity"]))
    controls = indexed(binding["fresh_canonical_controls"], lambda row: tuple(row["identity"]))
    source_only = {key for key, row in routines.items() if row["definition_provenance"] == "source_only"}
    need(set(bound) == source_only and len(bound) == binding["source_only_bound"] == 9
         and len(controls) == binding["controls_verified"] == 5 and not set(bound) & set(controls)
         and set(controls) <= set(routines)
         and binding["unbound_routines_unchanged"] == provenance.get("unbound", 0)
         and binding["prior_definition_counts"] == overlay["definition_counts"]
         and binding["sealed_inputs_modified"] is False, "CONTINUATION_CANONICAL_SCOPE_HOLD")
    derived_graph = deepcopy(review["graph"])
    derived_nodes = {node_id(row["node"]): row for row in derived_graph}
    canonical_gap = "CANONICAL_DEFINITION_AND_CONFIGURATION_NOT_BOUND"
    for key, match in bound.items():
        row = routines[key]
        need(match["definition_provenance"] == "reconstructed_canonical_hash_match"
             and match["configuration_authority"] == "whole_definition_digest_match"
             and match["hosted_definition_retrieved"] is False and match["semantic_closure_verified"] is False
             and _sha(match["canonical_definition"]) == match["definition_sha256"] == row["definition_sha256"]
             and _sha(_body(match["canonical_definition"])) == match["body_sha256"] == row["body_sha256"]
             and row["exact_definition"] is None, "CONTINUATION_CANONICAL_MATCH_HOLD")
        node = derived_nodes[("routine", *key)]
        need(canonical_gap in node["gaps"], "CONTINUATION_CANONICAL_GAP_HOLD")
        node["gaps"] = [gap for gap in node["gaps"] if gap != canonical_gap]
        node["definition_provenance"] = "reconstructed_canonical_hash_match"
    for key, control in controls.items():
        row = routines[key]
        need(row["definition_provenance"] == "fresh_canonical"
             and isinstance(row["exact_definition"], str)
             and _sha(row["exact_definition"]) == control["definition_sha256"] == row["definition_sha256"],
             "CONTINUATION_CANONICAL_CONTROL_HOLD")
    derived_roots = [_reachable(root, derived_nodes) for root in sorted(root_rows)]
    records = []
    comparison_fields = ("definition_sha256", "body_sha256", "owner", "definer", "acl")
    for key, row in sorted(routines.items()):
        previous = old.get(key)
        if previous is not None:
            need(previous["semantic_closure_verified"] is False and previous["execution_authorized"] is False
                 and type(previous["browser_definer_root"]) is bool, "CONTINUATION_PRIOR_RECORD_HOLD")
        changed = [field for field in comparison_fields if previous is not None and previous[field] != row[field]]
        state = "no_prior_held" if previous is None else "changed_held" if changed else "exact_retained"
        records.append({"identity": list(key), "body_sha256": row["body_sha256"],
            "definition_sha256": row["definition_sha256"], "owner": row["owner"], "definer": row["definer"],
            "raw_acl": deepcopy(row["acl"]), "candidate_state": state, "changed_fields": changed,
            "retained_candidate": deepcopy(previous) if state == "exact_retained" else None,
            "fresh_access": deepcopy(expanded[key]["access"]), "canonical_reconstruction_bound": key in bound,
            "fresh_canonical_control": key in controls, **HELD})
    record_by = {tuple(row["identity"]): row for row in records}
    protected_dossiers = []
    protected_seen = set()
    for result in derived_roots:
        if not result["protected_relation_leads"]:
            continue
        root = node_id(result["root"])
        seen = _visited(root, derived_nodes)
        protected_seen |= seen
        protected_dossiers.append({"root": list(root), "status": "HOLD_PROTECTED_PATH_REVIEW",
            "protected_relation_leads": deepcopy(result["protected_relation_leads"]),
            "reachable_nodes": [list(node) for node in sorted(seen)],
            "gap_witnesses": [{"node": list(node), "reason": reason} for node in sorted(seen)
                for reason in sorted(derived_nodes[node]["gaps"])],
            "dynamic_witnesses": [{"node": list(node), "reason": reason} for node in sorted(seen)
                for reason in sorted(derived_nodes[node]["dynamic"])],
            "routine_candidate": deepcopy(record_by[root[1:]]) if root[0] == "routine" else None,
            "direct_authority": deepcopy(derived_nodes[root]["direct_authority"]), **HELD})
    browser_seen = set()
    for root in browser_roots:
        browser_seen |= _visited(root, derived_nodes)
    missing = []
    for key, row in sorted(routines.items()):
        if row["definition_provenance"] != "unbound":
            continue
        node = ("routine", *key)
        missing.append({"identity": list(key), "status": "HOLD_UNBOUND_ROUTINE_EFFECTS",
            "absence_bucket": _missing_bucket(row), "kind": row["kind"], "language": row["language"],
            "extension": row["extension"], "body_sha256": row["body_sha256"], "definition_sha256": row["definition_sha256"],
            "browser_entry_lead": node in browser_roots, "reachable_from_browser_lead": node in browser_seen,
            "reachable_from_protected_root": node in protected_seen,
            "fresh_access": deepcopy(expanded[key]["access"]), **HELD})
    acl_result = bind_acl(overlay, review, prior)
    return {"protocol": "rm.a5c.remaining-writer-decisions.v1", "status": "HOLD_REMAINING_WRITER_DECISIONS_REQUIRED",
        "capture_sha256": overlay["capture_sha256"], "overlay_sha256": binding["overlay_sha256"],
        "review_sha256": binding["review_sha256"], "candidate_sha256": binding["candidate_sha256"],
        "prior_dispositions_sha256": overlay["prior_dispositions_sha256"],
        "prior_successor_sha256": overlay["prior_successor_sha256"],
        "canonical_binding": deepcopy(binding), "routine_candidates": records,
        "graph": derived_graph, "root_leads": derived_roots, "graph_is_lexical_not_semantic": True,
        "canonical_gaps_removed": len(bound), "browser_entry_nodes": [list(node) for node in sorted(browser_roots)],
        "protected_path_dossiers": protected_dossiers, "missing_definition_dossiers": missing,
        "reviewed_prior_replacements": deepcopy(prior["reviewed_prior_replacements"]),
        "reviewed_prior_acl_changes": deepcopy(prior["reviewed_prior_acl_changes"]),
        "candidate_privilege_reviews": deepcopy(review["candidate_privilege_reviews"]), "acl_binding": acl_result,
        "prior_actual_evidence_gates": deepcopy(review["gates"]),
        "historical_review_counts": deepcopy(review["historical_review_counts"]),
        "sealed_inputs_modified": False, "private_semantic_writer_closure_verified": False,
        "hosted_database_connected": False, "hosted_writes": False, **HELD}


def compile_decisions(overlay, review, binding, prior):
    """Return a separate held packet after the caller verifies independent pins."""
    try:
        return _compile(overlay, review, binding, prior)
    except DecisionHold:
        raise
    except AclBindingHold as error:
        reason = str(error)
        raise DecisionHold("CONTINUATION_" + reason if re.fullmatch(r"ACL_BINDING_[A-Z0-9_]+", reason)
            else "CONTINUATION_ACL_BINDING_HOLD") from None
    except (KeyError, TypeError, ValueError, IndexError, AttributeError):
        raise DecisionHold("CONTINUATION_PRIVATE_INPUT_HOLD") from None


def summarize(packet):
    """Strict numeric/fixed-enum projection; never return private identifiers."""
    need(packet["protocol"] == "rm.a5c.remaining-writer-decisions.v1"
         and packet["status"] == "HOLD_REMAINING_WRITER_DECISIONS_REQUIRED"
         and all(packet[field] is False for field in (
             "private_semantic_writer_closure_verified", "installation_authorized", "activation_authorized")),
         "CONTINUATION_SUMMARY_STATE_HOLD")
    counts = {key: {name: 0 for name in names} for key, names in SUMMARY_COUNTER_KEYS.items()}
    for row in packet["routine_candidates"]:
        need(row["candidate_state"] in counts["prior_candidate_counts"], "CONTINUATION_SUMMARY_BUCKET_HOLD")
        counts["prior_candidate_counts"][row["candidate_state"]] += 1
    for row in packet["missing_definition_dossiers"]:
        need(row["absence_bucket"] in counts["missing_definition_buckets"], "CONTINUATION_SUMMARY_BUCKET_HOLD")
        counts["missing_definition_buckets"][row["absence_bucket"]] += 1
        counts["browser_lead_counts"]["unbound_entries"] += int(row["browser_entry_lead"])
        counts["browser_lead_counts"]["unbound_reachable"] += int(row["reachable_from_browser_lead"])
    browser = {node_id(node) for node in packet["browser_entry_nodes"]}
    for root in browser:
        counts["browser_lead_counts"]["routine_entries" if root[0] == "routine" else "relation_entries"] += 1
    for row in packet["protected_path_dossiers"]:
        root = node_id(row["root"])
        counts["protected_root_counts"][root[0]] += 1
        counts["browser_lead_counts"]["protected_routine_entries"] += int(root[0] == "routine" and root in browser)
        if root[0] == "routine":
            label = PUBLIC_SOURCE_LABELS.get(root[1:], "unknown_identity_held")
            counts["protected_known_source_counts"][label] += 1
    for row in packet["root_leads"]:
        counts["root_review_counts"]["total"] += 1
        counts["root_review_counts"]["with_remaining_gaps"] += int(row["unbound_or_review_lead_count"] > 0)
        counts["root_review_counts"]["with_dynamic_leads"] += int(row["dynamic_lead_count"] > 0)
    for node in packet["graph"]:
        for value in node["gaps"]:
            code = value.split(":", 1)[0]
            counts["remaining_gap_counts"][code if code in GAP_CODES else "OTHER_RETAINED_GAP"] += 1
        for code in node["dynamic"]:
            counts["dynamic_lead_counts"][code if code in DYNAMIC_CODES else "other"] += 1
    acl = packet["acl_binding"]
    need(acl["captured_acl_model_bound"] is True and type(acl["candidate_count"]) is int
         and acl["candidate_count"] == len(packet["candidate_privilege_reviews"]), "CONTINUATION_ACL_SUMMARY_HOLD")
    return {"status": "HOLD_REMAINING_WRITER_DECISIONS_REQUIRED",
        "inventoried_routines": len(packet["routine_candidates"]), "historical_dispositions": 524,
        "canonical_bound": packet["canonical_binding"]["source_only_bound"],
        "canonical_controls": packet["canonical_binding"]["controls_verified"],
        "canonical_gaps_removed": packet["canonical_gaps_removed"],
        "unbound_routines_unchanged": len(packet["missing_definition_dossiers"]),
        "preserved_replacements": len(packet["reviewed_prior_replacements"]),
        "preserved_prior_acl_cells": len(packet["reviewed_prior_acl_changes"]),
        "new_acl_candidates": len(packet["candidate_privilege_reviews"]),
        "captured_acl_model_bound_count": acl["candidate_count"], **counts,
        "private_semantic_writer_closure_verified": False, "installation_authorized": False, "activation_authorized": False}
