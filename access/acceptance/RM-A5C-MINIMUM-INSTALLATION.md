# RM-A5C — Minimum installation scope: containment comparison

Continue the completed metadata-only preflight, not a new phase. Roadmap #64
merged at `c3dea31f5dafa5d314033c686deca47aa0ddf6ec`; qualified Commonplace
`d11e95ea77c42dfb2ef7e83ae17d1e4f3e387e8a`. The handoff reports legacy
tables, owner RLS, task timestamp and R019 audio triggers, legacy
consume/ACK and direct browser task/link writes; no inspected ga_private
objects or checked mirror receiver. No new hosted query is needed for this
comparison. The summarized catalog observation is not a restorable backup.

## Minimum decision

The deployed rmHub creates a task through sync.insertTask before the legacy
ACK establishes an exact link. A second device/reload can repeat the insert.
Web Locks and a display filter do not close that database race. The candidate
21B route-wide trigger excerpt can be isolated mechanically from the pinned
source without installing 01/03/09/15/18/19 or the later 33-candidate chain.
But the excerpt is not a complete solution: the postgres-owner exemption
also permits arbitrary postgres-owned definer DML, it only identifies
mirror tasks by tags, and parent cascade routes need their own qualification.
Do not infer installed writer closure from a direct INSERT/ACK denial.

The new test compares the exact extracted fence with an intentionally
**stopped-mode containment** experiment on the pinned legacy catalog
fixtures. The comparison removes the owner exemption, protects the four
explicit synthetic root IDs and link-identified (including untagged) tasks,
and keeps protected events and links closed. It tests ordinary unlinked
task creation/edit/deletion, unrelated ACK and exact local R019 audio
enqueue. The synthetic definer is a negative control, not evidence of a
particular hosted RPC. The test includes no connection string, real IDs,
production installer, event admission or new historical receipt.

The stopped mode is deliberately incompatible with checked mirror delivery:
it blocks protected writes even from a legitimate postgres-owned receiver.
It is a containment experiment, not a recommended independent production
installation. It may also hold ordinary edits to the selected roots or
linked rows and cannot establish safe effective-role closure against DDL,
trigger disabling, TRUNCATE through other relations, all indirect writers,
ambiguous link IDs, foreign ownership or unknown dependencies.

## Carry forward only the necessary mirror dependencies

| Capability | Decision |
|---|---|
| Task/link/request guard, privileged and indirect writer closure | Required; exact installed routine/ACL/trigger compatibility still unproven |
| Exact current owner authorization, immutable source identity, unique durable pair and checked receive/ACK | Required; retain the qualified 19/21B semantics rather than infer identity from titles |
| Exact approved destination root; hold preserved historical data | Required; no automatic folder creation or title matching |
| Trusted new-source evidence, reviewed multi-source admission, exact replay and completion ordering | Required before ordinary all-source delivery; existing one-source fixture is not sufficient |
| Linked-only normal task-list view with reversible review access | Required for acceptance; #61 separate review panel is not final UI |
| Unrelated native resources, log deletion, settings and capture modernization | Deferred unless a specific necessary writer dependency is demonstrated |

Next within A5C, isolate and qualify the minimum **enabled** checked
receiver plus its necessary caller and containment dependencies, without
replaying private D3 or automatically admitting legacy links. Exercise
signed PostgREST and independent connections. Preserve the exact historical
qualification runners. The test is evidence only and has no release
authority.

Before any installation: require a privately retained complete restorable
backup and test restoration; exact affected-row beforeimages and pending
device queues; exact reviewed SQL/deployment bytes with drift checks and
lock order; closure of all old/offline writer paths; precise stop and
containment procedure and recovery limitations. Never reopen an unsafe
legacy writer just to undo a deployment; never clear device storage, replay
unknown requests, or invent historical receipts. Review real source/root
eligibility and the original A1 record separately without deleting or
merging any record. No approval inferred. Preserve 241 links, 69 unresolved
candidates, four roots and history. Production remains NO-GO. A6 and A7
retain their existing scope.
