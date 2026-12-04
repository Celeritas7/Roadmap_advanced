# RM-A5C — Same-owner exact-source cohort experiment

Continue merged #65 at `b0e4c44852d9ed6aa846490b1599cbc9227198c3`. Preserve the exact Commonplace
qualification `d11e95ea77c42dfb2ef7e83ae17d1e4f3e387e8a`, the original
A5B browser and SQL qualification and the stopped-mode comparison.

The existing receiver is intentionally one reviewed source per owner. This
experiment removes that limitation for a **fixed 2–8 fresh-source cohort**
without permitting arbitrary owner-wide delivery. Before delivery, each exact
source requires its own immutable future-event permit and distinct synthetic
creation review. Cohort membership is immutable; existing admitted owners
cannot be extended through this mechanism, and legacy adoption remains outside
the cohort. Matching tuple aliases, missing members, unreviewed sources and
attempted membership changes refuse. The original receiver, exact-source
history and ACK checks remain authoritative. The shared preservation digest
excludes another cohort link only when its exact address is a declared member
with a fresh permit, pair and genuine matching ACK; legacy links and roots
remain included. No historic receipt is synthesized.

The existing queue API selects the earliest eligible pending sequence across
exact reviewed sources, retaining the existing envelope and owner-bound
client compatibility. Revocation is per source, with no fallback to its
earlier event permit. Old single-source owners retain their behavior.
The predecessor suite is run unchanged before the four body-only deltas,
with a preserved row witness and original 24 C3C guards.

## Limits

This is disposable SQL evidence, **not** a production installer, signed
PostgREST acceptance, independent database connections, trusted source-creation
attestation, complete ordinary multi-source client deployment or all-source
admission. The fixed fresh-only cohort does not admit the 241 legacy links,
69 unresolved candidates or original A1 case. The prior broad C3C chain is
still a test prerequisite, not a proposed production installation. The
minimum enabled fence/receiver compatibility and ordinary writer closure
remain required; #65 stopped-mode containment cannot itself allow delivery.
Full reviewed recovery/backup, exact roots, normal-list visibility,
completion/reminder integration and separate exact approvals are still needed.
No hosted inspection, writes, admissions, deployments or activation.
Production NO-GO. Retain RM-A5C, A6 and A7 without additional phases.
