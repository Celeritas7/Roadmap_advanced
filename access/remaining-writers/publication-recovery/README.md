# Original publication rejection recovery

This phase continues merged #107 at
`91f6f3f45e525ada189a2a15b9a452229500fbd8`.
It preserves the original suggestion interface and makes its existing
rejected-draft recovery usable through the target signed transport.

## Why the saved draft could get stuck

The source26 combined revision covers the private suggestion and shared
banner. It does not include the current task row. A task can therefore change
after the original **Review next suggestion** control captures a proposal,
while the combined publication revision remains unchanged. The writer checks
the task and refuses the stale proposal with `publication task changed`.

The pinned source uses SQLSTATE `40001` for that permanent refusal.
PostgREST12.2.3 runs it through Hasql's retrying transaction runner; the client
can reach its deadline without receiving the refusal. Its durable request
correctly stays saved, but the original explicit rejected-draft archive is
unavailable. The predecessor signed test reproduces this behavior before
applying the candidate.

## Exact server change

`source.mjs` derives two routine candidates from the same pinned Commonplace
source26 used by #107. Only the following raises change from `40001` to
`PT409`:

| Existing message | Raise sites |
| --- | ---: |
| `publication task changed` | 1 |
| `publication native address changed` | 1 |
| `publication mirror changed` | 2 |
| `existing banner requires reconciliation` | 1 |
| `suggestion identity already used` | 1 |
| `no live suggestion to synchronize` | 1 |
| `original suggestion cannot be replaced` | 1 |
| `live suggestion must be retained or explicitly replaced` | 1 |

Each changed site occurs before publication writes on its executed branch.
The writer checks the matching publication receipt first and returns it
before task validation. It also checks for an ambiguous existing shared
receipt before reaching these refusals. That ambiguity remains `40001`, as
do source26's six post-write invariant exceptions and source23's five
invariant exceptions. There is no catch-all translation of serialization
errors, change to admission, permission change or receipt adoption.

The fixture adapter changes only the two exact routine bodies. It verifies
the predecessor and candidate bodies, keeps their OIDs and all other
`pg_proc` fields, and checks all other catalog records, table rows and
sequence values. Apply and restore are atomic and restricted to the existing
disposable PostgreSQL17.6 identity. The original sources, migrations,
containment composition and earlier source pins remain unchanged.

## Original client behavior

`preparePublicationRecoveryUi()` extends `prepareSuggestionUi()` and returns
the same disposable App. It adds only the eight exact `PT409:message` pairs
to the retained publication contract's allowlist. All older pairs remain.
The original PublicationRecovery component, account lifecycle, Web Lock,
request format, storage key, history and receipt validation are reused.

A refusal leaves the original request saved. **Keep rejected publication in
history** requires the same controller's exact refusal object and the
unchanged durable slot bytes. It archives the original intent only when the
user presses that existing button. It sends no replacement. Reload discards
the in-memory proof and requires a fresh signed retry before archive is
available. Foreign storage, older answer queues and previous history are
preserved.

A timeout, lost response, unlisted error, changed slot or retired account
cannot authorize a rejected archive. The successful-response-loss case
commits a real publication, then changes the task again, reloads and retries
the exact request. The receipt must still return `saved` and be archived as
such, with no second publication effect or sequence allocation.

## Qualification and limits

The new runner first retains the complete #107 atomic package and signed
Roadmap/Weekly Focus, ordinary answer, source publication and original UI
suites. Additional fixtures create fresh synthetic owners, categorized native
tasks and explicit admissions. They do not overwrite earlier suggestions,
banners or receipts. Native tasks use the existing `dx` project and matching
`dx:root` address, so the original Home and suggestion ranking see a real
eligible task. All nine changed refusal sites are exercised through the real
signed API. The original Home's empty-road rendering defect, exposed by an
uncategorized-only fixture, remains a separate application follow-up; empty
or fully filtered Home views are not qualified by this publication suite.

The original browser controls exercise Review/Save with a remote task edit,
exact rejection, changed storage bytes, reload, explicit archive and fresh
review. A real committed response is then lost and recovered after a later
task edit. A separate real SDK sign-out occurs while delivery of a real
refusal is delayed; the retired view keeps its original saved bytes.
Successful reads and writes are never fabricated in HTTP. Provider replies
and response-delivery faults are explicitly synthetic.

The prior Auth row-lock refusal remains first. Functional tests retain
#106's temporary `UPDATE(id)` lease to the fixture's existing operator and
restore the original raw ACL afterward. This does not qualify actual Auth
authority or the private dependency graph. The complete inverse still
refuses retained activity, all forty privilege cells remain checked, and its
refusal must preserve all added evidence.

Run only in the existing disposable development/CI environment:

```sh
node --test access/remaining-writers/publication-recovery/client.test.mjs
node access/remaining-writers/publication-recovery/run.mjs --fixture
```

The mandatory workflow supplies the existing pinned Commonplace, Akatsuki
and Weekly Focus checkouts, PostgreSQL17.6, PostgREST12.2.3 and locked browser
dependencies. No owner-PC script, new private upload, hosted connection,
installation or activation is part of this phase. Protected reasoned-skip
handoff, exact mirror ranking and its source26 pair dependency, automatic
publication/tagging, companion rollout and actual old/offline clients remain
separate work. The completed private continuation stays held.

CI runs this complete recovery suite before the older standalone full-suite
steps to expose new failures sooner. Its own predecessor cases still run
before the candidate, and every older standalone workflow step is retained.
