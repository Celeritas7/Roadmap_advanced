#!/usr/bin/env python3
"""Bind retained private evidence in one local operation. Never a hosted installer.

The three input hashes must be independently retained. Canonical reconstruction
uses only the existing exact source checkouts and an already installed local
PostgreSQL image; the reviewed candidate checksum is fixed below. Earlier
capture, inventory and overlay entry points are deliberately not invoked.
"""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import tempfile
from urllib.parse import urlsplit


HERE = Path(__file__).resolve().parent
SOURCES = HERE.parent
ROOT = HERE.parents[2]
BASE_REVISION = "27a4885dcb3ec70cfa290c4af89179150564b5b8"
CANDIDATE_SHA256 = "e83ac42e408e7c25e97bd9f76383f38af80db6087a542e9fc127683e8226b33b"
SOURCE_PINS = {
    "canonical/run.mjs": "4f3fd6f0f525c3bcfc81377bd31257da98bdbffe65f2a6b3ca0fec1528c3b1f6",
    "canonical/bind.py": "e05eb8ba49148ca80b176ab0b36e6ca59a044c48b5d864d91d1079b1068a12d1",
    "phase3a-source.mjs": "5156b614c568400115caea316c6f90029a8d8d4479fd2364d961c4ab82aa797f",
    "phase3a-sources.json": "81c9d19b3fb3561e9edca9ce20dd23f58bd97d354776d3d6d0f3158e24cd2652",
}
CAP = 32 * 1024 * 1024
HASH = re.compile(r"[a-f0-9]{64}\Z")
FALSE_FLAGS = ("private_semantic_writer_closure_verified", "installation_authorized", "activation_authorized")


class ContinuationHold(Exception):
    """Only a static reason code may cross the command's output boundary."""


def need(ok, code):
    if not ok:
        raise ContinuationHold(code)


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def encoded(value):
    raw = (json.dumps(value, ensure_ascii=False, sort_keys=True, indent=2, allow_nan=False) + "\n").encode("utf-8")
    need(len(raw) <= CAP, "CONTINUATION_OUTPUT_CAP_HOLD")
    return raw


def strict_json(raw):
    def pairs(items):
        result = {}
        for key, value in items:
            need(key not in result, "CONTINUATION_DUPLICATE_JSON_KEY_HOLD")
            result[key] = value
        return result

    def constant(_):
        raise ContinuationHold("CONTINUATION_JSON_CONSTANT_HOLD")

    try:
        value = json.loads(raw.decode("utf-8"), object_pairs_hook=pairs, parse_constant=constant)
    except (ValueError, UnicodeError):
        raise ContinuationHold("CONTINUATION_JSON_FORMAT_HOLD") from None
    need(isinstance(value, dict), "CONTINUATION_JSON_OBJECT_HOLD")
    return value


def normal_path(value):
    # Do not resolve first: that would conceal an input symlink or '..' alias.
    text = os.path.expanduser(os.fspath(value))
    need(os.path.isabs(text) and not text.startswith("//") and "\0" not in text
         and text == os.path.normpath(text), "CONTINUATION_PATH_ALIAS_HOLD")
    path = Path(text)
    try:
        for part in (path, *path.parents):
            need(not stat.S_ISLNK(part.lstat().st_mode), "CONTINUATION_SYMLINK_HOLD")
    except OSError:
        raise ContinuationHold("CONTINUATION_PATH_HOLD") from None
    return path


def private_mode(info):
    mode = stat.S_IMODE(info.st_mode)
    return info.st_uid == os.getuid() and mode in (0o400, 0o600) and info.st_nlink == 1


def read_regular(value, *, private):
    path = normal_path(value)
    need(hasattr(os, "O_NOFOLLOW"), "CONTINUATION_PLATFORM_HOLD")
    try:
        initial = path.lstat()
        need(stat.S_ISREG(initial.st_mode) and initial.st_size <= CAP, "CONTINUATION_INPUT_FILE_HOLD")
        if private:
            need(private_mode(initial), "CONTINUATION_PRIVATE_FILE_HOLD")
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | getattr(os, "O_CLOEXEC", 0) | os.O_NONBLOCK)
        with os.fdopen(fd, "rb") as handle:
            before = os.fstat(handle.fileno())
            need(stat.S_ISREG(before.st_mode) and before.st_size <= CAP,
                 "CONTINUATION_INPUT_FILE_HOLD")
            if private:
                need(private_mode(before), "CONTINUATION_PRIVATE_FILE_HOLD")
            raw = handle.read(CAP + 1)
            after = os.fstat(handle.fileno())
            need(len(raw) <= CAP and len(raw) == before.st_size
                 and (before.st_dev, before.st_ino, before.st_mtime_ns, before.st_size)
                 == (after.st_dev, after.st_ino, after.st_mtime_ns, after.st_size),
                 "CONTINUATION_INPUT_CHANGED_HOLD")
    except OSError:
        raise ContinuationHold("CONTINUATION_INPUT_FILE_HOLD") from None
    return {"path": path, "raw": raw, "identity": (before.st_dev, before.st_ino)}


def private_directory(value):
    path = normal_path(value)
    info = path.lstat()
    need(stat.S_ISDIR(info.st_mode) and info.st_uid == os.getuid()
         and stat.S_IMODE(info.st_mode) == 0o700, "CONTINUATION_PRIVATE_DIRECTORY_HOLD")
    return path


def source_directory(value):
    path = normal_path(value)
    need(path.is_dir(), "CONTINUATION_SOURCE_DIRECTORY_HOLD")
    return path


def pinned_input(path, digest):
    need(isinstance(digest, str) and HASH.fullmatch(digest) is not None,
         "CONTINUATION_INPUT_PIN_FORMAT_HOLD")
    item = read_regular(path, private=True)
    need(sha(item["raw"]) == digest, "CONTINUATION_INPUT_PIN_HOLD")
    item["digest"] = digest
    item["value"] = strict_json(item["raw"])
    return item


def unchanged_inputs(items):
    for item in items:
        again = read_regular(item["path"], private=True)
        need(again["identity"] == item["identity"] and again["raw"] == item["raw"],
             "CONTINUATION_SEALED_INPUT_CHANGED_HOLD")


def validate_chain(overlay, review, prior):
    o, r, p = (item["value"] for item in (overlay, review, prior))
    try:
        need(o["protocol"] == "rm.a5c.cross-app-successor-overlay.v1"
             and o["status"] == "HOLD_PHASE3B_REQUIRED"
             and r["protocol"] == "rm.a5c.expanded-writer-review.v1"
             and r["status"] == "HOLD_PHASE3B_WRITER_CONTAINMENT_REQUIRED"
             and p["protocol"] == "rm.a5c.private-writer-dispositions.v1" and p["status"] == "HOLD",
             "CONTINUATION_SEALED_STATE_HOLD")
        need(all(packet[key] is False for packet in (o, r, p) for key in FALSE_FLAGS)
             and all(packet["database_connected"] is False for packet in (o, r, p))
             and o["hosted_writes"] is False and r["hosted_writes"] is False,
             "CONTINUATION_SEALED_AUTHORIZATION_HOLD")
        need(r["overlay_sha256"] == overlay["digest"]
             and o["prior_dispositions_sha256"] == r["prior_dispositions_sha256"] == prior["digest"]
             and o["capture_sha256"] == r["capture_sha256"]
             and o["prior_successor_sha256"] == r["prior_successor_sha256"]
             and o["definition_counts"] == r["definition_counts"], "CONTINUATION_SEALED_CHAIN_HOLD")
        need(r["historical_review_counts"] == {
            "routine_dispositions": 524, "browser_definer_roots": 68, "replacements": 4, "acl_changes": 30}
             and len(p["routine_dispositions"]) == 524
             and sum(row["browser_definer_root"] is True for row in p["routine_dispositions"]) == 68
             and len(p["reviewed_prior_replacements"]) == 4 and len(p["reviewed_prior_acl_changes"]) == 30,
             "CONTINUATION_PRIOR_SCOPE_HOLD")
    except (KeyError, TypeError, ValueError):
        raise ContinuationHold("CONTINUATION_SEALED_FORMAT_HOLD") from None


def process(args, *, reason, cwd=ROOT, env=None, timeout=30):
    try:
        result = subprocess.run(args, cwd=cwd, env=env, stdin=subprocess.DEVNULL,
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout, check=False)
    except (OSError, subprocess.SubprocessError):
        raise ContinuationHold(reason) from None
    need(result.returncode == 0 and len(result.stdout) <= CAP and len(result.stderr) <= CAP, reason)
    return result.stdout


def checkout(path, *, revision=None, ancestor=None):
    git = ["git", "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "-C", str(path)]
    head = process(git + ["rev-parse", "HEAD"], reason="CONTINUATION_CHECKOUT_HOLD").decode("ascii").strip()
    need(re.fullmatch(r"[a-f0-9]{40}", head) is not None, "CONTINUATION_CHECKOUT_HOLD")
    if revision is not None:
        need(head == revision, "CONTINUATION_SOURCE_REVISION_HOLD")
    if ancestor is not None:
        process(git + ["merge-base", "--is-ancestor", ancestor, head], reason="CONTINUATION_CHECKOUT_HOLD")
    need(process(git + ["status", "--porcelain", "--untracked-files=all"],
                 reason="CONTINUATION_CHECKOUT_HOLD").strip() == b"", "CONTINUATION_DIRTY_CHECKOUT_HOLD")
    return head


def verified_sources():
    values = {}
    for name, digest in SOURCE_PINS.items():
        raw = read_regular(SOURCES / name, private=False)["raw"]
        need(sha(raw) == digest, "CONTINUATION_SOURCE_PIN_HOLD")
        values[name] = raw
    return strict_json(values["phase3a-sources.json"])


def local_endpoint(value):
    need(isinstance(value, str) and value == value.strip()
         and not any(ord(char) < 32 for char in value), "CONTINUATION_REMOTE_DOCKER_HOLD")
    parsed = urlsplit(value)
    need(parsed.scheme == "unix" and parsed.netloc == "" and parsed.path.startswith("/")
         and not parsed.query and not parsed.fragment and "%" not in parsed.path
         and not parsed.path.startswith("//") and parsed.path == os.path.normpath(parsed.path),
         "CONTINUATION_REMOTE_DOCKER_HOLD")
    return "unix://" + parsed.path


def docker_environment(environment=None):
    original = dict(os.environ if environment is None else environment)
    context = original.get("DOCKER_CONTEXT", "")
    if context:
        need(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]*", context) is not None,
             "CONTINUATION_DOCKER_CONTEXT_HOLD")
        host = process(["docker", "context", "inspect", context, "--format", "{{.Endpoints.docker.Host}}"],
                       env=original, reason="CONTINUATION_DOCKER_CONTEXT_HOLD").decode("utf-8").strip()
    elif original.get("DOCKER_HOST"):
        host = original["DOCKER_HOST"]
    else:
        host = process(["docker", "context", "inspect", "--format", "{{.Endpoints.docker.Host}}"],
                       env=original, reason="CONTINUATION_DOCKER_CONTEXT_HOLD").decode("utf-8").strip()
    host = local_endpoint(host)
    frozen = {key: value for key, value in original.items()
              if key not in {"DOCKER_CONTEXT", "DOCKER_CERT_PATH", "DOCKER_DEFAULT_PLATFORM"}
              and not key.startswith("DOCKER_TLS")}
    frozen["DOCKER_HOST"] = host
    frozen["PYTHONDONTWRITEBYTECODE"] = "1"
    image_id = process(["docker", "image", "inspect", "--format", "{{.Id}}", "postgres:17.6"],
                       env=frozen, reason="CONTINUATION_LOCAL_IMAGE_REQUIRED_HOLD").decode("ascii").strip()
    need(re.fullmatch(r"sha256:[a-f0-9]{64}", image_id) is not None,
         "CONTINUATION_LOCAL_IMAGE_REQUIRED_HOLD")
    return frozen


def load_module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    need(spec is not None and spec.loader is not None, "CONTINUATION_MODULE_HOLD")
    module = importlib.util.module_from_spec(spec)
    previous_path = list(sys.path)
    try:
        sys.path.insert(0, str(HERE))
        spec.loader.exec_module(module)
    finally:
        sys.path[:] = previous_path
    return module


def runtime_modules():
    return (load_module("rm_continuation_canonical", SOURCES / "canonical/bind.py"),
            load_module("rm_continuation_decisions", HERE / "decisions.py"))


def reconstruct(cp, ak, destination, environment):
    raw = process(["node", str(SOURCES / "canonical/run.mjs"), "--fixture", str(cp), str(ak),
                   "--output", str(destination)], env=environment,
                  reason="CONTINUATION_RECONSTRUCTION_HOLD", timeout=600)
    result = strict_json(raw)
    need(set(result) == {"status", "routines", "candidate_sha256", "postgres_version",
                        "application_routines_invoked", "hosted_catalog_observed", "private_evidence_matched",
                        "installation_authorized", "activation_authorized"}
         and result["status"] == "PASS_CANONICAL_SOURCE_RECONSTRUCTION" and result["routines"] == 14
         and result["candidate_sha256"] == CANDIDATE_SHA256 and result["postgres_version"] == "17.6"
         and all(result[key] is False for key in ("application_routines_invoked", "hosted_catalog_observed",
                                                  "private_evidence_matched", "installation_authorized", "activation_authorized")),
         "CONTINUATION_RECONSTRUCTION_RESULT_HOLD")


def canonical_diagnostics(manifest, overlay, candidate):
    """Only the fourteen fixed public-source identities and hash comparisons."""
    out = []
    try:
        identities = {(row["schema"], row["name"], row["types"]) for row in manifest["routines"]}
        need(len(identities) == 14, "CONTINUATION_DIAGNOSTIC_SCOPE_HOLD")
        def rows(items):
            return {(row.get("schema"), row.get("name"), row.get("types")): row for row in items}
        captured = rows(overlay["catalog_overlay"]["routines"])
        rebuilt = rows(candidate["routines"])
        for key in sorted(identities):
            old, new = captured.get(key, {}), rebuilt.get(key, {})
            fields = {"captured_definition_sha256": old.get("definition_sha256"),
                      "candidate_definition_sha256": new.get("definition_sha256"),
                      "captured_body_sha256": old.get("body_sha256"),
                      "candidate_body_sha256": new.get("body_sha256")}
            if not all(isinstance(value, str) and HASH.fullmatch(value) for value in fields.values()):
                continue
            if fields["captured_definition_sha256"] != fields["candidate_definition_sha256"] or fields["captured_body_sha256"] != fields["candidate_body_sha256"]:
                out.append({"identity": list(key), **fields})
    except (ContinuationHold, KeyError, TypeError, ValueError):
        return []
    return out


def safe_summary(module, packet):
    result = module.summarize(packet)
    need(isinstance(result, dict) and set(result) == set(module.SUMMARY_KEYS),
         "CONTINUATION_SUMMARY_SCOPE_HOLD")
    need(result["status"] == "HOLD_REMAINING_WRITER_DECISIONS_REQUIRED"
         and all(result[key] is False for key in FALSE_FLAGS), "CONTINUATION_SUMMARY_STATE_HOLD")
    for key, value in result.items():
        if key == "status" or key in FALSE_FLAGS:
            continue
        if key in module.SUMMARY_COUNTER_KEYS:
            need(isinstance(value, dict) and set(value) == set(module.SUMMARY_COUNTER_KEYS[key])
                 and all(type(count) is int and count >= 0 for count in value.values()),
                 "CONTINUATION_SUMMARY_COUNTER_HOLD")
        else:
            need(type(value) is int and value >= 0, "CONTINUATION_SUMMARY_COUNTER_HOLD")
    return result


def exclusive_write(path, raw):
    need(len(raw) <= CAP, "CONTINUATION_OUTPUT_CAP_HOLD")
    try:
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
        with os.fdopen(fd, "wb") as handle:
            handle.write(raw)
            handle.flush()
            os.fsync(handle.fileno())
    except OSError:
        raise ContinuationHold("CONTINUATION_EXCLUSIVE_OUTPUT_HOLD") from None


def execute(args, state):
    need(os.name == "posix", "CONTINUATION_PLATFORM_HOLD")
    os.umask(0o077)
    revision = checkout(ROOT, ancestor=BASE_REVISION)
    manifest = verified_sources()
    overlay = pinned_input(args.overlay, args.overlay_sha256)
    review = pinned_input(args.review, args.review_sha256)
    prior = pinned_input(args.prior_dispositions, args.prior_dispositions_sha256)
    inputs = [overlay, review, prior]
    need(len({item["identity"] for item in inputs}) == 3, "CONTINUATION_INPUT_ALIAS_HOLD")
    validate_chain(overlay, review, prior)
    cp, ak = source_directory(args.commonplace_root), source_directory(args.akatsuki_root)
    output_parent = private_directory(args.output_parent)
    need(cp != ak and all(output_parent != source and source not in output_parent.parents for source in (ROOT, cp, ak)),
         "CONTINUATION_OUTPUT_LOCATION_HOLD")
    checkout(cp, revision=manifest["commonplace"]["revision"])
    checkout(ak, revision=manifest["akatsuki"]["revision"])
    binder, decisions = runtime_modules()
    environment = docker_environment()
    out = Path(tempfile.mkdtemp(prefix="phase3b5-continuation-", dir=output_parent))
    need(stat.S_IMODE(out.stat().st_mode) == 0o700, "CONTINUATION_PRIVATE_DIRECTORY_HOLD")
    candidate_path = out / "canonical-candidates-PRIVATE.json"
    state["local_reconstruction_attempted"] = True
    try:
        reconstruct(cp, ak, candidate_path, environment)
        state["local_reconstruction_used"] = True
        candidate = pinned_input(candidate_path, CANDIDATE_SHA256)
        try:
            binding = binder.bind_candidates(overlay["raw"], overlay["digest"], review["raw"], review["digest"],
                                             candidate["raw"], CANDIDATE_SHA256)
        except binder.CanonicalHold as error:
            if str(error) in {"CANONICAL_WHOLE_DEFINITION_HASH_HOLD", "CANONICAL_BODY_HASH_HOLD", "CANONICAL_CONTROL_HOLD"}:
                state["canonical_hash_diagnostics"] = canonical_diagnostics(manifest, overlay["value"], candidate["value"])
            raise ContinuationHold(str(error)) from None
        try:
            packet = decisions.compile_decisions(overlay["value"], review["value"], binding, prior["value"])
            summary = safe_summary(decisions, packet)
        except decisions.DecisionHold as error:
            raise ContinuationHold(str(error)) from None
        binding_raw, packet_raw = encoded(binding), encoded(packet)
        # No binding or decision output is published until every computation
        # and the complete original-input/source recheck has passed.
        unchanged_inputs(inputs)
        need(checkout(ROOT, ancestor=BASE_REVISION) == revision, "CONTINUATION_SOURCE_CHANGED_HOLD")
        verified_sources()
        checkout(cp, revision=manifest["commonplace"]["revision"])
        checkout(ak, revision=manifest["akatsuki"]["revision"])
        summary.update({"protocol": "rm.a5c.writer-continuation-summary.v1", "source_revision": revision,
                        "overlay_sha256": overlay["digest"], "review_sha256": review["digest"],
                        "prior_dispositions_sha256": prior["digest"], "candidate_sha256": CANDIDATE_SHA256,
                        "binding_sha256": sha(binding_raw), "continuation_sha256": sha(packet_raw),
                        "private_output_directory": str(out), "sealed_inputs_modified": False,
                        "hosted_database_connected": False, "hosted_writes": False,
                        "local_reconstruction_used": True})
        summary_raw = encoded(summary)
        exclusive_write(out / "canonical-binding-PRIVATE.json", binding_raw)
        exclusive_write(out / "writer-continuation-PRIVATE.json", packet_raw)
        unchanged_inputs(inputs)
        exclusive_write(out / "summary.json", summary_raw)
        return summary
    finally:
        unchanged_inputs(inputs)


class Parser(argparse.ArgumentParser):
    def error(self, _):
        raise ContinuationHold("CONTINUATION_ARGUMENT_HOLD")


def arguments(argv):
    parser = Parser(description=__doc__)
    for name in ("overlay", "overlay-sha256", "review", "review-sha256", "prior-dispositions",
                 "prior-dispositions-sha256", "commonplace-root", "akatsuki-root", "output-parent"):
        parser.add_argument("--" + name, required=True)
    return parser.parse_args(argv)


def main(argv=None):
    state = {"local_reconstruction_attempted": False, "local_reconstruction_used": False}
    try:
        summary = execute(arguments(argv), state)
        print(json.dumps(summary, ensure_ascii=False, sort_keys=True, indent=2, allow_nan=False))
        return 0
    except Exception as error:
        reason = str(error) if isinstance(error, ContinuationHold) and re.fullmatch(r"(?:CONTINUATION|CANONICAL)_[A-Z0-9_]+", str(error)) else "CONTINUATION_LOCAL_INPUT_OR_RUNTIME_HOLD"
        result = {"status": "HOLD_WRITER_CONTINUATION_STOPPED", "reason": reason,
                  "hosted_database_connected": False, "hosted_writes": False,
                  "local_reconstruction_attempted": state["local_reconstruction_attempted"],
                  "local_reconstruction_used": state["local_reconstruction_used"],
                  "private_semantic_writer_closure_verified": False,
                  "installation_authorized": False, "activation_authorized": False}
        if state.get("canonical_hash_diagnostics"):
            result["canonical_hash_diagnostics"] = state["canonical_hash_diagnostics"]
        print(json.dumps(result, sort_keys=True, indent=2))
        return 1


if __name__ == "__main__":
    sys.dont_write_bytecode = True
    raise SystemExit(main())
