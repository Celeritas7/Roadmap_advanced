# RM-A5C — Consolidated closure and installation/recovery preparation

Continue merged #75 (9bb87111a03a0ae98f279f837b28ca6041b1acb8). Production remains HOLD. No new top-level phase.

## Reuse the retained evidence

The December 6 handoff reports all 68 browser-executable public SECURITY DEFINER body fingerprints accounted for (51 pinned, 12 retained private sources, five newer Akatsuki). This is historical evidence of body recovery, not a fresh verification of all 68 definitions or a reviewed writer closure. Do not upload the raw catalog, private recovered sources, body text or local recovery records.

The new offline preparation tool binds the original raw two-result capture, both catalog digests, original source manifest and original metadata SQL hash. It accepts the already retained private body JSON and original SQL files; exact body and exact full-definition evidence are separate. It does not infer a match from an asserted digest, routine name or a similar body. It uses the existing captured identities and records catalog-observed dependencies and trigger associations. PostgreSQL does not record every PL/pgSQL/dynamic dependency in pg_depend. Absence of catalog edges is not an absence-of-effect finding. All general writer dispositions remain REVIEW_REQUIRED until the source, effective privileges, callers, indirect paths and protection witnesses are reviewed.

The offline CLI is:

```text
node access/minimum-closure/prepare.mjs --private <original-raw-capture> <pinned-registration-sql> <pinned-registry-release-sql> <new-private-output-directory> <retained-evidence-file> ...
```

This is an interface description, not a request to repeat the catalog capture or a production execution command. Supply the retained private JSON/SQL sources from the previous closure docket. No network or database client is used. The new output directory must be outside the Roadmap checkout. The CLI writes a private packet and prints only an aggregate HOLD summary; no executable SQL is emitted. Do not share the private packet. A missing or ambiguous source, unfamiliar ACL format or metadata mismatch must hold, not be filled with guesses. The actual retained source files are local to the operator and are not included in this repository or its CI.

## Additional source-level registry disposition

The newer Akatsuki revision fc1e57bbf6d29b8f09909710b27ecbe15ddf677b is pinned for source evidence only. The three original companion compatibility pins are unchanged. The source-reviewed registry routes have owner-scoped checks and the following explicit effects:

| Route | Source-level effect |
|---|---|
| akatsuki_contract_register | Inserts only owner-specific proposed app/service registry records |
| akatsuki_contract_version_change_text | Locks service/version metadata and calls the exact version_change lifecycle writer |
| akatsuki_contract_request_change | Inserts/updates request metadata and inserts its event journal |
| akatsuki_contract_dependency_change | Inserts/updates dependency metadata and inserts its event journal |
| akatsuki_contract_health_report | Inserts/updates health metadata and inserts its event journal |
| akatsuki_contract_version_change (callee) | Inserts/updates registry versions and inserts lifecycle events |
| akatsuki_contract_version_immutable (trigger) | Restricts version transitions; no other direct table write |

The pinned source shows registry foreign keys using RESTRICT and a version immutability trigger. These bodies do not directly modify the protected Roadmap, Weekly Focus or Akatsuki hub relations. The additional callee and trigger must be included, not treated as browser roots or silently discarded. Actual catalog trigger bodies, foreign-key paths, default expressions, privilege/owner paths, Auth and full definitions must still be reconciled. The witness checks literal pinned source body bytes against observed routine fingerprints, and records actual captured relation, trigger and foreign-key metadata for review. Do not revoke these five registry routes merely because they are SECURITY DEFINER.

## Exact scoped privilege preparation

Bind the already reviewed thirty direct removals to the actual focused ACL entries and owner; require the original direct postgres grant without grant option, no observed browser owner path, the expected effective cells and a complete all-role matrix. Cross-check the broad projection where it includes the same relation. Hold on ambiguous ACL parsing or a direct PUBLIC alternate grant. Retain all unrelated direct grants, sequence USAGE/SELECT and the full before-image. Produce only thirty forward REVOKE_RESTRICT descriptors and thirty GRANT_NO_OPTION inverse descriptors; their reconstructed direct ACL multisets must be exact. No effective post-change guarantee is inferred from a direct ACL model. The existing full disposable acceptance now compares this preparation with actual PostgreSQL direct ACLs before/after the qualified reduction and inverse, without removing any earlier acceptance assertions.

## Installation and recovery gate

1. Consolidate the remaining root dispositions and indirect writer/DDL/trigger/FK effects against retained evidence. Resolve unknown paths or hold; do not block unrelated applications or automatically admit historical tasks. Keep the original 241 links, 69 unresolved candidates, four folders and A1 history.
2. Derive the minimum compatible forward and inverse SQL only after full source and caller review. The four routine replacements, checked receiver/fence, private state and scoped ACL changes must use actual catalog evidence. Record the exact candidate bytes, lock/time limits and preservation conditions. No executable production installer in this change.
3. Qualify actual Auth and deployed caller compatibility, including old clients and pending device queues. Coordinate Commonplace EA5R4 and Akatsuki; their shared database changes must not run concurrently. Any separately approved change invalidating the retained catalog must invalidate this candidate, not silently reuse it.
4. Obtain separate approval for a complete private recovery capture and isolated restoration, including current records, affected schemas, sequences, role/ACL custody, provider-managed Auth/Storage/configuration and pending queues. Existing older archives and synthetic fresh-cluster restoration are not current production recovery proofs. Establish quiescence and a separately approved metadata freshness check at the cutover.
5. Only after those gates, obtain explicit approval of the exact SQL, restoration evidence and recovery limitations. If a transaction fails before commit, stop and verify unchanged state. After commit, contain further mirror writes while preserving genuine new records and queues. Verify exact inverse safety before any restoration; never reopen a known duplicate writer, delete historical records or issue DROP CASCADE.

The next unavoidable hosted approval is the private backup/restoration readiness gate after the retained-evidence closure and caller preparation, unless exact missing metadata requires a narrowly scoped separate read first. No hosted operation, additional expenditure, data change, deployment, pair admission, receipt, cleanup or activation is approved by this change. RM-A6 and RM-A7 remain pending.
