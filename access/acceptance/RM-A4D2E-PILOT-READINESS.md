# RM-A4D2E — Exact-ID preservation planning and pilot readiness

**Repository preparation and disposable rehearsal only. The private A1 pilot is
blocked pending fresh evidence and separate approval. Production activation
remains NO-GO.**

The Roadmap source baseline is `99f2464347106028f64924a24d7c18aa07f7eea3`,
including merged #54 (`36160b2cc011838e2aac322b655ec1be8b81bedf`) and the
separate #53 inventory preview. All three staging applications and their
original contracts remain independently testable. The new server rehearsal
pins Commonplace #258 at
`c7e755a7b76e22ff98422b690afcd591a1b411f7`, including its complete C3C
qualification and companion D2D client checks. The earlier Roadmap D2D runner
retains its original Commonplace #257 pin and remains independently testable.
No reviewed installation candidate or existing client contract is replaced.

## Original case and preserved inventory

The original A1 Sync Test unlinked candidate is the sole proposed first
preservation pilot. Its historical owner, candidate, linked anchor, authoritative
link, delivered event sequence and complete recorded source address belong in
the private manifest. None belongs in Git, fixtures, CI output or the PR.

Historical timing, title, tags and parent correlation do not establish an
independent original-creation receipt for the candidate. The anchor's exact link
establishes the anchor mapping; it does not prove the candidate's source identity.
The manifest therefore records unresolved origin with no creation receipt.
Preservation cannot create a source association or permit checked admission.

The historical reviewed inventory contains 612 owned records, 241 authoritative
legacy links, 69 unlinked mirror candidates and four original root folders.
The other 68 candidates require their own dispositions. Every existing task,
link, source address, sequence, tag, parent, folder, receipt and pending action
must remain intact. Counts are drift alarms; they do not establish equality of
the underlying identity sets. The four original roots are retained even where
future destination planning names only two of them.

## Deliverables and trust boundary

| Deliverable | Purpose | Authority |
| --- | --- | --- |
| `rm-a4d2e-pilot-plan.mjs` | Pure assessment of a private reviewed manifest against a separate current evidence snapshot. | Planning only; no I/O, credentials or execution. |
| `rm-a4d2e-pilot-cli.mjs` | Bounded local JSON assessment with a private output file. | No hosted access, SQL execution or apply mode. |
| `rm-a4d2e-server*.mjs` | Full same-database qualification and exact-ID transactional rehearsal. | Synthetic disposable fixtures only. |
| Private A1 draft and review record | Retain the recovered historical scope and explicitly identify missing current evidence. | Unreviewed draft; no operation authorized. |

The actual private draft has no current PostgreSQL row digest, catalog digest,
dependency digest, projection revision or complete before-image snapshot. These
values remain absent. A formatted historical source address is retained as
provisional input; it is not represented as a freshly captured PostgreSQL JSONB
value. The assessor refuses this draft and produces no operation descriptor.

An assessment marked ready means only that supplied planning inputs meet the
mechanical contract. It never authenticates their provenance or grants operator
permission. A user-written `catalog_qualified: true`, matching digest or recent
timestamp cannot establish a trusted catalog. The independently reviewed
collector, exact source pins, original evidence, operator review and live writer
conditions remain external requirements. Every result keeps production,
activation, execution and source-identity authority closed.

## Complete evidence contract

The manifest names exactly one owner, one candidate, one linked anchor, one
authoritative link, the original positive decimal event sequence and the full
opaque source address. It embeds the reviewed evidence and its reviewed
projection revision and witness digest. The current evidence is a separate
argument, never silently substituted into the reviewed manifest.

Sequences remain decimal text. Before-images and source addresses retain the
complete PostgreSQL JSONB text, so JavaScript number parsing cannot round a
large sequence or rewrite an opaque nested value. Row digests come from
PostgreSQL over the entire original row; a hash of the reduced client task
projection is not a substitute. Each row envelope carries its complete column
list and full before-image, with required identity fields checked separately.
The full source address is bounded at 4,096 UTF-8 bytes. The parser retains
numeric lexemes, rejects duplicate object keys and enforces depth, size and node
limits. Task scalar types follow the reviewed PostgreSQL shape, including
legacy nullable fields; the anchor must retain its mirror tag and unresolved
projection. Explicit ancestor IDs cannot also appear as unlinked candidates.

Required evidence includes:

- Full candidate and anchor rows, their complete ancestor paths and all four
  retained roots, with exact ownership and no missing parent or cycle.
- The complete authoritative link and original delivered event, including
  source address, payload, clocks and acknowledgement state.
- Relevant retained source-tag, dependency, receipt and history rows, together
  with explicit dependency and catalog coverage. Foreign data is not exported
  to prove a foreign-reference refusal.
- The exact hold ledger row when reviewing release, including its original
  decision, full before-image, digest and release state.
- The current owner projection with `qualified: false`, exact candidate state,
  immutable owned task-set witness, 241-link/69-candidate inventory and exact
  other-candidate and root identity sets.
- Qualified catalog and dependency witnesses from the reviewed source chain,
  confirmed nonanonymous owner facts and explicit absence of candidate
  dependencies, foreign references, unknown dependencies and source conflicts.

The planner rejects malformed, incomplete, stale, future-dated, foreign,
substituted or changed evidence. Equality of a projection revision or row counts
alone is insufficient. Unknown dependencies remain blockers. No title match,
UUID occurrence, source-address normalization or retrospective receipt inference
can supply missing identity evidence.

## Guarded preservation and inverse

Preservation and release require separate reviewed manifests and separate
decision identifiers. An inert planning descriptor is not executable approval.
The disposable rehearsal uses the unchanged actual private server routines
`ga_private.rm_hold_preserve` and `ga_private.rm_hold_release` after validating
the wider exact-ID evidence in the same transaction.

The prototype preserves the current confirmed Auth identity before waits,
retains the reviewed control/owner/task lock order and uses READ COMMITTED for
the write transaction. It rechecks the complete task, anchor, parent, link,
event, dependency and qualified catalog witnesses under the reviewed locks.
Changes or unknowns abort before a decision can commit. Broad fixture locks
and full synthetic database hashes are acceptance mechanisms; they do not
constitute a production locking, collection or backup design.

On preservation, only the permitted private ledger decision is added. The
original candidate row and full before-image remain intact; existing tasks,
links, tags, receipts and folders do not change. A transaction abort leaves no
decision behind. The other 68 candidates receive no marker or disposition.

Release updates the exact existing ledger with an independent release decision,
reference and timestamp. It retains the original before-image and audit. It
does not delete the ledger, restore an old task over new activity, remove tags,
reopen writers or create a pair. A released unpaired candidate returns to
unresolved review. Any changed task, evidence, dependency or ledger requires
fresh review rather than automatic release.

The C2 completion boundary remains unchanged: first reconciliation after a task
has already disappeared returns the exact blocked outcome and retains its open
request without a new receipt or recreated task. A genuine previously recorded
terminal receipt is a separate historical replay case.

## Private local assessment

```sh
node access/acceptance/rm-a4d2e-pilot-cli.mjs \
  --manifest /private/manifest.json \
  --evidence /private/current-evidence.json \
  --output-dir /private/new-plan
```

Use private regular input files and an existing owner-only output parent with
mode 0700. The output directory must be new. The Linux-only CLI rejects symlink
components, traversal paths, Git worktrees/metadata, existing outputs, malformed
or oversized input and nonprivate files. It creates a mode-0700 directory and
atomically publishes `pilot-plan.json` with mode 0600. Errors and terminal output
contain fixed messages rather than input paths, private values or operations.

Exit 0 means the supplied files pass offline consistency checks; it grants no
authority. Exit 2 means a blocked report was saved. Exit 1 means safety or private
I/O checks failed; a report already published before a later sync failure is
retained and never overwritten. A JSON `null` current-evidence input records the
explicitly blocked historical draft. The tool has no network, SQL, credential
or live-apply path.

## Validation

The new workflow runs the complete pinned Commonplace C3C and companion D2D
qualification, the current Roadmap D2D continuation, and the D2E pilot rehearsal
on the same disposable database. Existing identity, concurrency, catalog and
cleanup assertions remain in place. It does not replace signed qualification
with role-only SQL calls or mock browser responses.

The 13 added pilot groups verify exact source and identity refusals, complete
row-set preservation, catalog drift including procedures and aggregates,
current Auth, closed admission, transaction faults, actual preservation,
independent release and continued writer refusal. The complete original ledger
is bound into the reviewed witness. Before commit, preservation must insert
exactly one permitted decision, or release must alter only that decision's
three release fields; any additional ledger change rolls the transaction back.

The disposable pilot has no matching source-tag row: the existing closed
admission guard correctly refuses creating a new legacy source-tag association.
The rehearsal preserves all existing predecessor history and explicitly records
that empty scoped result; pure planner tests separately cover retained source-tag
before-images. The historical A1 shared tag still requires complete capture and
preservation in any later approved real evidence snapshot. Empty synthetic
history is not evidence that the historical row disappeared.

```sh
npm ci --ignore-scripts
node --experimental-strip-types --test access/tests/*.test.mjs
RM_A4D2E_COMMONPLACE_ROOT=../Commonplace_D2E RM_A4D2E_SERVER_REQUIRED=1 \
  node --experimental-strip-types --test access/tests/recovery-pilot-server.test.mjs
node --experimental-strip-types access/acceptance/rm-a4d2e-server.mjs --signed ../Commonplace_D2E
```

The pinned Commonplace checkout needs its locked `platform` dependencies.
Signed qualification requires disposable local Docker/Supabase, CLI 3.3.0 and
Node 22. SQL-only PostgreSQL/PGlite results retain `disposableAccepted: false`.
Signed disposable success still retains `productionQualified: false` and
`projectionQualified: false`. Final PR-head CI must also pass existing Roadmap
staging builds, native regressions, browser checks and the earlier D2D workflow.

## Gates before any real pilot

The saved historical handoff is sufficient to prepare the private draft. It is
not a current catalog report or recovery backup. Further hosted inspection
requires separate explicit approval. A defensible next read first establishes
the exact current catalog within an approved bound; a version-specific exact-ID
evidence collector can then be reviewed against that catalog before its own
authorized use. This phase ships no generic production collector that declares
unknown live schema or dependency coverage safe.

Before any real preservation, independently review and retain the current full
before-images, complete exact-ID source/link/event evidence, original identity
sets, dependencies, catalog/writer closure, offline/device queues, operator
disposition, execution preconditions and release limitations. Obtain approval
for the exact operation and scope. Preserve all evidence if any step is stale,
incomplete or refused. Merging this PR supplies none of those approvals.

No hosted inspection, production SQL/schema/permission change, hold/release,
pair admission, cleanup, folder move, schedule change, installation or activation
is performed here. Candidate 21B continues to replace candidate 21; do not
install both or silently alter reviewed SQL. Roadmap PR #32 and unrelated
Excel/G0 work remain outside this phase.

## Pending phases

| Phase | Remaining work |
| --- | --- |
| RM-A4D2E real pilot gates | Separately approved fresh evidence, exact private operator review, and explicit operation approval. No real pilot has run. |
| RM-A4D3 | Exact authoritative reconciliation for all 241 legacy links; original event/payload/completion ordering; individual review of all 69 candidate dispositions; no fabricated history or automatic admission. |
| RM-A5A | Corrected production client preparation, ordinary operations, account isolation, offline recovery and stale-client containment. |
| RM-A5B | Coordinated prerequisite, folder-selection, writer, SQL and installation-readiness review; explicit cutover approval. |
| RM-A5C | Only specifically approved recovery, installation and deployment operations in their reviewed order. |
| RM-A6 | Desktop, Android and iPad acceptance of one new exact source/task/link identity through refresh and retries. |
| RM-A7 | Exact completion roundtrip, reminders, account isolation and final GO/NO-GO; handoff to Weekly Focus. |

The next repository phase after manual merge is RM-A4D3. Preparation of that
phase does not waive any pending evidence or execution gate above.
