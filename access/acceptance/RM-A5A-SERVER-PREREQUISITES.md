# RM-A5A server contracts and remaining prerequisites

RM-A5A prepares a separate corrected client candidate. It does not install a
server, change admission, perform the real D2E preservation pilot, reconcile
legacy pairs, deploy a client, or authorize a cutover. Every authority flag in
`access/client/client-route-contract.mjs` remains `false`.

The reviewed source checkpoints are Roadmap
`ce4694c86f44b05a97a96c1acbeb66b3b00e4696` and Commonplace
`335f347f43e8e9760ef5bd9bd6528b612a9bbb14`. These are source pins. They do not
describe the currently installed hosted database. No hosted inspection was
performed for this phase. The existing [D3 readiness record](RM-A4D3-RECONCILIATION-READINESS.md)
continues to govern the real D2E/D3 gates.

## Exact native routes

The candidate uses the following existing public routines. Argument names matter
to PostgREST. In particular, the session start routine is
`roadmap_start_session`, without a `ga_` prefix. The route inventory is a review
aid; the current owner, current complete view, recovery protection and server
checks must still approve each request.

| Operation | Public signature | Required behavior and limit |
|---|---|---|
| Start a study session | `roadmap_start_session(p_task_id uuid, p_day_key text, p_source text default 'roadmap') → uuid` | Current verified nonanonymous owner; owned existing task; original logical day. Existing task/day session identity is reused. |
| Daily checkbox | `ga_roadmap_set_daily_task(p_task_id uuid, p_expected_updated_at timestamptz, p_done boolean, p_day_key text, p_request_id uuid) → jsonb` | Task must be a `task` with `daily-routine`; original timestamp/day/request. Task, streak and session are one transaction. It is not an ordinary completion API. |
| Daily reset | `ga_roadmap_reset_daily_tasks(p_tasks jsonb, p_day_key text, p_timezone text, p_request_id uuid) → jsonb` | 1–100 explicit IDs and versions; 32 KiB server input bound; valid timezone and current logical day after lock waits. Only overdue completed daily tasks qualify. |
| Task metadata | `ga_roadmap_edit_tasks(p_tasks jsonb, p_request_id uuid) → jsonb` | 1–100 explicit targets; only `title`, `tags`, `expanded`. 48 KiB saved client request / 64 KiB server JSON; title ≤4,096 UTF-8 bytes, ≤32 unique tags of ≤80 bytes. |
| Explicit-parent task creation | `ga_roadmap_create_tasks(p_payload jsonb, p_request_id uuid) → jsonb` | Candidate uses `kind:'task'`, one explicit original task UUID and explicit parent/null. The server reserves identities and checks ownership/parent kind. Existing identities are not adopted. |
| Folder, move, reorder, delete | `ga_roadmap_structure(p_payload jsonb, p_request_id uuid) → jsonb` | Exact current IDs, original timestamps/titles, explicit destinations and complete deletion descendants. ≤100 targets; 48 KiB client / 64 KiB server, owner tree ≤5,000 rows, deletion history ≤1 MiB. |
| Add daily log | `ga_roadmap_add_log(p_entry_id uuid, p_entry jsonb, p_request_id uuid) → jsonb` | Stable entry/request IDs and original calendar day. Optional owned task; whole minutes 1–1,440; context ≤128 UTF-8 bytes, notes ≤16 KiB; 24 KiB client / 32 KiB server. |
| Comparison edit | `ga_roadmap_edit_comparison(p_comparison_id uuid, p_expected_updated_at timestamptz, p_patch jsonb, p_request_id uuid) → jsonb` | Exact comparison/version. Only weights and chosen item; chosen item must belong to the same comparison. ≤64 weights, integer values 0–3; ≤8 KiB patch. |
| Comparison preview | `ga_roadmap_preview_import(p_comparison_id uuid) → jsonb` | Owned comparison plus products and opaque current revision. This read does not authorize replacement. |
| Comparison import | `ga_roadmap_import_comparison(p_comparison_id uuid, p_task_id uuid, p_expected_revision text, p_document jsonb, p_request_id uuid) → jsonb` | Exact comparison/task association and original item UUIDs; 1–100 products, 240 KiB client / 256 KiB server. Preserve omitted notes, dates and unaffected state; retain replacement history. |

These are the unchanged contracts in Commonplace candidates
[03](https://github.com/Celeritas7/Commonplace/blob/335f347f43e8e9760ef5bd9bd6528b612a9bbb14/platform/operations/general-apps/03_roadmap_session_owner.sql),
[08](https://github.com/Celeritas7/Commonplace/blob/335f347f43e8e9760ef5bd9bd6528b612a9bbb14/platform/operations/general-apps/08_roadmap_daily_actions.sql),
[10](https://github.com/Celeritas7/Commonplace/blob/335f347f43e8e9760ef5bd9bd6528b612a9bbb14/platform/operations/general-apps/10_roadmap_comparison_edits.sql),
[11](https://github.com/Celeritas7/Commonplace/blob/335f347f43e8e9760ef5bd9bd6528b612a9bbb14/platform/operations/general-apps/11_roadmap_comparison_imports.sql),
[12](https://github.com/Celeritas7/Commonplace/blob/335f347f43e8e9760ef5bd9bd6528b612a9bbb14/platform/operations/general-apps/12_roadmap_daily_reset.sql),
[13](https://github.com/Celeritas7/Commonplace/blob/335f347f43e8e9760ef5bd9bd6528b612a9bbb14/platform/operations/general-apps/13_roadmap_task_edits.sql),
[14](https://github.com/Celeritas7/Commonplace/blob/335f347f43e8e9760ef5bd9bd6528b612a9bbb14/platform/operations/general-apps/14_roadmap_log_entries.sql),
[15](https://github.com/Celeritas7/Commonplace/blob/335f347f43e8e9760ef5bd9bd6528b612a9bbb14/platform/operations/general-apps/15_roadmap_task_creation.sql), and
[16](https://github.com/Celeritas7/Commonplace/blob/335f347f43e8e9760ef5bd9bd6528b612a9bbb14/platform/operations/general-apps/16_roadmap_structure.sql).
Candidates 01/03/09 and the exact additional prerequisites declared by each SQL
file remain mandatory. There is no automatic migration or prerequisite installer
in the client candidate.

Each checked writer authenticates the current owner and rechecks the current
server control before using its private receipt. A retry keeps its original
request, day, UUIDs and payload. A receipt is not permission to replay after
revocation, or to overwrite a newer current row. Requests rejected for a changed
version remain saved for review. Deleting a task through candidate 16 retains
sessions, logs, comparisons and suggestion history with nullable task links;
the exact original rows and removed resources remain in its private history.
It does not provide a restore API or authorize reuse of deleted identities.

## Read and protection contracts

`ga_roadmap_recovery_hold_projection()` is the only recovery projection used by
this candidate. Its exact response is:

```text
{ owner_id, qualified:false, revision, records:[{task_id,state,row_digest}] }
```

`state` is `held`, `unresolved`, `conflict`, or `paired-review-required`. All four
are protected. The projection contains protected inventory, not an allowlist of
ordinary tasks. Its revision and row digests describe the current snapshot;
they are opaque, nonmonotonic and not authorization tokens. It exposes neither
private hold decision IDs nor source addresses, before-images or other owners.
The exact implementation is in the
[C1 disposable prototype](https://github.com/Celeritas7/Commonplace/blob/335f347f43e8e9760ef5bd9bd6528b612a9bbb14/platform/acceptance/rm-a4d2c1-hold-prototype.sql).

An ordinary task can be considered only after a fresh owner-bound projection
and a complete current owned task graph agree. Missing parents, cycles,
duplicate or foreign IDs, missing projected IDs, unprojected mirror tags,
truncated reads, failed related reads or an obsolete account/read context must
leave the candidate read-only. Related references are resolved from actual
loaded owned rows; absence is not evidence of an ordinary target. Candidate
lifecycle tests cover current-token leases, bounded read completeness and
invalidation. A successful read is not a catalog or writer-closure attestation.

There is **no reviewed public Roadmap capability, installed-schema version,
client-version admission, or deployment-preflight RPC** at this pin. The
private `client_cutovers` table in candidate 01 covers Code Sensei, HealthLog
archive and Eagle; it does not register Roadmap. Do not invent a capability
response, reinterpret `qualified:false`, or enable the application from a
successful projection. Catalog, effective privileges, triggers, policies and
installed routine definitions require the separate A5B review.

## Mirror and completion gates stay closed

The compatible mirror API is
`ga_roadmap_receive_task_event(p_seq bigint)` followed, only after applying its
exact result visibly, by `ga_roadmap_ack_task_event(p_seq bigint)`. Both accept
only the original safe positive sequence, ≤9,007,199,254,740,991. The server
loads the full owned event; the client cannot submit a guessed target/address
or synthesize a receive/ACK receipt. The old three-argument receiver is not a
browser route. See
[candidate 21B](https://github.com/Celeritas7/Commonplace/blob/335f347f43e8e9760ef5bd9bd6528b612a9bbb14/platform/operations/general-apps/21b_roadmap_mirror_audio_compatibility.sql).

Existing delivered legacy events without actual private receive evidence are
rejected. Existing links require their exact checked pair. Source progress
(`last_seq`/`last_payload`) and applied source/completion effect ordering
(`effect_seq`) remain separate. Neither D3's 241 prepared mappings nor the 69
individual unresolved/preserved dispositions creates that proof. Tagged
unpaired tasks still participate in the owner-wide admission refusal; held
tasks are not an exemption. The D2E bigint control is preservation evidence,
not a safe JavaScript event sequence.

The private mirror, hub, completion, consumer, shared-document, publication
and study-source admission rows are independent server gates, not public
capabilities and not client settings. The candidate must not grant, infer or
repair any of them. Recovery of an already saved completion keeps the exact
original request; it does not enable publication or prepare a substitute
request. No new pair, hold/release, receipt, orphan cleanup or adoption action
belongs to A5A.

## What stale-client containment does and does not prove

The corrected candidate adds browser safeguards, but browser code cannot
contain an already running older build. The independently installed server
protections remain the authority:

- C1/C2 protect held and unresolved targets, ancestors, indirect references
  and old/new reference identities. Changing a projection in the browser
  cannot authorize a protected mutation.
- C3B2/C3B3 protect retained native, shared, stream, reminder and replay
  evidence. A historical receipt does not bypass current ownership, protection
  or admission checks.
- C3C locks the current confirmed, nonanonymous `auth.users` row before owner
  or request advisory waits, so confirmation revocation cannot slip through a
  stale identity check. See the
  [exact identity correction](https://github.com/Celeritas7/Commonplace/blob/335f347f43e8e9760ef5bd9bd6528b612a9bbb14/platform/acceptance/rm-a4d2c3c-identity-prototype.sql).
- Current global pause and individual admission controls independently reject
  their covered routines, including retained requests.

Those disposable prototypes are not a production installation. They also do
not constitute a universal browser-build rejection rule: ordinary direct
Roadmap CRUD is retained by parts of candidates 03/09. Candidate 90 explicitly
does not freeze all legacy direct writes. A5B must review every installed
writer, effective grant, trigger and actual caller, and contain the old paths
in the coordinated cutover. An `x-akatsuki-app` header is a routing label,
not application authentication. See the
[operation/readiness guidance](https://github.com/Celeritas7/Commonplace/blob/335f347f43e8e9760ef5bd9bd6528b612a9bbb14/platform/operations/general-apps/README.md).

## Explicit A5B gaps

| Unavailable candidate operation | Actual server situation | Required closure before enabling |
|---|---|---|
| Ordinary non-daily checkbox | Candidate 08 returns `22023 / daily task required`; candidate 13 rejects `done` in its patch. `roadmap_complete_session` records a session and is not a task completion replacement. | A reviewed ordinary completion contract with versioning, history, identity/protection and retry semantics, or an explicit product decision to retain the restriction. |
| Resource addition/deletion | Legacy caller directly inserts/deletes `roadmap_task_resources`; no checked replacement RPC is prepared. | A reviewed owned/versioned writer, retained deletion history, indirect target checks and old-writer containment. |
| Log deletion | Candidate 14 adds logs. Its creation receipt does not authorize deletion. | A separately reviewed deletion/history/retry contract and corresponding client. |
| Settings and role overrides | Legacy `roadmap_user_settings` upsert remains the old path; no checked replacement RPC exists. | Review exact settings ownership/defaults, version conflict behavior, original drafts and old writers. A local focus selection is separate and may remain local. |
| Quick capture and inferred folders | Candidate 15 does implement `kind:'capture'`, but chooses `Captured` and category folders by title and creates missing groups. The candidate permits explicit-parent creation only. | Review the actual exact parent/folder identities and root policy. Do not guess a canonical recovery folder, infer identity from a title, or turn on capture to bypass that review. |
| Mirror, shared, suggestion, reminder and new completion delivery | Existing APIs have separate source/ordering and private admission dependencies; A5A keeps the automatic paths closed. | Current real D2E/D3 evidence, exact pair/receipt reconciliation as separately approved, coordinated writer/caller review and explicit cutover approval. |

## Qualification and evidence boundaries

`access/tests/client-server-contract.test.mjs` creates one memory-only PGlite
PostgreSQL database from the exact pinned Commonplace fixture and unchanged
native candidates 01/03/08–16. It queries the real `pg_proc` arguments, return
types, security-definer settings and effective browser execution privileges,
then calls every prepared native API through the existing TypeScript
controllers. It checks actual retry identities, retained history, exact
rejection codes, stale/mixed/foreign requests, current confirmation, anonymous
claims and global pause. A complete eight-table SQL read separately verifies
legitimate nullable settings and log history without mutating the response or
inventing defaults, dates or database writes. A missing pin, changed tracked source, missing required
checkout or unexpected error fails the test; it cannot become a successful skip.

Run from the Roadmap repository, with the pinned checkout path:

```sh
RM_A5A_COMMONPLACE_ROOT=../Commonplace_D3 RM_A5A_SERVER_REQUIRED=1 \
  node --experimental-strip-types --test access/tests/client-server-contract.test.mjs
```

The local focused qualification passed all seven tests with no skips: ten actual
native APIs, 27 SQL-level RPC calls and all eight read collections. Legitimate
nullable history and the source checkout remained unchanged.
The final published candidate head must independently pass its required CI gate.

This focused test has no Auth/PostgREST transport or concurrent sessions and
does not install the hold prototypes. It deliberately asserts that the native
chain alone has no recovery projection. It cannot qualify production, signed
transport, hold protection or deployment readiness.

The unchanged D3 workflow remains the full same-database prerequisite gate.
At PR56 head `db71a4ddd66e2083ecba103524d5221a60bf2e57`, its
[push run](https://github.com/Celeritas7/Roadmap_advanced/actions/runs/47121436962)
and [pull-request run](https://github.com/Celeritas7/Roadmap_advanced/actions/runs/47121600202)
both passed the companion renderer tests, 101 integrated SQL groups and 117
signed combined groups, including the 14 Roadmap D3 groups. Both verified
disposable stack cleanup and unchanged original Commonplace sources. Their
production, projection, execution and admission flags remained false. That
historical result does not replace checks of a later candidate head or current
hosted prerequisites. A5A's candidate workflow separately runs its exact source
preparation, runtime, real-controller SQL, typecheck, build and browser checks.

Production qualification, hosted execution, deployment, activation, pair
adoption, receipt synthesis and admission remain **false**.
