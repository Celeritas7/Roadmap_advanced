# RM-A5C — Minimum enabled fresh-source witness

Continue merged #66 at `ca1ff040969e329e216b2df896a02bd28ba80767`, preserving the original Commonplace
qualification pin and all predecessor SQL, browser and preservation tests.
This is a new **disposable comparison**, not the old 33-candidate chain and
not a production installer. It uses the exact four pinned legacy fixture
files, not the actual hosted catalog or private records.

The narrower design uses one dedicated NOLOGIN / NOBYPASSRLS writer role,
owner RLS, exact individually reviewed fresh sources and pending-event
beforeimages, a durable unique task identity, genuine receive and ACK
receipts, explicit reviewed root IDs, and a task/link/event fence that does
not exempt arbitrary postgres-owned definers. The legacy RPC contract
shape and queue envelope are maintained. An old writer or cascading delete
cannot directly change protected records in the tested routes. Two exact
fresh sources can share an owner without sharing a target. A later event
requires its own private exact permit; the prior receipt must be ACKed
before advancing. Deletion retains the target and reactivation reuses it.
No legacy link adoption, historical receipt synthesis or automatic admission.

CI uses a new disposable PostgreSQL 17.6 container and a separately pinned
PostgREST v12.2.3 container, random fixture-only credentials, signed
synthetic claims, a loopback HTTP port and two explicitly observed waiting
database sessions. It is not the actual Supabase Auth issuer or hosted
PostgREST version. There is no supplied target URL, private backup or
production configuration. No paid provider calls; the exact audio fixture
enqueues only a synthetic row. CI owns and removes its two containers.

Deterministic state conflicts return HTTP 409 with code `PT409` and their
specific `RM_MIN_*` reason. They must not use serialization-failure code
`40001`, which the pinned PostgREST version retries. The signed tests require
the exact response for ACK-before-receive, out-of-order receive and injected
receipt failure, and verify that rejected writes roll back. See
[PostgREST 12 custom errors](https://docs.postgrest.org/en/v12/references/errors.html#raise-errors-with-http-status-codes)
and [the upstream retry issue](https://github.com/PostgREST/postgrest/issues/3673).

## Explicit compatibility limits

This alternative must not be substituted for the 19/21B/C3C receiver
without an exact contract and preservation comparison. It intentionally
blocks legacy mirror updates/ACK/defer, protected root edits and mirror
completion publication; it does not implement completion ordering or
automatic trusted future event admission. The exact permits require a real
independent source-creation and event evidence path that is still missing.
The fixture does not prove closure over unknown definer functions, DDL,
privileged role changes, foreign/reverse link dependencies, every native
writer, sequence mutation, Auth revocation races or the real catalog.
The boolean helper is private-schema only; exposure and effective grants
must be checked before any hosted candidate. Existing source/receipt
contracts and full previous tests must remain intact.

After this comparison, reconcile the narrow route against real caller and
metadata constraints, qualify the exact supported client/normal-list
projection and recovery/backup, then obtain separate authorization for
the exact minimum compatible installation and a genuinely new-source
pilot. Preserve the 241 links, 69 unresolved candidates, four roots and
original A1 records. No additional top-level phase or hosted query, write,
admission, permission change, deployment, activation or expenditure.
RM-A5C remains in progress; A6 and A7 unchanged. Production NO-GO.
