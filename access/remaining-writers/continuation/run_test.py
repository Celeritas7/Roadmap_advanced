"""File/process-boundary tests. Real source reconstruction runs separately in CI."""
from contextlib import ExitStack, redirect_stderr, redirect_stdout
import importlib.util
import io
import json
import os
from pathlib import Path
import stat
import subprocess
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch


HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("continuation_runner_tested", HERE / "run.py")
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)
SECRET = "PRIVATE_SENTINEL_NEVER_SHARE_THIS_SQL_OR_ROLE"


class CanonicalHold(Exception):
    pass


class DecisionHold(Exception):
    pass


class RunnerTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="rm-continuation-test-")
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.cp, self.ak, self.outputs = (self.root / name for name in ("commonplace", "akatsuki", "outputs"))
        for path in (self.cp, self.ak, self.outputs):
            path.mkdir(mode=0o700)
        self.prior = {
            "protocol": "rm.a5c.private-writer-dispositions.v1", "status": "HOLD",
            "routine_dispositions": [{"browser_definer_root": index < 68} for index in range(524)],
            "reviewed_prior_replacements": [{} for _ in range(4)],
            "reviewed_prior_acl_changes": [{} for _ in range(30)], "database_connected": False,
            **{key: False for key in runner.FALSE_FLAGS},
        }
        self.prior_path = self.root / "prior-PRIVATE.json"
        self.prior_raw = self.write(self.prior_path, self.prior)
        self.overlay = {
            "protocol": "rm.a5c.cross-app-successor-overlay.v1", "status": "HOLD_PHASE3B_REQUIRED",
            "prior_dispositions_sha256": runner.sha(self.prior_raw), "capture_sha256": "a" * 64,
            "prior_successor_sha256": "b" * 64,
            "definition_counts": {"retained_canonical": 84, "fresh_canonical": 254, "source_only": 9, "unbound": 222},
            "database_connected": False, "hosted_writes": False,
            **{key: False for key in runner.FALSE_FLAGS},
        }
        self.overlay_path = self.root / "overlay-PRIVATE.json"
        self.overlay_raw = self.write(self.overlay_path, self.overlay)
        self.review = {
            "protocol": "rm.a5c.expanded-writer-review.v1", "status": "HOLD_PHASE3B_WRITER_CONTAINMENT_REQUIRED",
            "overlay_sha256": runner.sha(self.overlay_raw), "prior_dispositions_sha256": runner.sha(self.prior_raw),
            "capture_sha256": "a" * 64, "prior_successor_sha256": "b" * 64,
            "definition_counts": dict(self.overlay["definition_counts"]),
            "historical_review_counts": {"routine_dispositions": 524, "browser_definer_roots": 68,
                                         "replacements": 4, "acl_changes": 30},
            "database_connected": False, "hosted_writes": False,
            **{key: False for key in runner.FALSE_FLAGS},
        }
        self.review_path = self.root / "review-PRIVATE.json"
        self.review_raw = self.write(self.review_path, self.review)
        self.candidate_raw = runner.encoded({"protocol": "synthetic-candidate", "routines": []})
        self.binding = {"source_only_bound": 9, "controls_verified": 5, "private_definition": SECRET}
        self.packet = {"protocol": "synthetic-decisions", "private_retained_record": SECRET}
        self.counts = {"status": "HOLD_REMAINING_WRITER_DECISIONS_REQUIRED", "canonical_bound": 9,
                       "root_review_counts": {"total": 552, "with_remaining_gaps": 435},
                       **{key: False for key in runner.FALSE_FLAGS}}
        self.binder = SimpleNamespace(CanonicalHold=CanonicalHold, bind_candidates=Mock(return_value=self.binding))
        self.decisions = SimpleNamespace(
            DecisionHold=DecisionHold, compile_decisions=Mock(return_value=self.packet),
            summarize=Mock(side_effect=lambda _: dict(self.counts)), SUMMARY_KEYS=set(self.counts),
            SUMMARY_COUNTER_KEYS={"root_review_counts": {"total", "with_remaining_gaps"}},
        )
        self.reconstruction = Mock(side_effect=self.reconstruct)
        self.docker = Mock(return_value={"DOCKER_HOST": "unix:///var/run/docker.sock"})

    @staticmethod
    def write(path, value):
        raw = runner.encoded(value)
        with path.open("wb") as handle:
            handle.write(raw)
        path.chmod(0o600)
        return raw

    def reconstruct(self, _cp, _ak, destination, _environment):
        runner.exclusive_write(destination, self.candidate_raw)

    def argv(self):
        return ["--overlay", str(self.overlay_path), "--overlay-sha256", runner.sha(self.overlay_raw),
                "--review", str(self.review_path), "--review-sha256", runner.sha(self.review_raw),
                "--prior-dispositions", str(self.prior_path), "--prior-dispositions-sha256", runner.sha(self.prior_raw),
                "--commonplace-root", str(self.cp), "--akatsuki-root", str(self.ak),
                "--output-parent", str(self.outputs)]

    def run_main(self, argv=None):
        stdout, stderr = io.StringIO(), io.StringIO()
        with ExitStack() as stack:
            stack.enter_context(patch.object(runner, "checkout", return_value="c" * 40))
            stack.enter_context(patch.object(runner, "CANDIDATE_SHA256", runner.sha(self.candidate_raw)))
            stack.enter_context(patch.object(runner, "runtime_modules", return_value=(self.binder, self.decisions)))
            stack.enter_context(patch.object(runner, "docker_environment", self.docker))
            stack.enter_context(patch.object(runner, "reconstruct", self.reconstruction))
            stack.enter_context(redirect_stdout(stdout))
            stack.enter_context(redirect_stderr(stderr))
            code = runner.main(self.argv() if argv is None else argv)
        self.assertEqual(stderr.getvalue(), "")
        self.assertNotIn(SECRET, stdout.getvalue())
        return code, json.loads(stdout.getvalue())

    def test_one_operation_exclusive_private_outputs_and_original_bytes(self):
        code, summary = self.run_main()
        self.assertEqual(code, 0)
        self.assertEqual(summary["status"], "HOLD_REMAINING_WRITER_DECISIONS_REQUIRED")
        self.assertNotIn("database_connected", summary)
        self.assertFalse(summary["hosted_database_connected"])
        self.assertTrue(summary["local_reconstruction_used"])
        directory = Path(summary["private_output_directory"])
        self.assertEqual(stat.S_IMODE(directory.stat().st_mode), 0o700)
        self.assertEqual({path.name for path in directory.iterdir()}, {
            "canonical-candidates-PRIVATE.json", "canonical-binding-PRIVATE.json",
            "writer-continuation-PRIVATE.json", "summary.json"})
        for path in directory.iterdir():
            self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
        self.assertEqual(json.loads((directory / "summary.json").read_bytes()), summary)
        self.assertEqual(summary["binding_sha256"], runner.sha((directory / "canonical-binding-PRIVATE.json").read_bytes()))
        self.assertEqual(summary["continuation_sha256"], runner.sha((directory / "writer-continuation-PRIVATE.json").read_bytes()))
        for path, raw in ((self.overlay_path, self.overlay_raw), (self.review_path, self.review_raw), (self.prior_path, self.prior_raw)):
            self.assertEqual(path.read_bytes(), raw)
        self.binder.bind_candidates.assert_called_once_with(
            self.overlay_raw, runner.sha(self.overlay_raw), self.review_raw, runner.sha(self.review_raw),
            self.candidate_raw, runner.sha(self.candidate_raw))
        first = {path.name: path.read_bytes() for path in directory.iterdir()}
        second_code, second = self.run_main()
        self.assertEqual(second_code, 0)
        self.assertNotEqual(second["private_output_directory"], str(directory))
        self.assertEqual(first, {path.name: path.read_bytes() for path in directory.iterdir()})

    def test_bad_independent_pin_precedes_docker_and_output_creation(self):
        argv = self.argv()
        argv[argv.index("--review-sha256") + 1] = "0" * 64
        code, summary = self.run_main(argv)
        self.assertEqual(code, 1)
        self.assertEqual(summary["reason"], "CONTINUATION_INPUT_PIN_HOLD")
        self.docker.assert_not_called()
        self.reconstruction.assert_not_called()
        self.assertEqual(list(self.outputs.iterdir()), [])

    def test_individually_pinned_but_crosslinked_wrong_review_is_held(self):
        self.review["overlay_sha256"] = "0" * 64
        self.review_raw = self.write(self.review_path, self.review)
        code, summary = self.run_main()
        self.assertEqual(code, 1)
        self.assertEqual(summary["reason"], "CONTINUATION_SEALED_CHAIN_HOLD")
        self.docker.assert_not_called()
        self.assertEqual(list(self.outputs.iterdir()), [])

    def test_symlink_leaf_and_symlink_parent_are_rejected(self):
        leaf = self.root / "linked-PRIVATE.json"
        leaf.symlink_to(self.overlay_path)
        parent = self.root / "linked-directory"
        parent.symlink_to(self.root, target_is_directory=True)
        for path in (leaf, parent / self.overlay_path.name):
            with self.subTest(path=path):
                argv = self.argv()
                argv[argv.index("--overlay") + 1] = str(path)
                code, summary = self.run_main(argv)
                self.assertEqual(code, 1)
                self.assertEqual(summary["reason"], "CONTINUATION_SYMLINK_HOLD")
        self.docker.assert_not_called()

    def test_aliases_nonprivate_permissions_and_nonregular_files_are_refused(self):
        with self.assertRaisesRegex(runner.ContinuationHold, "CONTINUATION_PATH_ALIAS_HOLD"):
            runner.read_regular(str(self.root) + "/./" + self.overlay_path.name, private=True)
        hardlink = self.root / "hardlink-PRIVATE.json"
        os.link(self.overlay_path, hardlink)
        with self.assertRaisesRegex(runner.ContinuationHold, "CONTINUATION_PRIVATE_FILE_HOLD"):
            runner.read_regular(self.overlay_path, private=True)
        hardlink.unlink()
        self.overlay_path.chmod(0o644)
        with self.assertRaisesRegex(runner.ContinuationHold, "CONTINUATION_PRIVATE_FILE_HOLD"):
            runner.read_regular(self.overlay_path, private=True)
        fifo = self.root / "not-a-file"
        os.mkfifo(fifo, 0o600)
        with self.assertRaisesRegex(runner.ContinuationHold, "CONTINUATION_INPUT_FILE_HOLD"):
            runner.read_regular(fifo, private=True)
        with patch.object(runner, "CAP", 8):
            with self.assertRaisesRegex(runner.ContinuationHold, "CONTINUATION_INPUT_FILE_HOLD"):
                runner.read_regular(self.prior_path, private=True)

    def test_duplicate_json_keys_are_rejected_before_docker(self):
        self.overlay_raw = b'{"protocol":"one","protocol":"two"}'
        self.overlay_path.write_bytes(self.overlay_raw)
        code, summary = self.run_main()
        self.assertEqual(code, 1)
        self.assertEqual(summary["reason"], "CONTINUATION_DUPLICATE_JSON_KEY_HOLD")
        self.docker.assert_not_called()

    def test_existing_file_is_never_overwritten(self):
        with self.assertRaisesRegex(runner.ContinuationHold, "CONTINUATION_EXCLUSIVE_OUTPUT_HOLD"):
            runner.exclusive_write(self.overlay_path, b"replacement")
        self.assertEqual(self.overlay_path.read_bytes(), self.overlay_raw)

    def test_wrong_reconstruction_does_not_publish_binding_or_decisions(self):
        self.reconstruction.side_effect = lambda _cp, _ak, destination, _environment: runner.exclusive_write(destination, SECRET.encode())
        code, summary = self.run_main()
        self.assertEqual(code, 1)
        self.assertEqual(summary["reason"], "CONTINUATION_INPUT_PIN_HOLD")
        self.binder.bind_candidates.assert_not_called()
        directory, = self.outputs.iterdir()
        self.assertEqual({path.name for path in directory.iterdir()}, {"canonical-candidates-PRIVATE.json"})

    def test_input_change_during_work_is_detected_before_binding_output(self):
        def change(*_):
            self.review_path.write_bytes(SECRET.encode())
            return self.packet
        self.decisions.compile_decisions.side_effect = change
        code, summary = self.run_main()
        self.assertEqual(code, 1)
        self.assertEqual(summary["reason"], "CONTINUATION_SEALED_INPUT_CHANGED_HOLD")
        directory, = self.outputs.iterdir()
        self.assertEqual({path.name for path in directory.iterdir()}, {"canonical-candidates-PRIVATE.json"})

    def test_unexpected_summary_field_cannot_leak(self):
        self.decisions.summarize.side_effect = lambda _: {**self.counts, "private_data": SECRET}
        code, summary = self.run_main()
        self.assertEqual(code, 1)
        self.assertEqual(summary["reason"], "CONTINUATION_SUMMARY_SCOPE_HOLD")
        directory, = self.outputs.iterdir()
        self.assertFalse((directory / "summary.json").exists())

    def test_child_failure_and_timeout_are_sanitized(self):
        def child_failure(*_):
            return runner.process(["node", "synthetic"], reason="CONTINUATION_RECONSTRUCTION_HOLD")
        self.reconstruction.side_effect = child_failure
        failures = [subprocess.CompletedProcess(["node"], 1, SECRET.encode(), SECRET.encode()),
                    subprocess.TimeoutExpired(["node", SECRET], 1, output=SECRET.encode(), stderr=SECRET.encode())]
        for failure in failures:
            with self.subTest(failure=type(failure).__name__):
                kwargs = {"side_effect": failure} if isinstance(failure, Exception) else {"return_value": failure}
                with patch.object(runner.subprocess, "run", **kwargs):
                    code, summary = self.run_main()
                self.assertEqual(code, 1)
                self.assertEqual(summary["reason"], "CONTINUATION_RECONSTRUCTION_HOLD")

    def test_remote_docker_host_or_context_never_reaches_daemon(self):
        with patch.object(runner, "process") as child:
            with self.assertRaisesRegex(runner.ContinuationHold, "CONTINUATION_REMOTE_DOCKER_HOLD"):
                runner.docker_environment({"DOCKER_HOST": "tcp://example.invalid:2376"})
            child.assert_not_called()
        with patch.object(runner, "process", return_value=b"ssh://example.invalid\n") as child:
            with self.assertRaisesRegex(runner.ContinuationHold, "CONTINUATION_REMOTE_DOCKER_HOLD"):
                runner.docker_environment({"DOCKER_CONTEXT": "remote"})
            self.assertEqual(child.call_count, 1)
            self.assertEqual(child.call_args.args[0][:3], ["docker", "context", "inspect"])

    def test_local_docker_endpoint_is_frozen_and_image_only_inspected(self):
        original = {"DOCKER_CONTEXT": "desktop-linux", "DOCKER_HOST": "tcp://unused.invalid:2376",
                    "DOCKER_TLS_VERIFY": "1", "DOCKER_TLS": "1", "DOCKER_CERT_PATH": SECRET,
                    "DOCKER_DEFAULT_PLATFORM": "linux/arm64", "PATH": "/usr/bin"}
        before = dict(original)
        with patch.object(runner, "process", side_effect=[b"unix:///var/run/docker.sock\n", b"sha256:" + b"a" * 64 + b"\n"]) as child:
            frozen = runner.docker_environment(original)
        self.assertEqual(original, before)
        self.assertEqual(frozen["DOCKER_HOST"], "unix:///var/run/docker.sock")
        self.assertEqual(frozen["PATH"], "/usr/bin")
        self.assertFalse(any(key.startswith("DOCKER_TLS") for key in frozen))
        for key in ("DOCKER_CONTEXT", "DOCKER_CERT_PATH", "DOCKER_DEFAULT_PLATFORM"):
            self.assertNotIn(key, frozen)
        self.assertEqual(child.call_args_list[1].args[0], ["docker", "image", "inspect", "--format", "{{.Id}}", "postgres:17.6"])
        self.assertEqual(child.call_args_list[1].kwargs["env"], frozen)

    def test_fixed_source_pin_and_fixed_candidate_argument_boundary(self):
        with patch.dict(runner.SOURCE_PINS, {"canonical/run.mjs": "0" * 64}):
            code, summary = self.run_main()
        self.assertEqual(code, 1)
        self.assertEqual(summary["reason"], "CONTINUATION_SOURCE_PIN_HOLD")
        self.docker.assert_not_called()
        code, summary = self.run_main(self.argv() + ["--candidate-sha256", "0" * 64])
        self.assertEqual(code, 1)
        self.assertEqual(summary["reason"], "CONTINUATION_ARGUMENT_HOLD")

    def test_diagnostics_only_emit_fixed_source_identities_and_hashes(self):
        manifest = runner.verified_sources()
        source = manifest["routines"][0]
        fields = {key: source[key] for key in ("schema", "name", "types")}
        known = {**fields, "definition_sha256": "a" * 64, "body_sha256": "b" * 64, "exact_definition": SECRET}
        private = {"schema": SECRET, "name": SECRET, "types": SECRET,
                   "definition_sha256": "c" * 64, "body_sha256": "d" * 64}
        result = runner.canonical_diagnostics(manifest, {"catalog_overlay": {"routines": [known, private]}},
                                               {"routines": [{**known, "definition_sha256": "e" * 64}, private]})
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["identity"], [source["schema"], source["name"], source["types"]])
        self.assertNotIn(SECRET, json.dumps(result))
        self.assertEqual(set(result[0]), {"identity", "captured_definition_sha256", "candidate_definition_sha256",
                                          "captured_body_sha256", "candidate_body_sha256"})


if __name__ == "__main__":
    unittest.main()
