// Dev-only harness: mounts the focus road home (and the full road) on an
// in-memory tree, no Supabase. Used for theme screenshots.
// Run:  VITE_SUPABASE_URL=https://x.supabase.co VITE_SUPABASE_ANON_KEY=x npx vite
// Open: http://localhost:5173/scripts/harness/focus.html?theme=summit&role=midplayers&state=running
//   theme: trailhead | summit | fieldguide      role: attackers | midplayers | defenders
//   state: idle | running | overtime | lane | road | plan (the Languages plan window)
import { createRoot } from 'react-dom/client'
import { FocusHome, FocusRoadTabs } from '../../src/features/focus/FocusHome.tsx'
import { HomeView } from '../../src/features/home/HomeView.tsx'
import { PlanWindow } from '../../src/features/tree/PlanWindow.tsx'
import { NowStrip } from '../../src/features/home/NowStrip.tsx'
import { Header } from '../../src/features/header/Header.tsx'
import { CaptureSheet } from '../../src/features/capture/CaptureSheet.tsx'
import { SearchSheet } from '../../src/features/search/SearchSheet.tsx'
import { useStore, type ThemeName } from '../../src/store/useStore.ts'
import type { TaskRow, TaskUpdate } from '../../src/types.ts'
import '../../src/index.css'

const q = new URLSearchParams(location.search)
const theme = (q.get('theme') ?? 'trailhead') as ThemeName
const role = q.get('role') ?? 'attackers'
const state = q.get('state') ?? 'idle'

const row = (id: string, title: string, parent_id: string | null, kind: 'task' | 'group', tags: string[], position = 0, done = false): TaskRow => ({
  id, parent_id, title, done, kind, position, expanded: true, tags, streak: 0, streak_day: null,
  created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
})
const tree: TaskRow[] = [
  row('dx', 'DX Engineer Roadmap', null, 'group', ['dx']),
  row('p0', 'Phase 0 · Apply & Outreach', 'dx', 'group', []),
  row('t1', 'Update READMEs for the three demo apps', 'p0', 'task', ['dx', 'fullstack', 'home', 'high'], 0),
  row('t2', 'Deploy live demos', 'p0', 'task', ['dx', 'fullstack', 'home', 'deep-focus'], 1),
  row('t3', 'Draft cold-outreach template v2', 'p0', 'task', ['dx', 'home', 'keyboard'], 2),
  row('t4', 'Build resume v.D — Software/DX hybrid', 'p0', 'task', ['dx', 'home'], 3, true),
  row('t5', 'Pick which 5 from 30+', 'p0', 'task', ['dx', 'home'], 4, true),
  row('lang', 'Languages', null, 'group', ['lang'], 1),
  row('ja', 'Japanese', 'lang', 'group', [], 0),
  row('t6', 'NHK Easy article · 1', 'ja', 'task', ['lang', 'ja', 'ph-reading', 'train', 'short-burst'], 0),
  row('t7', 'Shadowing · 10 min', 'ja', 'task', ['lang', 'ja', 'ph-speaking', 'home', 'audio-only', '@hours:19-22'], 1),
]
const patch = (id: string, p: TaskUpdate) => useStore.setState({ tree: useStore.getState().tree.map((t) => (t.id === id ? { ...t, ...p } : t)) })
useStore.setState({
  tree, theme, view: state === 'road' ? 'road' : 'home', loading: false, hubState: 'live',
  updateTask: async (id: string, p: TaskUpdate) => patch(id, p),
  toggleTask: async (id: string) => patch(id, { done: !useStore.getState().tree.find((t) => t.id === id)?.done }),
  addLog: async () => undefined,
} as never)

// Device-local focus state, as the real screen would find it.
localStorage.clear()
if (state !== 'lane') localStorage.setItem('rm-ak-checkin', JSON.stringify({ energy: 'mid', mood: 'even', at: Date.now() }))
const min = 60_000
if (state === 'running') localStorage.setItem('rm-focus-timer', JSON.stringify({ taskId: 't1', minutes: 25, startedAt: Date.now() - 8.5 * min, pausedAt: null, pausedMs: 0 }))
if (state === 'overtime') localStorage.setItem('rm-focus-timer', JSON.stringify({ taskId: 't1', minutes: 25, startedAt: Date.now() - 31.2 * min, pausedAt: null, pausedMs: 0 }))

function Shell() {
  const view = useStore((s) => s.view)
  const t = useStore((s) => s.theme)
  return (
    <div className="rm" data-theme={t} data-role={role}>
      <div className="rm-scroll">
        <CaptureSheet /><SearchSheet />
        <header className="rm-header"><Header /></header>
        <main className="rm-pad">
          {state === 'plan' ? <PlanWindow projectId="lang" /> : view === 'road' ? (<><div className="fr-top"><FocusRoadTabs active="road" /></div><NowStrip /><HomeView /></>) : <FocusHome />}
        </main>
      </div>
    </div>
  )
}
;(window as unknown as { rmStore: typeof useStore }).rmStore = useStore
createRoot(document.getElementById('root')!).render(<Shell />)
