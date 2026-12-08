# Original suggestion interface and reviewed publication

This phase continues merged #106 at `c7f419d36e6143e821fa1dc83521bd29bdc40410`.
It adds the original suggestion components to the current staged Roadmap App
and exercises them on the complete disposable containment package. It is not
a hosted installer, an application deployment, or a private writer-closure
decision. The completed private continuation remains held and unchanged.

## Application changes

`prepareSuggestionUi()` extends the existing Akatsuki-compatible App renderer.
It renders the retained staging transforms in their original order, imports
the suggestion dependency graph into a separate source namespace, and uses
the current App's actual store, data transport, and verified account session.
The original native and checked-action implementations remain in place.

The existing Home opens suggestions explicitly. Startup completes its real
reads before mounting the original NowStrip, SuggestionRecovery and
PublicationRecovery. The original banner keeps its markup and controls.

- Newly created NowStrip Start/Skip answers use the local wrapper's `rm`
  identity. Skip retains the original `skipped in Roadmap` reason. No stored
  `roadmap` payload, request ID, day, formatting or queue entry is migrated.
- The banner captures the answered suggestion ID before awaiting the response.
  A refresh that displays a later suggestion cannot cause the older answer to
  mark that later suggestion as answered. Banner and weekly-review dismissal
  storage are owner-scoped; old unscoped keys remain untouched.
- The retained answer and publication recovery controls save requests before
  sending and recover the original request after reload. The existing SDK
  account boundary retires their context on sign-out or account change. The
  port creates no second Auth client or injected session.
- The original Review/Save publication path uses the source26 combined
  suggestion/banner snapshot and writer. It is explicit; background
  publication, old hub consumption/polling and tag writes remain paused.
  External suggestions are read and answered through the original banner;
  new proposal ranking uses native tasks until exact mirror mapping is
  separately initialized. No mapping is invented from a task label.

## Two narrow compatibility changes

The composed package changes one branch of the suggestion row fence. The
existing exact no-fit transition already permits `answer_app = null`; it also
permits `answer_app = 'rm'`, as written by source26. All its original identity,
active-source, row-image and transition checks remain. Only `not doable here`
and `not enough time`, with `missed = false`, qualify. The separate answer-log
fence is unchanged. Sending either reason through the ordinary protected
answer writer still fails before it can produce an unchecked WF effect.
An active exact source with a reserved command retains the existing scope7
no-effect row policy; this is not proof that an app-name header authenticates
a publisher. Command-only scope5 remains held.

Separately, the exact source37 exception `legacy normalized answer requires
reconciliation` changes from SQLSTATE `40001` to `PT409` in the disposable
candidate. The retained controller displays reconciliation and keeps its
queue. The previous #106 suite first demonstrates the original SQL refusal
and real PostgREST timeout; the new browser case then requires one real HTTP
409 response for the same retained legacy evidence. No genuine PostgreSQL
serialization error or other application exception is translated. Other
publication errors using `40001` still require their own transport review.

## Sources and fixture boundaries

Publication/shared routines and their private table shapes come from pinned
Commonplace sources18/23/26 at
`d11e95ea77c42dfb2ef7e83ae17d1e4f3e387e8a`. Exact predecessor and candidate
metadata distinguish necessary state-guard compatibility from untouched
relations, ACLs, triggers and receipts. The source26 bodies remain unchanged.
New publication/shared/mirror admissions describe only the existing exact
synthetic source, live task and fully acknowledged pair. They close after
the new suite; prior admissions and rows are preserved.

The original tag/location reads use the exact pinned R023 tag view and
Commonplace visit/anchor/location fixtures. All browser REST responses come
from real signed PostgREST. Initial task/source enrollment, provider Auth
replies, empty location dependencies, and response-loss faults are explicitly
synthetic. No successful application read or write is fabricated in HTTP.

The managed fixture's original Auth row-lock refusal still runs first.
Functional cases use #106's temporary, exact `UPDATE(id)` lease on the fixture
Auth table to its existing operator; no browser or checked writer receives
Auth write authority. Its original ACL is restored afterward. This does not
qualify actual Auth authority, dependency closure, old deployed clients or
physical devices.

## Acceptance

The new runner preserves the full #106 signed suite, complete atomic install,
empty inverse, all forty privilege cells and final nonempty-inverse refusal.
Additional cases cover:

- Both exact no-fit reasons: old-fence refusal, same-request successful
  publication, coupled private/shared receipts and replay without sequence
  advancement; ordinary protected answer-log refusals remain.
- The original banner race, reproduced with the predecessor post-await ID
  lookup and corrected with the captured original ID on the same signed API.
- Native Review/Save and Skip; lost committed publication response, reload,
  original retry and retained history; native Start with lost committed answer
  response, reload, session readback and a single history/session effect.
- Protected reasoned skip, unchanged old `roadmap` payload, publication blocked
  by that saved answer, sign-out during a delayed committed answer, and the
  exact legacy reconciliation response. Held queues remain byte-for-byte.
- No unchecked hub publication, direct suggestion mutation, duplicate source
  task, lost earlier history or adopted legacy receipt.

Run only in the disposable development/CI environment with the same pinned
Commonplace, Akatsuki and Weekly Focus checkouts as the existing workflow:

```sh
node access/remaining-writers/suggestion-ui/run.mjs --fixture
```

The mandatory workflow provides the three source-root environment variables,
PostgreSQL17.6, PostgREST12.2.3 and locked browser dependencies. This phase
requires no new owner-PC helper, private recapture, hosted connection or
activation. Actual writer decisions, production Auth authority, companion
rollout, retained real-device work, final private assembly and freshness remain
separate outstanding work.
