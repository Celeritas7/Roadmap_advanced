// Dev-only harness: the Morning roads home on an in-memory tree shaped like
// the real roadmaps, with a fake hub feed for live location. No Supabase.
// Run:  VITE_SUPABASE_URL=https://x.supabase.co VITE_SUPABASE_ANON_KEY=x npx vite
// Open: http://localhost:5173/scripts/harness/roads.html?theme=summit&where=commute&mood=high
//   theme: trailhead | summit | fieldguide     role: attackers | midplayers | defenders
//   where: home | office | commute | unnamed | none | pick-train | pick-home
//   mood:  high | mid | low      budget: 10 | 20 | 30 | 60      run: 1 (a road under way, one stop done)
import { createRoot } from 'react-dom/client'
import { FocusHome } from '../../src/features/focus/FocusHome.tsx'
import { bootHub } from '../../src/lib/rmHub.ts'
import { useStore, type ThemeName } from '../../src/store/useStore.ts'
import type { HubPlace, HubVisit, HubWhereNow, ResourceRow, TaskRow, TaskUpdate } from '../../src/types.ts'
import '../../src/index.css'

const q = new URLSearchParams(location.search)
const theme = (q.get('theme') ?? 'trailhead') as ThemeName
const role = q.get('role') ?? 'attackers'
const where = q.get('where') ?? 'home'

// [title, roadmap, tags, links, streak] — titles, tags and links as they are in Roadmap
const DATA: [string, string, string[], [string, string][], number][] = [
  ['Japanese app study · 5 min', 'Japanese', ['lang', 'ja', 'ph-quick', 'train', 'short-burst', 'daily-routine'], [['Japanese study app', 'https://celeritas7.github.io/Japanese_study_app_advanced/']], 1],
  ['NHK Easy article · 1', 'Japanese', ['lang', 'ja', 'ph-reading', 'train', 'short-burst'], [['Japanese quick study', 'https://celeritas7.github.io/Japanese_study_app_advanced/#']], 0],
  ['Japanese N1 listening practice', 'Japanese', ['lang', 'ja', 'ph-listening', 'train', 'audio-only'], [['Japanese quick study', 'https://celeritas7.github.io/Japanese_study_app_advanced/#']], 0],
  ['Shadowing · 10 min', 'Japanese', ['lang', 'ja', 'ph-speaking', 'home', 'audio-only'], [['Japanese quick study', 'https://celeritas7.github.io/Japanese_study_app_advanced/#']], 0],
  ['Writing test · 5 min', 'Japanese', ['lang', 'ja', 'ph-writing', 'home', 'keyboard', 'short-burst'], [['Japanese quick study', 'https://celeritas7.github.io/Japanese_study_app_advanced/#']], 0],
  ['Decline 100 design offers in Keigo', 'Japanese', ['dx', 'home', 'keyboard', 'short-burst'], [], 0],
  ['Chinese app study · 5 min', 'Chinese', ['lang', 'zh', 'ph-quick', 'train', 'short-burst', 'daily-routine'], [], 0],
  ['Chinese HSK-1, 5 words today', 'Chinese', ['lang', 'zh', 'ph-quick', 'train', 'audio-only', 'short-burst', 'daily-routine'], [], 0],
  ['Graded reader · ch. 2', 'Chinese', ['lang', 'zh', 'ph-reading', 'train', 'short-burst'], [], 0],
  ['HSK-1 audio drill', 'Chinese', ['lang', 'zh', 'ph-listening', 'train', 'audio-only'], [], 0],
  ['Chinese conversation Excel update', 'Chinese', ['lang', 'zh', 'ph-speaking', 'home', 'keyboard'], [], 0],
  ['Burmese app study · 5 min', 'Burmese', ['lang', 'my', 'ph-quick', 'train', 'short-burst', 'daily-routine'], [['Burmese study app', 'https://celeritas7.github.io/Burmese_study_app_advanced/']], 1],
  ['Script practice · 1 row', 'Burmese', ['lang', 'my', 'ph-writing', 'home', 'short-burst'], [], 0],
  ['Install Learning Hub on iPhone and iPad', 'App dev', ['phone-only', 'short-burst', 'high'], [['writing_test repo', 'https://github.com/Celeritas7/writing_test']], 0],
  ['Offline check: airplane mode, reopen the app', 'App dev', ['phone-only', 'short-burst', 'high'], [], 0],
  ['Try the new delete and clear-ink dialogs', 'App dev', ['phone-only', 'short-burst', 'high'], [], 0],
  ['Real save: sign in, save one Ghost test sheet', 'App dev', ['phone-only', 'high'], [], 0],
  ['Settings → Link folder once', 'App dev', ['short-burst', 'high'], [], 0],
  ['Paste notes into Claude Code as design review 2', 'App dev', ['keyboard'], [['writing_test repo', 'https://github.com/Celeritas7/writing_test'],['PR #1', 'https://github.com/Celeritas7/writing_test/pull/1'],['PR #2', 'https://github.com/Celeritas7/writing_test/pull/2'],['PR #3', 'https://github.com/Celeritas7/writing_test/pull/3']], 0],
  ['Fix Japanese self-study tab errors', 'App dev', ['japanese-study', 'dx', 'lang', 'home'], [], 0],
  ['Unify written test into one pattern', 'App dev', ['writing-app', 'dx', 'lang', 'home'], [], 0],
  ['Fix marking/highlighting bug', 'App dev', ['commonplace', 'dx', 'home'], [], 0],
  ['Suppress/regenerate priority queue (24h)', 'App dev', ['weekly-focus-devprocess', 'dx', 'home', 'deep-focus'], [], 0],
  ['Calendar app: auto-categorize expense by shop', 'App dev', ['calendar-app', 'dx', 'home', 'deep-focus'], [], 0],
  ['Update READMEs', 'DX Engineer', ['dx', 'fullstack', 'home'], [], 0],
  ['Deploy live demos', 'DX Engineer', ['dx', 'fullstack', 'home', 'deep-focus'], [], 0],
  ['Build resume v.D — Software/DX hybrid', 'DX Engineer', ['dx', 'fullstack', 'home', 'keyboard', 'deep-focus'], [], 0],
  ['Draft cold-outreach template v2', 'DX Engineer', ['dx', 'home', 'keyboard'], [], 0],
  ['Map the bridge-role market — 20 listings', 'DX Engineer', ['dx', 'home', 'short-burst'], [], 0],
  ['Pick which 5 from 30+', 'DX Engineer', ['dx', 'home'], [], 0],
  ['Upper-body session · push/pull', 'Life', ['exercise', 'short-burst'], [], 0],
  ['30-min easy run', 'Life', ['exercise', 'daily-routine'], [], 0],
  ['Evening stretch · 10 min', 'Life', ['exercise', 'home', 'daily-routine'], [], 0],
  ['Meal prep · 3 lunches for the week', 'Life', ['food', 'home', 'short-burst', 'daily-routine'], [], 0],
  ['Grocery run — veg, protein, oats', 'Life', ['food', 'home'], [], 0],
  ['Iron shirts for the week', 'Life', ['fashion', 'home', 'short-burst'], [], 0],
  ['Plan tomorrow\'s outfit', 'Life', ['fashion', 'home'], [], 0],
  ['Read 15 min before bed', 'Life', ['sleep', 'home', 'short-burst'], [], 0],
  ['Book consulate appointment', 'Life', ['visa', 'home', 'auto-interview'], [], 0],
]
const ROOT: Record<string, [string, string[]]> = {
  Japanese: ['Japanese', ['lang']], Chinese: ['Chinese', ['lang']], Burmese: ['Burmese', ['lang']],
  'App dev': ['App Dev Backlog', ['fullstack']], 'DX Engineer': ['DX Engineer Roadmap', ['dx']], Life: ['Life', ['house']],
}
const row = (id: string, title: string, parent_id: string | null, kind: 'task' | 'group', tags: string[], position = 0, streak = 0): TaskRow => ({
  id, parent_id, title, done: false, kind, position, expanded: true, tags, streak, streak_day: null,
  created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
})
const tree: TaskRow[] = [row('lang', 'Languages', null, 'group', ['lang'])]
const resources: ResourceRow[] = []
for (const [k, [title, tags]] of Object.entries(ROOT)) tree.push(row('g-' + k, title, k in { Japanese: 1, Chinese: 1, Burmese: 1 } ? 'lang' : null, 'group', tags))
DATA.forEach(([title, rm, tags, links, streak], i) => {
  const id = 't' + i
  tree.push(row(id, title, 'g-' + rm, 'task', tags, i, streak))
  links.forEach(([label, url], j) => resources.push({ id: `r${i}-${j}`, task_id: id, label, url, kind: 'web', position: j, created_at: '2026-12-01T00:00:00Z' }))
})

const patch = (id: string, p: TaskUpdate) => useStore.setState({ tree: useStore.getState().tree.map((t) => (t.id === id ? { ...t, ...p } : t)) })
useStore.setState({
  tree, resources, theme, view: 'home', loading: false,
  updateTask: async (id: string, p: TaskUpdate) => patch(id, p),
  toggleTask: async (id: string) => patch(id, { done: !useStore.getState().tree.find((t) => t.id === id)?.done }),
  addLog: async () => undefined,
} as never)

// Device-local state as the real screen would find it.
localStorage.clear()
const min = 60_000, iso = (ago: number) => new Date(Date.now() - ago * min).toISOString()
localStorage.setItem('rm-ak-checkin', JSON.stringify({ energy: q.get('mood') ?? 'mid', mood: 'even', at: Date.now() }))
if (q.get('budget')) localStorage.setItem('rm-road-budget', q.get('budget')!)
if (where.startsWith('pick-')) localStorage.setItem('rm-road-place', JSON.stringify({ place: where.slice(5), at: Date.now() - 20 * min }))

// A stand-in for the hub: only the location reads the screen uses.
const places: HubPlace[] = [
  { id: 'p-home', label: 'Home', class: 'home', aliases: null, ord: 1, lat: null, lng: null, radius_m: null },
  { id: 'p-office', label: 'Office', class: 'office', aliases: null, ord: 2, lat: null, lng: null, radius_m: null },
]
const now: HubWhereNow[] =
  where === 'home' ? [{ device: 'phone', since: iso(80), last_seen_at: iso(3), place_id: 'p-home', place_label: 'Home', anchor_label: null, class: 'home' }]
  : where === 'office' ? [{ device: 'phone', since: iso(80), last_seen_at: iso(2), place_id: 'p-office', place_label: 'Office', anchor_label: null, class: 'office' }]
  : where === 'unnamed' ? [{ device: 'phone', since: iso(12), last_seen_at: iso(1), place_id: null, place_label: null, anchor_label: null, class: null as never }]
  : []
const visits: HubVisit[] = where === 'commute'
  ? [{ since: iso(70), until: iso(6), last_seen_at: iso(6), end_reason: 'left', place_id: 'p-home', place_label: 'Home', anchor_label: null, class: 'home', source_app: 'owntracks' }]
  : []
const w = window as unknown as Record<string, unknown>
w.RmHub = Object.assign(() => ({
  loadVocab: async () => ({ enum: { mood: ['down', 'even', 'up'] }, context: [] }),
  enums: (k: string) => (k === 'mood' ? ['down', 'even', 'up'] : []),
  hub: { places: async () => places, whereNow: async () => now, visits: async () => visits },
  links: async () => [], tags: async () => [], start() {}, consume: async () => [],
}), { guess: () => ({ type: null, effort: null }) })
w.AkatsukiBanner = () => ({ start() {}, show() {}, hide() {} })
if (where !== 'none' && !where.startsWith('pick-')) void bootHub(useStore as never).catch(() => undefined)

if (q.get('run')) {
  // a road under way: start it, then tick the first stop
  setTimeout(() => {
    (document.querySelector('.mr-ck') as HTMLButtonElement | null)?.click()
  }, 600)
}

function Shell() {
  const t = useStore((s) => s.theme)
  return (
    <div className="rm" data-theme={t} data-role={role}>
      <div className="rm-scroll">
        <main className="rm-pad"><FocusHome /></main>
      </div>
    </div>
  )
}
;(window as unknown as { rmStore: typeof useStore }).rmStore = useStore
createRoot(document.getElementById('root')!).render(<Shell />)
