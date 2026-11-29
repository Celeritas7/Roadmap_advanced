# Shared writer caller preparation — 29 November 2026

Commonplace #155 and Roadmap #34 are merged. This inventory starts from Roadmap
`5ba21a623ba8a76f5da284459c9d62fe74523d1a`. The shared version/recovery controller
is prepared in `access/staging/`; production callers still use legacy writes.
No hosted installation, runtime activation or learner enrollment is authorized.

The paired Commonplace inventory records seven source commits, catalog metadata
and the cross-app authority/retirement plan:
[`platform/acceptance/shared-writers/AUTHORITY-AND-CUTOVER.md`](https://github.com/Celeritas7/Commonplace/blob/f3a7c748dc2fe08ad2305fdafdd180fbc0397b21/platform/acceptance/shared-writers/AUTHORITY-AND-CUTOVER.md)
in [Commonplace #157](https://github.com/Celeritas7/Commonplace/pull/157).

## Exact caller boundaries

| Current source caller | Current behavior | Required copied-app preparation |
| --- | --- | --- |
| `src/features/settings/usePlacesDraft.ts:load/save/add` through `public/akatsuki/akatsuki-client.js` | Loads rows without retained revision proofs, saves retire/edit operations independently, clears edits after failures, creates via legacy label-derived add | Capture revision when the draft starts; persist each original intent; stable explicit create ID; retain failed/conflicting drafts; show each partial result before confirming. Keep coordinates/aliases and distinguish retirement from restoration. |
| `src/features/home/NowStrip.tsx` → `src/lib/rmHub.ts:correctTag` → `rm-adapter.js:tag` | Rebuilds the full tag value from cached fields and blindly writes it | Retain exact opaque task address and reviewed document revision; preserve untouched fields from that snapshot; render confirmed current data before clearing. Changed fields since review must conflict. |
| `rmHub.ts:boot/refreshTags/writeGuesses` | Automatically fills missing tag fields and publishes | Keep disabled in staging. Needs a separate generation policy with versioned inputs and conflict handling; manual `guessed:false` cannot protect against a stale upsert. |
| `src/lib/suggester.ts` → `rm-adapter.js:suggest/clearSuggestion` | Changes `roadmap_suggestions` and the shared `roadmap_now/suggestion` in separate operations | Keep disabled in staging. Design the coupled server operation before enabling publication/clear; do not invent atomicity by calling candidate 23 after an unrelated write. |
| `public/akatsuki/akatsuki-client.js:put/remove/addPlace/editPlace/retirePlace` and `handoff/` copies | Generic SDK entry points bypass the prepared contract | Keep legacy methods blocked in the copied app. Do not shim them by fetching a fresh revision immediately before sending an old draft. Retire/gate deployed and offline copies during a coordinated release. |

Use `reviewShared` → `prepareShared` → `saveShared` → render → `confirmShared`
for an explicit reviewed operation in the copied app. Conflict resolution needs
the actual reviewed current snapshot and a new request ID. Exact retries retain
the original ID, target, revision and payload. Missing Web Locks, quota failure,
malformed replies, sign-out or A–B–A transitions keep the original owner's draft.
No queue migration may adopt another account's unscoped work.

Place settings is a sequence of independent operations. One row failing must not
clear another pending intent or report the batch as atomic. After a lost reply,
the receipt returns the latest row, which may differ from the originally applied
revision; display that state before acknowledgment. Keeping the current value
retains the original draft in history and sends no mutation.

## Authority and ordering

The selected policy for these interactive contracts is explicit **account-owner
authorization**. The verified, nonanonymous UUID and current server-held
document/path or place-kind capability authorize the permitted scope; each
operation also validates its complete target and revision. An enabled owner using another app
has the same owner authority. `rm`, `p_app`, `owner_app`, `from_app`, request
headers, Origin and editable app cards are not independent sender proof. A future
requirement for app isolation needs a separately trusted broker design.

Candidate 23 permits only its two Roadmap document paths and place metadata.
Calendar/Sukkiri documents, Weekly Focus purchase plans, coordinate moves and
privileged restoration need separate contracts. Its empty gates remain empty.
Existing receipt/event candidates keep their current narrow gates as well.

Read-only catalog review found excess whole-table privileges, including effective
TRUNCATE on the three shared/legacy tables. The next bounded server preparation
is a drift-guarded containment candidate and disposable privilege tests. This
documentation does not revoke anything. UI preparation follows in the isolated
copied app; production caller cutover waits for source/catalog reconciliation,
legacy permission closure and the remaining G0 acceptance.

Future UI acceptance must exercise the real settings hook and NowStrip callbacks:
two editors, partial save failure, lost reply/reload, competing retirement/rename,
same-label creation collision, explicit conflict reapply, keep-current history,
two tabs and account switching. Existing synthetic recovery tests are the
foundation, not proof that these production callbacks have been migrated.
