# RM-A4D2B — Recovery hold integration contract

**Design and executable synthetic model only. NO-GO.** No production schema, trigger, RPC, deployment, client change, pair admission, task mutation, or hosted inspection.

## Baseline and scope

Roadmap #51 is merged at `0547dd7ecc354decefd260612e6a1c0cd892a67a`; the exact-head PostgreSQL rehearsal and session staging checks passed. Commonplace checkpoint `c0860c4fe075e37c9645ebde84d9efdfb338ed16` includes #238. Preserve the existing open Roadmap #32. Source pins are recorded in rm-a4d2b-source-pins.json; Roadmap pins are enforced by the local contract test; Commonplace pins are review references, not a claim of cross-repository CI. Requalify changed files rather than assuming that pinned review remains sufficient.

The authorized hosted evidence found 241 authoritative legacy links, 69 unlinked tagged candidates (26 stronger correlations, 28 multiple-source, 15 other unresolved), and four roots. No independent immutable creation receipt or exact suggestion association establishes candidate identity. The two May roots are approved as future destinations for planning only. The original directly observed test candidate is the only initial preservation pilot. All 68 others remain untouched. No production identities or private evidence are embedded.

## Separation of authority

A private, owner-scoped recovery-hold record may express **retain this exact row, do not act on it**. It must not express that the row originated from any particular source, or grant a fake link, pair, receipt or sequence. A future implementation needs separately approved exact-ID manifests, row/version and evidence fingerprints, durable decision audit/release history, full before images kept privately, owner/revision binding, and no direct browser/table writes. Preserve all task fields and IDs; no retagging, folder moving, renaming, deletion, automatic reconciliation, or native-task conversion. Keep the approved disposition and independent evidence separate from the hold itself. A hold may retain historical review evidence, but must not turn that evidence into source ownership.

Proposed extant-target states:

| State | Evidence | Behavior |
|---|---|---|
| Ordinary | Owned non-mirror row with no inconsistent link/pair/hold evidence | Existing normal authorization still required |
| Paired | Exact owned tagged task + verified authoritative link + independently reviewed checked pair with full address and sequence | Only existing qualified checked paths; no ordinary fallback |
| Held | Exact owned unlinked tagged task + individually approved preservation decision + current verified fingerprint/dependency evidence; no pair or link | Visible as preserved/read-only; never actionable |
| Unresolved | Mirror-tagged row lacks verified pair or approved current preservation decision | Retain, read-only; blocks mirror admission |
| Conflict | Stale/malformed hold, owner mismatch, mismatched/duplicate link or pair, unexpected target or overlap | Fail closed; private review |

Only complete mutually exclusive coverage of all tagged rows can become a prerequisite for future admission. Existing 241 legacy links are **not** 241 checked pairs. The one pilot, even if all 241 pairs are later reconciled, leaves 68 unresolved rows. Do not exempt them automatically. A separate, explicit per-row preservation disposition may be considered for unresolved records without claiming identity; until independently reviewed and approved, they block admission. All other release gates (writer fencing, account admission, canonical-folder solution, exact events/retries/completion ordering, approved activation) remain independent. Suppressed or deleted pairs require their own later reviewed contract; this model covers only extant nonorphaned targets.

## Required guard matrix — future implementation, not installed

| Surface | Reviewed source or candidate | Required behavior |
|---|---|---|
| New mirror, update, replay, acknowledgement | rmHub.ts; prepare-mirrors.mjs; 18/19, 21B | Before receiving, under owner lock, require verified complete coverage. Held target never gets a pair, link, receipt, completion or ACK. No replacement of an authoritative link. Maintain exact sequence/replay guarantees. |
| Browser/stale direct task writes | sync.ts, useStore.ts; 21B legacy fence, 36/41 | DB guard independent of UI, roles, old/new row and request paths; no bypass via broad privileged caller, trigger or stale client. No disable/reopen legacy fence for rollback. Verify route-wide impact separately. |
| Task editing, tags, daily action/reset, creation | sync.ts, dailyReset.ts, stale.ts; 08/12/13/15 | Refuse held/unresolved targets and any mixed batch atomically, including native fallback, tag removal, new child under held row and stale queued request. Resolve current owner/revision. |
| Move, reorder, delete, parent cascade | sync.ts, useStore.ts; 16 | Resolve all affected descendants and parents/destinations under lock. Refuse protected or foreign descendants even when top-level selected ID looks ordinary. No implicit cascades. |
| Logs, resources, comparisons, imports | sync.ts, resourceSync.ts, compareSync.ts; 10/11/14 | Resolve indirect task IDs from owned dependency row and request, including create/change/delete/reparent and old/new target. Refuse mutation on protected identity. Legacy direct writers must be fenced or qualified. |
| Study sessions and reports | studySessions.ts; 20/22/37/38; legacy start/complete/session deletion | Resolve exact task ID before side effects, receive and ACK; no synthetic success, no retargeting held report, no new study sessions. Preserve pending and recovery evidence. |
| Suggestions, publication and answer | suggester.ts, prepare-publication.mjs; 17/22/23/26/37 | Exclude held/unresolved from actionable selection and native fallback; resolve suggestion/answer and exact source on server. Reject held target on stale suggestion publication/answer; never silently replace current suggestion. |
| Reminder creation/delivery references | taskReminders.ts; Akatsuki reminder task/rule/occurrence paths | Resolve fresh exact source, block new or modified held-task reminders at server; retain history. Coordinate Akatsuki review of shared writer/indirect identity routes before qualifying. |
| Offline/cache, recovery, exports and counts | useStore.ts, staging recovery, account switch | Owner-bound reviewed read projection with revision; unknown/stale/incomplete hold state is read-only for potential targets. Preserve local queue, retry same checked intent only after verified state, never drop or replay via legacy writer. Show held rows separately from actionable counts; include them in protected inventory/export; no leaking other-owner IDs. |

This matrix is a source-derived initial coverage requirement, **not** a claim all writers are proven enumerated. Catalog, service-role/internal writers, arbitrary JSON references, foreign keys, external integrations, trigger ordering and physical-device/offline behavior remain mandatory later qualification. Candidate 21B is an alternative to 21 and pins candidate 19; any successor must requalify 01/03/09/15/18/19 and the exact R019 audio binding and route-wide fences, plus later Commonplace guards. Do not patch production candidate 21B in place or install prerequisites here. The Commonplace 36/41 scope must be checked against current final candidate; names alone do not establish closure.

## Suggested implementation sequence and boundaries

1. Commonplace bounded **RM-A4D2C**: design the private hold ledger, owner read projection and central guard under the same owner lock as checked writers (15015 protocol), identify actual writer closure and revision/lock ordering. Deny by default, add independent exact-ID operator approval and reversible release with audit; no browser-authored hold. Test on fresh disposable Postgres using exact current candidate chain and R019. No live SQL.
2. Roadmap bounded **RM-A4D2D**: staging-only read-only presentation, complete owner/revision validation, action/indirect reference protections, stale/offline denial and queue preservation; preserve task identity. Verify UI and server guards together, not just hiding tasks. Akatsuki review reminder paths if necessary. No production activation.
3. RM-A4D3 separately reconcile the 241 actual authoritative legacy pairs (no fabricated receipts). All 69 dispositions must be reviewed individually before admission; the original pilot alone does not close this gate. Obtain separate approval to inspect fresh private evidence or execute any production recovery. A folder solution is also required and the four roots remain intact. Carry remaining phases RM-A5A/B/C, RM-A6, RM-A7 forward.

## Synthetic verification and limitations

The executable design model in rm-a4d2b-recovery-contract.mjs is imported only by its tests, never the application, and models 612 owned rows, 241 legacy links, 69 unlinked records and four roots with synthetic IDs. It tests the original-pilot-only gate, hypothetical fully individually reviewed coverage without activation, exact opaque address matching, stale or foreign evidence, conflicts, mixed mutation batches, structural descendants, reference targets, checked mirror-only routes, and missing/stale read state. A hypothetical approval flag in a fixture is **not** real approval; this model cannot be deployed as an authorization mechanism. Input evidence flags represent future server-derived facts, not caller-trusted booleans; production guards must implement and independently verify them. The broad fixture locks from #51 are not a production concurrency plan. No new database or hosted inspection is required to merge this PR. Both CI jobs must pass at the exact final head. Production remains NO-GO.
