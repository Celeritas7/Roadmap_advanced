"""Bind an inert ten-cell ACL delta to already verified private dictionaries.

bind_acl performs no I/O, subprocess, SQL, or file replacement. Repository
helpers are imported once below from their immutable source pins. It models
PostgreSQL 17.6 ordinary ACL privileges, not application/RLS behavior, grant
dependency closure, or an actual post-installation inverse.
"""
import builtins
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import re
import types

HERE = Path(__file__).resolve().parent
SOURCE_PINS = {
    "resolve.py": "42d2329c5897fd8f84482d86cac0cda702f382f7",
    "phase3a.py": "d6507303bf9ca9937c53eb945a2888a266aa92c6",
    "phase3b.py": "76889d30b1321af3575a64fcc2e44bca930dbb39",
    "../minimum-closure/Roadmap_RM_A5C_final_authority.py": "2f06ba648be85fbe2f5b81ddb0f2b8cb8e3bb02d",
}


class AclBindingHold(Exception):
    """Sanitized reason only; never put private metadata in an error."""


def need(ok, reason):
    if not ok:
        raise AclBindingHold(reason)


def _load_helpers():
    """Load pinned definitions without calling any capture/main/load helper."""
    modules = {}
    ordinary_import = builtins.__import__

    def imported(name, globals=None, locals=None, fromlist=(), level=0):
        if level == 0 and name in modules:
            return modules[name]
        return ordinary_import(name, globals, locals, fromlist, level)

    for name, relative in (("resolve", "resolve.py"), ("phase3a", "phase3a.py"),
                           ("phase3b", "phase3b.py"),
                           ("authority", "../minimum-closure/Roadmap_RM_A5C_final_authority.py")):
        path = HERE.parent / relative
        raw = path.read_bytes()
        digest = hashlib.sha1(("blob %d\0" % len(raw)).encode() + raw).hexdigest()
        need(digest == SOURCE_PINS[relative], "ACL_BINDING_HELPER_SOURCE_PIN")
        module = types.ModuleType("_rm_a5c_acl_" + name)
        module.__file__ = str(path)
        module.__dict__["__builtins__"] = dict(vars(builtins), __import__=imported)
        exec(compile(raw, str(path), "exec"), module.__dict__)
        modules[name] = module
    return modules["phase3b"], modules["authority"]


inventory, authority = _load_helpers()
ACTORS = frozenset(inventory.ACTORS)
TABLES = ("roadmap_suggestions", "roadmap_suggestion_answers")
SEQUENCE = "roadmap_suggestion_answers_id_seq"
TARGETS = frozenset((*TABLES, SEQUENCE))
TABLE_CODES = {"a": "INSERT", "r": "SELECT", "w": "UPDATE", "d": "DELETE",
               "D": "TRUNCATE", "x": "REFERENCES", "t": "TRIGGER", "m": "MAINTAIN"}
SEQUENCE_CODES = {"r": "SELECT", "w": "UPDATE", "U": "USAGE"}
COLUMN_CODES = {"a": "INSERT", "r": "SELECT", "w": "UPDATE", "x": "REFERENCES"}
ROLE_FIELDS = ("superuser", "inherit", "login", "create_role", "create_database", "bypass_rls", "replication")


def normalized(value):
    return json.loads(json.dumps(value, sort_keys=True, ensure_ascii=False))


def indexed(rows, key):
    need(isinstance(rows, list), "ACL_BINDING_COLLECTION")
    result = {key(row): row for row in rows}
    need(len(result) == len(rows), "ACL_BINDING_DUPLICATE_IDENTITY")
    return result


def _parsed(raw, roles, codes):
    cells = inventory.acl_cells(raw, roles, authority, "".join(codes))
    return None if cells is None else [(grantee, codes[code], grantor, grantable)
                                      for grantee, code, grantor, grantable in cells]


def _cell_sort(cell):
    return (cell[0] is not None, cell[0] or "", cell[1], cell[2], cell[3])


def _membership_closure(actor, memberships, option):
    reachable = {actor}
    while True:
        extra = {row["role"] for row in memberships if row["member"] in reachable
                 and (option is None or row[option])}
        if extra <= reachable:
            return reachable
        reachable |= extra


def _relation_privileges(role, relation, cells, roles, memberships):
    """Ordinary privileges: ownership alone is not an explicit DML grant.

    pg_class_aclmask/aclmask in PostgreSQL REL_17_6 distinguish automatic owner
    grant options from ordinary privileges. NULL relacl uses the builtin
    owner ACL; an explicit empty ACL does not. SUPERUSER belongs to the active
    role, not to roles whose ordinary privileges it inherits.
    """
    allowed = set(SEQUENCE_CODES.values() if relation["kind"] == "S" else TABLE_CODES.values())
    if roles[role]["superuser"]:
        return allowed
    inherited = _membership_closure(role, memberships, "inherit_option")
    effective = cells if cells is not None else [(relation["owner"], p, relation["owner"], False) for p in allowed]
    result = {privilege for grantee, privilege, _, _ in effective if grantee is None or grantee in inherited}
    # These three predefined-role additions are explicit in PG 17.6
    # pg_class_aclmask. Bypass-RLS, CREATEROLE and owner/admin potential do not
    # manufacture ordinary table privileges in this snapshot model.
    if "pg_read_all_data" in inherited:
        result.add("SELECT")
    if "pg_write_all_data" in inherited:
        result |= {"INSERT", "UPDATE", "DELETE"} & allowed
    if "pg_maintain" in inherited and relation["kind"] == "r":
        result.add("MAINTAIN")
    return result & allowed


def _column_privileges(role, relation, relation_cells, column_cells, roles, memberships):
    allowed = set(COLUMN_CODES.values())
    if roles[role]["superuser"]:
        return allowed
    inherited = _membership_closure(role, memberships, "inherit_option")
    direct = {privilege for grantee, privilege, _, _ in column_cells or []
              if grantee is None or grantee in inherited}
    return (_relation_privileges(role, relation, relation_cells, roles, memberships) | direct) & allowed


def _rights_for_scope(actor, relation, cells, roles, memberships, scope, column_cells=None, column=False):
    active_roles = {actor} if scope == "initial" else _membership_closure(actor, memberships, "set_option")
    # An initially superuser session can SET any role. Ordinary privilege
    # modeling already gives it every requested right, so no graph invention
    # is required. Non-superuser sessions gain superuser powers only if they
    # can actually SET the superuser role, never by INHERIT alone.
    if roles[actor]["superuser"]:
        active_roles = {actor}
    return set().union(*(
        _column_privileges(role, relation, cells, column_cells, roles, memberships) if column
        else _relation_privileges(role, relation, cells, roles, memberships)
        for role in active_roles))


def _privileges(value, allowed):
    need(isinstance(value, list) and len(value) == len(set(value)) and set(value) <= allowed,
         "ACL_BINDING_PRIVILEGE_FORMAT")
    return set(value)


def _flat_cells(by_relation):
    return [{"schema": "public", "relation": relation, "grantee": grantee, "privilege": privilege,
             "grantor": grantor, "grantable": grantable}
            for relation in sorted(by_relation)
            for grantee, privilege, grantor, grantable in sorted(by_relation[relation], key=_cell_sort)]


def _bind(overlay, review, prior):
    catalog = overlay["catalog_overlay"]
    roles, paths = authority.role_binding(catalog, catalog)
    for role in roles.values():
        need(isinstance(role["name"], str) and role["name"] and "\0" not in role["name"]
             and all(type(role[field]) is bool for field in ROLE_FIELDS), "ACL_BINDING_ROLE_FORMAT")
    need(normalized(paths) == review["expanded_authority_paths"], "ACL_BINDING_ROLE_PATHS")
    memberships = catalog["memberships"]
    relations = indexed([row for row in catalog["relations"] if row["name"] in TARGETS], lambda row: row["name"])
    need(set(relations) == TARGETS, "ACL_BINDING_RELATION_SCOPE")
    for name, row in relations.items():
        need(row["schema"] == "public" and row["owner"] == "postgres"
             and row["kind"] == ("S" if name == SEQUENCE else "r")
             and row["partition"] is False and type(row["rls"]) is bool and type(row["force_rls"]) is bool
             and (row["reloptions"] is None or isinstance(row["reloptions"], list)
                  and all(isinstance(value, str) for value in row["reloptions"])), "ACL_BINDING_RELATION_SHAPE")
    columns = indexed([row for row in catalog["columns"] if row["relation"] in TARGETS],
                      lambda row: (row["relation"], row["name"]))
    indexed(list(columns.values()), lambda row: (row["relation"], row["number"]))
    for row in columns.values():
        need(row["schema"] == "public" and isinstance(row["name"], str) and row["name"] and "\0" not in row["name"]
             and type(row["number"]) is int and row["number"] > 0 and isinstance(row["type"], str)
             and type(row["dropped"]) is bool and type(row["not_null"]) is bool
             and row["identity"] in {"", "a", "d"} and row["generated"] in {"", "s"}
             and (row["default_sha256"] is None or isinstance(row["default_sha256"], str)
                  and re.fullmatch(r"[a-f0-9]{64}", row["default_sha256"])), "ACL_BINDING_COLUMN_SHAPE")
    need(all(any(row["relation"] == table and not row["dropped"] for row in columns.values()) for table in TABLES),
         "ACL_BINDING_COLUMN_SCOPE")
    relation_cells = {name: _parsed(row["acl"], roles, SEQUENCE_CODES if name == SEQUENCE else TABLE_CODES)
                      for name, row in relations.items()}
    column_acl = {key: _parsed(row["acl"], roles, COLUMN_CODES) for key, row in columns.items()}
    # The capture has no database-owner identity. pg_database_owner has an
    # implicit membership that cannot be guessed from pg_auth_members. Stop
    # if that unmodeled path can affect any target ACL instead of using parity
    # before revocation to hide a newly exposed residual path afterwards.
    need(not any(grantee == "pg_database_owner" for cells in [*relation_cells.values(), *column_acl.values()]
                 for grantee, _, _, _ in cells or []), "ACL_BINDING_IMPLICIT_DATABASE_OWNER")
    need(not any(column_acl[key] for key, row in columns.items() if row["dropped"] or row["relation"] == SEQUENCE),
         "ACL_BINDING_UNMODELED_COLUMN_ACL")
    links = [row for row in catalog["sequence_links"] if row["sequence"] == SEQUENCE]
    need(len(links) == 1 and links[0]["target_schema"] == "public"
         and links[0]["target_relation"] == "roadmap_suggestion_answers" and links[0]["target_column"] == "id"
         and links[0]["deptype"] in {"a", "i"}, "ACL_BINDING_SEQUENCE_LINK")
    id_column = columns[("roadmap_suggestion_answers", "id")]
    need(not id_column["dropped"] and id_column["type"] in {"smallint", "integer", "bigint"}
         and id_column["generated"] == "", "ACL_BINDING_SEQUENCE_COLUMN")
    need((links[0]["deptype"] == "a" and id_column["identity"] == "")
         or (links[0]["deptype"] == "i" and id_column["identity"] in {"a", "d"}
             and id_column["not_null"] and id_column["default_sha256"] is None), "ACL_BINDING_SEQUENCE_COLUMN")
    observations = indexed([row for row in catalog["acl_cells"] if row["name"] in TARGETS],
                           lambda row: (row["role"], row["name"]))
    need(set(observations) == {(actor, name) for actor in ACTORS for name in TARGETS}, "ACL_BINDING_EFFECTIVE_SCOPE")
    live_columns = {key: row for key, row in columns.items() if row["relation"] in TABLES and not row["dropped"]}
    column_observations = indexed([row for row in catalog["column_cells"] if row["relation"] in TARGETS],
                                  lambda row: (row["role"], row["relation"], row["name"]))
    need(set(column_observations) == {(actor, *key) for actor in ACTORS for key in live_columns},
         "ACL_BINDING_EFFECTIVE_COLUMN_SCOPE")
    for (actor, name), observed in observations.items():
        relation = relations[name]
        table_rights = _privileges(observed["table_privileges"], set(TABLE_CODES.values()))
        sequence_rights = _privileges(observed["sequence_privileges"], set(SEQUENCE_CODES.values()))
        need(observed["owner"] == relation["owner"] and observed["kind"] == relation["kind"]
             and (not table_rights if name == SEQUENCE else not sequence_rights), "ACL_BINDING_OBSERVED_SHAPE")
        modeled = _relation_privileges(actor, relation, relation_cells[name], roles, memberships)
        need(modeled == (sequence_rights if name == SEQUENCE else table_rights), "ACL_BINDING_INITIAL_PARITY")
        owner = relation["owner"]
        for field, option in (("can_set_owner", "set_option"), ("inherits_owner", "inherit_option"), ("member_of_owner", None)):
            need(type(observed[field]) is bool and observed[field] == (roles[actor]["superuser"]
                 or owner in _membership_closure(actor, memberships, option)), "ACL_BINDING_OWNER_PATH_PARITY")
        need(type(observed["schema_create"]) is bool and (not roles[actor]["superuser"] or observed["schema_create"]),
             "ACL_BINDING_SCHEMA_OBSERVATION")
    for (actor, table, name), observed in column_observations.items():
        modeled = _column_privileges(actor, relations[table], relation_cells[table], column_acl[(table, name)], roles, memberships)
        need(modeled == _privileges(observed["privileges"], set(COLUMN_CODES.values())), "ACL_BINDING_INITIAL_COLUMN_PARITY")

    recorded = prior["reviewed_prior_acl_changes"]
    need(isinstance(recorded, list) and len(recorded) == 30, "ACL_BINDING_PRIOR_SCOPE")
    found = sorted((actor, name, privilege) for actor, name, privilege in inventory.CANDIDATES
                   if privilege in observations[(actor, name)]["table_privileges"] + observations[(actor, name)]["sequence_privileges"])
    need(set(found) == inventory.CANDIDATES
         and normalized(found) == sorted(overlay["relation_findings"]["candidate_additional_scoped_removals"]),
         "ACL_BINDING_CANDIDATE_SCOPE")
    findings = {"candidate_additional_scoped_removals": found}
    recomputed = normalized(inventory.review_candidates(catalog, prior, findings, roles, paths, authority))
    need(recomputed == review["candidate_privilege_reviews"], "ACL_BINDING_SEALED_CANDIDATES")
    need(len(recomputed) == 10 and all(row["status"] == "HOLD_EXACT_DIRECT_CELL_REHEARSAL" and row["review_flags"] == []
         and all(row[field] is False for field in ("column_grant_dependency_verified", "post_revoke_effective_verified",
                                                  "grant_dependency_verified", "execution_authorized")) for row in recomputed),
         "ACL_BINDING_CANDIDATE_HOLD")
    need(all(cells is not None for cells in relation_cells.values()), "ACL_BINDING_EXPLICIT_BEFORE_IMAGE")
    before = {name: list(cells) for name, cells in relation_cells.items()}
    after = deepcopy(before)
    removed = []
    for actor, name, privilege in found:
        cell = (actor, privilege, "postgres", False)
        need(after[name].count(cell) == 1, "ACL_BINDING_DIRECT_CELL")
        after[name].remove(cell)
        removed.append((name, cell))
    restored = deepcopy(after)
    for name, cell in removed:
        restored[name].append(cell)
    need(_flat_cells(restored) == _flat_cells(before), "ACL_BINDING_ROUNDTRIP")
    effects, column_effects = [], []
    for actor in sorted(ACTORS):
        for scope in ("initial", "after_set"):
            for name in sorted(TARGETS):
                old = _rights_for_scope(actor, relations[name], before[name], roles, memberships, scope)
                new = _rights_for_scope(actor, relations[name], after[name], roles, memberships, scope)
                final = _rights_for_scope(actor, relations[name], restored[name], roles, memberships, scope)
                permitted = {"UPDATE"} if name == SEQUENCE else {"TRUNCATE", "TRIGGER", "REFERENCES", "MAINTAIN"}
                need(new <= old and old - new <= permitted and final == old, "ACL_BINDING_UNRELATED_PRIVILEGE_CHANGE")
                effects.append({"actor": actor, "scope": scope, "relation": name, "before": sorted(old),
                                "after": sorted(new), "lost": sorted(old - new), "restored": sorted(final)})
            for (table, name), column in sorted(live_columns.items()):
                old = _rights_for_scope(actor, relations[table], before[table], roles, memberships, scope, column_acl[(table, name)], True)
                new = _rights_for_scope(actor, relations[table], after[table], roles, memberships, scope, column_acl[(table, name)], True)
                final = _rights_for_scope(actor, relations[table], restored[table], roles, memberships, scope, column_acl[(table, name)], True)
                need(new <= old and old - new <= {"REFERENCES"} and final == old, "ACL_BINDING_UNRELATED_COLUMN_CHANGE")
                column_effects.append({"actor": actor, "scope": scope, "relation": table, "column": name,
                                       "before": sorted(old), "after": sorted(new), "lost": sorted(old - new), "restored": sorted(final)})
    for actor, name, privilege in found:
        for scope in ("initial", "after_set"):
            need(privilege not in _rights_for_scope(actor, relations[name], after[name], roles, memberships, scope),
                 "ACL_BINDING_RESIDUAL_PRIVILEGE")
    return {"protocol": "rm.a5c.captured-acl-binding.v1", "status": "HOLD_CAPTURED_ACL_MODEL_BOUND_OTHER_GATES_REQUIRED",
            "candidate_cells": recomputed, "candidate_count": 10, "relation_count": 3,
            "column_count": len(columns), "observed_relation_cells": len(observations),
            "observed_column_cells": len(column_observations),
            "before_relation_cells": _flat_cells(before), "after_relation_cells": _flat_cells(after),
            "restored_relation_cells": _flat_cells(restored),
            "relation_before_images": [deepcopy(relations[name]) for name in sorted(TARGETS)],
            "column_before_images": [deepcopy(row) for _, row in sorted(columns.items())],
            "sequence_binding": {"link": deepcopy(links[0]), "id_column": deepcopy(id_column), "default_expression_reconstructed": False},
            "role_paths": normalized(paths), "effective_relation_changes": effects, "effective_column_changes": column_effects,
            "captured_acl_model_bound": True, "captured_acl_roundtrip_modeled": True,
            "ordinary_dml_preserved_in_model": True, "sequence_select_usage_preserved_in_model": True,
            "raw_column_acls_preserved": True, "schema_acls_reconstructed": False,
            "database_connected": False, "sql_executed": False, "hosted_writes": False, "sealed_inputs_modified": False,
            "actual_dependency_graph_complete": False, "actual_grant_dependency_verified": False,
            "actual_inverse_qualified": False, "actual_caller_compatibility": False,
            "private_semantic_writer_closure_verified": False, "installation_authorized": False, "activation_authorized": False}


def bind_acl(overlay, review, prior):
    """Return an inert captured-model binding; inputs must already be pinned."""
    try:
        return _bind(overlay, review, prior)
    except AclBindingHold:
        raise
    except Exception:
        # Pinned helper failures and malformed private dictionaries stay local;
        # never interpolate object names, raw ACLs or definitions into errors.
        raise AclBindingHold("ACL_BINDING_PRIVATE_INPUT_OR_MODEL_HOLD") from None
