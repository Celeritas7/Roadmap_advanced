# Roadmap app: session memory (updated 2026-12-16)

Read this first in a new chat, with `CLAUDE.md` and `AKATSUKI.md`.

## The app
- Repo **Celeritas7/Roadmap_advanced**: Vite + React + TypeScript. Live at https://celeritas7.github.io/Roadmap_advanced/.
- Supabase project **General_apps** (`wylxvmkcrexwfpjpbhyy`). Tables are `roadmap_*`, owner-only under RLS. There is one owner.
- GitHub Pages deploys on a push to `main` only when app files change (`src/`, `public/`, `index.html`, package and config files). `access/` and `handoff/` never deploy.
- GitHub works through `gh api` (REST) only.

## Rules
- The owner merges PRs. Live database changes need the owner's explicit OK after being shown exactly what will change. A trigger phrase from the open-items list counts as asking for that change. Still show the live list first, and stop if it differs from what was expected.
- Before deleting rows, copy them into a dated backup table (owner-only RLS, anon revoked). Run the copy and the delete in one transaction, with a guard that raises if the row count is wrong.
- `AKATSUKI.md`: apps talk only through the hub. Never edit `public/akatsuki/*.js`. Hub requests go in `handoff/`.
- `access/` pins exact hashes of `src/` files. Changing a pinned file needs the chain re-pin described in PR #110. Leave `access/acceptance/RM-A4D1-*.md` and `RM-A4D2-*.md` unchanged.

## Done
- **2026-12-13, orphan cleanup:** deleted 67 unlinked Weekly Focus copies from `roadmap_tasks`. They're saved in `roadmap_tasks_orphan_backup_20261213` (67 rows). To restore: `insert into roadmap_tasks select * from roadmap_tasks_orphan_backup_20261213;`. On purpose, 2 unlinked `wf` tasks remain, with no linked copy anywhere: "There is some kind of chemical in my body…" and "Want to add new apps directly from goal." (id 61d4c09d). `wf` count: 310 → 243. "A1 Sync Test" now appears once.
- The handoff said 68 orphans. The live count was 69. The extra one wasn't new; nothing was created after Dec 1.

## Open items
1. **"clean up": merge the Oct 3 duplicate top folders (proposed, waiting on the owner's yes).**
   - There are 7 pairs: DX Engineer Roadmap, Languages, Food, Exercise, Sleep, Fashion, Visa renewal. The Oct 3 copies come from one import (2026-10-03 13:23:54). Every item matches the May 24 original by path, title and tags. No item has deps.
   - **Exception:** the Oct 3 DX copy (`0e012119…`) holds 9 Weekly Focus tasks linked in the hub. Move them, don't delete them. The original DX root (`4035afc1…`, tagged `dx`) is the target.
   - Plan: move the 9 → back up the 7 Oct 3 roots and all their descendants into `roadmap_tasks_folder_backup_<date>` → delete the 7 roots (46 rows) → check one root per name and that original DX goes from 224 to 233 children.
   - 4 tasks are ticked differently; keep the original's state: Build resume v.D (done), Clean GH app (done), Pick which 5 from 30+ (not done), Upper-body session (not done).
   - Safe for the live mirror: `folderFor` in `src/lib/rmHub.ts` prefers the folder tagged with the project.
   - Re-run the comparison before acting. Data may have changed.
2. **"tag folders":** add category tags to the Food, Exercise, Sleep, Fashion and Visa folders. Do this after the merge, on the May 24 originals.
3. **"security":** revoke anonymous EXECUTE on `roadmap_start_session` and `roadmap_set_updated_at`.
4. **Empty Home road crash:** the fix from PR #109 exists only in staging; `src/features/home/road.ts` is unchanged. PR #111 moves that view to Menu > Full road but doesn't fix it.
5. **Shopping through Cost (Phase 7):** waits on Akatsuki's reply to `handoff/REQUEST-STEP7-shopping-capture.md`.
6. **PR #111 "Focus road" (draft, opened 2026-12-16):** see below.

## PR #111: Focus road as the home screen (draft)
- Home becomes one task with a countdown timer: Skip, Start/Pause and Done, plus a plan-progress strip. The old Home (NowStrip + HomeView) becomes view `road` under Menu > Full road.
- New files `src/lib/focus.ts`, `src/features/focus/FocusHome.tsx` and `focus.css`. Small edits to `App.tsx`, `useStore.ts` (`ViewName` adds `'road'`) and `TaskRow.tsx`.
- Time windows are stored in `tags` as `@days:mon,wed`, `@date:YYYY-MM-DD` and `@hours:19-22`, so there's no schema change. `mirrorTags` keeps them on Weekly Focus mirrors. No task has window tags yet.
- Lanes reuse the energy and mood check-in. Writes happen only on a press: Done → `toggleTask` + `addLog` (timed minutes), and saving a window → `updateTask`.
- `access/` is re-pinned. Three checks still fail (fixture-contract, prepared-client, remaining-writers) because the browser acceptance tests click Home and expect the old screen. The PR author is waiting on the owner's go-ahead to add a "Menu > Full road" step to those tests.
