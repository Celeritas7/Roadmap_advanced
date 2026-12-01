# RM-A3C — Qualify alternative 21B and prepare exact-ID reconciliation

## Verified inputs

- Roadmap #47 merged at `a91a819b6650a0588f716df781d0d68eb21d4bc8`.
- Commonplace #235 merged at `b1c1ddd7f4aebad149db14ea7e7c7cd68b197672`; all four PR workflow runs succeeded on final head `9c347ad91e88734e985c5c5055d52d56c7a8c8bf`.
- [21B](https://github.com/Celeritas7/Commonplace/blob/b1c1ddd7f4aebad149db14ea7e7c7cd68b197672/platform/operations/general-apps/21b_roadmap_mirror_audio_compatibility.sql), blob `7db520fbf97629ae2981243d2924e752517d8ab2`, is an alternative to 21, not an extra migration.
- Prior approved catalog report: all six shared hub column/constraint fingerprints matched; audio trigger exists; checked private infrastructure absent; legacy writers available. No application records were read in that preflight.

## Next read-only operations (approval required)

1. `rm-a3c-21b-preflight.sql`: read-only catalog verification of the precise 21B R019 binding/body and authority conditions, candidate 09 table/trigger/policy fingerprints, relevant older routines, and foundation object presence. The 21B guard includes the full source-derived R019 body. No audio or application routine is invoked. Missing or differing objects are holds; the report explicitly never declares ready to install.
2. `rm-a4-reconciliation-inventory.sql`: read-only, repeatable-read inventory. Its committed inputs are null and it deliberately fails closed. Only after separate approval, replace the single APPROVED_INPUTS marker privately with the two already identified distinct task UUIDs and exact WF source address. Never commit those production values. Scope requires both rows under one owner, exactly one nonorphaned authoritative source link to the canonical task and no inbound RM link for the candidate under that owner. Return owner-scoped counts and metadata for the two identified rows, counts of references to their exact IDs (including potentially cross-owner dependencies), relevant reminder identity counts and catalog FK references. Do not output titles, source payloads, other task IDs, account identities or credentials. Scope mismatch or missing relation is a hold, not a basis to broaden the read.
3. Review the output privately. A same-title row or even a zero-dependency count is not proof of duplicate identity or permission to remove it. Verify the original observed pair remains intact. Check unexplained dependencies, ambiguous link targets, orphaned/missing targets and every tagged but unpaired mirror for the approved owner. Review the underlying delivered-event evidence and subsequent completion ordering before specifying any legacy pair seed. The inventory does not supply that decision or a migration.

The PostgreSQL 17 CI fixture executes these queries against synthetic data, including exact/changed audio binding and malformed/wrong-owner identity inputs. The original historical preflight remains intact. No fixture, production query, data change, or deployment is authorized by merging this PR.

## Installation and recovery hold

The earlier catalog confirms the prerequisite chain is not installed. 21B requires 01/03/09/15/18/19 and preserves R019. Candidate 01 has shared-platform dependencies beyond Roadmap; do not install it as an unreviewed side effect. Catalog existence and matching fingerprints alone cannot qualify that chain.

21B fences the whole WF-to-RM route, even if no checked owner is admitted. It can stop legacy sync for other owners and direct mirror edits; existing unpaired tagged rows block new receive for that owner. It must not be installed before a coordinated caller cutover, dependency qualification and an approved, reviewed reconciliation plan. The loopback G0 client remains a staging client, not an approved production release. No new owner admission, public activation, legacy writer reopening, guessed pair insertion or receipt fabrication.

Preserve the authoritative linked task and its dependencies. For the unlinked candidate, review the exact source identity, existing metadata and all dependencies; select the narrowest reversible recovery or retain it for further review. A proposed archive/delete/retag/relink requires its own reviewed exact-row preconditions, history preservation, rollback limits and explicit approval. No automatic title-based merge, quarantine, deletion or cleanup. Any route-wide scope assessment and actual install require separate approval. Do not clear browser data.

Next action after CI: manual merge, then obtain explicit permission for the two read-only checks above. After results, prepare the necessary bounded client and backend qualification, not a blanket installation of the entire G0 chain. Weekly Focus A1 remains NO-GO.
