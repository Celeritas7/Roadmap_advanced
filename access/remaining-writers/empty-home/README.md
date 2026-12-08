# Empty Home road — isolated UI correction

Continues merged #108 at `2d6961797c1029b61b50654ec4215ab8d3ed9790`.

## Confirmed defect

The original `HomeView` calls `roadGeometry(stops.length, ...)` even if there are no categorized/filtered eligible tasks. With zero stops, the shared `roadGeometry` builds endpoints with `xs[0]` and `xs[n-1]` undefined. `smoothPath` formats their coordinates with `.toFixed`, which throws before the original **All clear on this road** message can render. This occurs with a genuinely empty tree, uncategorized-only tasks, or filters that remove every stop.

## Change

`prepare.mjs` requires the exact existing Git blob of `src/features/home/road.ts` and inserts only an `n <= 0` return with empty SVG paths, zero size/cap and an empty coordinate array. It runs after the previously reviewed original suggestion/publication candidate in a disposable copied app; the original checked-in `src/` and all deployed code stay **byte-for-byte unchanged**. Nonempty geometry is identical. Original categories, chips, All-clear copy, PlanCards, Today's Log, and task store are untouched.

The tests reproduce the predecessor crash, verify empty geometry across all daypart caps, compare normal road geometry exactly to the original, and assert the Home empty-state/SVG gate. CI also typechecks and builds the complete staged original UI. A changed source hash or function anchor is refused rather than silently adapted.

## Scope and next steps

No database, Auth, deployment, source admission, record, pending outbox, permission, migration, install, activation or expenditure change. Merging this PR qualifies an isolated application candidate; it does not deploy it. The later paired app rollout must include the exact reviewed Home correction and physical/old-client acceptance. Protected reasoned-skip handoff, mirror ranking and final private writer decisions remain held. Reuse the completed owner-local continuation; no new PC command or recapture is needed.
