# RM-A4D1 — Historical mirror identity reconciliation preparation

## Scope and checkpoints

Preparation only. Roadmap #49 is merged at `ec8293852baa9779d7f6895643b8a1cfa2d7160e`.
The user approved both older May 24 root folders as intended destinations **for planning only**.
Preserve all four roots, descendant IDs, current mirror links and task history. No folder change is authorized.
Commonplace #238 is merged at `56bd65efedd06513285d3aa492cef18671d84824`; its owner-wide
inventory SQL blob `3f85bfbdc2a3ecc0b5e42f7babc42790a7e2e952` provides complementary exact
historical suggestion associations, link/event validation, dependency fingerprints and scope limits.
Reuse it under its own approval; do not duplicate its dependency inventory here.

Preserve prior RM-A4B aggregate classifications: 37 strong candidates, 17 unique closely timed
linked targets with different tags, 4 subsequently renamed linked targets, 11 multiple possible
source identities. Total 69. The exact historical A4B SQL and per-ID classification ledger were not
available in the handoff; **do not assign those labels to particular IDs or claim a reconstructed
query is identical**. Preserve the original classifications separately if a private ledger becomes
available. All candidates remain review-only.

## Complementary historical correlation

The legacy receiver (src/lib/rmHub.ts blob `e36a8fe253aa14c62741949ae171a780c1e520b5`) stores
title, parent, done and tags at insert, but no durable source address. Current titles and tags can
change. The exact link maps full source JSON to an exact owned task UUID, not a slash key or title.
A historical delivered upsert may corroborate a candidate via the event window (created_at through
delivered_at with one-second tolerance) and historical payload title; a linked target within one
second of candidate creation is an independent correlation path even with title/tag differences.
SQL btrim handles ordinary spaces, not every JS trim code point; non-string legacy titles and malformed
or deleted event payloads are excluded from positive historical correlation. Unmatched is not proof of
absence. Long event windows, clock precision, retries and coincidental matching titles can create
false positives. No title-only assignment, timestamp-only proof or automatic deletion.

The SELECT-only query returns all bounded distinct exact source possibilities, historical matching
sequences, current link UUIDs, owned target UUIDs, creation delta, metadata equality flags, pending
and deletion markers, and opaque same-tuple variants. It retains no-match and multi-match rows.
It returns candidate UUID, parent, tags, completion and timestamps but no raw task titles or event
payloads. Full source JSON and the report are private. The current delivered link evidence is checked
against owner, route, exact address, sequence, clock, target shape and uniqueness. Foreign target
identities are not returned. This does not establish an immutable original creation receipt, current
WF state, complete dependencies or absence of later/other activity. Use the Commonplace report and
review each candidate independently.

## Hosted approval and review manifest

After merge and **separate** explicit hosted approval, privately supply the exact original verified
owner, linked task, unlinked task, link, sequence and full source address plus expected counts (69
unlinked candidates and 241 links) to the single null APPROVED_INPUTS marker. No actual identities
are checked in. Run in the approved General_apps read-only repeatable-read transaction, with timeouts
and rollback. Stop on anchor/count mismatch, query error, limits (200 candidates, 5,000 links,
20,000 events, 20 addresses per candidate, 400 total, 20 historical sequences or links per source)
or incomplete output. Do not expand bounds or silently drop rows. A compact projection may reduce
transport size only under the same approved scope; obtain separate approval for any follow-up
inspection. No live reads during preparation.

Join the two private evidence reports by exact candidate UUID, verify complete and identical candidate
sets and the original anchor, and compare with the prior A4B ledger if available. Record prior
classification (unknown per ID until ledger available), all possible full source addresses and event
sequences, exact link/target UUIDs, current and historical evidence, dependency counts/fingerprints,
conflicts, and explicit disposition **retain / unresolved / proposed recovery for review**. No
candidate may be marked confirmed by a unique temporal match alone. Validate the 17 tag differences
and four rename cases against historical source evidence rather than assuming that current metadata
disqualifies or confirms them. Keep all 11 ambiguous cases unresolved until independent exact-source
evidence distinguishes them. Any mismatch between collectors, missing ledger, foreign reference,
source variant, orphan/deletion marker, pending event or unexplained history requires review.
An exact-ID recovery manifest is not yet populated or authorized. If independently obtained evidence
cannot disambiguate a row, retain it; do not fabricate a pair or receipt.

RM-A4D2 will prepare recovery/rollback only after this private evidence is reviewed and scope is
approved. RM-A4D3 must still reconcile the 241 authoritative links with checked private pair state;
legacy links are not checked pairs. No SQL writes, schema or permission changes, duplicate cleanup,
folder changes, deployment, pair admission or activation. Production remains NO-GO.

The dedicated PostgreSQL 17 fixture uses synthetic renamed and tag-difference rows, ambiguous
sources, title-only distant matches, opaque source variants, wrong input, count drift, and overflow.
The existing Roadmap session staging job also runs. Manual merge only after exact-head checks.
