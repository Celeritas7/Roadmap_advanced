# RM-A5C — Checked stream in the actual Plan

Continue merged #71 at `51f06a7099ea2b1808aa2c93bae8e070b64215ce` (all nine exact-head checks passed).

This batch composes the already qualified native-document boundary, the
checked stream, the complete task snapshot and the actual Plan renderer.
No new database routines, schema or privilege changes are proposed. Keep
the full canonical task collection in the native store; the reversible
Linked mirrors only projection is applied solely in the Plan rendering
components. Do not infer identity from titles or classify legacy records.

The review mode is explicit and read-only for native edits. It refuses
entry while native requests are in flight, holds new native requests and
their asynchronous state setters, pauses native data loops and disables
the Plan controls while reviewing. The exact same account credential is
bound to the stream. No old hub, completion, reminder, or source admission
runs. A reload returns to the ordinary native document.

Use explicit Refresh and Synchronize / confirm controls. The original
durable controller retains the sequence-specific queue until its checked
ACK succeeds. A complete validated snapshot is applied to the canonical
store before confirmation. The receipt must match the exact row and
ancestry actually rendered in All records mode; a filtered or off-plan
row cannot be acknowledged. Refresh, filter and reload never send or
acknowledge an event automatically. A failed response or account
retirement leaves the original saved delivery intact.

Run the earlier #69/#70/#71 qualification unchanged, then the integrated
Plan cases against the same disposable signed PostgreSQL/PostgREST stack.
The existing full fixture restore follows. Use synthetic reviewed fresh
events only. Preserve fixture history and real 241 links, 69 unresolved
candidates, four roots and the original A1 records.

## Explicit boundaries

This is a copied App candidate, not a live deployment or production
installer. The conservative review mode holds native actions until
reload. The checked receiver is limited to individually reviewed sources
and events; a real source-creation path and existing-source treatment
still require review. A selected Plan that does not display a pending
source cannot complete its ACK; navigate to the correct Plan by reload
with the saved queue intact. No automatic mirroring is introduced.
Native writes outside this mode, real Supabase Auth, final source
eligibility, real catalog compatibility, and separately approved private
backup/installation/recovery remain open. No hosted inspection, writes,
admission, receipt creation, cleanup, deployment or activation. A5C
continues, A6 and A7 are unchanged. Production NO-GO.

## Combined recovery fixture correction

The first PR #72 signed-callers run passed all integrated Plan scenarios, then
failed the original recovery test's fixed single-row second-owner expectation.
The App stream scenario deliberately retains synthetic ordinary task id(481)
for the second owner, in addition to original id(20). The runner now declares
that exact expected two-row inventory only for --app-stream; earlier modes
still require id(20) alone. The recovery test checks the complete inventory
before checkpoint, compares the full second-owner rows after restore, and
requires the reloaded signed browser to match those exact retained rows.
No task, link or receipt is removed to make the earlier test pass. No runtime
or database behavior changes. The combined suite must be rerun on this head.
