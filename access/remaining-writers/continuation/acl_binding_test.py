"""Synthetic ACL evidence and regression tests; no hosted input or SQL."""
from copy import deepcopy
import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
ACTORS = ("anon", "authenticated", "authenticator", "service_role", "cp_excel_owner")
TABLE_PRIVILEGES = sorted(("SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER", "MAINTAIN"))
COLUMN_PRIVILEGES = sorted(("SELECT", "INSERT", "UPDATE", "REFERENCES"))
SEQUENCE_PRIVILEGES = sorted(("USAGE", "SELECT", "UPDATE"))


def synthetic_catalog(deptype="a"):
    """Fresh three-object catalog with independent, explicit observed matrices.

    'a' models an ordinary owned sequence; 'i' models GENERATED ALWAYS identity.
    These observations are spelled out independently of the binder's model.
    """
    if deptype not in {"a", "i"}:
        raise ValueError("synthetic dependency must be a or i")
    roles = []
    for name in (*ACTORS, "postgres"):
        roles.append({"name": name, "superuser": False, "create_role": name == "postgres",
                      "create_database": name == "postgres", "login": name in {"postgres", "authenticator"},
                      "inherit": name == "postgres", "replication": name == "postgres",
                      "bypass_rls": name in {"postgres", "service_role"}})
    memberships = [{"role": role, "member": "authenticator", "grantor": "postgres",
                    "admin_option": False, "inherit_option": False, "set_option": True}
                   for role in ("anon", "authenticated", "service_role")]
    table_acl = ["postgres=arwdDxtm/postgres", "anon=r/postgres",
                 "authenticated=arwdDxtm/postgres", "service_role=arwdDxtm/postgres"]
    relations = [{"schema": "public", "name": name, "kind": "r", "owner": "postgres",
                  "partition": False, "rls": True, "force_rls": False,
                  "acl": list(table_acl), "reloptions": None}
                 for name in ("roadmap_suggestions", "roadmap_suggestion_answers")]
    relations.append({"schema": "public", "name": "roadmap_suggestion_answers_id_seq", "kind": "S",
                      "owner": "postgres", "partition": False, "rls": False, "force_rls": False,
                      "acl": ["postgres=rwU/postgres", "anon=rwU/postgres",
                              "authenticated=rwU/postgres", "service_role=rwU/postgres"], "reloptions": None})
    columns = []
    specs = {"roadmap_suggestions": [("id", "text"), ("user_id", "uuid"), ("title", "text")],
             "roadmap_suggestion_answers": [("id", "bigint"), ("user_id", "uuid"), ("seq", "bigint"), ("suggestion_id", "text")],
             "roadmap_suggestion_answers_id_seq": [("last_value", "bigint"), ("log_cnt", "bigint"), ("is_called", "boolean")]}
    for table, fields in specs.items():
        for number, (name, kind) in enumerate(fields, 1):
            identity = "a" if deptype == "i" and table == "roadmap_suggestion_answers" and name == "id" else ""
            columns.append({"schema": "public", "relation": table, "name": name, "number": number,
                            "type": kind, "not_null": name in {"id", "user_id"}, "identity": identity,
                            "generated": "", "dropped": False, "acl": None, "default_sha256": None})
    acl_cells, column_cells = [], []
    for actor in ACTORS:
        table_rights = TABLE_PRIVILEGES if actor in {"authenticated", "service_role"} else ["SELECT"] if actor == "anon" else []
        sequence_rights = SEQUENCE_PRIVILEGES if actor in {"anon", "authenticated", "service_role"} else []
        column_rights = COLUMN_PRIVILEGES if actor in {"authenticated", "service_role"} else ["SELECT"] if actor == "anon" else []
        for relation in relations:
            sequence = relation["kind"] == "S"
            acl_cells.append({"role": actor, "name": relation["name"], "kind": relation["kind"], "owner": "postgres",
                              "table_privileges": [] if sequence else list(table_rights),
                              "sequence_privileges": list(sequence_rights) if sequence else [],
                              "can_set_owner": False, "inherits_owner": False, "member_of_owner": False, "schema_create": False})
        for column in columns:
            if not column["relation"].endswith("_seq"):
                column_cells.append({"role": actor, "relation": column["relation"], "name": column["name"],
                                     "privileges": list(column_rights)})
    return {"roles": roles, "memberships": memberships, "relations": relations, "columns": columns,
            "acl_cells": acl_cells, "column_cells": column_cells,
            "sequence_links": [{"sequence": "roadmap_suggestion_answers_id_seq", "target_schema": "public",
                                "target_relation": "roadmap_suggestion_answers", "target_column": "id", "deptype": deptype}]}


def synthetic_prior():
    """The existing 30 direct-cell identities, disjoint from the new ten."""
    cells = []
    for relation in ("roadmap_tasks", "roadmap_study_sessions", "akatsuki_links", "akatsuki_requests", "akatsuki_cursors", "weekly_focus_entries"):
        for actor in (("anon", "authenticated") if relation == "roadmap_tasks" else ("authenticated",)):
            for privilege in ("TRUNCATE", "TRIGGER", "REFERENCES", "MAINTAIN"):
                cells.append({"role": actor, "relation": relation, "privilege": privilege})
    cells.extend({"role": actor, "relation": "akatsuki_seq", "privilege": "UPDATE"} for actor in ("anon", "authenticated"))
    return {"reviewed_prior_acl_changes": cells}


def load_binding():
    spec = importlib.util.spec_from_file_location("continuation_acl_binding", HERE / "acl_binding.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def synthetic_inputs(catalog=None, binding=None):
    """Seal synthetic review descriptors without deriving observed privileges."""
    binding = binding or load_binding()
    catalog = deepcopy(catalog) if catalog is not None else synthetic_catalog()
    prior = synthetic_prior()
    roles, paths = binding.authority.role_binding(catalog, catalog)
    findings = {"candidate_additional_scoped_removals": binding.normalized(sorted(binding.inventory.CANDIDATES))}
    review = {"expanded_authority_paths": binding.normalized(paths),
              "candidate_privilege_reviews": binding.normalized(binding.inventory.review_candidates(
                  catalog, prior, findings, roles, paths, binding.authority))}
    return {"catalog_overlay": catalog, "relation_findings": findings}, review, prior


class CapturedAclBindingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.binding = load_binding()

    def bound(self, catalog=None):
        return self.binding.bind_acl(*synthetic_inputs(catalog, self.binding))

    def assert_held(self, inputs, code):
        with self.assertRaisesRegex(self.binding.AclBindingHold, "^" + code + "$"):
            self.binding.bind_acl(*inputs)

    @staticmethod
    def extra_role(catalog, name, **attrs):
        role = {"name": name, **{field: False for field in (
            "superuser", "create_role", "create_database", "login", "inherit", "replication", "bypass_rls")}}
        role.update(attrs)
        catalog["roles"].append(role)

    @staticmethod
    def membership(catalog, role, member, inherit=False, can_set=False):
        catalog["memberships"].append({"role": role, "member": member, "grantor": "postgres",
                                       "admin_option": False, "inherit_option": inherit, "set_option": can_set})

    @staticmethod
    def effect(result, actor, relation, scope="initial"):
        return next(row for row in result["effective_relation_changes"]
                    if row["actor"] == actor and row["relation"] == relation and row["scope"] == scope)

    def test_ordinary_and_identity_owned_sequence_keep_exact_evidence(self):
        for deptype in ("a", "i"):
            with self.subTest(deptype=deptype):
                inputs = synthetic_inputs(synthetic_catalog(deptype), self.binding)
                original = deepcopy(inputs)
                result = self.binding.bind_acl(*inputs)
                self.assertEqual(inputs, original)
                self.assertEqual(result["candidate_count"], 10)
                self.assertEqual(result["before_relation_cells"], result["restored_relation_cells"])
                self.assertEqual(len(result["before_relation_cells"]) - len(result["after_relation_cells"]), 10)
                self.assertEqual(result["sequence_binding"]["link"]["deptype"], deptype)
                self.assertFalse(result["sequence_binding"]["default_expression_reconstructed"])
                self.assertEqual(result["relation_before_images"], sorted(original[0]["catalog_overlay"]["relations"], key=lambda row: row["name"]))
                for key in ("actual_dependency_graph_complete", "actual_grant_dependency_verified", "actual_inverse_qualified",
                            "actual_caller_compatibility", "private_semantic_writer_closure_verified", "installation_authorized",
                            "activation_authorized", "database_connected", "sql_executed", "hosted_writes", "sealed_inputs_modified"):
                    self.assertIs(result[key], False)
                self.assertIs(result["captured_acl_model_bound"], True)
                self.assertIs(result["captured_acl_roundtrip_modeled"], True)

    def test_exact_losses_preserve_ordinary_table_dml_and_sequence_usage(self):
        result = self.bound()
        for table in self.binding.TABLES:
            change = self.effect(result, "authenticated", table)
            self.assertEqual(change["lost"], ["MAINTAIN", "REFERENCES", "TRIGGER", "TRUNCATE"])
            self.assertEqual(change["after"], ["DELETE", "INSERT", "SELECT", "UPDATE"])
            self.assertEqual(self.effect(result, "anon", table)["lost"], [])
            self.assertEqual(self.effect(result, "service_role", table)["lost"], [])
        for actor in ("anon", "authenticated"):
            change = self.effect(result, actor, self.binding.SEQUENCE)
            self.assertEqual(change["lost"], ["UPDATE"])
            self.assertEqual(change["after"], ["SELECT", "USAGE"])
        for row in result["effective_column_changes"]:
            if row["actor"] == "authenticated":
                self.assertEqual(row["lost"], ["REFERENCES"])
                self.assertEqual(row["after"], ["INSERT", "SELECT", "UPDATE"])
            elif row["actor"] != "authenticator":
                self.assertEqual(row["lost"], [])

    def test_set_only_authenticator_is_separate_from_initial_rights(self):
        catalog = synthetic_catalog()
        catalog["memberships"] = [row for row in catalog["memberships"] if row["role"] != "service_role"]
        result = self.bound(catalog)
        for table in self.binding.TABLES:
            initial = self.effect(result, "authenticator", table)
            switched = self.effect(result, "authenticator", table, "after_set")
            self.assertEqual(initial["before"], [])
            self.assertEqual(initial["after"], [])
            self.assertEqual(switched["before"], TABLE_PRIVILEGES)
            self.assertEqual(switched["lost"], ["MAINTAIN", "REFERENCES", "TRIGGER", "TRUNCATE"])
        self.assertEqual(self.effect(result, "authenticator", self.binding.SEQUENCE, "after_set")["lost"], ["UPDATE"])
        self.assertEqual(self.effect(self.bound(), "authenticator", self.binding.SEQUENCE, "after_set")["lost"], [])

    def test_null_and_explicit_empty_column_acls_are_retained_distinctly(self):
        catalog = synthetic_catalog()
        catalog["columns"][0]["acl"] = []
        result = self.bound(catalog)
        by_key = {(row["relation"], row["name"]): row for row in result["column_before_images"]}
        self.assertEqual(by_key[("roadmap_suggestions", "id")]["acl"], [])
        self.assertIsNone(by_key[("roadmap_suggestions", "user_id")]["acl"])
        self.assertTrue(result["raw_column_acls_preserved"])

    def test_owner_implicit_grant_option_is_not_ordinary_dml(self):
        catalog = synthetic_catalog()
        self.membership(catalog, "postgres", "cp_excel_owner", inherit=True)
        for row in catalog["relations"]:
            row["acl"] = [item for item in row["acl"] if not item.startswith("postgres=")]
        for row in catalog["acl_cells"]:
            if row["role"] == "cp_excel_owner":
                row.update(inherits_owner=True, member_of_owner=True)
        result = self.bound(catalog)
        self.assertEqual(self.effect(result, "cp_excel_owner", "roadmap_suggestions")["before"], [])
        roles = {row["name"]: row for row in catalog["roles"]}
        relation = catalog["relations"][0]
        self.assertEqual(self.binding._relation_privileges("cp_excel_owner", relation, [], roles, catalog["memberships"]), set())
        self.assertEqual(self.binding._relation_privileges("cp_excel_owner", relation, None, roles, catalog["memberships"]), set(TABLE_PRIVILEGES))

    def test_active_superuser_differs_from_inheriting_superuser_role(self):
        catalog = synthetic_catalog()
        self.extra_role(catalog, "fixture_superuser", superuser=True)
        self.membership(catalog, "fixture_superuser", "cp_excel_owner", inherit=True, can_set=True)
        service = next(row for row in catalog["roles"] if row["name"] == "service_role")
        service["superuser"] = True
        for row in catalog["acl_cells"]:
            if row["role"] == "service_role":
                row.update(can_set_owner=True, inherits_owner=True, member_of_owner=True, schema_create=True)
        result = self.bound(catalog)
        self.assertEqual(self.effect(result, "cp_excel_owner", "roadmap_suggestions")["before"], [])
        self.assertEqual(self.effect(result, "cp_excel_owner", "roadmap_suggestions", "after_set")["after"], TABLE_PRIVILEGES)
        self.assertEqual(self.effect(result, "service_role", "roadmap_suggestions")["after"], TABLE_PRIVILEGES)

    def test_unrelated_acl_grant_options_and_quoted_role_are_preserved(self):
        catalog = synthetic_catalog()
        self.extra_role(catalog, "PUBLIC")
        for row in catalog["relations"]:
            row["acl"] = [item.replace("service_role=ar", "service_role=ar*")
                          if row["kind"] == "r" else item for item in row["acl"]]
            row["acl"].append('"PUBLIC"=r/postgres')
        result = self.bound(catalog)
        self.assertEqual(sum(row["grantable"] for row in result["before_relation_cells"]), 2)
        self.assertEqual(result["before_relation_cells"], result["restored_relation_cells"])
        self.assertTrue(any(row["grantee"] == "PUBLIC" for row in result["after_relation_cells"]))
        self.assertFalse(any(row["grantee"] is None for row in result["after_relation_cells"]))

    def test_changed_direct_grantor_or_grant_option_is_held(self):
        for replacement in ("authenticated=arwdD*xtm/postgres", "authenticated=arwdDxtm/service_role"):
            catalog = synthetic_catalog()
            catalog["relations"][0]["acl"][2] = replacement
            self.assert_held(synthetic_inputs(catalog, self.binding), "ACL_BINDING_CANDIDATE_HOLD")

    def test_column_reference_residual_is_held(self):
        catalog = synthetic_catalog()
        catalog["columns"][0]["acl"] = ["authenticated=x/postgres"]
        self.assert_held(synthetic_inputs(catalog, self.binding), "ACL_BINDING_CANDIDATE_HOLD")

    def test_predefined_role_residual_is_held_even_if_initial_parity_matches(self):
        for role in ("pg_maintain", "pg_write_all_data"):
            catalog = synthetic_catalog()
            self.extra_role(catalog, role)
            self.membership(catalog, role, "authenticated", inherit=True)
            self.assert_held(synthetic_inputs(catalog, self.binding), "ACL_BINDING_RESIDUAL_PRIVILEGE")

    def test_implicit_database_owner_path_requires_missing_capture(self):
        catalog = synthetic_catalog()
        self.extra_role(catalog, "pg_database_owner")
        catalog["relations"][0]["acl"].append("pg_database_owner=x/postgres")
        self.assert_held(synthetic_inputs(catalog, self.binding), "ACL_BINDING_IMPLICIT_DATABASE_OWNER")

    def test_changed_or_missing_recorded_matrix_is_held(self):
        inputs = synthetic_inputs(binding=self.binding)
        inputs[0]["catalog_overlay"]["acl_cells"][0]["table_privileges"] = []
        self.assert_held(inputs, "ACL_BINDING_INITIAL_PARITY")
        inputs = synthetic_inputs(binding=self.binding)
        inputs[0]["catalog_overlay"]["column_cells"][0]["privileges"] = []
        self.assert_held(inputs, "ACL_BINDING_INITIAL_COLUMN_PARITY")
        inputs = synthetic_inputs(binding=self.binding)
        inputs[0]["catalog_overlay"]["column_cells"].pop()
        self.assert_held(inputs, "ACL_BINDING_EFFECTIVE_COLUMN_SCOPE")

    def test_sealed_candidate_and_role_path_changes_are_held(self):
        inputs = synthetic_inputs(binding=self.binding)
        inputs[1]["candidate_privilege_reviews"][0]["grant_dependency_verified"] = True
        self.assert_held(inputs, "ACL_BINDING_SEALED_CANDIDATES")
        inputs = synthetic_inputs(binding=self.binding)
        inputs[1]["expanded_authority_paths"]["explicit_paths"]["authenticator"]["set_roles"] = ["authenticator"]
        self.assert_held(inputs, "ACL_BINDING_ROLE_PATHS")

    def test_a_and_i_must_match_captured_column_identity(self):
        for deptype, identity, default in (("a", "a", None), ("i", "", None), ("i", "a", "a" * 64)):
            catalog = synthetic_catalog(deptype)
            row = next(row for row in catalog["columns"] if row["relation"] == "roadmap_suggestion_answers" and row["name"] == "id")
            row.update(identity=identity, default_sha256=default)
            self.assert_held(synthetic_inputs(catalog, self.binding), "ACL_BINDING_SEQUENCE_COLUMN")
        catalog = synthetic_catalog("i")
        next(row for row in catalog["columns"] if row["identity"] == "a")["identity"] = "d"
        self.assertTrue(self.bound(catalog)["captured_acl_model_bound"])
        catalog = synthetic_catalog("a")
        next(row for row in catalog["columns"] if row["relation"] == "roadmap_suggestion_answers" and row["name"] == "id")["default_sha256"] = "b" * 64
        self.assertFalse(self.bound(catalog)["sequence_binding"]["default_expression_reconstructed"])

    def test_bind_has_no_file_or_process_access(self):
        inputs = synthetic_inputs(binding=self.binding)
        with patch("builtins.open", side_effect=AssertionError("unexpected I/O")), \
             patch.object(Path, "read_bytes", side_effect=AssertionError("unexpected read")), \
             patch("subprocess.run", side_effect=AssertionError("unexpected process")), \
             patch("subprocess.check_output", side_effect=AssertionError("unexpected process")):
            result = self.binding.bind_acl(*inputs)
        self.assertTrue(result["captured_acl_model_bound"])


if __name__ == "__main__":
    unittest.main()
