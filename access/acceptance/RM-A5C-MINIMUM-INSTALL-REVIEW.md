# RM-A5C — Minimum installation review dossier

Continue merged #73 at `53cd65d409f21d4075dfe865986e496c58ffc7f5`. The nine exact-head checks passed
(including signed-source qualification and a fresh-cluster recovery of
34 synthetic tables, 2 sequences and 16 catalog groups).

**Decision: HOLD.** No production installer is generated. The existing
catalog summary is an earlier observation, not a current full inventory
or restorable archive. The original raw metadata was not retained in the
handoff. Its report digest and counts are preserved in the manifest; do not
invent the missing routine bodies, grants or catalog rows from those counts.

## Prepared review

- `source-manifest.json` pins the exact existing Roadmap candidate inputs
  and the three companion source revisions. `review.mjs --review-only`
  verifies those bytes, the original catalog SQL SHA-256 and the new
  combined read-only SQL SHA-256. It returns only a review summary.
- `catalog-metadata.sql` retains the original bounded metadata query and
  adds a focused second result in the same read-only repeatable-read
  transaction. The supplement includes the exact task/session/link/
  request/cursor/sequence, Weekly Focus entry and Auth user **schema**;
  role and ownership metadata; the four replaced routines and relevant
  trigger/Auth/hub routines; direct foreign keys and inheritance; all
  roles' effective table, column-capability, routine, schema and sequence
  privileges. It emits fingerprints, not function bodies or user rows.
  Both collections must be complete. The file performs no installation.
- The offline parser validates bounded capture framing, counts/digests
  and full role/object matrices. It compares exact body fingerprints with
  the pinned original and successor renderers. Matching body bytes are
  not proof of hosted equivalence, role custody, deployed callers,
  dependency closure, or fresh-source eligibility. A report always
  remains HOLD. Keep raw catalog bytes private; share only the bounded
  summary and separately review unknown objects and effective privileges.
- The added disposable witness checks original and successor routine
  metadata and effective grants across the actual existing before/after
  scenario, while proving the catalog reads preserve application rows.
  Prior test commands retain their previous behavior.

## Smallest proposed cutover scope (subject to exact catalog review)

| Component | Purpose / decision |
|---|---|
| Exact mirror protection | Hold legacy duplicate INSERT/ACK, linked-only row edits, reverse links, cascade, unsafe dispatch and completion paths |
| Dedicated checked writer | Isolated NOLOGIN, NOBYPASSRLS role; no membership or schema creation retained; explicit owner-RLS and exact RPC boundaries |
| Private root/source/permit/pair/receipt state | Additive, empty until separate reviewed admission; no historic pairs/receipts manufactured |
| Two dispatch routine changes | Filter held mirror events/replies before pagination; preserve original callable metadata and unrelated traffic |
| Two session routine changes | Require exact owner and task association; preserve signature/grants |
| Native task batch and complete read projection | Confirmed exact writes, reversible linked-only Plan view; no record removal |
| Supervised fresh-source witness | Review one genuine new source before admitting its exact event; no automatic adoption |
| Checked caller | Requires actual Auth, deployed asset/old-client closure and ordinary-feature review; copied fixture is not a deployable replacement |

Do not install the complete historical candidate chain, copy synthetic
root IDs, run any fixture guard bypass, expand privileges merely to pass
a test, or substitute a moving companion main. Preserve all 241 links,
69 unresolved candidates, four original roots and original A1 identity.

## Next decision: one separately authorized metadata read

If approved, use the new exact, checksum-verified SQL in General_apps
with independently verified project identity/TLS and private local
capture. The two result lines must be captured **in full**, never pasted
as raw personal evidence into a public issue/PR. Use the existing
private operator procedure; this repository provides no connection
command or credentials. The project identity must be established
outside SQL; database name alone does not identify a Supabase project.
A local CLI can summarize the private report with pinned Commonplace and
Akatsuki checkouts. Do not send the full report to a connector or commit it.
No additional read has been performed by this PR.

## Backup, quiescence and recovery prerequisites

1. Confirm the exact project, installed metadata, all required writer
   dispositions and the actual candidate/rollback bytes. The current
   fixture's postgres role, synthetic Auth, temporary grants and lock
   assumptions are **not** managed-service proofs. Stop on any mismatch
   or unknown reachable definer, role, DDL or cascade path.
2. Separately approve a private complete recovery capture. Include all
   affected schemas/data, grants/roles and sequence state; address
   managed Auth, Storage, Edge/configuration and provider recovery
   explicitly. Retain affected-row beforeimages and all pending device
   work. Do not treat the 34-table test, catalog digest, or a schema dump
   as a production backup. Verify restoration to an isolated environment
   with no extra expenditure unless separately approved.
3. Quiesce old clients, scheduled/in-flight writers and relevant device
   queues; keep unrelated applications working or explicitly agree a
   maintenance window. Recheck exact metadata and preservation baseline.
   Prepare an atomic, minimal forward SQL and exact inverse/containment
   plan from the actual observed catalog, with lock/time limits. No
   migration history changes or hosted operation without exact approval.
4. Before any pilot, verify empty new private state, original identities,
   ordinary access and legacy-route containment. Deployment must be
   separately approved, and only a genuine independently witnessed new
   source can be reviewed. The original A1 duplicate case remains
   preservation-only until individual evidence and approval exist.
5. Failure before commit: stop and verify unchanged state; do not retry
   blindly. Failure after commit: contain further mirror writes, preserve
   all genuine new records and saved queues, compare exact beforeimages.
   Restore original routine bodies/grants only with independently checked
   inverse and continued safe legacy containment. Never DROP CASCADE,
   disable protection to reopen a known duplicate writer, or delete
   a genuine receipt. A whole-project restore can overwrite newer
   legitimate work; require separately reviewed recovery and no
   unaccounted post-checkpoint writes.

A5C continues at the metadata/installation gate. A6 physical-device
acceptance and A7 completion/reminder integration are unchanged.
No new phase, hosted inspection, writes, installation, permission change,
admission, receipt creation, cleanup, deployment, activation or additional
expenditure is authorized by this review.
