# RM-A4D3 — authoritative legacy reconciliation preparation

This phase prepares an owner-wide private review of the 241 authoritative legacy
links and the 69 unlinked mirror candidates. It adds an offline consistency
checker, a private-file CLI and a disposable database rehearsal. It does not
establish checked mirror pairs or supply a production reconciliation operator.
Production activation remains **NO-GO**.

## Reviewed baseline and scope

Roadmap PR #55 is merged at
`32db85d710701d9be2d032d19d83eca05dc8db30`. Commonplace PR #260 is merged at
`335f347f43e8e9760ef5bd9bd6528b612a9bbb14`. D3 pins those commits. The latter
includes the companion D2E preservation rehearsal from PR #259 and the new
read-only D3 report. The reviewed candidate 18, 19, 21B and C3C SQL contracts
are unchanged.

The existing D2D and D2E runners retain their original source pins and meanings.
The D3 runner reports its actual Commonplace baseline separately and reuses
those continuations without relabeling their earlier provenance. No reviewed
SQL, production client source, deployment configuration or dependency lockfile
is changed by this phase. Candidate 21B continues to replace candidate 21;
installing both is not a supported combination.

The companion D3 renderer also retains its own declared earlier baseline
(`5ec5e894614b1676b7943f4b1436e96a4c4b15ad` / Roadmap `99f2464`). Its report is
checked on the actual pinned D3 installation; those historical declarations
are not rewritten as current provenance.

The historical inventory is 612 owned task rows, 241 authoritative legacy
links, 69 unlinked mirror candidates and four original root folders. These are
review requirements, not a claim that D3 has inspected their current production
state. The repository contains only synthetic examples and tests. The private
draft leaves unavailable owner-wide evidence absent; it never manufactures 241
mapping entries or 69 review decisions from the historical counts.

## What preparation means

A review can establish that a complete, fresh, caller-supplied snapshot is
internally consistent with individually reviewed mappings and dispositions.
It cannot establish the trustworthiness of that snapshot, create historical
receipts, or authorize any database operation. A separately qualified collector
and reviewer must establish provenance, catalog completeness and current
identity before using real evidence.

The following distinctions remain explicit:

| Evidence or result | Meaning | Does not establish |
| --- | --- | --- |
| Authoritative legacy link | An exact retained owner/source/task relationship in the hub | A checked private mirror pair, original creation proof or receive/ACK receipt |
| Mapping prepared for review | The full link, task, source history and available completion history match the review | Permission to insert a pair, replay an old event or enable delivery |
| Candidate disposition reviewed | One exact candidate is recorded as unresolved or supported by an existing active hold | Source identity, deduplication permission or exemption from admission checks |
| `ready=true` | The offline planning handoff is complete and internally consistent | Execution, production qualification, installation or activation |
| Missing pair or historical receipt | A retained gap that the next private review must resolve explicitly | A reason to synthesize history or substitute a new receipt |

All execution and admission flags remain false, including for a complete
synthetic handoff. The output contains no executable SQL or mutation operation.
Report counts describe validated input and review coverage. With missing
evidence, zero validated rows means no rows were established by that input; it
does not claim that the production account contains zero rows. The fixed
historical requirements are exported separately as
`RECONCILIATION_EXPECTED_COUNTS`.

## Exact evidence contract

`access/acceptance/rm-a4d3-reconciliation-plan.mjs` exports
`assessReconciliationPlan(manifest, currentEvidence, options)`. The manifest
retains the reviewed evidence and its witness/revision; the second argument is
a separate current evidence capture. The maximum review age is five minutes.
Changing the catalog, dependencies, identity sets, a beforeimage, a source
payload, an opaque address or a review invalidates the corresponding handoff.

Each database row uses an exact envelope:

```text
{ table, columns, before_image, row_digest }
```

`before_image` is the full PostgreSQL JSONB text and `columns` is the complete
qualified catalog column list. `row_digest` is the independently captured
PostgreSQL digest. The checker does not hash a JavaScript reconstruction and
pretend that it is a PostgreSQL beforeimage. Numeric tokens and full source
objects retain their original text. Sequence values used in review entries are
canonical decimal strings.

The owner-wide evidence includes:

- Exact ID sets for all 612 tasks, 241 links, 69 unlinked candidates and four
  original roots, with full task rows and owned ancestry.
- Full legacy link rows and matching original/current `task.upsert` events,
  including source address, payload, source clock, idempotency key and delivery
  state. The event named by a current link is not relabeled as a creation receipt.
- Existing private pair rows and their `last_seq`, `last_payload`, `effect_seq`,
  suppression and source-deletion state; original mirror, receive and ACK
  receipts where they actually exist.
- Completion hub events, saved completion requests, aliases and reply receipts,
  including the actual outcome recorded by the reviewed completion contract.
- Existing hold decision rows, full owner protection projection, retained
  dependencies, and independently qualified catalog/dependency witnesses.
- Complete source/completion-history coverage assertions and disabled mirror,
  hub and completion access. Unknown or missing history is blocked; it is not
  silently converted to an empty result.

Every link review binds its link ID, task ID, original link event sequence and
latest exact-address source event sequence to a distinct review identity and
reference. Every candidate disposition has its own task ID and review. A held
disposition also binds the existing active hold decision and unchanged task
beforeimage; an unresolved disposition claims no hold.

Unrelated owned hub events and links are retained in a separate evidence bucket;
they cannot hide a source/completion row that belongs in its dedicated bucket.
Other retained relations outside the narrow reviewed allowlist produce
`RETAINED_SCOPE_UNREVIEWED`. The collector preserves those rows and the checker
blocks their unreviewed scope. It does not silently drop them or guess their
primary keys. A future real capture containing such rows needs a separately
reviewed scope extension before it can yield a complete planning handoff.

## Source and completion ordering

The current checked contracts use one hub sequence for source events and
completion replies, while keeping two different pair facts:

- `last_seq` and `last_payload` describe source delivery progress.
- `effect_seq` describes the latest source or completion effect actually applied
  to the mirror.

Completion replies are ordered by `reply_seq`, not the request's `seq` or a
wall-clock timestamp. A later receipt with a `stale`, `removed` or `superseded`
outcome is not automatically a later applied effect. An `unknown` completion
outcome represents source-deletion evidence; an applied/already outcome can
mark the task done. Missing pair or receipt history cannot be filled by taking
the maximum event number or by inspecting the current title/done fields.

D3 retains PostgreSQL bigint values exactly. The currently reviewed checked
route accepts only sequences up to `9007199254740991`. A larger decimal value
is a visible contract blocker, never rounded, truncated or silently admitted.
The deliberately large D2E sequence remains a preservation test case and is not
reused as evidence that the checked mirror route accepts it.

Deletion and suppression history remain distinct. The checker cannot restore a
deleted task, unsuppress a pair, or infer a source identity from matching titles,
nearby creation times or a partial source address.

## Admission remains closed

The reviewed code has no legacy-pair adoption RPC. Its normal receiver creates
new records and records actual receipt history; replaying a delivered legacy
event is not an adoption mechanism. Candidate 21B refuses delivered events
without the original private receive evidence and refuses ACK without the
matching receive/application history.

Candidate 19 also refuses delivery while any tagged task owned by that account
lacks a private mirror pair. An installed preservation hold leaves that task
unpaired. Therefore, individually reviewing or preserving all 69 candidates
does **not** waive the owner-wide admission gate, even if all 241 link mappings
have been reviewed. Any future contract change needs its own explicit design,
review, tests and approval; D3 supplies no exception or bypass.

The four original roots remain intact. Canonical folder selection is a separate
cutover decision; preserving roots or producing a mapping does not choose a
destination, move a task or resolve duplicate folder ambiguity.

## Private offline CLI

Install the repository's locked development dependencies before running the
offline checker. The CLI is separate from the unchanged D2E pilot CLI:

```bash
node access/acceptance/rm-a4d3-reconciliation-cli.mjs \
  --manifest /private/reconciliation-manifest.json \
  --evidence /private/current-evidence.json \
  --output-dir /private/new-reconciliation-review
```

Inputs must be private regular files owned by the current user, with no symlink
or hard-link substitution. The output parent must already be a private directory
and the output directory must be new. Git locations, unsafe paths and overwrites
are rejected. The implementation pins open directory/file descriptors while
checking and writing; stdout and errors do not reveal private IDs or paths.

The CLI performs no network request, SQL, authentication, subprocess execution
or apply step. It accepts at most 64 MiB per input, bounds parsed JSON and limits
the report to 16 MiB. A blocked or incomplete draft still produces a private
review report when the
input and filesystem boundary are safe. Exit 0 means the planning handoff is
complete, exit 2 means the saved report is blocked, and exit 1 means input or
filesystem safety failed. None of these outcomes authorizes execution.

## Disposable qualification

The dedicated D3 runner pins the full Commonplace source tree at the reviewed
commit and refuses drift. It runs the complete companion C3C/D2D/D2E chain,
then the unchanged Roadmap D2D and D2E continuations, then the D3 reconciliation
rehearsal on the same disposable database. It preserves the original signed
runner's host guards, real current-Auth actors, concurrency checks and required
cleanup. Prior phase metadata remains labeled with its original source pins.

The D3 fixture uses a separate synthetic owner and 612/241/69/four inventory.
It captures actual PostgreSQL row text and uses the offline checker against that
evidence. D3 creates no checked pairs, mirror/receive/ACK/completion receipts,
or admission grants. Closed-route negative checks must leave every captured
application row, private ledger, catalog and original folder unchanged.

On that same owner and database, the runner also executes Commonplace #260's
unchanged checked-mode read-only report. All 241 exact link/task/sequence
identities and PostgreSQL link, task and event hashes must agree with the full
capture. Every fixture link remains `MISSING_CHECKED_PAIR_REVIEW`, with zero
unmatched private pairs and all three companion authority flags false. The
companion's summary hashes never substitute for the full private beforeimages
required by the Roadmap planner.

SQL-only checks use PostgreSQL 17 through PGlite and do not claim signed
Auth/PostgREST or concurrency acceptance. The dedicated CI job also runs the
signed local Supabase qualification and verifies cleanup and unchanged
Commonplace sources. Final-head CI is required before manual merge.

The collector and its complete database hashes are bounded synthetic test
instrumentation. They are not a qualified production collector, a production
locking plan or approval to read another app's live data. The real read/capture
scope remains an independent gate.

Reproduce the focused offline checks from the repository root:

```bash
node --test access/tests/reconciliation-plan.test.mjs access/tests/reconciliation-cli.test.mjs
```

Reproduce the full SQL-only continuation with a clean Commonplace checkout at
the exact D3 pin and its locked dependencies installed:

```bash
RM_A4D3_COMMONPLACE_ROOT=/absolute/path/to/pinned-commonplace \
RM_A4D3_SERVER_REQUIRED=1 \
node --experimental-strip-types --test access/tests/recovery-reconciliation-server.test.mjs
```

The signed local run additionally requires Docker and the pinned local Supabase
CLI used by `.github/workflows/recovery-reconciliation.yml`:

```bash
node --experimental-strip-types access/acceptance/rm-a4d3-server.mjs \
  --signed /absolute/path/to/pinned-commonplace
```

The signed runner refuses hosted credentials and nonlocal destinations. It
creates and removes its own disposable stack; a cleanup failure fails the run.
The older D2D/D2E dedicated workflows and the complete session staging/browser
workflow remain separate merge gates.

## Real-data gates that remain open

No fresh hosted inspection or production operation is authorized by this
repository phase. The actual owner-wide handoff still needs a separately
approved current capture, full row/dependency/catalog evidence, all 241 exact
link reviews and all 69 individual dispositions. Historical count summaries and
the prior A1 draft do not substitute for those inputs.

The original D2E A1 preservation pilot remains blocked pending fresh evidence,
private exact operator review and explicit operation approval. D3 does not
execute that pilot or reuse its incomplete draft as current owner-wide evidence.

Any subsequent real inspection, schema/permission change, private hold/release,
pair adoption, receipt handling, cleanup, folder change, installation, deployment
or activation requires its separately reviewed scope and explicit authorization.
Roadmap PR #32, Commonplace Excel/EA-5/G0 and unrelated application work are
outside this phase.

## Pending phases

| Phase | Remaining work |
| --- | --- |
| RM-A4D2E real pilot | Approved current evidence, exact private operator review and separately approved operation; no real pilot has run. |
| RM-A4D3 real reconciliation | Current private owner-wide evidence, 241 exact mappings, 69 individual dispositions, historical gaps and admission-contract review; no real pair adoption has run. |
| RM-A5A | Corrected production client preparation, ordinary operations, account isolation, offline recovery and stale-client containment. |
| RM-A5B | Coordinated prerequisite, folder-selection, writer, SQL and installation-readiness review; explicit cutover approval. |
| RM-A5C | Only specifically approved recovery, installation and deployment operations, in their reviewed order. |
| RM-A6 | Desktop, Android and iPad acceptance of one new exact source/task/link identity through refresh and retries. |
| RM-A7 | Exact completion roundtrip, reminders, account isolation and final GO/NO-GO; handoff to Weekly Focus. |

After this repository preparation is manually merged, the next repository phase
is RM-A5A. That work does not waive the unresolved D2E/D3 evidence or operation
gates, and it cannot activate the mirror route.
