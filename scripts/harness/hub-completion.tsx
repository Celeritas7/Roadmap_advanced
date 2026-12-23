// Dev-only harness: a study app's session.completed goes through the shipped rm-adapter into the real store.
// Supabase calls are answered by the test (see hub-completion.smoke.mjs). Made-up tasks.
import { bootHub } from '../../src/lib/rmHub.ts'
import { useStore } from '../../src/store/useStore.ts'
import { launchResource } from '../../src/features/plan/launch.ts'
import type { TaskRow } from '../../src/types.ts'

const row = (id: string, title: string, parent_id: string | null, tags: string[] = []): TaskRow => ({
  id, parent_id, title, done: false, kind: parent_id ? 'task' : 'group', position: 0, expanded: true, tags, streak: 0, streak_day: null,
  created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
})
useStore.setState({ loading: false, tree: [
  row('g1', 'Languages', null), row('g2', 'Quick study', null),
  row('a', 'App study', 'g1'), row('a2', 'App study', 'g2'), row('d', 'Daily drill', 'g1', ['daily-routine']), row('x', 'Other', 'g2'),
] })
Object.assign(window, { t: { boot: () => bootHub(useStore), done: () => useStore.getState().tree.filter((t) => t.done).map((t) => t.id), launchResource } })
