# RM-A3 — Checked mirror cutover preflight

## Boundary

Preparation only. RM-A1 PR #46 is merged at `04dbfa329a19a86bfde0e2b9d129742c73a8c10d`. Both original Roadmap records must remain intact. Do not activate a receiver, replay an event, alter grants, seed pairs, change the deployed runtime, apply a migration or reconcile a live row through this PR. Hosted Weekly Focus A1 is still NO-GO.

The checked mirror implementation is already prepared in the G0 staging sources and Commonplace candidate 21. The dependency on shared legacy writer closure is not removed by merging this preflight.

## Mixed-generation evidence

The regression suite uses the actual checked-in legacy callback, classic SDK/adapter and checked controller against synthetic persistence. It covers:

| Scenario | Required observation |
|---|---|
| Checked receive commits; already-open legacy device handles the pending event | Two distinct rows can exist; the checked acknowledgement refuses a conflicting link and the original recovery stays pending. |
| Only old acknowledgement is denied | The legacy insert can still commit; the checked acknowledgement does not remove the resulting extra row. |
| Proposed containment model denies old mirror insertion before commit | The checked target remains unique and the checked receipt can be acknowledged. |

The third scenario models the required fence; it does not establish that a database fence exists. Neither the synthetic model nor a passing browser fixture proves installed backend behavior. Do not use a client-only timer, title-based deduplication, or refreshing all known devices as the sole cross-device safeguard.

## Catalog-only report

`rm-a3-catalog-preflight.sql` is a **read-only report**, not an installation. Its transaction explicitly uses READ ONLY, local timeouts, and ROLLBACK. It reports catalog definitions and privileges, not application rows, auth rows, access tokens, user IDs or task titles. It lists missing objects and routine overloads, column/constraint fingerprints, policy/trigger definitions, effective privileges (including column grants), routine ownership/security/search-path/body fingerprints and sequence privileges.

The dedicated CI workflow exercises missing and present synthetic objects in a disposable PostgreSQL 17 instance and asserts read-only mode and absence of a seeded private row's contents in the report. It does not connect to Supabase or prove hosted parity. A missing routine, unexpected overload, inherited write privilege, mismatched definition, trigger, policy or owner is an item for review; the report never declares GO.

A **separate explicit approval** is necessary before running the exact reviewed report on General_apps. Verify project identity first; a database name alone is not a project identity. Retain output privately, compare with the exact SQL candidate versions and previously approved installation evidence, and stop on any unrecognized state. Do not substitute a guessed migration ledger status for catalog evidence. Do not install missing dependencies on the basis of this report.

## Coordinated cutover gate (not an authorization)

1. Review the current Commonplace/Akatsuki candidate chain (01/03/09/15/18/19/21 and its actual dependencies), the latest shared hub legacy-writer closure readiness, and the installed catalog. Resolve the exact RPC signatures, security-definer/owner/search-path dependencies, and current grants before proposing writes.
2. In isolated integration, prove checked receive/ack/retry with distinct concurrent consumers and the actual server functions. Fence legacy mirror creation *before* commit and prevent a legacy acknowledgement or other writer from replacing the checked destination, including already-open clients and in-flight operations. Verify supported ordinary Roadmap operations and other hub consumers remain functional. Treat the proposed fence as unresolved until the actual approved database contract passes these tests.
3. Reconfirm the exact owned source address and canonical linked target, and inventory dependencies of the other record. Keep both untouched. Prepare separate, exact, owner-scoped pair-admission and recovery candidates with preconditions, expected effects, audit and rollback limitations. No recovery by title, heuristic identity or broad deletion.
4. Agree a coordinated sequence with Commonplace (private receipts and scoped admission), Akatsuki (hub acknowledgement and legacy writer boundaries), Roadmap (checked caller) and Weekly Focus (completion acceptance). Pause/quiesce affected old consumers and prove backend enforcement before enabling the checked consumer. Preserve unrelated data and integrations; never revoke broad privileges without compatibility evidence. Install or activate only through individually approved exact candidates.
5. With approved corrected deployment, perform the fresh-task two-device acceptance, replay/idempotency in a controlled fixture, same-ID reload, completion back to the exact Weekly Focus item, reminder origin and account isolation. Do not repeat already passed unrelated acceptance or use the original unlinked duplicate for completion. The original duplicate recovery is a separate approval.

## Evidence sources

- [RM-A1 PR #46](https://github.com/Celeritas7/Roadmap_advanced/pull/46).
- [Commonplace candidate 21, reviewed revision](https://github.com/Celeritas7/Commonplace/blob/865e32fa8cce42f4f7d9c56ea8d1229affd72a86/platform/operations/general-apps/21_roadmap_hub_acknowledgements.sql).
- [Commonplace legacy writer closure readiness, reviewed revision](https://github.com/Celeritas7/Commonplace/blob/865e32fa8cce42f4f7d9c56ea8d1229affd72a86/platform/acceptance/LEGACY-WRITER-CLOSURE-READINESS.md).
- Existing Commonplace protocol concurrency and local database acceptance remain required. Record exact PR-head results and deployed build evidence separately.

**Stop after exact-head CI and manual review/merge. Next action: request read-only catalog preflight approval, not installation or activation.**
