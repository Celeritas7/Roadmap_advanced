# RM-A4D2 — Non-destructive recovery and rollback rehearsal

**Fixture only. Production NO-GO. Not a migration, production SQL, cleanup instruction, pair seed or receiver exemption.**

## Verified baseline and design decision

Roadmap #50 merged at `99a077e9ba727a337e5e70ea8290c44f5e8c2f1c`; Commonplace #238
merged at `56bd65efedd06513285d3aa492cef18671d84824`. The coordinated approved
RM-A4D1 read-only reports matched 69 candidate UUIDs and 241 legacy authoritative links.
There are 26 stronger correlations (including the directly observed original test case),
28 multi-source and 15 other unresolved cases. Commonplace found no exact historical
suggestion association for any of the 69. The original case has unusually strong direct
observation and historical evidence but no immutable independent creation receipt.
No candidate is cleared for automatic recovery. Retain every row, all 241 links and
all four root folders; the two older canonical destinations are a planning decision.

Do not remove mirror tags as a shortcut. Legacy rmHub.ts blob
`e36a8fe253aa14c62741949ae171a780c1e520b5` uses wf tags and in-memory address maps;
suggester.ts blob `9469f389589769f01cbd1d9d9df024011459f6d9` treats unlinked
non-wf rows as native tasks. Retagging can make a mirror actionable as a native task.
Parked/orphan tags are not sufficient protection; the checked receiver still scans
wf/orphaned/wf-orphan. Candidate 19 blob `aa67457e2234a95e636bca466d5ac7eba9ade116`
blocks all owned unpaired mirror-tagged rows. 21B
`7db520fbf97629ae2981243d2924e752517d8ab2` does not provide a recovery hold mechanism.
Never fabricate a private pair, receipt, completion sequence or source address to bypass it.

Preferred **design proposal**: preserve the complete original task row, tags, timestamps,
ID and parent; maintain separate exact-owner/task review-hold evidence. A hold is a
preservation decision, not identity proof and not an authoritative pair. No automatic
hold based on title or timestamp alone. The initial pilot is only the directly observed
original case, after a fresh exact-ID manifest and explicit separate approval. The other
68 remain untouched. Do not auto-admit any of the 26 or bulk mark the 43 unresolved.

## Disposable rehearsal (this PR)

A named PostgreSQL 17 fixture (`roadmap_recovery_fixture`) contains 612 owned task/group
rows, 241 exact legacy links, 69 unlinked tagged tasks, four roots, unrelated history,
and a foreign-owner sentinel. These are synthetic counts/identities, not copies of live data.
Scripts under fixtures/ intentionally cannot be used as a General_apps migration.
The separate fixture-only hold table captures the complete before image and candidate and
protected-state fingerprints, anchor/link/sequence/full opaque address and review-only reason.
No production credentials, IDs, titles or row images are committed. There is no production
API, runtime change, permission change, schema proposal applied to a real database or admission.

The rehearsal uses an owner advisory lock and broad table locks on the disposable instance.
It rechecks the exact owner, original anchor, target, link, delivered no-reply event and clock,
full source JSON, uniqueness, history/variant and pending markers, candidate metadata, parent,
known dependencies (including foreign references), catalog FK fingerprint, inventory counts
and frozen evidence hashes. It writes only the synthetic hold marker and verifies the entire
fixture protected snapshot is unchanged. It proves transactional abort, commit of the separate
marker, refusal of stale/foreign releases, and a guarded marker-only inverse. It verifies the
same 612 owned rows, 69 unlinked rows, 241 links and four roots before/after, with unrelated
history intact. The hold is not a real checked-receiver exemption: all 69 remain tagged/unpaired
and admission remains disabled. The full-database fixture fingerprint and locks are test
mechanisms, not a production locking or backup strategy.

## Future exact-ID recovery manifest and execution boundary

Before a live pilot, obtain separate authorization for a narrowly scoped fresh read-only
verification. Privately pin owner, original two task UUIDs, exact link UUID, delivered sequence,
complete source JSON, expected candidate/anchor/parent state, all known dependencies and
catalog/writer fingerprints; obtain an explicit user-approved preservation disposition for that
specific candidate. Preserve evidence and complete before image in a controlled private location.
Hash evidence detects drift but is not backup; never commit private manifest values to Git.
The earlier compact RM-A4D1 projection has task fingerprints and exact links but is not a
complete recovery snapshot, and original per-ID A4B classifications remain unavailable.

A later implementation must separately qualify a real private hold schema, RLS/privileges,
owner isolation, concurrency against legacy/stale/offline clients and checked writers,
receiver admission behavior, and every consumer of task tags/identities (suggestion, completion,
editing, movement, deletion, study, reminders, publication, offline queues, exports and counts).
A reviewed hold must never act as an ordinary task or create synthetic historical authority.
An unresolved source must not be silently assigned to a pair or exempted to make activation
appear ready. Retaining an unresolved row unchanged may continue to block the checked receiver;
the later design needs an explicitly approved, fail-closed treatment for that state.
No exemption, pair admission, or production client changes are implemented here.

Before any future operation: verify full writer isolation and reviewed lock ordering,
scope and known/unknown dependency coverage, exact precondition fingerprints under the same
transaction, and the absence of concurrent relevant activity. Unknown JSON references, external
systems and local device queues are not ruled out by the fixture. Abort on any mismatch or
unreviewed trigger/FK. A real hold requires approval of its exact SQL and inverse, then verify
all original task rows and links remain intact. A release must not overwrite later activity,
reopen unsafe legacy writers, fabricate receipts, or restore data from a stale hash alone.
Do not auto-release a hold after drift; stop for review. Keep activation disabled until
RM-A4D3, RM-A5A/B/C and cross-device acceptance pass.

The fixture is not a production-ready recovery operation; the later actual integration and
private manifest are blockers. No further hosted inspection or write is authorized by this
PR or its merge. Manual merge after both exact-head CI checks; coordinate with Commonplace
only for the later bounded receiver/guard design.
