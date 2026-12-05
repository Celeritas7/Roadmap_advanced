# RM-A5C — Native callers and legacy writer containment

Continue merged #68 at `f823e57fa65a0975983260246752f1d3bd8021df`.
The objective remains duplicate Weekly Focus mirror prevention with preserved
task/link identities and recoverable device work. This is one combined A5C
qualification of existing callers, not a new top-level phase, a broad native
writer migration, or a deployment candidate.

## What this adds

The previous signed minimum fixture qualified the checked receiver, normal
read-only Plan display and synthetic logical restoration. It did not contain
all the collections or legacy RPCs used by the actual application. A missing
route cannot establish that an old writer is safely rejected.

This additional fixture loads reviewed, pinned source for the missing native
collections and legacy caller routes. It then runs the unchanged Roadmap data
adapters through the actual Supabase SDK against PostgreSQL 17.6 / PostgREST
12.2.3. The old `rmHub` and public Akatsuki browser scripts also use this real
signed API. Only disposable connection configuration and the SDK's REST base
path are adapted. Successful database replies are not substituted.

Browser qualification serves the built artifacts through a static preview.
This excludes Vite's development reconnect/reload client from deliberate
offline and account-switch scenarios. The acceptance assertions remain the
same, with bounded console/resource diagnostics for bootstrap failures.

The original native source, public browser scripts, minimum fence/receiver,
previous acceptance scenarios and deployment workflow stay intact. The existing
minimum runner has a separate opt-in extension; its previous commands retain
their previous scenarios. The combined extension runs before the existing
client/recovery exercise, so the subsequent full fixture dump and fresh-cluster
restore include the additional catalog, rows, grants and sequences.

## Scope of compatibility

| Surface | Evidence required by this fixture | What it does not establish |
|---|---|---|
| Tasks, logs, settings, resources, sessions, comparisons, comparison items, role locations | Exact existing SDK read shapes and owner-scoped results against populated collections | Complete App boot, every historical row shape or hosted catalog compatibility |
| Ordinary native task operations | Create, update, completion state, reorder and deletion with real server readback | Idempotent native creation or atomicity across separate HTTP requests |
| Ancillary native operations | Existing log, resource, settings, comparison and session caller behavior | Replacement contracts or modernization of those features |
| Old mirror delivery | Actual old browser writes meet the fence; a new fixture dispatch hold also withholds protected events and replies | Universal rejection of arbitrary clients or privileged DDL |
| Old pending device work | Actual no-change callback loss is reproduced with a synthetic pending entry, then prevented by the dispatch hold; valid refused outbox bytes remain saved | Recovery of an unknown real device queue or completion roundtrip approval |
| Checked delivery | Existing signed same-source identity, receive/readback/ACK and lost-reply recovery still run | Automatic source eligibility or admission of legacy links |
| Recovery | Full extended synthetic database and role witness restored into a fresh cluster | Real Supabase Auth/Storage/provider restoration or a private production backup |

Ancillary operations are exercised to establish that the narrow fence does
not require a blanket replacement of ordinary features. They are not silently
disabled to make the mirror test pass. The old browser exercise is a bounded
stream/reply/outbox slice with its real dependencies; it is not an assertion
that every background application capability is ready for deployment.

## Close the old no-change callback gap

A database mutation fence alone is insufficient for the old consumer. Its
`onTask` can clear a pending completion when an incoming `done:true` task
already matches local/server state, then encounter a refused legacy ACK.
The reply consumer can likewise clear pending work without issuing a task
update when the local task is already complete. These paths do not need a
successful protected database mutation to alter browser storage.

The browser test reproduces the first path with a separately created synthetic
pending entry while retaining the original saved completion entry. After that
negative control, it quiesces the old polling slice and installs a guarded
**disposable dispatch hold**. This modifies only the two exact existing read
routines: legacy consume omits Weekly Focus to Roadmap `task.upsert` events,
and legacy replies omits Roadmap to Weekly Focus completion/skip replies.
The predicates run before ordering and limit. Signed limit-one positive
controls prove that an earlier held row cannot starve unrelated traffic.

The installer verifies the original function bodies and metadata before
changing them, then verifies that signatures, execution mode, owners and ACLs
remain unchanged. It adds no elevated helper route or legacy receiver bypass.
All original source files remain pinned; this narrow, explicit adaptation is
separate from the baseline old-route comparison. The checked stream, receive,
snapshot and ACK APIs remain available, demonstrated by another fresh source
delivered after the hold is installed.

An old response already in flight cannot be recalled by changing a function.
A real cutover therefore still requires a reviewed quiescence and caller
transition procedure. The old SDK's unowned storage namespace and its existing
contract-invalid queue handling are not repaired by this fixture. The test
restores only its own synthetic comparison entry to compare held behavior;
it does not propose rewriting or clearing an unknown real device queue.

## Exact source and fixture boundaries

Commonplace stays pinned at
`d11e95ea77c42dfb2ef7e83ae17d1e4f3e387e8a`. Additional original Akatsuki
protocol definitions are pinned at
`902a6670676db8ae1cad282cb81f1ad83373038c`. Loaders verify the reviewed
source bytes and mechanically extracted definitions. They refuse source drift
instead of silently substituting moving `main` or a new RPC implementation.

The underlying records remain synthetic. In particular, the legacy tag view's
Weekly Focus storage dependency is a declared minimal synthetic read fixture;
it is not a complete Weekly Focus schema or independent real source evidence.
The synthetic completed reply used to test the old reply consumer is seeded
before installing the fixture fence and retained unchanged. It is never used
as a newly fabricated receive/ACK receipt or authority to adopt a legacy pair.

All connections use random credentials and the owned loopback fixture. There
is no hosted target option, private input archive, production installer or
automatic external action. Source repositories and original fixture inputs
are checked for modification at the end of CI.

## Caller limits that remain visible

Passing this qualification does **not** set `fullApplicationQualified` or
`productionQualified` to true. The examined legacy callers have concrete
limitations that a coordinated application candidate must resolve:

- `sync.reorderTasks` and the store's metadata batch use separate requests.
  An ordinary sibling can commit while a protected sibling is rejected.
  The store's reorder failure restores its prior local array without a fresh
  read, so that display can diverge from the database. A multi-row single SQL
  statement has different rollback semantics and is tested separately.
- The legacy daily reset optimistically clears local completion state and
  catches an update rejection without restoring or re-reading that task.
- The pinned legacy `roadmap_start_session` definer lacks a task-owner check.
  Its id-only foreign key permits a caller-owned session association with a
  known task belonging to another owner. The legacy completion routine has
  an owner check. These are observations of the pinned disposable source,
  not a new claim about a currently deployed hosted routine.
- Existing native RLS checks the owner ID. It does not add the checked
  receiver's confirmed, non-anonymous account admission rule. Caller
  compatibility is not equivalence of those authorization policies.
- Existing ordinary capture/creation does not acquire checked mirror
  identity or safe lost-response retry semantics merely by passing native
  CRUD. General native modernization remains deferred unless needed for
  the agreed mirror cutover.

The minimum fence still intentionally refuses protected root changes, old
mirror mutation and unsupported mirror completion effects. It does not
provide universal closure against superuser DDL, trigger disabling, role
changes, unknown definer routines or an unreviewed actual catalog.

## Reproduce

```sh
npm ci --ignore-scripts
npx playwright install --with-deps chromium
RM_A5C_COMMONPLACE_ROOT=/path/to/exact/Commonplace \
RM_A5C_AKATSUKI_ROOT=/path/to/exact/Akatsuki \
node --experimental-strip-types access/minimum-enabled/signed-acceptance.mjs --fixture --client-recovery --caller-compatibility
node access/focused-cutover/pins.mjs --review-only
```

Docker is required for the signed integration. The workflow reports the
actual observed caller and preservation results, then runs the preceding
client and restore qualification. Check every final-head CI result before
manual merge; this document does not declare success in advance.

## Remaining boundary

A5C still requires a coordinated compatible application candidate, closure
of the exact installed old/offline/indirect writer routes, independent real
source/root eligibility, a privately retained complete backup with tested
restoration, exact reviewed installation/recovery bytes, and separate owner
authorization before any hosted action. Do not reopen unsafe old writers,
clear browser storage, replay unknown requests or manufacture historical
receipts as recovery.

A6 remains physical PC/Android/iPad acceptance after compatible installation
and deployment authorization. A7 remains Weekly Focus/Akatsuki completion and
reminder integration. Preserve all 241 authoritative links, 69 unresolved
candidates, four reviewed roots and original A1 records. Production remains
**NO-GO**; no new hosted read, write, grant, admission, cleanup, deployment,
activation or expenditure is authorized by this repository qualification.
