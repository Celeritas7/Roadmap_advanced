# C4-R-B — prepared Roadmap consumer and study sender

**1 December 2026 (Japan). Preparation only.** Commonplace #217 is merged,
including candidate 37's exact no-reply acknowledgement contract. This phase
reconciles the actual prepared callers with that server contract. Changes stay
under `access/`; the generated staging copy remains ignored. Production source,
automatic hub startup, Auth storage and deployment configuration are unchanged.

## Exact acknowledgement contract

Both prepared Roadmap handlers require exactly five fields from
`ga_roadmap_ack_consumer_event`:

```js
{ seq, kind, status: 'delivered', outcome, replayed }
```

The sequence and kind identify the original event. The outcome must equal the
immutable outcome returned when that event was received, and `replayed` must be
a boolean. Suggestion outcomes are `applied`, `already_answered` or `unknown`;
study receipt outcomes are `reported`, `preserved` or `superseded`. Extra fields,
legacy `reply`/`reply_seq` evidence and valid but different outcomes are refused.
The existing render-before-confirm order and saved-byte/account checks remain.

An incoming suggestion validates candidate 37's complete `normalized` answer,
including the original source, sequence, action, reason and timestamp. A replay
may return a different valid logical day because another device committed first.
Every other field must still match the retained intent. The first committed day
is exposed in the checked result; it does not rewrite the original retry slot.
The native local-answer path remains separate. Skip publication keeps its exact
server-provided target, payload, source clock and idempotency key.

Study receipt outcome and current-view outcome remain distinct. A replay may
display a newer, preserved or removed study row, while its acknowledgement must
still match the original `receipt_outcome`. A current-view `removed` outcome
cannot become a study acknowledgement outcome.

## Prepared Japanese-study sender

The existing loopback-only fixture continues to wrap the pinned source:

| Source | Exact identity |
| --- | --- |
| Repository | `Celeritas7/Japanese_study_app_advanced` |
| Commit | `9dc3ecf44371d26891ee4e883eada84140fbf3e4` |
| File | `js/rmSession.js` |
| SHA-256 | `200465e82cc44cd527d41f5519151a0184639a736e6c323a6eae9c69805c7aa4` |

The prepared sender reads the original owner/sequence/effect and requires both
public `reply` and `reply_seq` to be explicitly null. Missing columns, changed
source clock, payload, owner or other effect fields hold the original report.
The private status API must return an exact three-field pending response
`{seq, kind, status: 'pending'}` or the exact five-field delivered response above.
Only the three study receipt outcomes are accepted. An unchecked public
`delivered` flag is insufficient.

The launch API, journal namespace/format and original-account session capture
are unchanged. A delayed response across A–B–A account changes or newer saved
bytes cannot confirm the older intent. A storage failure retains the original
report. No old journal is migrated, pruned or adopted by another account.

## Reference reconciliation

Roadmap reference #32 remains unchanged at
`cee46bbd4d365d35d49413b4d258c1898eaad1d7`. Reconcile its regressions with
merged #33 and later prepared work; do not merge the reference wholesale.

| Reference behavior | Retained or strengthened behavior |
| --- | --- |
| Private no-reply acknowledgement | Exact five-field receipt, bound to the expected immutable outcome |
| First-device logical day | Complete normalized answer validation; later-day retry keeps original journal bytes |
| Study source clock rejection | Complete original effect comparison, explicit null reply columns |
| Delayed sender status across A–B–A | Original epoch, owner, token and exact saved-byte checks remain |
| Current study view versus receipt | Main's distinct `deliveryOutcome` remains; `removed` is not accepted as a receipt outcome |
| UI recovery after failed acknowledgement | Actual prepared adapter/recovery tests retain the journal, then clear only after render and exact confirmation |

## Validation and paired evidence

The native suite covers exact and malformed proof shapes, altered evidence,
first-day replay, immutable study outcomes, saved-byte races and storage failure.
The browser suite exercises the actual generated adapters, sync handlers,
recovery controls and render-before-confirm order. Repeat it with:

```sh
npm ci --ignore-scripts
node --experimental-strip-types --test access/tests/*.test.mjs
node access/prepare-staging.mjs --fixture
npx tsc --noEmit --project .staging/session-fixture/tsconfig.json
npx vite build .staging/session-fixture --config .staging/session-fixture/vite.config.ts
node --experimental-strip-types --test access/tests/*.browser.mjs
```

Commonplace's paired disposable acceptance pins the exact prepared caller
sources and exercises their factories, account-bound RPC wrapper and sender
against real local Supabase Auth/PostgreSQL. That complements the rendered
Roadmap browser tests; it does not claim that the whole Roadmap UI is rendered
inside Commonplace's backend fixture. Final PR checks record the tested heads.

This completes only the prepared caller part of C4-R. The Calendar #4 and
Sukkiri #4 reference-specific regression review, Review 3, N10 and separate
hosted/deployed/offline/device qualification remain. Server and caller changes
require coordinated release review before any production cutover. No hosted
SQL, installation, enrollment, restoration or activation is authorized here.
