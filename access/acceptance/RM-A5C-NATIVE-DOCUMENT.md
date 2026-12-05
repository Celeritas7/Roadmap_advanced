# RM-A5C — Native App document lifecycle

Continue merged #70 at `43433896c1e28ed969dd5e8695a907d7282710db`. Its signed integration and all nine
PR checks passed, including atomic batch rollback, session-owner checks,
confirmed daily resets and the 32-table restore.

Compose the actual copied main/App/Plan UI with the already qualified #70
native safety adapter. Pin all original source bytes. This candidate
replaces the Boolean, initialize-once account assumption with one immutable
signed identity per document. The actual App reads tasks, logs, resources,
settings, sessions and both comparison collections before displaying the
ready native view. Reads and writes are bounded to the original signed
loopback transport. A different owner, logout, anonymous event, changed
credential, offline event, pagehide or relevant Auth storage change retires
the document. Retire outstanding request leases, remove native minute/focus
loops, clear only in-memory account collections and close the old view.
A delayed reply or obsolete initial Auth observation cannot rehydrate it.
Only an explicit fresh document starts another owner. No automatic replay
or removal of saved browser queues.

The actual Plan uses the confirmed #70 patch for single task edits and
ordinary checkbox changes too. If a later manual session update fails,
do not pretend the already committed task transaction was undone.
Capture does not automatically repeat a potentially committed insert.
Cross-app completion, suggestion, old hub dispatch, reminder and provider
calls stay held, not silently activated by the App bootstrap.

The test extends the same disposable PostgreSQL/PostgREST stack, after
all unchanged #69 and #70 before/after controls. Two signed synthetic
identities exercise the real built App, deliberately delayed initial
read, committed edit with delayed reply, loop retirement and explicit
reload. Byte-for-byte storage sentinels stand for the legacy and reviewed
queues. No actual private records or Auth tokens are used; the existing
fresh-cluster restore follows. Root runtime source remains unchanged.

## Limits

This is a bounded native App candidate with synthetic Auth observations,
not a claim of live Supabase session revocation or full UI readiness.
Conservative reload on token rotation and offline/BFCache events is a
candidate design decision; no silent reauthentication is attempted.
Network abort cannot undo a committed server transaction. Old writes
that genuinely committed are retained under the old owner. Native
delete/compare zero-row semantics, remaining optimistic single-row and
split ledger/capture effects, complete application route qualification,
trusted source admission and the checked stream's integration into this
App remain open. Do not substitute this fixture for a production installer
or a hosted approval. No hosted read, write, deployment, new pair, receipt
creation, cleanup or activation. Preserve all 241 links, 69 unresolved
candidates, four reviewed roots and original A1 records. A5C continues;
A6 physical devices and A7 completion/reminder integration remain unchanged.
Production NO-GO.
