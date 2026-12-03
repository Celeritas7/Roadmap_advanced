# RM-A4D2D — Roadmap recovery-hold staging integration

**Scope: an isolated, disposable review of the actual prepared Roadmap client. Production activation remains NO-GO.**

This phase follows the merged Roadmap preparation at `f6218dec35f714f6f2eaa7909c526343f646615e`
and the Commonplace server qualification at
[`f6b13af844d612cd69bed29e5bdf420b0dba270b`](https://github.com/Celeritas7/Commonplace/commit/f6b13af844d612cd69bed29e5bdf420b0dba270b),
including Commonplace #257. It adds recovery protection to a separate copy of
the prepared application, with client, browser and complete server qualification
gates. It does not change the reviewed SQL candidates or install them anywhere.

## Preserved scope

The real inventory remains **241 authoritative legacy links, 69 unlinked
candidates and four original root folders**. Legacy links do not establish
checked-pair admission. No real record, ID, title, metadata, queue, rejected work,
receipt, audit history or folder is changed by this phase. Tests use synthetic
records and disposable databases only. The original A1 Sync Test remains the
future separately approved pilot; the other 68 candidates remain untouched.

There is no hosted inspection, SQL installation, permission change, hold or
release, pair admission, deduplication, folder move, schedule or activation.
Candidate 21B continues to replace candidate 21; this change neither edits
reviewed SQL nor installs both. Unrelated Excel/G0 work and Roadmap PR #32 are
outside the change. Root `src/`, `public/`, package dependencies, auth keys and
the Pages deployment workflow remain unchanged.

## Separate copied application

Run `node access/prepare-recovery-holds.mjs --fixture` to produce
`.staging/recovery-hold-fixture`. The builder first verifies the existing source
baseline through `prepare-staging.mjs`, then decorates the actual copied
store, contracts, task components and selectors. It uses a private temporary
source directory so it never replaces `.staging/session-fixture`.

The output has only the loopback backend `http://127.0.0.1:54321`, a dummy
publishable key and the existing isolated fixture auth key. It inherits no
`.env` files or hosted credentials. The CLI accepts only `--fixture`.
Symlinked output boundaries and baseline drift are refused before replacing
existing output. `RECOVERY-HOLD-STAGING.json` records source hashes and keeps
`synthetic: true`, `deploy: false` and `productionQualified: false`.

Automatic hub consumption, suggestion startup and reminder feeds remain off.
The existing Pages workflow ignores these preparation-only paths. A merge of
this change does not publish the recovery copy or activate a production caller.

## Projection and owner contract

The client reads `ga_roadmap_recovery_hold_projection({})` through the captured
account token. The exact response has `owner_id`, `qualified: false`, an opaque
64-character lowercase hexadecimal `revision`, and `records` containing only
`task_id`, `state` and `row_digest`. Extra, missing, duplicate, foreign or malformed
values fail closed. No JavaScript hash of a reduced task object substitutes for
the server's digest of the full PostgreSQL row.

The server returns protected inventory, not an ordinary-task allowlist:

| Projection state | Display | D2D behavior |
| --- | --- | --- |
| `held` | Preserved — read-only | Keep the exact row and evidence. |
| `unresolved` | Unresolved — review required | Keep the original identity for individual review. |
| `conflict` | Conflict — review required | Preserve conflicting evidence and saved work. |
| `paired-review-required` | Linked — review required | A legacy link grants no mirror or native-write permission. |

An absent task is presented as ordinary only after a successful current-owner
projection and complete owned task graph validate together. Every projected ID
must be loaded; every `wf`, `orphaned` or `wf-orphan` row must be projected. This
also protects an active hold on a task without those tags. Duplicate IDs, foreign
owners, missing parents and cycles make all visible records read-only.

Task loading is explicitly owner-filtered, token-bound, paginated and bounded at
20,000 records. Evidence expires after at most 30 seconds and cannot be revived
by reconnecting or moving the clock backwards. Offline use, account transitions,
page departure, visibility changes, failed reads and late responses invalidate
it. A changed account hides the previous account's application view and requires
reload; it does not delete or adopt its stored work.

The projection revision identifies a snapshot. It is neither monotonic nor an
authorization token and may repeat after a separate hold release. Every checked
write still depends on the current confirmed identity, server owner lock,
candidate contract, permission checks and server-side hold enforcement.

## Presentation and guarded actions

The recovery panel shows literal titles, separate state labels and current
native/protected counts. Stale or offline evidence removes actionable counts
while retaining the current account's complete readable inventory. Another
account cannot recover the old panel by delivering a late response. Expanding
and collapsing a preserved folder is a local view action, including offline;
it does not save its `expanded` field. Protected rows are excluded from actionable
progress and next-task suggestions, but are not filtered out of the retained tree.

| Surface | Recovery-copy behavior |
| --- | --- |
| Native metadata, daily actions, logs and checked task creation | Validate exact targets before preparing durable work, before sending and after the response. |
| Checked moves/deletions | Include affected descendants, existing parents and destinations. Refuse an entire mixed selection before a new queue or optimistic update. |
| Comparisons/imports | Resolve the old and proposed task association and recheck the authoritative returned association before original contracts can clear their pending entry. |
| Study reports/ACK | Bind the saved sequence and exact task; preserve the saved bytes across protection reads; recheck returned task/session identities. |
| Native coupled publication | Retain the exact reviewed snapshot and proposal; recheck protection inside preparation/confirmation Web Locks and before the checked RPC. |
| Retained completion recovery | Permit only checking the exact original saved intent with publication disabled. Server history decides whether it is recorded removal or blocked review. |
| Mirror/source admission, incoming suggestion answers, generic shared writes and arbitrary hub outbox sends | Closed pending separately reviewed identity/admission. Existing work stays readable and retained. |
| Legacy non-daily checkbox writes, direct resources/log deletion, direct suggestion closure, seeding and reminders | Paused in this preservation preview. No direct task/suggestion write fallback. |
| Ordinary account settings | Existing preference path remains separate from task mutation. |

The decorators preserve the existing validators, receipts and exact-intent
storage. RPC data and original run intents are copied before awaits so caller
mutation cannot retarget them. Confirmation checks bind an immutable original
intent and exact returned result. Confirmed native deletion may acknowledge only
the exact missing IDs in its original checked receipt; surviving parents,
returned rows and current protection still validate. This prevents a successful
ordinary deletion from becoming an unfinishable retry without weakening a
protected deletion refusal.

Discard, rebase and rejected-history cleanup are blocked in these copied
controllers, with discard/rebase controls disabled. A blocked or uncertain
request remains stored; a changed owner, new hold, changed saved bytes or missing
verification never clears it. `recoveryInventoryExport()` returns the full
current-account task inventory and protection view without dropping protected
rows. It is an inventory snapshot, not a backup of all queues or server history.

## Exact deleted-target completion outcome

`42501 / RM_HOLD_INDIRECT_TARGET_UNAVAILABLE` is displayed as:

> Blocked — review required. Original completion request and evidence remain saved; no receipt was recorded.

The first completion attempted after its original task was deleted remains
open and blocked, including after reload and retry. No task is recreated, no
publication is sent, and no fake success or ACK replaces the refusal. A separate
test fixture represents completion history genuinely recorded before deletion;
its retained `removed` result may complete exact recovery without resurrection.
The blocked fixture is never converted into that successful history.

Expected hold failures require exact code/message matches. Unrelated transport,
schema, deadlock or serialization errors do not count as successful hold refusals.

## Qualification and commands

Client tests run the actual copied store, SDK transport, recovery components and
DOM against synthetic loopback responses. They cover protected direct/indirect
actions, mixed batches, descendants, destinations, positive ordinary edits and
deletion, stale/offline evidence, late owners, exact queue bytes and both separate
completion outcomes. Isolation tests inspect generated configuration and direct
table-write paths, source preservation, baseline drift and symlink refusal.

The server runner requires the exact Commonplace commit above and verifies
pinned Git blob hashes of the original full-stack harness, C3C qualification,
acceptance fixture and dependency lockfile. It runs the complete original C3C
qualification, then ten D2D groups on that same database. The continuation uses
the real staged edit/log/completion contracts and protection controller. It
checks positive native operations, protected/stale refusals, #257 current-identity
behavior, C2 blocked completion, retained queues, the unchanged catalog, every
original C3C row and all four original root folders.

```sh
npm ci --ignore-scripts
node --experimental-strip-types --test access/tests/*.test.mjs
node access/prepare-recovery-holds.mjs --fixture
npx tsc --noEmit --project .staging/recovery-hold-fixture/tsconfig.json
npx vite build .staging/recovery-hold-fixture --config .staging/recovery-hold-fixture/vite.config.ts
npx playwright install chromium
node --experimental-strip-types --test access/tests/*.browser.mjs
```

For server qualification, use the separately pinned Commonplace checkout with
its locked `platform` dependencies installed:

```sh
RM_A4D2D_COMMONPLACE_ROOT=../Commonplace RM_A4D2D_SERVER_REQUIRED=1 \
  node --experimental-strip-types --test access/tests/recovery-hold-server.test.mjs
node --experimental-strip-types access/acceptance/rm-a4d2d-server.mjs --signed ../Commonplace
```

The signed command requires local Docker and Supabase CLI **3.3.0**. CI pins that
CLI and Node 22. It adds only a continuation import/callback and an accurate
combined summary label to a temporary copy of the pinned full-stack runner;
all original signed identity, concurrency, source checks and disposable cleanup
remain. A test reverses those declared additions and requires byte-exact recovery
of the original harness. The temporary file is removed afterward.

SQL-only PostgreSQL/PGlite success reports `disposableAccepted: false`. Only the
complete signed disposable run can report that test acceptance as true.
**Both modes retain `productionQualified: false` and `projectionQualified: false`.**
Browser mocks, SQL-role tests and signed server tests provide complementary
evidence; none is a deployed caller or physical-device acceptance result.

The final PR head must pass the original session-staging regressions, both
staging builds and the dedicated signed C3C + D2D workflow before manual merge.
The next separately scoped phase is **RM-A4D2E**, followed by A4D3 and the later
A5/A6/A7 gates. This phase does not approve the original pilot or any production
hold, release, enrollment, installation or activation.
