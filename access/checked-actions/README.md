# RM-A5C checked completion and skip (disposable roundtrip)

Continue merged PR #87 at `e99449d5cfa93b0fb79fdab38d032659e696d87e`. No new numbered phase. The original production-shaped draft and deployed paths are untouched.

## Implemented candidate

- One immutable checked command per exact owner/source/base event. Two devices requesting the same effect obtain the canonical command; incompatible effects, historical unadmitted rows, stale bases, foreign accounts and changed payloads are refused. The original source and pair admission requirements remain in force.
- The existing Akatsuki registry-validated publish, consume, defer and ACK routines are reused. Only an exact prepared outgoing effect passes the fence. An acknowledgment requires the matching WF C6 intent and receipt in the owner's existing entries journal. A repeated ACK retains the original reply/timestamp/sequence. Generic legacy reply mutation remains denied. Same-owner application claims are **not independent app authentication**; the receipt is an owner-scoped recovery witness, not an unforgeable signature. No new direct writer grant on WF entries or Auth and no additional service.
- The checked receiver's history predicate admits only exact matching later command records. Unknown history and tuple aliases stay held. A historical done or skip reply never updates a Roadmap task; successful effects wait for a later checked, acknowledged WF task projection. A later reopen can supersede the result; existing per-event review remains mandatory.
- New client controller stores the original owner/task/base/request/effect intent before sending, uses the existing account leases and RPC binding, does not automatically replay, and removes only the exact saved bytes after terminal server status and independent current-view confirmation. Legacy completion, outbox and cursor storage remain unchanged.

## Evidence scope

The new workflow composes the exact previous disposable PostgreSQL 17.6 managed fixture, previous projection and original Commonplace/Akatsuki catalog source. It exercises the real hub SQL with synthetic WF C6 journal rows and checks duplicate preparation/publication, wrong payloads, ACK without/mismatched receipt, deferral, unchanged ACK retry, one mirror after done/skip and reopening, and preserved historical rows. It separately runs the actual WF C6 handler regression tests pinned at `0968f656a465af74ed2e6ae68062aa65407f4417`. This is not a real hosted, signed browser roundtrip across all three apps. The synthetic journal does not establish actual hosted journal retention or independent WF client identity.

## Remaining before release

Integrate this controller into the normal Roadmap task/banner actions with the exact current snapshot and account lifecycle. Integrate suggestion completion and skip answer history without old reply callbacks, and qualify real signed WF/AK transport and subsequent approved source events. Bind the new private table, routines, ACLs, immutable triggers and exact fence/validator replacements into the existing private candidate and inverse/preservation witnesses; do not treat the previous private draft as compatible. Evaluate actual app role paths, source revocation, historical source migration and production cutover with retained evidence; no automatic historical adoption. Installation, activation, source admission, deployment and cleanup remain unauthorized.
