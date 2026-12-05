# RM-A5C — Native task safety and session ownership

Continue merged #69 at `37a15ba758bad5f9a0964f7e183a6da2d2b064cb`. This is a coordinated disposable-only
candidate for concrete compatibility blockers from the signed native caller
comparison, not a production installer or a new top-level phase.

- Replace separate requests for Inbox metadata/move batches and sibling
  reorder with one invoker RPC. Validate exact row IDs and expected
  updated-at values; retain owner RLS and the existing mirror fence.
  Reject malformed patches, duplicate IDs, unowned targets, stale rows and
  cyclic parent moves. No protected task bypass or privileged write role.
- The copied actual store uses the atomic RPC for these batches. It applies
  confirmed server rows rather than optimistic edits, reads back after
  failed/lost responses and retains the last confirmed display with an
  explicit review error when readback is unavailable. No automatic client
  batch retry. Daily reset checks each row separately and only updates its
  checkbox after confirmation; a refusal cannot starve ordinary resets.
- Restrictive confirmed-actor policies on task/session tables and a session
  association guard address the tested anonymous and foreign-task cases.
  Amend the two exact legacy session bodies while preserving their callable
  metadata and grants. Refuse adoption of an existing foreign-owner
  session on conflict. Preserve preexisting rows and unreviewed records.

The #69 negative controls run unchanged, then this delta runs on the same
owned disposable PostgreSQL/PostgREST fixture. The actual copied store is
compiled and exercised through signed HTTP on built browser pages. The
existing fresh-cluster restore follows, including the additional functions,
policies and trigger. No root runtime source, lockfile or original source
pins are changed. Reproduction uses the existing signed-callers workflow
with the additional --native-safety flag; old command lines retain their
prior behavior.

## Limits and next step

This is a batch/daily/session candidate, not full App cutover. It uses a
fixed owner. Delayed responses across real Auth account retirement, other
optimistic single-row writes, ordinary delete no-row semantics, session/task
split completion effects, suggestions/capture and other shared writers still
need coordinated application treatment. The two added RLS policies do not
impose new access rules on unrelated tables. Historical data is not
reclassified, corrected or adopted. The timestamp version guard is not an
audit log or a complete concurrency proof for arbitrary legacy/privileged
writers or Auth revocation races. A signed fixture is not proof of Supabase
session revocation. Do not install without exact hosted catalog review,
private backup and tested recovery, and separate approval.

Preserve 241 authoritative links, 69 unresolved candidates, four reviewed
roots and original A1 records. No hosted inspection, writes, migration
history, deployment, admission, activation or expenditure. A5C continues;
A6 and A7 retain their existing scope. Production NO-GO.
