# RM-A5A — Corrected client preparation

## Result and scope

This phase prepares a reproducible Roadmap client candidate from merged PR #56
at `ce4694c86f44b05a97a96c1acbeb66b3b00e4696`. Its server contract is Commonplace
`335f347f43e8e9760ef5bd9bd6528b612a9bbb14` (PR #260).

The candidate composes the reviewed session, ordinary-write, account-owned queue,
checked mirror/completion, and recovery-inventory clients in a separate output:
`.staging/client-candidate`. It adds a complete owner-bound read, an account and
freshness lifecycle, explicit recovery status, and truthful controls for the
native operations the existing server actually supports.

Only `access/` and the dedicated candidate CI workflow change. Merging these
files does not match the existing Pages deployment path filter. Root runtime,
production auth storage, existing preview builders, SQL candidates and previous
qualification runners retain their separate history.

The preparation profile accepts a local test origin and the fixed disposable
service `http://127.0.0.1:54321` only. No hosted URL, real credential, environment
file or deployment option is accepted. The candidate has a separate fixture auth
key, disables OAuth callback detection, and does not clear existing browser data.

All production, deployment, activation, pair-adoption, receipt-synthesis and
admission flags in `CLIENT-CANDIDATE.json` are false. A successful build or test
does not authorize a hosted operation.

## Why a new candidate is necessary

The deployed client still contains legacy direct writers and a boolean sign-in
state. It can retain an initialized view across a change between two signed-in
accounts. Its asynchronous writes, global hub maps and old local queue do not
provide the owner and generation guarantees required by the checked contracts.

Existing isolated clients already implement the qualified replacements.
The recovery-inventory preview protects unresolved and held records, but some
enabled-looking ordinary controls reach intentionally refused legacy paths.
A5A composes those protections into one reviewable client and makes the remaining
unsupported operations visible.

## Prepared ordinary operations

`access/client/client-route-contract.mjs` is review metadata, never a permission
grant. Current owned data, protection evidence, original request identity,
server preconditions and server permission checks remain mandatory.

| Operation | Existing server route | Candidate behavior |
| --- | --- | --- |
| Rename, tags, expansion metadata | `ga_roadmap_edit_tasks` | Exact targets, expected timestamps and request IDs; conflicts retain the original request. |
| Create a task under an explicit parent | `ga_roadmap_create_tasks` | Exact parent/task identities; protected or unknown destinations refuse before preparation. |
| Explicit folder, move, reorder, deletion review | `ga_roadmap_structure` | Structural preconditions and descendant checks; deletion retains deliberate confirmation. |
| Daily checkbox and study start | `ga_roadmap_set_daily_task`, `roadmap_start_session` | Original task, account and logical day; daily changes remain atomic on the server. |
| Daily reset | `ga_roadmap_reset_daily_tasks` | Exact pending targets and timestamps; no direct-write fallback. |
| Add a daily log | `ga_roadmap_add_log` | Durable request before transmission and checked acknowledgement. |
| Comparison edits/imports | `ga_roadmap_edit_comparison`, `ga_roadmap_preview_import`, `ga_roadmap_import_comparison` | Versioned explicit identities and the existing import review. |
| Protected inventory | `ga_roadmap_recovery_hold_projection` | Preservation status with `qualified:false`; not installed-schema or admission evidence. |

The Plan view exposes the retained checked Tree in an expandable task-folder
editor. Ordinary editing and explicit-parent creation are reachable through the
actual App rather than a separate test-only mount.

### Existing server gaps

These controls are unavailable in the candidate. They remain prerequisites for
a complete production cutover and require A5B resolution.

| Operation | Concrete reason |
| --- | --- |
| Mark an ordinary non-daily task done | Candidate 08 requires `daily-routine`; candidate 13 accepts only title, tags and expanded. Neither substitutes for native completion. |
| Add/delete a resource | No reviewed resource mutation RPC replaces the legacy direct writer. |
| Delete a log | Candidate 14 adds logs; it does not provide checked deletion. |
| Persist role/account settings | No reviewed replacement for the legacy settings upsert. Local appearance remains available. |
| Quick capture into inferred folders | Candidate 15 supports capture but resolves Captured/category folders by title. Explicit folder selection is required first; draft text is retained. |
| Automatic mirrors, shared publication and reminders | Independent admission, writer, folder, installation and completion gates remain open. |

Do not retag an ordinary task as daily to bypass this gap, enable a direct table
writer, infer a canonical folder from a title, or advertise disabled actions as
successful saves. [Server prerequisites](RM-A5A-SERVER-PREREQUISITES.md) record the
reviewed SQL contracts and bounded disposable qualification.

## Account, reads and recovery

The candidate captures one owner and token generation before a read or native
RPC. Asynchronous boundaries recheck that generation. An old account's response
cannot install a task view, acknowledge another account's saved work, or display
its data or error messages in another account's view. Generic native error state
may settle behind the permanent reload gate; it cannot reopen the old view.

The initial read requires complete, explicitly owner-filtered collections and
exact counts. Missing counts, duplicate/foreign records, incomplete relations,
unreviewed bounds, transport failures or invalid protected inventory leave
actions unavailable. Partial results cannot become a successful empty account.
These separate HTTP reads are not a transactionally atomic database snapshot;
server locking, versions and current graph checks remain authoritative.

The current read bound is 1,000 rows per collection and one settings row. Any
larger exact count requires a reviewed read extension; it is never silently
truncated. Known nullable legacy settings and log dates/timestamps are retained
as null. The protection lease expires 30 seconds after read start, so a slow
response does not receive a fresh lease merely because it eventually arrived.

Account changes clear visible owned data and require safe reload. Returning
A → B → A does not revive the previous generation. Pending requests and original
legacy queue bytes remain in their existing storage. Same-owner token changes
invalidate protection evidence.

Offline, page lifecycle and freshness changes invalidate action eligibility.
Reconnect permits a new read; it does not flush saved requests. The user refreshes
the owned view and deliberately retries the original action. An unconfirmed
response cannot become a successful save, and reload does not rewrite its payload,
logical day or request ID.

## Stale clients and installed prerequisites

This candidate prevents its own unsupported direct writes and rejects stale
asynchronous results. It cannot disable an already-open old client on another
device. Database fences, checked acknowledgements, server identity and privilege
closure remain necessary to contain old and in-flight writers.

No public installed-schema/capability API exists at the pinned server baseline.
A successful recovery projection proves neither installation of every guard nor
permission to receive or adopt a pair. A5B must compare the approved catalog,
grants, function definitions, triggers, caller inventory and folder selection
against the exact candidate chain. Existing full D3 SQL and signed qualification
remain separate evidence for those server contracts.

## Reproduction and evidence

Use locked dependencies and Node 22:

~~~sh
npm ci --ignore-scripts
node --experimental-strip-types --test access/tests/client-candidate.test.mjs access/tests/client-runtime.test.mjs
node access/prepare-client-candidate.mjs --fixture
npx tsc --noEmit --project .staging/client-candidate/tsconfig.json
npx vite build .staging/client-candidate --config .staging/client-candidate/vite.config.ts
npx playwright install chromium
node --experimental-strip-types --test access/tests/client-candidate.browser.mjs
~~~

The `Roadmap client candidate` workflow checks out the exact Commonplace pin and
runs `client-server-contract.test.mjs` with `RM_A5A_COMMONPLACE_ROOT` and
`RM_A5A_SERVER_REQUIRED=1`. Missing required inputs fail that job. An optional
local skip is not server evidence. Existing session, D2D, D2E and D3 workflows
continue independently.

The builder verifies all 92 original runtime inputs and 90 predecessor compiler
inputs, rejects drift and symlinks, and records SHA-256 hashes of its own compiler
and every generated file. It excludes environment files, uses a stable build ID,
and preserves previous output if preparation fails. `CLIENT-CANDIDATE.json`
identifies exact sources and false authority flags; it is not an installation
manifest or execution descriptor.

Browser tests exercise the actual App, account switching, saved retry recovery,
unavailable controls and protected-target refusals through a synthetic local
transport. Device behavior and hosted authorization remain separate acceptance.

## Remaining gates

| Phase | Required work |
| --- | --- |
| D2E real pilot | Fresh private evidence, exact operator review and separately approved preservation operation. |
| D3 real reconciliation | Current owner-wide evidence, all 241 mappings, all 69 individual dispositions, historical gaps and admission-contract review. |
| A5B | Missing native writer contracts, current prerequisites/catalog, writer closure, exact folder selection, installation order, client configuration and cutover approval. |
| A5C | Only individually approved recovery, installation and deployment operations in reviewed order. |
| A6 | Desktop, Android and iPad acceptance of one new exact source/task/link identity across refresh and retry. |
| A7 | Exact completion roundtrip, reminder origin, account isolation and final GO/NO-GO; Weekly Focus handoff. |

The 241 legacy links, 69 unlinked candidates, original A1 pilot and four original
roots retain their real-data gates. No private evidence, real account identifier
or source address belongs in Git. Roadmap #32, Commonplace Excel/EA-5/G0 and
unrelated application work are outside this phase.

After A5A CI is reviewed and the PR is manually merged, the next repository phase
is A5B. Production activation remains **NO-GO**.
