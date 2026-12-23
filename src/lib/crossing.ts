// Goal roads: one road per top folder, each with its own start and finish.
// Two roads cross only where both hold the same task (same title). Pure: no store imports.
import type { ResourceRow, TaskRow } from '../types.ts'
import { buildTree, type TreeNode } from './tree.ts'

export const MAX_GOALS = 4
const AHEAD = 4   // own stops drawn per road; shared stops are added on top
const HIDDEN = ['parked', 'orphaned', 'wf', 'all-day']

export const titleKey = (t: string) => t.trim().toLowerCase()

export type GoalStop = { key: string; title: string; tasks: TaskRow[] }   // copies inside one goal are one stop
export type Goal = { key: string; name: string; stops: GoalStop[] }       // every stop, in plan order

/** Top folders (same name = one goal) with their tasks in plan order. */
export function goalsOf(rows: TaskRow[]): Goal[] {
  const goals = new Map<string, { goal: Goal; seen: Map<string, GoalStop> }>()
  for (const root of buildTree(rows)) {
    if (root.kind !== 'group') continue
    const key = titleKey(root.title)
    if (!goals.has(key)) goals.set(key, { goal: { key, name: root.title.trim(), stops: [] }, seen: new Map() })
    const g = goals.get(key)!
    const walk = (n: TreeNode) => {
      if (n.kind === 'group') { n.children.forEach(walk); return }
      if (HIDDEN.some((x) => n.tags.includes(x))) return
      const k = titleKey(n.title)
      const hit = g.seen.get(k)
      if (hit) { hit.tasks.push(n); return }
      const stop = { key: k, title: n.title, tasks: [n] }
      g.seen.set(k, stop)
      g.goal.stops.push(stop)
    }
    root.children.forEach(walk)
  }
  return [...goals.values()].map((g) => g.goal).filter((g) => g.stops.length > 0)
}

/** Every copy of a task on the goal roads (same title), itself included. One task finished finishes them all. */
export function copiesOf(rows: TaskRow[], id: string): TaskRow[] {
  const self = rows.find((t) => t.id === id)
  if (!self || self.kind === 'group') return []
  const k = titleKey(self.title)
  const onRoads = HIDDEN.some((x) => self.tags.includes(x)) ? [] : goalsOf(rows).flatMap((g) => g.stops).filter((s) => s.key === k).flatMap((s) => s.tasks)
  return [self, ...onRoads.filter((t) => t.id !== id)]
}

const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)([:/]|$)/i
/** A web address typed without its scheme gets one; app://, mailto: and the like stay as typed. */
export const webUrl = (raw: string): string => {
  const u = raw.trim(), host = u.match(/^(localhost|[^\s/?#:@.]+(?:\.[^\s/?#:@.]+)+)(?::\d+)?(?=[/?#]|$)/i)?.[1]
  return host ? (/^(localhost|[\d.]+)$/i.test(host) ? 'http://' : 'https://') + u : u
}
const sameUrl = (u: string) => u.trim().replace(/#$/, '').replace(/\/index\.html$/i, '/').toLowerCase()

/** Launch links for a stop: its own, else those saved on a task with the same title.
 *  `phone` drops localhost links, which only open on the computer running that app. */
export function linksFor(tasks: TaskRow[], rows: TaskRow[], resources: ResourceRow[], phone = false): { links: ResourceRow[]; borrowed: boolean } {
  const of = (ts: TaskRow[]) => {
    const ids = new Set(ts.map((t) => t.id)), seen = new Set<string>()
    return resources.filter((r) => ids.has(r.task_id) && !(phone && LOCAL.test(r.url)))
      .sort((a, b) => a.position - b.position)
      .filter((r) => { const u = sameUrl(r.url); return !seen.has(u) && !!seen.add(u) })
  }
  const own = of(tasks)
  if (own.length || !tasks.length) return { links: own, borrowed: false }
  const k = titleKey(tasks[0].title)
  const twins = of(rows.filter((t) => t.kind !== 'group' && titleKey(t.title) === k))
  return { links: twins, borrowed: twins.length > 0 }
}

export const isDone = (s: GoalStop) => s.tasks.every((t) => t.done)

/** Titles two goals both still have open (or ticked in this sitting). */
export function sharedCount(a: Goal, b: Goal): number {
  const open = new Set(b.stops.filter((s) => !isDone(s)).map((s) => s.key))
  return a.stops.filter((s) => !isDone(s) && open.has(s.key)).length
}

/** The goals shown before you choose: the ones that share tasks, then the busiest. */
export function defaultPick(goals: Goal[]): string[] {
  const score = (g: Goal) => goals.reduce((n, o) => n + (o === g ? 0 : sharedCount(g, o)), 0)
  const open = (g: Goal) => g.stops.filter((s) => !isDone(s)).length
  return goals.filter((g) => open(g) > 0)
    .sort((a, b) => score(b) - score(a) || open(b) - open(a))
    .slice(0, MAX_GOALS).map((g) => g.key)
}

/** Left-to-right order that puts as many task-sharing pairs side by side as possible. */
export function orderLanes(goals: Goal[]): Goal[] {
  const perms = (xs: Goal[]): Goal[][] => (xs.length < 2 ? [xs] : xs.flatMap((x, i) => perms(xs.filter((_, j) => j !== i)).map((p) => [x, ...p])))
  const value = (p: Goal[]) => p.slice(1).reduce((n, g, i) => n + (sharedCount(p[i], g) > 0 ? 1 : 0), 0)
  let best = goals, top = value(goals)
  for (const p of perms(goals)) { const v = value(p); if (v > top) { best = p; top = v } }
  return best
}

/** The stops drawn on a road: the next few, plus every one shared with another shown road. `keep` = task ids ticked here. */
export function roadStops(goal: Goal, shown: Goal[], keep: ReadonlySet<string>): { stops: GoalStop[]; more: number } {
  const pending = goal.stops.filter((s) => s.tasks.some((t) => !t.done || keep.has(t.id)))
  const others = new Set(shown.filter((g) => g.key !== goal.key).flatMap((g) =>
    g.stops.filter((s) => s.tasks.some((t) => !t.done || keep.has(t.id))).map((s) => s.key)))
  let own = 0
  const stops = pending.filter((s) => others.has(s.key) || own++ < AHEAD)
  return { stops, more: pending.length - stops.length }
}

export type Node = {
  id: string
  row: number
  title: string
  /** Lane position; a crossing sits halfway between two lanes. */
  x: number
  roads: number[]                 // indexes into the input roads: two for a crossing
  also: number[]                  // other roads holding this task where they cannot cross here
  stops: GoalStop[]               // one per road in `roads`
}
export type Layout = {
  nodes: Node[]
  /** Last row; every road starts on row 0 and finishes here. */
  rows: number
  /** at[road][row] = lane position of that road on that row. */
  at: number[][]
}

export function layoutRoads(roads: GoalStop[][]): Layout {
  const n = roads.length
  const lanes = roads.map((_, i) => i)          // lanes[position] = road
  const ptr = roads.map(() => 0)
  const lastCross = roads.map(() => -2)
  const released = roads.map(() => new Set<string>())
  const nodes: Node[] = []
  const at: number[][] = roads.map((_, i) => [i])
  const head = (r: number): GoalStop | undefined => roads[r][ptr[r]]
  const ahead = (r: number, key: string) => roads[r].findIndex((s, i) => i >= ptr[r] && s.key === key) >= 0
  const holders = (r: number, key: string) => roads.map((_, i) => i).filter((i) => i !== r && roads[i].some((s) => s.key === key))

  let row = 0
  let forced = false
  while (roads.some((_, r) => head(r))) {
    row++
    const pos = roads.map((_, r) => lanes.indexOf(r))
    const rowAt = [...pos] as number[]
    const busy = new Set<number>()
    let placed = 0
    const swaps: number[] = []
    // crossings: neighbours whose next stop is the same task
    for (let i = 0; i + 1 < n; i++) {
      const a = lanes[i], b = lanes[i + 1]
      const sa = head(a), sb = head(b)
      if (busy.has(a) || !sa || !sb || sa.key !== sb.key) continue
      if (lastCross[a] === row - 1 || lastCross[b] === row - 1) continue   // part again before meeting again
      nodes.push({ id: `${row}:${sa.key}:${a}`, row, title: sa.title, x: i + 0.5, roads: [a, b], stops: [sa, sb], also: holders(a, sa.key).filter((h) => h !== b) })
      rowAt[a] = rowAt[b] = i + 0.5
      busy.add(a).add(b)
      lastCross[a] = lastCross[b] = row
      ptr[a]++; ptr[b]++
      swaps.push(i)
      placed++
    }
    for (let r = 0; r < n; r++) {
      const s = head(r)
      if (!s || busy.has(r)) continue
      const wait = !released[r].has(s.key) && [pos[r] - 1, pos[r] + 1].some((p) => {
        const o = lanes[p]
        return o !== undefined && ahead(o, s.key)
      })
      if (wait) continue
      nodes.push({ id: `${row}:${s.key}:${r}`, row, title: s.title, x: pos[r], roads: [r], stops: [s], also: holders(r, s.key) })
      ptr[r]++
      placed++
    }
    roads.forEach((_, r) => at[r].push(rowAt[r]))
    for (const i of swaps) [lanes[i], lanes[i + 1]] = [lanes[i + 1], lanes[i]]
    // Two roads each waiting for a task the other reaches later: give up on one crossing.
    if (!placed) {
      if (forced) {
        const r = roads.findIndex((_, i) => head(i))
        released[r].add(head(r)!.key)
        forced = false
      } else forced = true
    } else forced = false
  }
  row++
  roads.forEach((_, r) => at[r].push(lanes.indexOf(r)))
  return { nodes, rows: row, at }
}
