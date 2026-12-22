// Dev-only harness: the Goals screen on an in-memory tree with made-up tasks. No Supabase.
// Run:  VITE_SUPABASE_URL=https://x.supabase.co VITE_SUPABASE_ANON_KEY=x npx vite
// Open: http://localhost:5173/scripts/harness/crossing.html?theme=trailhead|summit|fieldguide
import { createRoot } from 'react-dom/client'
import { CrossingRoads } from '../../src/features/focus/CrossingRoads.tsx'
import { useStore, type ThemeName } from '../../src/store/useStore.ts'
import type { TaskRow } from '../../src/types.ts'
import '../../src/index.css'

const theme = (new URLSearchParams(location.search).get('theme') ?? 'trailhead') as ThemeName
const FOLDERS: [string, string[]][] = [
  ['Languages', ['App study · Japanese', 'App study · Chinese', 'Graded reader, chapter 2', 'Writing test', 'Shadowing', 'Audio drill']],
  ['Quick study', ['App study · Japanese', 'App study · Chinese', 'Writing test']],
  ['DX Engineer Roadmap', ['Update READMEs', 'Deploy live demos', 'Build resume', 'Draft outreach', 'Map the market', 'Pick five']],
  ['App Dev Backlog', ['Fix marking bug', 'Offline check', 'Link folder', 'Review the design']],
  ['Food', ['Meal prep', 'Grocery run']],
]
const row = (id: string, title: string, parent_id: string | null, kind: 'task' | 'group', position: number): TaskRow => ({
  id, parent_id, title, done: false, kind, position, expanded: true, tags: [], streak: 0, streak_day: null,
  created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
})
const tree = FOLDERS.flatMap(([name, tasks], i) => [row(`g${i}`, name, null, 'group', i), ...tasks.map((t, j) => row(`t${i}-${j}`, t, `g${i}`, 'task', j))])
localStorage.clear()
useStore.setState({
  tree, theme, view: 'goals', loading: false,
  toggleTask: async (id: string) => useStore.setState({ tree: useStore.getState().tree.map((t) => (t.id === id ? { ...t, done: !t.done } : t)) }),
} as never)

function Shell() {
  return (
    <div className="rm" data-theme={theme} data-role="attackers">
      <div className="rm-scroll"><main className="rm-pad"><CrossingRoads /></main></div>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<Shell />)
