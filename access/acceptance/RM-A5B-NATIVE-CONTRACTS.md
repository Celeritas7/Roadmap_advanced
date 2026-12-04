# RM-A5B native prerequisites and unresolved writer contracts

## Scope and result

A5B prepares executable prerequisite review and an explicit native-contract
backlog. It adds no native writer, changes no deployed caller, installs no SQL,
and grants no recovery, installation, deployment or admission authority. The
five gaps remain `missing-reviewed-contract` in
[`native-gaps.mjs`](../readiness/native-gaps.mjs). They are not hypothetical RPCs
and must not be presented as prepared or supported operations.

The reviewed sources are Roadmap `27545b2930e46184e784d6e94a34f5f146c22c99`
(merged A5A) and Commonplace `335f347f43e8e9760ef5bd9bd6528b612a9bbb14`.
The separately observed newer Commonplace main does not replace this contract
pin. Source agreement does not describe any hosted installation. The real D2E
pilot, current D3 evidence, original four roots and separately reviewed cutover
approvals remain required.

## Metadata-only catalog preflight

[`catalog-preflight.sql`](../readiness/catalog-preflight.sql) is prepared for a
separately approved metadata inspection. This phase executes it only against a
disposable synthetic database. There is no hosted connection or executor in the
package, and preparing the query is not permission to run it against a project.

The query starts a **repeatable-read, read-only transaction**, sets an empty
search path and UTC, and applies a 15-second statement timeout and 3-second lock
timeout. Its capture timestamp is the statement start, not report completion.
It reads system catalogs only and rolls back its transaction. Application and
Auth rows are not read; user-defined application routines are not executed.

The metadata scope includes:

- Public `roadmap_*` and `akatsuki_*` relations and the private schema, plus
  relations connected by an inbound or outbound foreign key.
- All public and private routines, including procedures, aggregates and
  unprefixed functions. A name allowlist alone could miss a writer.
- Relation/column definitions, defaults, indexes, constraints, policies,
  trigger enablement and body fingerprints, rules, view/partition fingerprints,
  owners, routine signatures/defaults and catalog dependencies.
- Effective table, column, sequence, schema and routine privileges for
  `anon`, `authenticated` and `service_role`, direct ACLs, role inheritance,
  role attributes and applicable default privileges.

Routine bodies and arbitrary role/function configuration values are not
exported. They are fingerprinted. The only function configuration values shown
verbatim are the exact reviewed `search_path=""` and `TimeZone=UTC` settings;
all other entries are marked unreviewed and bound by a complete configuration
fingerprint. Role settings are represented by a count and fingerprint. An
imported report is still a private catalog artifact: object/role identifiers
are metadata, not public application data to publish.

Each collection has a fixed cap and reads **cap + 1**. An over-bound collection
is returned as null with `complete:false`; no truncated set is labeled complete.
The inner catalog text is limited to 6 MiB and the framed import to 8 MiB.
The report carries the exact PostgreSQL JSONB text and its SHA-256 digest, not a
JavaScript rewrite of the catalog. The marker parser accepts either one
`RM_A5B_CATALOG:` line alone or the exact BEGIN, four SET tags, marker and ROLLBACK
framing produced by the prepared query. Errors and unknown command output,
missing or duplicate
markers, duplicate JSON keys, excessive nesting, digest/count mismatch,
impossible timestamps and malformed structures are refused with fixed messages.
No input value is interpolated into an error.

[`assessCatalogReview`](../readiness/catalog-review.mjs) compares the ten
existing native signatures, original source-body and complete PostgreSQL 17
definition fingerprints, defaults, planner support, configuration and effective
API privileges. Function COST or SUPPORT changes cannot retain an original
definition match. Complete privilege matrices must contain every captured
role/object combination; adjusted counts and a new digest do not excuse a
missing or substituted entry. The assessor exposes missing/overloaded
routes, direct writer privileges, owner-policy drift, disabled triggers and
unexpected inbound dependencies. Dependents outside the fixed relation/routine
scope, including an unprefixed writable view over a Roadmap table, remain explicit
unresolved dependency blockers. Their ACLs are not implied to have been captured.
A protected C3 successor body is a different reviewed definition; the
original-native comparison does not silently bless it.
The separately qualified full protection catalog still needs its own review.

`validReport`, `metadataComplete`, `fresh` and a matching digest describe the
report's internal consistency. They do not prove its origin, environment,
completeness of dynamic SQL dependencies, actual deployed callers or installed
writer closure. Caller-supplied source/fixture/installation labels are not
accepted as evidence. The result always keeps `installedClosureVerified` and
all production, hosted execution, deployment, activation, pair-adoption,
receipt-synthesis and admission flags false. A missing report returns explicit
missing-evidence blockers rather than throwing or manufacturing an empty pass.

Privileged `service_role` custody is reported for separate review. Its normal
BYPASSRLS capability is not misclassified as anonymous/browser privilege drift.
Inherited grants, ownership, schema CREATE and column grants remain independent
checks; a clean table ACL alone cannot establish closure.

## Existing supported native contracts

The exact existing signatures, argument names, source files and SHA-256 pins
are exported as `NATIVE_ROUTE_CONTRACTS`. A5A's
[server prerequisites](RM-A5A-SERVER-PREREQUISITES.md) retain the complete bounds
and retry behavior. The prepared set is unchanged: session start, daily
checkbox/reset, task metadata, explicit-parent creation, structural operations,
log addition and comparison editing/preview/import.

In particular, `roadmap_start_session` has no `ga_` prefix. A daily checkbox is
not ordinary completion; comparison import is not a generic collection writer;
and the recovery projection is not a schema/capability or deployment-preflight
API. No new endpoint name is invented by the A5B report.

## Five missing contracts

| Stable gap ID | Current limitation | Minimum successor behavior |
| --- | --- | --- |
| `ordinary-completion` | Candidate 08 requires `daily-routine`; 13 permits only title, tags and expanded. Candidate 19 prepares mirror completion to Weekly Focus and requires an existing private pair. | Exact native task/version, owned current ordinary target, immutable request and full before/after history. Review suggestion completion separately. Preserve daily and source-owned completion semantics. |
| `resources` | Root resource code directly inserts/deletes; the table has no `updated_at`. Candidate 16 only retains resources as part of parent-task deletion. | Stable resource and request IDs, exact owned task, complete reviewed deletion revision, retained removed row/marker, reserved identity and bounded fields. No zero-row success or resurrection. |
| `log-deletion` | Candidate 14 adds logs. It deliberately refuses an old creation retry when the log is gone. The schema has no `updated_at` and allows null log dates/timestamps. | Exact complete log revision, current optional task/protection context, original request, retained deletion evidence, current replay result and unchanged creation receipts. Preserve nulls without guessed dates. |
| `settings` | Legacy code performs a whole settings upsert. JSON fields and `updated_at` may be null. | Explicit absent-versus-present revision, changed fields/keys only, preservation of unrelated opaque JSON/nulls, current owner and exact role identity, and original-request retry/history. |
| `explicit-capture` | Candidate 15 capture forbids `parent_id`, resolves groups by title and creates missing groups. | Exact reviewed destination/parent/root-set evidence and a separately reviewed batching or migration contract. Preserve the four originals; do not guess, merge, rename or create a canonical root implicitly. |

### Ordinary completion and suggestion history

The old native checkbox updates a task and then calls `markDone(id, null)`.
That helper can discover the latest live suggestion and directly update its
`done_at`. A successor must explicitly decide whether suggestion completion is
included. Any included suggestion needs its exact identity, current version,
owner/protection checks and retained history in the same reviewed operation.
Re-enabling the old helper would restore a direct writer; silently removing it
would change behavior. Neither choice is made by this phase.

A native operation must not fabricate a daily streak, manual/study proof,
source event, mirror pair, ACK receipt or shared clock update. Protected,
unresolved, conflicting and unavailable targets remain refused. Retagging a
native task as daily is not a substitute for a native completion contract.

### Resource and log deletion

A creation timestamp is not a concurrency token. Resources/logs need full
current-row review or a separately designed revision contract before deletion.
Deletion history must preserve all original values, including optional links
and opaque notes. A later task deletion can legitimately detach a log; that
current state must not be overwritten with the original creation image.
Repeated deletion, missing evidence, foreign identity and an uncertain reply
must be distinguishable. No restore API or restoration promise is implied.

### Settings and folders

Settings changes must preserve fields or keys not explicitly changed. A null
settings field is retained state, not permission to fill in a guessed default.
Persisted role overrides, role records, hub place associations and ephemeral
local focus are separate operations and cannot borrow one another's authority.

Capture 15 selects an exact-title `Captured` root, refuses multiple matches,
checks `inbox`/protected tags, and creates missing roots/categories. Mirror 19
uses a tag-or-title-prefix match set before its eligibility checks. A correct
folder report therefore distinguishes matches, ambiguity and eligible selected
IDs. An exact-ID report cannot change what either RPC currently accepts.

## Common obligations for each additive writer

Every successor needs current verified nonanonymous identity and current global
control before both first attempt and replay, with current Auth row locks before
owner/request waits. Exact owner/request/payload identity survives uncertainty.
Changing an existing request payload is refused; a receipt never authorizes a
write after revocation or a stale overwrite.

All current target/indirect references, ownership and versions must be checked
under locks. Mixed, stale, foreign and protected requests fail atomically. Full
beforeimages and receipts must be retained in the same transaction, and a
suppressed/failed history write must roll back the effect. An old receipt returns
current state or an explicit refusal, never a recreated record or historical
state applied over a newer row.

The matching client needs durable original requests before transmission,
account/token generation fencing, exact acknowledgement matching, deliberate
retry and current-state application. Offline/reconnect must not flush old work.
Signed transport and concurrent duplicate, revocation, version-wait and receipt
failure checks are required in addition to SQL/controller tests.

## Guard and installation dependencies

`NATIVE_INSTALLATION_ORDER` exports **review stages**, with dependency IDs and
source references. It is not an executable list, complete SQL installation
recipe or authorization. The original operations are catalog-checked one-shot
candidates; they must not be replayed against a different installation.

The native prerequisite fixture follows the reviewed 01/03/08–16 chain. The
complete recovery chain has additional stream/shared/reminder dependencies
documented and exercised by the original full C3C runner. C3B2 enumerates ten
native/shared history relations and an exact inbound-FK multiset. C3B3 wraps 24
exact routines; C3C preserves that catalog while correcting current-identity
locking. A new receipt or routine is not automatically covered. A new FK can
correctly trip unknown-dependency protection. Additive successor review must
cover those inventories, retained histories, replay paths, containment and
actual callers without weakening or relabeling historical checks.

Candidates 03/09 intentionally leave authenticated ordinary table CRUD. Candidate
90 pauses/revokes covered RPCs; it does not freeze every legacy direct writer.
The A5A browser gate contains its own candidate, not an already-open old client.
Any coordinated closure must inspect effective table/column/schema/function
authority, inherited roles, privileged definer callers, original saved work and
in-flight operations. The source-writer census and this catalog report are
complementary evidence, neither an installed closure attestation.

## Disposable qualification

Run from Roadmap with the existing locked dependencies installed in both repos:

```sh
RM_A5B_COMMONPLACE_ROOT=../Commonplace_D3 RM_A5B_SERVER_REQUIRED=1 \
  node --test access/tests/cutover-catalog.test.mjs
```

The required test refuses a missing/wrong checkout or changed pinned source.
It installs only the unchanged native candidates into an in-memory PGlite
fixture. Metadata collection is read-only and leaves synthetic data unchanged.
Adversarial cases cover extra overloads, altered complete definitions, planner
support, bodies/configuration, missing
routes, inherited column/function grants, private/schema exposure, RLS/trigger
drift, unexpected foreign-key/view dependencies, omitted or substituted effective
privilege entries, SQL error framing, and a genuinely over-bound role catalog.
Synthetic custom-setting sentinels verify that configuration values do not leak.

The completed required run passed **10/10 tests, with no skips**: ten original
native routes, sixteen real catalog captures, five rolled-back legacy writer
probes and one exact checked-route refusal. All five effective privilege
matrices rejected omitted and substituted entries, and the parser rejected SQL
errors, unknown output and incomplete command framing. The test also verified
that the pinned Commonplace source remained unchanged.

Five actual ordinary legacy writer probes run while RPC control is paused:
task completion, resource addition, resource deletion, log deletion and settings
mutation. Each is rolled back and compared against the entire synthetic native,
private and Auth row snapshot. The checked metadata endpoint must instead return
the exact `42501 / task edit access denied` refusal, with no retained changes.
These observations expose a cutover prerequisite; they do not authorize any
legacy operation on real data.

This focused fixture has no signed Auth/PostgREST transport or concurrent
connections and does not install C1/C2/C3. The unchanged full D3 workflow remains
the separate integrated prerequisite. Production activation remains **NO-GO**.
