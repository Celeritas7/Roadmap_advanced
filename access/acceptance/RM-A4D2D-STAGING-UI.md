# RM-A4D2D — staging recovery inventory and action guards

This is the Roadmap client phase following Commonplace PR #257 / C3C. It uses
the existing, unqualified owner projection and the existing checked writers in
an isolated loopback copy. Production remains **NO-GO**. Nothing in the UI,
export, tests or a successful disposable run authorizes a production recovery,
pair admission, folder change, cutover or activation.

## Read contract and visible inventory

The generated App calls `ga_roadmap_recovery_hold_projection()` with no arguments.
Only `{owner_id, qualified:false, revision, records}` is accepted. Every record
must contain exactly `{task_id, state, row_digest}`. The four allowed states are
`held`, `unresolved`, `conflict` and `paired-review-required`; all remain protected.
The inventory calls `held` **Preserved** and keeps the other states distinct.
It always says **Not qualified for recovery**.

The client rejects extra/private fields, duplicate or foreign IDs, unknown
states, malformed fingerprints, a missing/incomplete response and `qualified=true`.
The revision is an opaque SHA-256 snapshot identifier, never a timestamp,
monotonic sequence, admission credential or writer parameter. A revision
reused with contradictory normalized contents fails closed. The client does
not reconstruct the PostgreSQL full-row digest from its smaller task view.

Labels come only from a verified current-owner task read. The complete task
tree is checked against PostgREST's exact count; a truncated result, omitted
parent, cycle or foreign row cannot support actions. This bounded preview
accepts at most 1,000 task rows in a complete read. The projection must cover
every loaded mirror-tagged row and may not name a missing task. Related logs,
sessions, resources and comparison rows are the verified rows loaded by the
existing readers, not a claim to complete retained history. An indirect ID
missing from those readers is unavailable and cannot authorize an action.

Task IDs, titles, tags, folders, history and saved requests remain in their
original stores. The read-only inventory includes every returned protected
record. Its export contains only the validated public projection, including
all four states; private decisions, before-images, source addresses, titles,
credentials and approval flags are not included. Export rechecks current
identity and evidence at the click, rather than using an earlier render.

## Action and account boundaries

`prepare-recovery-holds.mjs` modifies only the ignored generated staging copy.
The actual App arms the policy before mounting. Guards run below the visual
controls, before a new durable request or optimistic change, and again in the
Supabase fetch transport. They are additional client safeguards; the server's
independent RLS, admission, history and hold fences remain authoritative.

Known ordinary native actions retain their original checked RPCs, request IDs,
versions and payload contracts. Protected targets, mixed batches, protected
descendants, protected destination ancestry and indirect references are refused.
The client does not guess a task from a title, slash key or partial source
address. Capture destinations resolved by name and opaque shared, reminder,
mirror, study-report and publication targets remain unavailable in this bounded
preview. Legacy direct table writes have no fallback. Existing candidate-only
fixtures still test their original contracts separately; the actual-App test
proves that the D policy is installed and cannot be disabled at runtime.

An owner epoch retires an old view immediately, including A→B→A switches. Read
and refresh generations reject late/out-of-order responses. A token change,
offline event, storage event or changed local data invalidates current evidence.
Reconnect does not replay pending work. Refresh reads a new owned view before
requesting the projection. A delayed initial session read cannot rebind an old
owner, and a failed refresh cannot leave the previous ready projection usable.
The transport requires the current owner's captured bearer token and rechecks
its proof before returning a response to the existing writer controller.

An ordinary record absent from the projection is not independently authorized:
it must be in the complete owned task view, pass the client gate and still
satisfy its unchanged checked server endpoint. A hold committed after the client
read can therefore refuse the write on the server. No `p_hold_revision` is added
to existing RPCs, and no old pending request is rewritten to fit a newer view.

## Completion after prior deletion

The exact first-reconciliation refusal
`42501 / RM_HOLD_INDIRECT_TARGET_UNAVAILABLE` produces **Review required**.
The reason is held only in memory, bound to the current owner epoch and the
exact original serialized request. It does not change the persisted completion
format or the existing AK-only `blocked` field. The request ID, task ID,
suggestion ID and raw saved bytes remain intact.

Automatic polling skips a request with current review evidence. **Check saved
reply** explicitly checks its original request without publishing. The narrow
retained-history transport boundary permits only the existing recovery,
matching saved prepare, and reconciliation endpoints. It cannot publish a new
effect or authorize a task action. A generic permission refusal is distinct
from this specific deleted-target case. Late responses, another owner or
altered saved bytes cannot carry this review reason forward.

A previously recorded terminal completion may still be confirmed from its
checked retained receipt and acknowledged. A missing task alone never creates
a synthetic `removed`, success, acknowledgement, receipt or resurrection.

## Evidence and reproduction

Run the ordinary staging workflow plus the new tests:

```sh
npm ci --ignore-scripts
node --experimental-strip-types --test access/tests/*.test.mjs
node access/prepare-staging.mjs --fixture
npx tsc --noEmit --project .staging/session-fixture/tsconfig.json
npx vite build .staging/session-fixture --config .staging/session-fixture/vite.config.ts
npx playwright install chromium
node --experimental-strip-types --test access/tests/*.browser.mjs
```

`recovery-hold-projection.test.mjs` exercises the exact public shape, owner and
generation handling, descendants, indirect IDs, existing queue-byte retention,
ordinary checked calls and the narrow retained-completion boundary.
`completion-review.test.mjs` verifies the exact refusal without altering the
stored contract. Browser regressions render the actual components and generated
App, use real browser storage and fetch, and cover hostile text, minimal export,
mobile/desktop layout, account changes, stale/offline evidence, pre-queue
refusals and an ordinary edit through the original checked RPC.

The companion Commonplace D acceptance copies the exact pure controller bytes
and pins their reviewed Roadmap commit. It runs the complete C3C installation,
then exercises the controller against real local Auth and signed PostgREST.
Its ordinary edit, zero-transport protected cases and newly committed hold
prove the client and server guards together. The final exact server catalog
check still runs after those actions. React browser responses are synthetic;
the signed server bridge is separate evidence, not a claim that a mocked DOM
test reached a real database. SQL-only PGlite evidence explicitly does not
claim signed or concurrent acceptance.

Exact final commit CI links belong in the PR evidence. No existing security or
browser check is disabled. Deployment configuration and deployed `src/` and
`public/` source bytes remain unchanged. Roadmap draft PR #32 is untouched.

## Next boundary

After both D changes pass at their exact final heads and are merged by the
owner, RM-A4D3 remains separate: reconcile the 241 authoritative legacy links
with actual evidence and individual dispositions. The 69 unresolved records
and all four production folders remain preserved. No new identity, duplicate
cleanup, automatic conversion, hosted inspection or production recovery is
authorized by this phase. Remaining RM-A5A/B/C, RM-A6 and RM-A7 are carried
forward; this staging result does not close them.
