# RM-A5B ordinary native completion — client contract bridge

This is additive preparation within A5B, based on merged Roadmap #59
(`66b6935d34d210a2dc4f59d05e456c0fbd0307d2`) and the exact qualified
Commonplace A5B1 head `d11e95ea77c42dfb2ef7e83ae17d1e4f3e387e8a`.
The moving Commonplace main is not a substitute. No original A5A candidate,
cutover census, prior source pin, runtime file, migration or deployment is changed.

The controller uses the existing A5A account/token-generation RPC binding.
It requires an explicit task-only or exact suggestion review, preserves the
PostgreSQL timestamp and suggestion revision without normalization, verifies
the opaque full-row hash, and saves one original owner-bound request before
any mutation. It does not read a cached/latest suggestion, call legacy
markDone, or automatically send saved work. An uncertain result, stale
generation, incorrect receipt or failed current-state application retains the
request; replay accepts current rather than historical task state.

The adapter deliberately requires a caller-supplied current protection gate,
exclusive writer interlock shared with other operations, durable storage and
synchronous current-state acceptance. These are required integration inputs,
not proof that the existing application provides them. The isolated controller
does not mount a UI, extend the A5A recovery transport allowlist, enable the
old checkbox, or admit a source pair. Actual candidate wiring must explicitly
integrate these gates, preserve existing pending task/daily/structure work,
use cross-tab locking or refuse unsupported locking, and handle fresh owner
readback after application without acknowledging an old generation.

Tests cover deliberate retry after uncertainty, exact response matching,
explicit suggestion selection, original request retention, failed local
application, storage failure, generation retirement and owner isolation.
The dedicated CI uses the exact A5B1 server, existing complete C3C/A5B1
disposable qualification and a new client-to-SQL bridge. The SQL bridge is
not signed PostgREST, browser or device acceptance. Results must be checked
at the final exact PR head before manual merge. The existing PR #59 witness
and D3 hosted evidence are not repeated by this change.

Remaining A5B work: actual isolated candidate UI, transport and shared
interlock wiring with signed/browser tests; resource add/delete, log delete,
settings/role overrides and explicit-ID folder capture; successor writer
census, effective privilege closure, exact folder routing and compatible
installation/recovery readiness. No new top-level phase is created.
All production, installation, admission, receipt synthesis, cleanup and
activation authority remains false. A5C, A6 and A7 remain separately gated.
