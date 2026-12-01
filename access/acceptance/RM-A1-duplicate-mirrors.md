# RM-A1 — Duplicate Weekly Focus mirror investigation and release gate

**Scope:** one Weekly Focus `task.upsert` must resolve to one authoritative
Roadmap task. This record contains synthetic fixtures only. No real user IDs,
task titles or task IDs are committed.

**Production remains on hold.** This is a non-deploying investigation and
acceptance addition. The root runtime still uses the legacy implementation.
Merging this record and its tests does not correct the hosted application,
install SQL, admit an owner, or clear Weekly Focus acceptance.

## Evidence and cause

Baseline Roadmap main: `9c5b57b4354f4094b60a996b79e6fdb5905b3a99`.
Hosted build observed during acceptance: `202611301430`. The reported
browser evidence shows two distinct task IDs, exactly one associated with
the original source address. Keep both records untouched.

- `src/lib/rmHub.ts`: onTask consults a process-local map loaded from links
  at boot. A new mirror is inserted before its pair is durably acknowledged.
- `src/store/sync.ts`: insertTask sends an ordinary insert with no caller
  supplied identity. The database UUID default makes the second insert a
  distinct row. There is no source-address unique constraint on that table.
- `public/akatsuki/rm-adapter.js`: the handler returns a task ID to the generic
  consumer; the acknowledge RPC is separate.
- `public/akatsuki/akatsuki-client.js`: consume reads pending events and then
  calls the handler/ack. Its listener invokes consume on intervals, visibility
  and reconnect without a single-flight guard.
- Akatsuki `sql/akatsuki_hub_hardening_R017.sql`: consume selects pending
  events, not an exclusive claim. Ack upserts the unique source link and can
  replace its destination. This is a source finding, not a hosted catalog
  inspection.
- Search returns task records, not source identities. Title-based hiding is
  not a correction.

The defect is reproducible from source in four ways: two consumers on different
devices; overlapping consumes within one browser; an inserted row followed by
a failed acknowledgement and reload; and a later event processed by a device
whose boot-time map predates the link. The historical trigger for the particular
production duplicate cannot be inferred just from the two current task IDs.

## Correction already prepared; use the checked protocol

Do not introduce a second local mapping store, delete by title, or ship
a same-tab lock as the cross-device fix. The existing G0 mirror implementation
in `access/staging/mirror-contract.ts`, `mirror-sync.ts`, and
`prepare-mirrors.mjs` uses the server-owned pair and original event receipt.
The prepared Commonplace SQL is the authoritative implementation:

- [Mirror delivery preparation](https://github.com/Celeritas7/Commonplace/blob/865e32fa8cce42f4f7d9c56ea8d1229affd72a86/platform/acceptance/ROADMAP-MIRROR-READINESS.md).
- [Checked mirror acknowledgement preparation](https://github.com/Celeritas7/Commonplace/blob/865e32fa8cce42f4f7d9c56ea8d1229affd72a86/platform/acceptance/ROADMAP-HUB-PROTOCOL-READINESS.md).
- [Candidate 21](https://github.com/Celeritas7/Commonplace/blob/865e32fa8cce42f4f7d9c56ea8d1229affd72a86/platform/operations/general-apps/21_roadmap_hub_acknowledgements.sql).

The receive operation identifies the authenticated owner and original stored
WF event, locks the owner/sequence and private pairing transaction, and
returns current rows with the same target UUID. The checked acknowledgement
derives its destination from that receipt, not a browser-supplied UUID. It
cannot rewind a newer link. Acknowledgement retry retains the original
sequence and does not create another mirror. Distinct source addresses are
not collapsed by title. The client retains original-owner recovery until
the matching checked acknowledgement arrives.

Candidate 21 requires 01/03/09/15/18/19 and reviewed catalog dependencies.
A new Akatsuki kind or Weekly Focus payload change is not required for this
specific defect. The existing legacy receive/ack and other direct writer
bypasses are nevertheless a cutover concern. The prepared receiver alone
does not constrain a still-running legacy browser. Coordinate the owning
Commonplace and Akatsuki development chats for the checked protocol, legacy
writer containment and deployment; coordinate completion acceptance with
Weekly Focus. Do not reapply or install any candidate without separate approval.

## Automated evidence

Run in the existing isolated CI, not against the user's computer or database:

```sh
npm ci --ignore-scripts
node --experimental-strip-types --test access/tests/duplicate-mirror-regression.test.mjs
```

The first four tests execute the actual legacy handler, classic adapter and
consume/ack source in independent in-memory browser contexts with synthetic
persistence. They intentionally assert the old defect as a positive
reproduction. The remaining controller tests use the actual prepared
mirror-contract module and a synthetic server implementing its receipt
interface; they are not a substitute for database concurrency tests.
The existing `mirrors.browser.mjs` exercises the actual prepared copied
handler and SDK/adapter with a rendered store. Commonplace's
`platform/tests/roadmap-hub-protocol.test.mjs` and
`platform/acceptance/roadmap-hub-protocol-local.mjs` are the required
database-level concurrency, replay, ownership and acknowledgement evidence.
Record exact PR heads and check outcomes; distinguish local fixtures from
hosted acceptance.

## Read-only diagnostic (owner, no writes)

Open the signed-in Roadmap page in Chrome. Use the Console only to run the
following read-only snippet if requested. It uses the already initialized
Roadmap client and owner filters; it never calls an RPC, writes storage,
changes a task, or prints a token. Review the report locally; avoid sharing
the full data set. Paging is not a transactional snapshot: if a device is
still writing, repeat the read and stop if results differ.

```js
(async () => {
  const client = window.rm?.supabase;
  if (!client) throw Error('Open signed-in Roadmap and wait for the hub.');
  const actor = async () => {
    const {data,error} = await client.auth.getSession();
    if (error) throw error;
    const id = data.session?.user?.id;
    if (!id) throw Error('No signed-in account.');
    return id;
  };
  const owner = await actor();
  const read = async (query) => {
    const out = [];
    for (let offset = 0; ; offset += 200) {
      if (await actor() !== owner) throw Error('Account changed; discard report.');
      const {data,error} = await query().range(offset, offset + 199);
      if (error) throw error;
      if (!Array.isArray(data)) throw Error('Unconfirmed read.');
      out.push(...data);
      if (data.length < 200) return out;
      if (offset >= 20000) throw Error('Diagnostic limit; use separately reviewed paging.');
    }
  };
  const rows = await read(() => client.from('roadmap_tasks')
    .select('id,user_id,parent_id,title,kind,done,tags,created_at,updated_at,streak,streak_day')
    .eq('user_id',owner).order('id'));
  const links = await read(() => client.from('akatsuki_links')
    .select('id,user_id,a_app,a_addr,b_app,b_addr,seq,orphaned_at')
    .eq('user_id',owner).eq('a_app','wf').eq('b_app','rm').order('id'));
  if (await actor() !== owner || [...rows,...links].some(r => r.user_id !== owner))
    throw Error('Account changed or foreign result; discard report.');
  const ids = new Map(rows.map(r => [r.id,r]));
  const byTarget = new Map();
  for (const link of links) {
    const id = link.b_addr?.id;
    if (typeof id !== 'string' || !id) throw Error('Malformed link; review separately.');
    byTarget.set(id,[...(byTarget.get(id) || []),link]);
  }
  const unlinked = rows.filter(r => r.kind === 'task' && r.tags?.includes('wf') && !byTarget.has(r.id));
  const review = unlinked.map(r => ({
    candidate: r.id, parent_id:r.parent_id, title:r.title, done:r.done,
    tags:r.tags, created_at:r.created_at, updated_at:r.updated_at,
    possiblePeers: rows.filter(p => p.id !== r.id && p.kind === 'task' &&
      p.title === r.title && p.parent_id === r.parent_id && byTarget.has(p.id))
      .map(p => ({id:p.id, done:p.done, linkedCount:byTarget.get(p.id).length,
        source:byTarget.get(p.id).map(l => ({address:l.a_addr,seq:l.seq,orphaned:!!l.orphaned_at}))}))
  }));
  const missing = [...byTarget.keys()].filter(id => !ids.has(id));
  const ambiguous = [...byTarget].filter(([,ls]) => ls.length > 1)
    .map(([id,ls]) => ({id,count:ls.length}));
  console.log('RM_A1_READ_ONLY', {build:window.rm.build, ownedRows:rows.length,
    ownedLinks:links.length, unlinkedCount:unlinked.length,
    candidates:review, missingTargets:missing, ambiguousTargets:ambiguous});
})();
```

An unlinked `wf` row is a review candidate, not proof of duplicate identity.
The same title and folder are only a convenience for locating possible peers.
Orphaned links, missing targets, ambiguous source/target mappings and rows
with no obvious peer require review rather than deletion.

## Recovery and activation gates

1. Preserve the known valid link and both observed IDs. Reconfirm the exact
   original WF address, ownership, current linked ID, hub event sequence and
   payload, and state of the other row. Capture any existing resources, logs,
   sessions, comparison references, completion history and reminders for both
   IDs through approved read-only inspection. Do not assume the unlinked
   record has no value.
2. If the approved server protocol requires pair seeding, seed only the
   evidenced owned source/linked task. Reject ambiguous records; never
   guess the original identity from a title. Prepare a reviewed recovery
   plan separately for the unlinked record, retaining a recoverable audit
   record and any dependent history. Do not delete, archive, merge or relink
   it in this investigation. A narrow production change requires explicit
   approval of exact IDs, preconditions and rollback limitations.
3. Coordinate the checked backend and Roadmap owning-client cutover. Verify
   current catalog and deployment in a separately approved read-only
   preflight. Quiesce old consumers and close legacy bypasses in the approved
   cutover; no service-worker/storage clearing, no new admissions, no broad
   G0 review or backup work. Install/reconcile/enable nothing by merging
   this PR. The existing staged client is not the live app.
4. With an approved corrected deployment, create a *new* uniquely named
   ordinary checklist task in Weekly Focus. Record its exact source tuple.
   Open Roadmap on two devices, refresh, background/foreground and reopen.
   Confirm exactly one owned target ID and exactly one nonorphaned link.
   Repeat delivery with synthetic harness/approved controlled test only,
   never replay arbitrary production events. Verify same ID after reload,
   metadata/history retention and distinct same-title tasks if tested.
5. Tick the linked Roadmap task. Confirm one completion reaches the original
   Weekly Focus checklist item, then returns to the same Roadmap row.
   Verify reminder origin follows that same WF address and a different
   account cannot read/modify it. Never use the old unlinked record for the
   completion test.
6. Report main/deployed build, exact regression/CI heads, recovery decision
   and physical-device evidence. Weekly Focus A1 and its production
   revision-aware writer remain NO-GO until its remaining acceptance gates
   explicitly pass. Desktop, Android/iPad/cross-device, app functionality
   and Cost Management acceptance already obtained should be preserved,
   not repeated wholesale.

This investigation does not authorize production changes or claim the live
defect is resolved.
