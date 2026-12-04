# Roadmap session and comparison access preparation

This is an opt-in **synthetic staging preview**, coordinated with Commonplace G0
candidates 08/10. It does not install SQL, deploy the app, enroll learners or resume
the deferred restoration work. Root `src/`, public assets, existing auth storage,
local preferences and saved study data are unchanged.

Daily tasks currently save the checkbox and session in separate requests. The
staged client uses one atomic RPC and retains an original-account, original-day
retry before sending it. Permission denial, pause, missing/invalid acknowledgement
or connection loss never becomes a success. Retry reuses its original request;
multiple clicks share a pending call. A late acknowledgement cannot cross an
account change. A saved retry can be explicitly discarded without undoing any
server write that may already have committed.

The recovery component exposes pending starts/daily changes. Launching a study
resource remains possible when recording its start fails, with a visible warning
and a saved retry. The launch handshake and pending request use the same day.
An account switch hides the old app view and asks for a safe reload. No website
data is cleared; each account's pending actions stay available to that account.
Other editors and the hub keep their separate rollout/acceptance requirements.

The comparison preview adds acknowledged weights/picks, version-checked saves,
and durable account-owned retries. The actual dialog exposes retry, refresh and
explicit discard controls. Conflicting changes stay saved for review; no newer
server version is silently adopted for retry. A failed save does not roll back
the entire comparisons array, and late refreshes cannot overwrite a newer save.
One owner-filtered embedded query reads comparisons and items together. Account
generations reject late responses and preserve the original account's retry.

Commonplace candidate 10 requires 01/03/09. Its comparison edit and private
before/after receipt commit together; replay rechecks access and returns current
owned records. The unchanged legacy importer/direct writes retain separate
replacement/retry and stale-edit requirements. This preview does not certify
them or create an app-admission allowlist.

With Node 22:

```sh
npm ci --ignore-scripts
node --experimental-strip-types --test access/tests/*.test.mjs
node access/prepare-staging.mjs --fixture
npx tsc --noEmit --project .staging/session-fixture/tsconfig.json
npx vite build .staging/session-fixture --config .staging/session-fixture/vite.config.ts
npx playwright install chromium
node --experimental-strip-types --test access/tests/*.browser.mjs
```

The builder verifies exact source hashes, writes only a separate `.staging` copy,
uses a loopback URL and a dummy publishable key, and disables hub consumption in
that copy. It accepts no hosted configuration or credentials. Its distinct auth
storage key cannot sign the production app out. Source changes stop preparation
for review. The existing Pages workflow now filters on runtime inputs, so merging
only preparation files does not deploy; runtime edits and explicit manual dispatch
retain their existing deployment path.

Synthetic tests cover storage failures, stale/account-switched responses, missing
acknowledgements, duplicate clicks, original-day retries and a browser recovery
flow through the actual staged store/component. Commonplace's disposable Supabase
CI verifies the server transaction, ownership, contention and history preservation.
No live backend or personal record is used by these tests. Comparison tests also
exercise stale edits, malformed acknowledgements, cross-tab saved work and the
actual dialog/store through failure, retry and a late background refresh.

Before real use, review Commonplace candidates 01 → 03 → 08 for daily actions and
01 → 03 → 09 → 10 for comparison editing, original ownership
and session history, recovery evidence, actual study-app callers and a coordinated
client cutover. Keep the existing start/complete signatures and original `rm_task`,
`rm_day`, `rm_ret` handshake. Do not replace keys, clear storage, infer owners or
replay another account's retries. Receipt retention must be reviewed before pruning.
The preview is not a completed migration, device check or G0 clearance.

## Comparison import preparation (candidate 11)

The isolated preview now adds **Review a comparison import** inside the existing
comparison dialog. Load the current study JSON or paste a document with explicit
product UUIDs, preview the saved/proposed products, then confirm deliberately.
The form replaces the selected comparison; it does not discover or create tasks.
Existing product IDs preserve omitted notes and creation dates. Weights stay
unchanged. Removing the chosen product requires an explicit choice-clearing option.
Omitted products leave the active list, with full before/after history retained
privately by the server. Draft text before confirmation is an unsent dialog draft;
keep the source file. Confirmed intent is saved durably before transmission.

Candidate 11 requires 01/03/09/10. `ga_roadmap_preview_import(comparison_id)` returns
a revision covering parent and child state. `ga_roadmap_import_comparison` accepts
`p_comparison_id`, `p_task_id`, `p_expected_revision`, `p_document`, `p_request_id`.
For a new study, explicitly choose an unused comparison UUID and existing owned
task UUID with a null revision; the tested caller contract supports this, but the
preview UI provides replacement only. No task/title inference is allowed.

Documents allow title, need/source/notes, products and `clear_missing_choice`.
Products require unique UUIDs and names; optional fields follow the existing study
shape except owner/parent IDs, dates and positions, which are server-controlled.
Preserve UUIDs for matching products. No automatic name-based identity matching
is provided for older imports. Limits are 1–100 products, 240 KiB client JSON and
256 KiB server canonical JSON, bounded values and HTTP(S)-only links. Plain text
is displayed as text. Invalid content is not partially imported or executed.

An import saves once per original account/request, preserves history atomically,
and returns current state on replay. Retries reuse the exact original target,
revision, product IDs and document. Conflicts retain that request for review;
refresh cannot silently change its precondition. Account changes, invalid replies,
quota failures and newer cross-tab work never become successful saves. Preference
and import retries must be resolved in order. Discard is explicit and does not
undo a possibly committed import. A late background read cannot replace the
confirmed result or unrelated newer local edits.

[Commonplace import readiness](https://github.com/Celeritas7/Commonplace/blob/main/platform/acceptance/ROADMAP-IMPORT-READINESS.md)
records the server contract, concurrency/rollback tests, history retention and
remaining gates. The legacy SQL-console importer, root runtime, auth keys and
public deployment remain unchanged. Existing external importers still require
their own verified-JWT and explicit-ID cutover; this staging flow does not silently
replace their API. G0 remains open, with hosted work and enrollment on hold and
restoration deferred.

## Daily reset recovery (candidate 12)

The original minute timer unchecks tasks before independent saves finish; failed
rows then fall out of its next retry filter. The isolated preview now uses
`ga_roadmap_reset_daily_tasks(p_tasks, p_day_key, p_timezone, p_request_id)` after
Commonplace candidates 01/03/08/12. Each of at most 100 targets carries its explicit
UUID and original server timestamp. The server verifies the existing local-time
minus-four-hours logical day, ownership, versions and stale daily eligibility.
The whole batch commits with private before/after history, or rolls back. Only the
checkbox/version changes; streaks and study sessions remain intact.

The timer keeps the original account/day/timezone/batch in durable storage before
sending and changes the screen only after confirmation. A failed or uncertain
request stays visible in **Daily reset recovery**. Subsequent timer ticks do not
create another batch over it. Retry uses the exact original request; a stale
version or changed day requires review. Replay returns current rows, so it cannot
reset a newer completed task. Account generations, validation and cross-tab
checks prevent stale replies from clearing another saved action.

Unrelated edits and session history remain visible. A target edit made while the
reset is running is kept, with the reset retained for review after that edit
settles. Pending daily actions and resets must be resolved in order. Discard is
explicit, does not undo a server commit, and pauses automatic reset until reload
so an old local view does not recreate it immediately. Reload retains local data
and reads the current server tasks. General editor rollback/capture/bulk/log
failures still have their own acceptance work; this preparation does not certify
them or change production deployment, auth storage or the hub.

The new synthetic browser check drives the actual staged timer worker/store and
recovery controls through failure, the next minute-style tick, retry, retained
streak/session data and a concurrent title edit. Commonplace CI verifies real JWT
concurrency, rollback and pause/revocation. Hosted/device acceptance and deferred
restoration remain separate. See
[reset readiness](https://github.com/Celeritas7/Commonplace/blob/main/platform/acceptance/ROADMAP-RESET-READINESS.md).

## Task metadata recovery (candidate 13)

Commonplace #124 and Roadmap #21 are merged. The next isolated work group routes
**task names, tags and group expansion** through
`ga_roadmap_edit_tasks(p_tasks, p_request_id)` after candidates 01/03/13. Every
explicit task includes its original timestamp and a metadata-only patch. A batch
commits once with private before/after history, or entirely fails. Replay checks
current access and returns current state. Mirrored Weekly Focus title/tag changes
stay with that owner. Structural/mixed patches never silently fall back from a
failed metadata save to a direct table write.

The actual staging rename field keeps unsent text on blur and failed Save. A
confirmed Save closes it; an attempted save persists the exact request under its
original account. **Task edit recovery** exposes proposed patches as text, Retry,
explicit Discard and Reload. Unsent text is only an in-page draft. A storage error
sends nothing. Invalid acknowledgements, version conflicts, lost responses and
account changes retain the request. Duplicate attempts share a request, and a
newer tab's saved request is not removed by an old result. One pending metadata
batch per account must be resolved before a different batch. Discard is not a
server undo and requires reload before a new metadata edit.

The UI applies only confirmed target rows and retains unrelated edits and the
session ledger. A target changed during the request is kept for review. Pending
metadata, daily actions and resets are resolved in order. Old structural mutations
are serialized against metadata through their recovery/rollback lifetime, so an
old entire-tree rollback cannot replace a new metadata save. Their own failure
behavior still needs the later structural-mutation work group.

Limits: 1–100 distinct tasks, a 48 KiB UTF-8 saved request (64 KiB canonical server
JSON), 4,096-byte nonblank titles, 32 distinct nonblank tags of at most 80 bytes,
and boolean expansion. No owner, hierarchy, streak, completion or date patches.
No imported script/HTML execution and no new privileged frontend credential.

Unit checks cover requests, acknowledgements, failure/storage/account/conflict
recovery. The added browser check exercises the actual task row, store and panel
through blur, failure, reload, retry, bulk tags and overlapping edits. The reset
regression retains its overlapping ordinary-writer check and verifies the new
metadata guard. Real JWT/concurrency/history tests live in Commonplace's isolated
Supabase CI. Type check/build and source pins cover the integrated staging copy.

[Task edit readiness](https://github.com/Celeritas7/Commonplace/blob/main/platform/acceptance/ROADMAP-TASK-EDIT-READINESS.md)
records boundaries. Next: daily-log entry recovery, then creation/capture and
structural edits, followed by hub/caller/account-state acceptance. Source runtime,
Pages deployment, personal auth/storage and Commonplace offline packs remain
unchanged. G0 is still open; hosted changes and enrollment remain on hold, and
restoration remains deferred.

## Daily-log entry recovery (candidate 14)

Commonplace #126 and Roadmap #22 are merged. This isolated work group replaces
only the copied `TodaysLog` form and copied store action with acknowledged
`ga_roadmap_add_log(p_entry_id, p_entry, p_request_id)` after candidates
**01/03/09/14**. Root runtime, personal auth/storage, hub and deployment stay intact.

The form keeps draft text when focus leaves it, validates whole-minute durations
without truncation, freezes its original calendar date on opening and awaits
confirmation. Close keeps the in-page draft; it does not discard a saved retry.
Unsubmitted drafts are in-page only. A valid Save attempt persists its exact
account, entry/request UUIDs, date, optional task, context, duration and notes
before transmission. Storage refusal sends nothing. Only one unresolved log per
account is retained; different data cannot silently replace it.

**Daily log recovery** shows the saved date and notes with Retry, Discard and
Reload. An uncertain response/reload uses the same IDs and original date, even
after midnight. The server returns the current owned log on replay, preserving
later notes and an optional task link cleared by deletion. A deleted/foreign log
is not recreated. Entry and private creation receipt commit together or neither
does. The receipt is not a history of later legacy edits or a restore API.

A successful form or panel retry clears the associated form, preventing a second
submission of that failed draft. Confirmation is matched to the form’s original
request and payload; another tab’s log cannot clear or replace a different
in-page draft, including after Close/reopen. Earlier-day confirmation displays its date and
notes even though the existing list remains today-only. First acknowledgements
must match the request; missing/invalid/foreign responses keep the retry. Account
generations and cross-tab storage checks reject stale cleanup. Existing safe
reload on account change is retained; no browser data is cleared.

Local merging deduplicates by entry UUID and keeps unrelated logs, tasks and
study sessions. A target changed during confirmation is retained for review.
New log creation waits out the entire legacy delete/rollback lifetime, and
pending entries block new deletion. This prevents an old list rollback from
hiding a new entry; deletion's own version/history work remains separate.
Discard never undoes a server insert and requires reload before another entry.

Limits: integer minutes 1–1440, explicit ISO calendar date, context at most 128
UTF-8 bytes, notes at most 16 KiB, saved client envelope at most 24 KiB (server
JSON at most 32 KiB). No owner/timestamp or unknown field input. Plain text only.
The server requires a verified non-anonymous caller and current owned task for
linked entries. It is not an app-admission allowlist; verified users may create
their own general entries. Broader admission acceptance remains a G0 gate.

Unit checks cover original-date/identity persistence, quotas, conflicts, invalid
acknowledgements, account changes and cross-tab work. Browser checks drive the
actual form/store/panel through blur, midnight, failure, reload, retry, duplicate
prevention, older delete rollback and concurrent edits. Commonplace's disposable
Supabase CI checks JWT ownership, contention, history rollback and revocation.
See [daily-log readiness](https://github.com/Celeritas7/Commonplace/blob/main/platform/acceptance/ROADMAP-LOG-READINESS.md).

Next: task creation/capture recovery, then structural mutations/deletion and
hub/caller/account-state acceptance. G0 stays open; hosted work and enrollment
stay on hold. Deferred restoration and original offline packs remain untouched.

## G0 task creation and capture preparation

Commonplace #129 and Roadmap #23 are merged. The next bounded work group
uses the unchanged production source at `80d1584b52a37198ad906c46cef864ad295a6cbd`.
Only the ignored loopback fixture is patched; root source, public assets, auth
keys, deployment and hub protocol remain untouched. General_apps is the intended
backend; hosted changes/enrollment stay on hold and restoration stays deferred.

The copied Group form now awaits confirmed task creation and retains its title
on blur, Close or failed save. The copied CaptureSheet submits up to 32 items
as one transaction; it retains the original text and classification. The new
`ga_roadmap_create_tasks` contract is candidate 15 in Commonplace, after 01/03.
It creates missing capture folders and tasks together or rolls back all of them.
Saved request/item identities prevent repeated inserts on uncertain retry.
Separate new capture requests reuse the current owned category folders.
Ambiguous or repurposed folders require review, not another guessed folder.

Valid Save attempts persist before any network call. Unsubmitted text is kept
in-page only. Each request has its own `rm-task-create-v1:<owner>:<request>` slot,
so simultaneous tabs cannot overwrite another request's recovery envelope.
Normally resolve pending work before creating more. Request/owner/epoch checks,
quota errors, malformed replies and missing current rows never claim success.
The recovery panel previews original titles/text and retries the exact batch
after reload. A confirmation clears only its associated form draft; it cannot
clear a different draft in another form. Payload fields are bounded (4096-byte
titles, 32 tags of 80 bytes, 32 KiB original text); the saved UTF-8 envelope is
limited to 48 KiB, below the server's 64 KiB JSON limit.

Local application updates only returned rows, retains unrelated edits, logs and
session proof, and detects overlapping target edits. Legacy tree mutation and
rollback lifetimes are kept out of creation. The normal addFolder/move workflow
remains a structural follow-up; its rollback lifetime is guarded here. Capture's
old automatic network retry and optimistic timed Undo are absent in the preview:
use saved Retry, and review confirmed tasks in Inbox before explicit deletion.
A discard never undoes a server insert and requires reload before new creation.
Nothing clears personal storage or offline packs.

Tests add controller validation/recovery cases, actual Group/CaptureSheet browser
flows and four disposable Supabase groups with real synthetic JWTs, concurrent
requests, ownership waits, receipt rollback and committed revocation. These do
not approve hosted or physical-device acceptance. The endpoint preserves the
existing owner policy; it is not a Roadmap admission allowlist.

The subsequent structural task/deletion preparation is recorded below. Hub and
suggestion delivery, actual study callers, account-scoped local state and the
other shared-project gates remain separate. G0 remains open.


## Structural task changes and deletion review (candidate 16)

Commonplace #131 and Roadmap #24 are merged. The builder pins the Roadmap
`35f9cb51eaa3cab32789e5ae59cf380294ff8b91` source and changes only its ignored
loopback copy. Commonplace candidate **16**, after **01/03/08/09/15**, adds
`ga_roadmap_structure(p_payload, p_request_id)`. This is G0 preparation, not a
hosted rollout or a new Commonplace migration.

Moves and sibling reorder now save one versioned transaction; new-folder creation
and its moves commit together. Desktop/mobile forms keep failed names, show the
saved retry and clear only their associated confirmation. Only acknowledged
rows update the current tree. Unrelated edits, notes and proof remain intact;
a conflicting local target stays available for review. Earlier legacy completion
or resource-write rollback must settle before preparing structural work.

Deletion first saves a review containing every task and descendant title, without
sending anything. **Tree change recovery** offers **Confirm deletion** or **Cancel
deletion**. Cancel before any attempt is a local undo. Attempt state is persisted
before the RPC, so an uncertain result cannot be presented as an unsent cancellation.
The copied Inbox does not commit deletion when its timer expires or the view
unmounts. Existing Keep timers have separate unchanged behavior.

Attempted requests expose **Retry tree change**, explicit **Discard tree retry**
and Reload. Discard is not server undo; it requires a current-tree reload before
more writes. Exact original account/request/UUID/version details persist across
reload in `rm-structure-v1:<owner>:<request>` slots. Storage failure sends nothing.
Account epochs, exact acknowledgements and saved-byte checks protect original
retries. Other interacting write paths check pending structures before preparing
another intent. These client guards do not replace server authorization.

The server retains sessions, daily logs, comparisons and suggestions under the
same owner with null optional task links. Feedback/proof and notes survive.
Task resources leave the active view but their exact original rows remain in
private deletion history with task snapshots and the candidate 08 daily-action
receipts that otherwise cascade. Candidate 08 is an explicit prerequisite. No restore API or post-commit Undo
is provided. Replays never delete again or recreate a removed task. Mirrors,
foreign/non-group parents, cycles, stale versions and incomplete subtrees fail
atomically. Existing direct writers still need coordinated cutover.

Limits: 100 selected tasks (or a folder-only request), 48 KiB UTF-8 saved envelope,
64 KiB server JSON, 5,000 owned tree rows and 1 MiB deletion evidence. Large changes
stop for review, without partial splitting/truncation. Receipts and UUID reservations
require an explicit retention/erasure review before installation.

Controller and real-browser checks cover review/cancel, unmount without delete,
uncertain save/reload, exactly-once folder moves, reorder, account changes,
competing tabs, quotas, old rollback and newer local edits. Commonplace's disposable
Supabase tests add real JWT ownership, concurrency, new-child lock waits, history
rollback and revocation. Physical iPad/Android and hosted acceptance remain open.
See [structural readiness](https://github.com/Celeritas7/Commonplace/blob/main/platform/acceptance/ROADMAP-STRUCTURE-READINESS.md).

Next bounded G0 group: **suggestion and hub delivery readiness**; then actual
study callers and account-scoped local-state acceptance. Remaining direct writers
need explicit cutover checks. Root source, auth keys, deployment, hub protocol,
offline packs and personal data are unchanged. Hosted work/enrollment remain on
hold and restoration remains deferred at its prior checkpoint.

## Suggestion recovery and hub delivery preparation

Commonplace candidate 17 (after 01/03/09) adds an atomic answer/session transaction
and durable skip effect. This preview now patches copies of the actual suggester,
NowStrip and adapter. `Suggestion answer recovery` preserves account-owned request
IDs, original logical days and exact skip addresses through lost replies/reload.
Each RPC carries a captured token for the original account; a newly switched SDK
session cannot borrow the previous account's pending payload.
Only confirmed local application and required hub publication consume a retry.
Contract refusals remain visible without automatic resending; a failed session
refresh keeps its acknowledgement pending. Existing study proof, notes, legacy
outboxes and downloaded packs remain untouched.

Saved live suggestions retry publication with their original timestamp. Nested
addresses participate in the copied adapter's diff cache; rejected/deferred
handlers retain their distinct meanings. No changes are made to root `src/`,
`public/`, authentication keys, deployment, hub routes or production data. Hub boot
stays off. Synthetic browser tests invoke callbacks explicitly; they do not
represent a connected hosted Akatsuki test.

Before cutover, reconcile candidate 17's current catalog and the first committed
answer with any legacy logs lacking receipts. Retain receipts while retries can
exist. Current source strings/app IDs are metadata, not proof of a real stream
sender. The actual hub contract must independently validate the sender and route.
The remaining mirrors/pairing, done requests/replies, session-completed callers,
shared-document ordering and old account-unscoped state require acceptance before
hub activation. Do not replay old `akatsuki_outbox_rm` under a guessed account.
See Commonplace's `platform/acceptance/ROADMAP-SUGGESTION-READINESS.md` for the gate
matrix. Restoration stays deferred and hosted rollout/enrollment remain on hold.

## G0 task mirror delivery preparation (27 November 2026, Japan)

Follows merged Roadmap #26 and Commonplace #135. Candidate 18 (after 01/03/15)
atomically saves the exact source pair, task/folder and owner/sequence receipt.
The per-owner mirror reconciliation gate starts empty/default-deny. It requires
review of original hub links, including deleted targets; never adopt by title or
assume the current account owns legacy data. See Commonplace
[`ROADMAP-MIRROR-READINESS.md`](https://github.com/Celeritas7/Commonplace/blob/main/platform/acceptance/ROADMAP-MIRROR-READINESS.md).

The builder copies `mirror-contract`, `mirror-sync`, `MirrorRecovery` and patches
only ignored copies of the real hub handler/adapter. Owner/sequence slots save
before send; lost responses/reloads retry original data. The original account JWT,
epoch and exact saved bytes are checked before applying/clearing. Current server
rows preserve newer local edits; confirmed pairs survive reload, retain full JSON
addresses and cannot resurrect local deletions. Legacy unscoped pending-done,
outbox and cursor records and offline packs are preserved.

Automatic hub startup remains disabled. Copied task callbacks reject malformed or
wrong-source deliveries, and defer transient failures. Source-deletion callbacks
retain the local orphan but defer hub acknowledgement: the reviewed hub source's
orphan/ack app attribution, `deleted` versus `del` and cross-device ordering need
joint acceptance before activation. No swallowed orphan failure is treated as
success. The RPC is owner-authorized storage, not proof of the sender's identity.
Other hub reply/orphan routes and account-safe consume/ack lifecycle remain gated.

Focused commands: `node --experimental-strip-types --test access/tests/mirror-contract.test.mjs access/tests/suggestion-adapter.test.mjs`;
then build the fixture and run `node --test access/tests/mirrors.browser.mjs`.
The existing CI also runs the full contract/browser suite and TypeScript/Vite build.
Next work: task.done/reply identities, pending-before-send and cursor/view recovery.
Hosted changes and learner enrollment stay on hold. Restoration remains deferred;
this is preparation within G0, not a new rollout phase or learner pilot approval.

## G0 completion requests and reply recovery (27 November 2026, Japan)

Follows merged Roadmap #27 and Commonplace #138. Candidate 19 requires
01/03/09/15/18 and a reviewed owner-scoped hub catalog. Its completion access gate
starts empty. See Commonplace
[`ROADMAP-COMPLETION-READINESS.md`](https://github.com/Celeritas7/Commonplace/blob/main/platform/acceptance/ROADMAP-COMPLETION-READINESS.md)
for the acceptance boundary and remaining activation gates.

The isolated handler saves `rm-completion-v1:<owner>:<task>` before any request.
The server prepares the original effect and durable aliases before publication,
then reads replies from the stored owner's actual hub request. No reply/cursor or
checkbox value is supplied by the browser. Request UUIDs permit a later deliberate
completion after closure; retries keep the original key, timestamp and full address.
Lost responses first reconcile the saved request, avoiding a second publish once
it reached the hub. Task/suggestion updates and reply receipts are atomic and use
the same ordering as mirror updates.

The recovery panel checks known requests in reply order and keeps a checkbox pending
until confirmation. A single shared local reply cursor is no longer used by this
prepared path. Account epochs, captured JWTs, saved-byte checks and target snapshots
preserve original-account recovery and newer local edits. Contract blocks remain
visible, and checking replies never publishes unsent requests. Legacy unscoped
pending/cursor/outbox values and offline packs are neither replayed nor cleared.

Only access/ and ignored loopback copies change. Automatic hub boot stays disabled.
R022's daily-key description, actual sender/writer authority and target behavior need
joint acceptance before production use; local receipt checks do not attest an
independent WF author or verified study completion. Hosted changes/enrollment remain
on hold and restoration remains deferred. Next: session.completed and actual study
callers, within the existing G0 roadmap.

Focused checks: `node --experimental-strip-types --test access/tests/completion-contract.test.mjs`,
then build the fixture and run `node --test access/tests/completions.browser.mjs`.
Existing CI runs the complete contract/browser suites and TypeScript/Vite build.

## G0 — Study reports and the actual JLPT caller

Follows merged Roadmap #28 and Commonplace #142. Candidate 20 in Commonplace
prepares `ga_roadmap_receive_study_report(seq)`: the server reads the actual owned
hub record, requires the reviewed source and original day, and commits a session
with its replay receipt. Existing app/API history is preserved. The source gate
starts empty and private. Task checkboxes and unrelated notes are untouched.

`study-report-contract.ts` and `study-report-sync.ts` replace only the copied
`rmHub.onSession` path. The copied adapter rejects a malformed/unexpected source,
defers recoverable failure and acknowledges only after the server result reaches
the store. Recovery stays under its original account and captured JWT; late replies
cannot replace newer local edits. The preview says **app-reported**, not confirmed:
the current owner-writable hub does not independently attest the sender.

The actual Japanese caller was reviewed at `9dc3ecf44371d26891ee4e883eada84140fbf3e4`.
`callers/jlpt/source.json` pins its `js/rmSession.js` snapshot. Its results-screen
call sites remain the interface contract. `prepare-study-caller.mjs` generates an
ignored, loopback-only replacement in `.staging/session-fixture/caller-fixture/`.
It retains `rmDayKey`, `rmInit`, `rmIsLaunched`, `rmComplete` and `rmReturn`, while
preparing authenticated hub reporting and explicit retry controls. No file in the
Japanese repository is modified, and this is not a deployed caller migration.

The original three handshake names remain. `rm_owner` and `rm_launch` bind a new
report to its original owner and request. The start time and day never reset on a
second read. Only the exact reviewed Japanese app path receives these parameters;
other links still open. Return links allow only the exact Roadmap Pages path.
New retries use separate account/launch keys in durable storage. They retain the
original effect before publication and wait for actual hub delivery before showing
confirmation. No legacy `rm-handshake`, outbox, notes, progress or packs are cleared.

Production requires reviewed dual-project identities and both auth subscriptions,
actual hub registration/key agreement, the caller's initialization/recovery UI and
coordinated removal of the old anonymous/direct RPC. A browser field is not an
identity-link attestation. The actual caller currently has no deployed hub adapter;
other study callers remain unverified. Automatic hub startup remains off, hosted
changes/enrollment stay on hold, and restoration remains deferred.

Tests cover actual copied handler/adapter/caller behavior, original-day completion,
lost responses, reloads, source rejection, A→B→A, competing edits, safe returns and
preserved offline bytes. Run the normal contract suite, fixture typecheck/build and
browser suite. On constrained machines use `--test-concurrency=1` for browser tests.
Next bounded work: shared hub protocol and account-scoped outbox/check-in/leader
lifecycle within G0; this preparation is not restricted-sharing approval.

## G0 — Account-safe hub queue and background lifecycle

Follows merged Roadmap #29 (`2312d84`) and Commonplace #145 (`01a163a`). The
builder now patches the copied classic Akatsuki client and actual `rmHub` boot
with captured-account transport, per-owner IndexedDB queues and cancellable
owner-scoped Web Locks leadership. Root runtime and deployment remain unchanged;
the fixture still never starts hub work automatically. No new SQL is proposed.

Every queued request keeps its explicit key, full original address/payload/clock
and owner before send. Transactions prevent one tab from replacing another's
queue. Retry first reconciles the actual owner-scoped hub row, including lost
responses. Empty/queued responses do not confirm publication. Permanent contract
errors stay visible and stop later effects. Sent receipts are retained: hub
receipt is distinct from the target app applying a task or study report.

`Hub queue recovery` provides per-account status, Retry and Refresh. Limits are
1,000 retained records and 8 MiB UTF-8 per owner/app, 48 KiB per effect and 256
bytes per request key. Full/damaged/unavailable storage stops new sends; no
automatic deletion or legacy adoption occurs. Review retention and erasure
before activation. The unscoped `akatsuki_outbox_rm`, check-ins, notes, cursors,
personal Auth storage and existing offline packs are neither read nor cleared.

Check-in/device/place/stuck/stale-day preferences use new account-specific keys.
Changing account stops the old scope permanently, invalidates lazy RPC/query
builders and rejects stale callbacks before ack. Pagehide and explicit stop clean
up timers/listeners; waiting leader locks abort, held locks release after the
current tick settles. Polling runs only online/foreground and never overlaps.
No Web Locks means background sending is paused with an explanatory status.
The broader staged app still requires a safe reload after switching accounts.

The explicit staging boot uses the prepared handlers; shared-document writers,
tag guessing/corrections, banner/reminder startup and legacy suggestion generation
remain gated. This is not a silent cutover of every hub writer. Existing
suggestion/completion/study retry ledgers retain their independent contracts.
Server RLS, cross-device idempotency, dual-project identity and independent sender
authority are not supplied by browser guards. Browser storage is not encrypted
and remains accessible to other same-origin code.

Run `node --test access/tests/*.test.mjs`, `node access/prepare-staging.mjs --fixture`,
the fixture TypeScript/Vite checks, then `node --test --test-concurrency=1 access/tests/*.browser.mjs`.
New tests exercise real IndexedDB/Web Locks, concurrent tabs, durable conflicts,
lost response/reload, original JWTs, A→B→A, late consume/ack, real copied boot and
check-in helpers, size/count limits, damaged rows and retained offline bytes.
They use synthetic loopback transport; hosted and physical-device acceptance
remain open. See Commonplace's
[`ROADMAP-HUB-ACCOUNT-READINESS.md`](https://github.com/Celeritas7/Commonplace/blob/main/platform/acceptance/ROADMAP-HUB-ACCOUNT-READINESS.md).

Next: shared hub protocol acceptance (link/orphan acknowledgements, attribution,
sender authority and remaining document writers), then coordinated caller cutover
and the other G0 gates. Hosted changes/enrollment remain on hold and restoration
remains deferred at its existing checkpoint.

## Checked mirror acknowledgements (G0 preparation)

Commonplace #147 and Roadmap #30 are merged. This bounded follow-up pairs with
Commonplace candidate `21_roadmap_hub_acknowledgements.sql` and
[Hub protocol readiness](https://github.com/Celeritas7/Commonplace/blob/fix/g0-hub-protocol-acceptance/platform/acceptance/ROADMAP-HUB-PROTOCOL-READINESS.md).
It remains an ignored loopback copy. Root `src/`, `public/`, Auth storage,
deployment and automatic hub startup are unchanged.

The copied task-mirror handler now supplies only the original sequence to
`ga_roadmap_receive_task_event`, checks returned address/payload/direction, applies
current rows without overwriting newer local edits, flushes the subscribed view,
and calls `ga_roadmap_ack_task_event`. A matching server acknowledgement is
required before clearing its original owner-scoped pending slot. Lost replies,
reload and account switches keep recoverable intent. The actual copied SDK and
adapter recognize this handler's acknowledgement proof and never issue a second
legacy ack. Canonical `del` follows the same server-owned orphan path.

The generic consumer only invokes WF → RM `task.upsert` in this preparation.
Other kinds remain pending for their exact-request contract; previously prepared
suggestion/study handlers remain available for standalone acceptance but are not
activated here. Direct copied ack/reply/orphan/document/place writes fail closed.
No legacy request is rejected or deferred using an unreviewed mutation path.

Tests combine the copied client, adapter, real handler and rendered store, checking
lost acknowledgements across reload, one ack after rendering, source deletion,
account changes, generic writer gates and preservation of personal/offline bytes.
Transport is synthetic; this is not hosted or physical-device acceptance.

Candidate 21 starts with an empty private protocol gate and revokes browser access
to candidate 19's three-argument receiver. Its SQL and client must be coordinated
in a later approved installation/cutover window, after legacy link/receipt review.
App strings and registry declarations do not attest a sender. Existing shared hub
write grants and stale shared-document behavior remain G0 blockers. Keep receipts,
original pending slots and the deferred restoration checkpoint; do not clear data.
Next: exact-request acknowledgement/reply contracts for remaining prepared
suggestion/study consumers, followed by shared-document/place writers and sender
policy/caller cutovers. Hosted changes and learner enrollment remain on hold.

## Exact suggestion and study acknowledgements (G0 preparation)

This section records the original candidate-22 preparation. The subsequent
[C4-R-B caller reconciliation](EXACT-CONSUMER-CALLERS.md) updates the prepared
consumer and study sender for candidate 37's exact no-reply evidence while
preserving their existing journals, owner checks and stronger outcome checks.

Commonplace #148 and Roadmap #31 are merged. This bounded continuation pairs with
Commonplace candidate `22_roadmap_consumer_acknowledgements.sql` and
[consumer readiness](https://github.com/Celeritas7/Commonplace/blob/fix/g0-consumer-receipts-review/platform/acceptance/ROADMAP-CONSUMER-READINESS.md).
It changes only `access/`; production runtime, Auth storage, automatic startup,
existing offline packs and legacy saved keys remain unchanged.

The prepared generic consumer now permits the supported suggestion/study
handlers. Suggestion receive sends sequence/request/day, and compares the stored
server answer with the saved intent. Native answers use the separate local-only
API. Both handlers apply current rows, flush the subscribed view and validate the
reply for the exact original request before clearing local recovery. The generic
client/adapter does not acknowledge again. Unsupported event kinds and direct
legacy ack/reply/orphan/document/place writers remain gated. An allowlisted app
name selects a supported parser; it is not authentication or a server permission.

The original owner/sequence slot survives lost acknowledgement, reload,
account A–B–A, changed saved bytes and malformed/mismatched replies. The study
sender checks a private server receipt rather than trusting a public delivered
flag. Completion remains app-reported, not independently verified. A confirmed
skip publication means received by the hub, not applied by Weekly Focus.

Candidate 22's new source gates start empty. A later approved coordinated
SQL/client installation must reconcile old unchecked receipts and replace both
old candidate 17/20 browser APIs. Merging preparation does not activate it.
The synthetic contract/browser tests and disposable server CI are not hosted or
physical iPad acceptance. Browser execution in the current workspace is blocked
by Chromium socket setup; use the existing CI runner for that evidence.

Next: shared-document/place version checks and conflict recovery, then sender
policy, actual caller cutover and the remaining G0 gates. Hosted changes and
learner enrollment stay on hold; restoration remains deferred.

## Shared document/place version preparation — 2026-11-28

Follows merged Commonplace #151 and Roadmap #33. Candidate 23 in Commonplace
adds gated `ga_roadmap_shared_read` / `ga_roadmap_shared_write` contracts for
Roadmap-owned document paths and place metadata. Read returns the full current
row and an opaque version. Save supplies that exact version and a stable request
UUID; conflicts return current data without changing it. A committed retry
returns its original receipt and the latest row, preserving later edits,
tombstones, coordinates and retirement.

The copied SDK exposes `reviewShared`, `prepareShared`, `saveShared` and
`confirmShared`. Explicit snapshot proof is required. Existing implicit
document/place methods stay gated, as do tag guesses, suggestion generation and
automatic banner work; none may infer a fresh version for an old draft.

`shared-writer-contract.ts` persists an owner-bound intent before sending and
serializes local changes with Web Locks. Nested payload mismatches, malformed
replies, A–B–A account changes, altered saved bytes and storage failures retain
recovery. Unsupported Web Locks pauses saves. The recovery component renders
the latest confirmed row before closing a successful request.

Conflicts compare the latest shared value and the original saved draft.
Reapplying creates a new UUID against the explicitly reviewed version; a further
server edit conflicts again. Keeping current data sends no mutation. Both
choices retain the old draft in visible local history. History has per-target
and aggregate limits; no automatic pruning or legacy-key migration occurs.

Contract/browser tests cover exact replies, reload, quotas, real copied SDK
calls, two-tab contention and the recovery controls. Commonplace's disposable
Auth/Postgres suite checks concurrent saves and legacy-edit/revocation lock
waits. Only `access/` changes; final-head CI is preparation evidence, not hosted
or physical-device acceptance. See
[shared writer readiness](https://github.com/Celeritas7/Commonplace/blob/main/platform/acceptance/ROADMAP-SHARED-WRITER-READINESS.md).

Next: inventory live writers and define sender authority before coordinated
caller cutovers. Existing global writer grants/RPCs are not revoked by this
phase. G0 and learner enrollment remain held; restoration remains deferred.

## Writer inventory and authority — 2026-11-29

After merged Commonplace #155 / Roadmap #34, [the caller cutover map](SHARED-WRITER-CUTOVER.md)
identifies the exact place-settings, manual-tag, automatic-guess and suggestion
callbacks that still use legacy writes. The chosen interactive policy is explicit
account-owner authorization; app names/headers do not independently identify a
sender. No runtime caller is switched in this inventory phase.

The paired read-only catalog review found excess whole-table privileges. Next is
their drift-guarded containment preparation, followed by explicit copied-app UI
callers and coordinated cross-app retirement. Existing prepared gates remain
empty; G0, hosted activation and enrollment stay on hold, restoration deferred.


## G0 correction C2 — Shared recovery capacity

Follows Commonplace #162 (C1) and the 29 November review. This correction is
limited to the copied shared writer controller; no SQL, production callers or
deployment changes. New and rebased intents reserve the longest terminal
history representation before persisting or sending. The existing limits are
200 records per target (active plus history), 512,000 UTF-8 bytes per target,
2,000,000 reserved bytes across an owner's targets and 100 targets. A reserved
active value includes trailing JSON whitespace so its terminal replacement fits
without increasing the value's stored size. The input depth check stays at 20;
bounded protocol/storage envelopes use 28 so history and result wrappers do not
consume the user's input budget.

An old v1 active intent with 200 historical records or a nearly full byte
budget may still be retried and closed. At most one additional history record
and 64 bytes of legacy completion overhead per existing target are permitted
for that closure; aggregate completion may cross the ordinary admission cap
by the reserved legacy overhead. New work cannot extend an over-limit slot or
owner. The original key, owner, request UUID, change and proof remain intact.
If a conflict cannot fit a rebase, the existing keep-latest action still records
the original draft; no history is deleted. Quota errors from actual browser
storage retain the active bytes. A legacy slot without prior physical reservation
may need storage space freed through a separately reviewed retention process;
this correction does not automatically prune or adopt other saved work.

Tests cover the 200th/201st boundary, lost replies and old pending slots, nested
values, per-slot and owner-wide reservations, exact quota, blocked rebase,
reload and A–B–A isolation. The prior source reproduced the count and depth
failure in the review. New runtime acceptance is recorded by CI on the final
PR head; no hosted/device clearance is claimed. C3 (client/server JSON size
parity and definitive rejection recovery) remains separate. G0, hosted
installation and learner enrollment remain on hold; restoration deferred.


## G0 correction C3 — Input bounds and rejected drafts

Paired with the Commonplace candidate 23 input-bounds correction. New and
rebased drafts use the existing 32,768-byte PostgreSQL JSONB text policy:
UTF-8, separator spaces, expanded exponent notation and valid Unicode.
The maximum change depth is 20 including scalar children. Legacy stored
intents retain the original parser so a draft prepared under the old compact
JSON limit is still readable and retryable.

Only the paired server's exact `22023 / shared input bounds rejected` response,
after checking original receipts, and a locally out-of-bounds original,
produce an in-memory rejection proof. The proof is tied to owner, exact
retained slot bytes and the controller lifetime; reload requires another
original retry. Generic 22023, uncertain transport errors, changed bytes and
old account responses never authorize correction. A committed exact receipt
still follows ordinary acknowledgement.

The copied recovery panel offers explicit current-value review and editing
of the rejected JSON. Preparing a corrected draft archives the original
as rejected and atomically persists a new UUID against the reviewed version;
the user explicitly retries to send it. Keeping the rejected draft in history
sends nothing. Capacity and quota rules from C2 still apply; no history pruning,
key migration or production caller changes. Invalid Unicode in new drafts is
refused before sending. A legacy transport-level invalid JSON error is not a
receipt-checked rejection and remains pending for separate review, not silently
discarded. Hosted installation/enrollment remain held and restoration deferred.


## G0 N1 — Copied place settings

The ignored staging copy replaces only its settings hook, Places tab and
settings modal. It discovers owned place IDs through the account-bound read
client and renders the actual candidate 23 reviewed snapshots. Each edited
row retains that original version until the user saves; no fresh-version
shim is used for an old draft. Reorder sends explicit per-row order edits.
Retirement and restoration are separate operations. No coordinate/visit,
tag, suggestion, calendar or other caller cutover is included.

Each row is independently prepared in the existing owner-bound shared
controller before sending. A preparation failure keeps unsaved form edits;
once prepared, a lost/malformed reply or conflict keeps the original durable
slot. Successful/current rows are rendered in the open settings modal before
acknowledging the exact result. Partial saves are not atomic. Pending rows
cannot be edited again; close settings to use Shared changes for explicit
retry/review/reapply/keep-current, then reopen to review the latest values.
New places use a stable explicit ID in their persisted intent; an uncertain
create blocks minting another ID until recovery. The server decides name/alias
collisions. Only its exact receipt-checked collision refusal permits explicit
correction or keeping the rejected draft in history; other uniqueness errors
retain the original pending intent. Existing coordinates, aliases, retirement history and role links
are not replaced by browser metadata edits. Unsaved form-only edits remain
local to the open modal; cancellation is explicit, and account transitions
clear that view without adopting another owner's durable slot.

No production source, generic legacy place mutations, automatic hub startup,
SQL candidates, permissions, hosted database or enrollment are changed.
Candidate 23's reviewed gates must still be installed/enabled only in the
later approved cutover. The staging/browser tests are synthetic, not hosted
or physical-device acceptance. N2 manual tag correction remains separate.


## G0 N2 — Explicit manual tag correction

The copied NowStrip offers an explicit read-only review of the existing live
published suggestion, its original task address, current Roadmap-owned tag
document and current owner vocabulary. It does not generate suggestions or
start the banner/consumer automatically. Both reviewed document read gates
are required; without them the operation fails closed.

The correction retains the exact reviewed tag revision and full JSON value,
changing only explicitly selected type/effort and setting `guessed:false`.
Unknown nested fields, existing level and other untouched values are retained.
A missing Roadmap tag can be created from an explicitly reviewed absent row;
a tombstone or unsupported value is not silently restored/replaced. The
original suggestion's opaque address stays fixed while editing, even if a
different suggestion is published. The R022 tuple key retains Unicode and
slashes inside the item key.

The existing shared-writer controller saves the original intent before
sending. Current result is flushed into the NowStrip before exact receipt
acknowledgement. Stale versions, lost/malformed replies, account switches
and view removal retain recovery. Shared changes offers explicit review
and retry/resolve; no automatic rebase of a full tag document is performed.
Reapply from generic recovery is an explicit full-document decision; keeping
latest and opening a new manual review preserves newer untouched fields.
No automatic tag guesses (N3), suggestion publication/clearing (N4),
root runtime, SQL, hosted permissions, activation or enrollment changes.


## G0 N3 — Versioned automatic tag guesses

Only the isolated copied hub's explicitly started lifecycle may run the
generator, through its existing refreshTags pass. No App boot, banner,
suggestion publication/clear or production caller is enabled. A visible
AutomaticTagResults view, original checked mirror pair, loaded owner store,
no pending task/mirror mutations, and reviewed source projection are required.
The R022 source view supplies the exact tuple, WF update timestamp, RM tag
sequence, title, context and live flags. Ambiguous pairs/keys, stale titles,
removed/parked/done tasks, unknown source shape and missing vocabulary pause
generation. Type uses the pinned R022 enum `task_type` (also corrects the
N2 copied lookup); effort and level come from the same owner vocabulary.
Existing reviewed adapter heuristics are reused; no extra enum is invented.

The full owned tag snapshot is the write base. Only absent rows or existing
explicitly generated values (`guessed:true`) are eligible. Fill missing
type/effort/level only, preserve untouched/nested fields, never restore a
tombstone or change a manual (`guessed:false`) or unmarked historical value.
The shared controller independently enforces this rule and blocks adopting
any already pending generated intent. Each pass makes at most eight newly
prepared attempts. Exact WF projection, mirror task/version and vocabulary
are rechecked before preparation and inside the write lock immediately before
the RPC. Candidate 23 compares the original tag revision under its server
lock, so a manual or other tag change cannot be overwritten.

Current returned values are flushed into the copied result view before
acknowledgement. A confirmed conflict is archived as kept-current after
display, never rebased; ambiguous failures keep the durable original slot.
Recovery refuses rebasing or correcting generated drafts onto a newer version.
An explicit exact retry retains the original revision, UUID and payload;
it may reflect earlier source inputs and is not an automatic fresh guess.
A client-side source recheck is not an atomic cross-table server assertion:
WF/task/vocabulary changes after that final read are still possible. The
server CAS protects the target tag, not those other inputs. This remains
staging preparation, not hosted approval. No SQL, root runtime, deployment,
permissions, activation, enrollment or restoration changes. N4 is separate.


## G0 N4B — Coupled suggestion caller and durable recovery

The copied suggester uses candidate 26's combined snapshot and an explicit
review/save action. The original ranking, rotation, tone, expiry, native
versus checked mirror selection and existing two context replacement reasons
are retained. Expired misses and replacement transitions happen only inside
the server operation, not a separate client update. The stored proposal
includes the selected task's original timestamp, address and full context.
Changes to captured local inputs require another review, including inside
the prepare/write lock. External candidates must match a unique current
owned WF projection and exact checked mirror pair; opaque address fields
are retained rather than reconstructed from a slash key. Candidate 26 checks
both current suggestion/banner revision and selected task under its locks.
This is not an atomic ranking-input assertion over every external source.

Only the copied loopback fixture can explicitly review a suggestion after
hub initialization. The legacy tick, timer startup, generation's direct private-row
insert/update, and uncoupled banner publication path are not used. Existing
native completion marking, checked completion and answer handlers stay intact;
a subsequent combined review observes their changed private revision. Legacy automatic stale-task recall
is not re-enabled here. The server derives the banner from the committed row.
The copied preview shows both returned values before acknowledging the result.

One atomic owner-specific publication slot uses the same Web Lock as shared
writes. Exact original version, UUID, payload and reviewed snapshot survive
reload, quota refusal, account changes and ambiguous/malformed replies.
No automatic retry, rebase or pruning. A confirmed conflict may only keep
current and archive the original. Selected exact pre-mutation candidate 26
refusals after receipt lookup allow explicit rejected-history archival;
other errors retain the original pending request. Legacy generic banner drafts
remain readable and block new coupled preparation until separately reconciled.
Neither generic shared writes nor the old suggestion loop can bypass this.
No production source, deployment, SQL, hosted gates, activation, enrollment
or restoration changes. C4 acknowledgement mismatch remains an activation
blocker, and N5 contracts stay separate.

## Review 3 — outbox confirmation-space integrity (1 December 2026 JST)

After Commonplace #230 (810 native, 346 browser and 203 real disposable groups
passed), keep the application-first review in this prepared Roadmap copy.
The original queue admitted only its currently serialized UTF-8 size. A later
pending-error, blocked-reason or sent-receipt update could enlarge that queue
past its 8 MiB read limit, leaving an already saved queue unavailable after a
network operation. This is a source-derived boundary, not evidence that any
real user's device has already hit the limit.

Keep the existing database, owner/app/key/order identities, record-count cap,
effect/key bounds and 8 MiB total serialized limit. Reserve the largest generated
status growth for each pending record, and the maximum safe generated order
for new admissions. Verify the exact projection again with the actual order
inside the add transaction. Status updates compare the complete original row
and enforce the aggregate projection inside the same owner/app readwrite
transaction. Existing readable queues which lack room for confirmation are
held before any hub read/publication; their records and Recovery view remain
readable. Historical queues already over the original raw bound remain held
as before. There is no pruning, rewrite, adoption, new storage version or
automatic migration. Review/retention is still required to release a capacity
hold; no deletion control is introduced.

Native tests cover serialized UTF-8/escape accounting, largest generated
metadata, retained terminal evidence and the historic near-limit no-send hold.
Real IndexedDB/browser tests exercise the exact near-limit historic queue,
visible Recovery hold, refused new admission, transactional oversized status
refusal, and normal retry/confirmation within the reserved limit. Preserve the
existing lifecycle, lost-reply, two-tab, count/byte and owner-switch witnesses.
CI must pass on the final PR head. These are actual prepared modules/DOM with
synthetic loopback transport, not deployed caller or physical-device adoption.
No new server contract, hosted SQL, caller cutover, enrollment, activation or
restoration. Existing Commonplace server/source pins remain untouched. Review 3
remains open; N10 follows its closure. G0 remains NO-GO.

### Browser fixture syntax correction

The initial exact-head CI at `2cbcb4263034b42276a9dd7c7324d18aefd60716` passed all 187 native tests,
including both outbox-capacity regressions, and reached the browser suite.
The new second capacity test had an unmatched closing parenthesis at the
outer test registration; Node rejected the entire hub lifecycle browser
module before executing it. The other browser modules recorded 57 passes.
Correct only the missing delimiter; retain all existing and new browser
assertions and the application implementation unchanged. Final exact-head
CI must pass before manual merge. This is not a browser acceptance pass yet.

## RM-A4D2D — Recovery protection in a separate staging copy

`node access/prepare-recovery-holds.mjs --fixture` prepares the actual reviewed
client in `.staging/recovery-hold-fixture`, leaving the default session preview
and production source unchanged. It adds owner-bound, expiring recovery evidence,
distinct preserved/unresolved/conflict/legacy-link states, read-only controls and
guarded native checked actions. Protected rows and saved evidence remain visible;
offline or stale state removes actionable counts. Mixed selections, indirect
task references and protected descendants cannot silently fall through to legacy
writes. Confirmed ordinary deletion can finish its exact receipt, while the C2
missing-target completion case remains visibly blocked with its original request.

Mirror admission, generic source writes, direct legacy writes, reminders and
cleanup of saved/rejected work stay closed in this copy. This is a preservation
review, with no hosted inspection, candidate installation, hold/release, folder
move, deduplication or activation. The real 241 legacy links, 69 unlinked
candidates and four original roots remain untouched; old links are not checked
pairs. Roadmap PR #32 and unrelated Excel/G0 work remain outside scope.

The dedicated CI runs the complete pinned Commonplace C3C qualification, including
#257, then ten D2D groups on the same disposable database. SQL-only results do not
claim signed acceptance. Both SQL and signed results keep production/projection
qualification false. The normal workflow also checks both staging builds and all
client/browser regressions. Manual merge follows final-head CI; RM-A4D2E is the
next separately scoped phase. Production activation remains **NO-GO**.

See [RM-A4D2D staging integration](acceptance/RM-A4D2D-STAGING-INTEGRATION.md) for
the exact projection contract, action boundaries, preservation rules and commands.

## RM-A4D2D — separate recovery inventory preview

The recovery inventory work from PR #53 is retained alongside the merged
PR #54 integration. Each explicit builder has its own output; neither recovery
builder changes the existing session preview or installs its guards into the
other recovery application.

| Builder command | Generated output | Reviewed behavior |
| --- | --- | --- |
| `node access/prepare-staging.mjs --fixture` | `.staging/session-fixture` | Existing candidate/session preview, unchanged by the inventory integration. |
| `node access/prepare-recovery-holds.mjs --fixture` | `.staging/recovery-hold-fixture` | Merged PR #54 recovery protection and retained-history integration. |
| `node access/prepare-recovery-inventory.mjs --fixture` | `.staging/recovery-inventory-fixture` | PR #53 inventory, minimal projection export, complete counted owner view, action/transport guards, and account/read-generation checks. |

The inventory preview keeps all four protected states read-only, retains task
and folder records, and separates ordinary action counts from preserved history.
Its own runtime, presentation helpers and completion-review additions live under
`access/staging/recovery-inventory/`. The default and PR #54 completion contracts
remain unchanged. Both projection test suites are retained: PR #54 uses
`recovery-hold-projection.test.mjs`; the inventory controller uses
`recovery-inventory-projection.test.mjs`.

The session workflow now builds and typechecks all three generated applications
before running every browser suite. The dedicated recovery-hold workflow keeps
its complete SQL and signed continuation, its source-integrity check, and the
exact Commonplace pin `f6b13af844d612cd69bed29e5bdf420b0dba270b`. Its passing
results apply to the PR #54 integration. The separate companion Commonplace
inventory acceptance continues to pin the byte-identical pure controller at
historical Roadmap commit `7d576619d0f8b6d165f986c7922d3888d1a5226d`; moving
the browser integration does not change that controller or advance its pin.
Fresh CI on the resolved PR head is still required for the combined tree.

See [RM-A4D2D inventory UI](acceptance/RM-A4D2D-STAGING-UI.md) for the separate
inventory contract, reproduction commands and evidence boundaries. This merge
repair advances no phase and grants no recovery authority. Production remains
**NO-GO**, every projection remains `qualified=false`, and the 241 legacy links,
69 unresolved records and four production folders remain untouched.

## RM-A4D2E — Private preservation planning and pilot rehearsal

The pure exact-ID planner and local file assessor compare a reviewed private
manifest with a separate current evidence snapshot. They retain complete
PostgreSQL before-images, full opaque source addresses, decimal-text sequences,
ancestor paths and catalog/dependency witnesses. Missing, stale, foreign or
changed evidence blocks planning. Preservation and release require separate
decisions; both remain non-authorizing and cannot establish source identity.

The original A1 draft is private and intentionally blocked because the historical
handoff contains no fresh full recovery snapshot. No private IDs, before-images
or source addresses belong in this repository. The other 68 candidates, all 241
legacy links and four original root folders remain untouched.

The D2E server workflow adds an exact-ID transactional rehearsal after the full
Commonplace #258 C3C/companion-D2D qualification and current Roadmap D2D checks.
It invokes the unchanged private preservation/release routines on synthetic
records, verifies rollback and audit retention, and leaves released unpaired
records unresolved. All production and admission authority stays closed.

See [RM-A4D2E pilot readiness](acceptance/RM-A4D2E-PILOT-READINESS.md) for the
evidence boundary, validation commands, separate hosted-read/operation gates
and pending A4D3 through A7 phases. Final-head CI precedes manual merge;
production activation remains **NO-GO**.

## RM-A4D3 — Authoritative legacy reconciliation preparation

The owner-wide offline checker prepares a review of all 241 authoritative
legacy links and 69 individual candidate dispositions against the complete
612-task inventory and four retained roots. It binds full PostgreSQL row text,
opaque source addresses, exact decimal sequences, original/latest source
events, available completion history and separate current evidence. Missing
or changed evidence blocks the planning handoff; missing checked pairs and
historical receipts remain explicit admission gaps.

The private CLI writes a bounded, non-authorizing review report without SQL,
network calls or an apply mode. A complete planning handoff cannot create a
pair, synthesize a receipt, infer creation provenance or enable delivery. In
particular, reviewed or installed holds do not waive the existing owner-wide
unpaired-task gate. The production inventory and original A1 preservation
pilot still require their separately approved current evidence and operations.

The dedicated reconciliation workflow pins Commonplace
`335f347f43e8e9760ef5bd9bd6528b612a9bbb14`, runs its complete C3C/D2D/D2E chain,
then the unchanged Roadmap D2D/D2E and a D3 read-only reconciliation rehearsal
on that same disposable database. It also compares the merged companion D3
report with the exact captured link/task/sequence identities and row hashes.
The older phase runners and their source
labels are retained. Production client, SQL contracts and deployment stay at
their reviewed baselines.

See [RM-A4D3 reconciliation readiness](acceptance/RM-A4D3-RECONCILIATION-READINESS.md)
for the exact evidence boundary, private CLI, source/completion ordering,
admission constraints and remaining D2E/D3/A5–A7 gates. Final-head CI precedes
manual merge; production activation remains **NO-GO**.

## RM-A5A — Corrected client candidate

`node access/prepare-client-candidate.mjs --fixture` prepares a separate
`.staging/client-candidate` from merged #56 and the unchanged recovery-inventory
compiler. It verifies all original runtime/compiler inputs, excludes environment
files, records reproducible source hashes and accepts only the fixed disposable
loopback service. Its auth storage is separate and every production, deployment,
activation and admission flag remains false.

The candidate adds a complete owner-filtered data read, account/token generation
checks, freshness and offline invalidation, safe account-change reload, and
deliberate original-request retry. Reconnect does not flush pending work.
The actual App exposes checked task editing and explicit-parent creation through
its task-folder editor. Unavailable native completion, resource/log deletion,
persisted settings and inferred-folder capture controls say why they are paused;
they cannot fall through to a legacy direct writer.

The dedicated workflow checks existing native APIs against the exact Commonplace
SQL, then typechecks/builds the assembled candidate and exercises it in the
browser. Prior session, D2D, D2E and D3 qualification stays independent.
See [A5A client readiness](acceptance/RM-A5A-CLIENT-READINESS.md) and
[server prerequisites](acceptance/RM-A5A-SERVER-PREREQUISITES.md) for the supported
operation matrix, validation boundaries and missing server contracts.

After manual merge, A5B reviews current prerequisites, writer closure, exact
folders and installation readiness. The real D2E pilot, all D3 evidence and
individual operation approvals remain required. Production activation is
**NO-GO**.

## RM-A5B — Executable prerequisite review

`node access/prepare-cutover-review.mjs --commonplace ../Commonplace_D3 --fixture`
prepares `.staging/cutover-review` from merged #57 and the unchanged pinned
Commonplace server reference. The packet verifies the original source inputs,
inventories production/historical/candidate call sites, includes a bounded
metadata-only catalog report for separate approval, and records the exact native
contract gaps and review dependencies. Its isolated client build preserves the
existing A5A output. Repeated preparation is reproducible; drift or unsafe inputs
refuse publication and preserve an earlier review packet.

The folder assessor keeps explicit future destinations separate from existing
title/tag routing and requires complete private owner/root/dependency evidence.
The generated packet contains only a pending template. Disposable catalog tests
show native contracts and legacy direct-writer exposure; they do not establish
hosted installation or closure. `packageReadyForReview` is a source-review result.
`readyForCutover` and all authority flags remain false.

See [A5B cutover review](acceptance/RM-A5B-CUTOVER-REVIEW.md) and
[native contract requirements](acceptance/RM-A5B-NATIVE-CONTRACTS.md). Continue
additive native writer/recovery-guard qualification after manual merge. Current
hosted metadata, real D2E/D3 evidence, exact installation/deployment approval and
A6/A7 acceptance remain open; production and Weekly Focus handoff are **NO-GO**.
