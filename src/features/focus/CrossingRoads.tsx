// Goal roads: one road per top folder, each with its own start and finish.
// Roads cross only where both hold the same task. Layout in lib/crossing.ts.
import { useMemo, useState, type CSSProperties } from 'react'
import { useStore } from '../../store/useStore.ts'
import { MAX_GOALS, defaultPick, goalsOf, isDone, layoutRoads, linksFor, orderLanes, roadStops, type Node } from '../../lib/crossing.ts'
import { FocusRoadTabs } from './FocusHome.tsx'
import { launchResource } from '../plan/launch.ts'
import { LaunchPopover } from '../plan/LaunchPopover.tsx'
import type { ResourceRow } from '../../types.ts'
import './crossing.css'

const W = 360, ROW = 100, TOP = 30
const K_PICK = 'rm-crossing-goals'
const readPick = (): string[] | null => {
  try { const v: unknown = JSON.parse(localStorage.getItem(K_PICK) || 'null'); return Array.isArray(v) ? (v as string[]) : null } catch { return null }
}
const savePick = (v: string[]) => { try { localStorage.setItem(K_PICK, JSON.stringify(v)) } catch { /* kept for this session */ } }

export function CrossingRoads() {
  const tree = useStore((s) => s.tree)
  const resources = useStore((s) => s.resources)
  const toggleTask = useStore((s) => s.toggleTask)
  const goals = useMemo(() => goalsOf(tree), [tree])
  const [pick, setPick] = useState<string[] | null>(() => readPick())
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set())   // stays on the road once done here
  const [sel, setSel] = useState<string | null>(null)
  const [focus, setFocus] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const keys = useMemo(() => {
    const known = (pick ?? []).filter((k) => goals.some((g) => g.key === k))
    return known.length ? known.slice(0, MAX_GOALS) : defaultPick(goals)
  }, [pick, goals])
  const shown = useMemo(() => orderLanes(keys.map((k) => goals.find((g) => g.key === k)!)), [keys, goals])
  const windows = useMemo(() => shown.map((g) => roadStops(g, shown, ticked)), [shown, ticked])
  const { nodes, rows, at } = useMemo(() => layoutRoads(windows.map((w) => w.stops)), [windows])

  const n = shown.length
  if (!n) return (
    <section className="cr" aria-label="Goal roads">
      <div className="fr-top"><FocusRoadTabs active="goals" /></div>
      <p className="cr-empty">No goals yet. A folder with tasks in it becomes a road.</p>
    </section>
  )

  const x = (lane: number) => ((lane + 0.5) * W) / n
  const y = (row: number) => TOP + row * ROW
  const tone = (road: number) => `cr-t${keys.indexOf(shown[road].key)}`
  const nodeDone = (node: Node) => node.stops.every(isDone)
  const litRoad = (road: number) => !focus || shown[road].key === focus
  const mine = (road: number) => nodes.filter((node) => node.roads.includes(road))
  // "You are here": the last stop of the unbroken done run, or the start.
  const reached = shown.map((_, road) => {
    let row = 0
    for (const node of mine(road)) { if (!nodeDone(node)) break; row = node.row }
    return row
  })
  const path = (road: number, upTo: number) => {
    let d = `M ${x(at[road][0])} ${y(0)}`
    for (let r = 1; r <= upTo; r++) {
      const x1 = x(at[road][r - 1]), x2 = x(at[road][r]), y1 = y(r - 1), y2 = y(r)
      // slanted through a crossing, so the two roads cross instead of touching
      const s1 = at[road][r - 1] % 1 ? Math.sign(x1 - x(at[road][r - 2])) : 0
      const s2 = at[road][r] % 1 ? Math.sign(x2 - x1) : 0
      const c1 = s1 ? [x1 + 26 * s1, y1 + 32] : [x1, y1 + 50]
      const c2 = s2 ? [x2 - 26 * s2, y2 - 32] : [x2, y2 - 50]
      d += ` C ${c1} ${c2} ${x2} ${y2}`
    }
    return d
  }

  const next = nodes.filter((node) => !nodeDone(node) && node.roads.some(litRoad))
  const current = nodes.find((node) => node.id === sel) ?? next[0] ?? nodes[0]
  const followed = focus ? shown.findIndex((g) => g.key === focus) : -1
  const steps = followed >= 0 ? mine(followed) : []
  const stepAt = current ? steps.findIndex((node) => node.id === current.id) : -1

  const tasksOf = (node: Node) => node.stops.flatMap((s) => s.tasks)
  const { links, borrowed } = current ? linksFor(tasksOf(current), tree, resources, matchMedia('(pointer: coarse)').matches) : { links: [], borrowed: false }
  const launch = (node: Node, link: ResourceRow) => {
    const tasks = tasksOf(node)
    setSel(node.id)
    setTicked((prev) => new Set([...prev, ...tasks.map((t) => t.id)]))   // keeps the stop on the road when the app reports it done
    // a borrowed link still reports against the task on this road
    launchResource(link, (tasks.find((t) => t.id === link.task_id) ?? tasks[0]).id)
  }
  const mark = async (node: Node) => {
    const done = !nodeDone(node)
    const tasks = node.stops.flatMap((s) => s.tasks).filter((t) => t.done !== done)
    setSel(node.id)
    setTicked((prev) => new Set([...prev, ...tasks.map((t) => t.id)]))
    setBusy(true)
    try { for (const t of tasks) await toggleTask(t.id) }
    catch { /* the store shows its own banner and rolls the tick back */ }
    finally { setBusy(false) }
  }
  const follow = (key: string) => {
    const on = focus === key ? null : key
    setFocus(on)
    const road = shown.findIndex((g) => g.key === on)
    setSel(road >= 0 ? (mine(road).find((node) => !nodeDone(node))?.id ?? null) : null)
  }
  const choose = (key: string) => {
    const nextPick = keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key].slice(-MAX_GOALS)
    if (!nextPick.length) return
    setPick(nextPick); savePick(nextPick); setFocus(null); setSel(null)
  }
  const finished = shown.filter((_, road) => !windows[road].more && mine(road).length > 0 && mine(road).every(nodeDone))
  const names = (roads: number[]) => roads.map((r) => shown[r].name).join(' and ')
  const height = y(rows) + 44

  return (
    <section className="cr" aria-label="Goal roads">
      <div className="fr-top"><FocusRoadTabs active="goals" /></div>
      <p className="cr-hint">Each goal has its own start and finish. Roads cross only where one task is in both. Tap a goal to follow it.</p>
      <div className="cr-goals">
        {keys.map((key) => {
          const g = shown.find((s) => s.key === key)!
          const done = g.stops.filter(isDone).length
          return (
            <button key={key} type="button" aria-pressed={focus === key} className={`cr-goal cr-t${keys.indexOf(key)}`} onClick={() => follow(key)}>
              <span>{g.name}</span><b>{done}/{g.stops.length}</b>
              <i aria-hidden="true"><i style={{ width: `${(100 * done) / g.stops.length}%` }} /></i>
            </button>
          )
        })}
      </div>
      <details className="cr-choose">
        <summary>Choose goals (up to {MAX_GOALS})</summary>
        <div>
          {goals.map((g) => (
            <button key={g.key} type="button" aria-pressed={keys.includes(g.key)} className="ns-chip" onClick={() => choose(g.key)}>{g.name}</button>
          ))}
        </div>
      </details>
      {finished.length > 0 && (
        <p className="cr-finish" role="status">
          <span aria-hidden="true">{Array.from({ length: 12 }, (_, i) => <i key={i} style={{ '--i': i } as CSSProperties} />)}</span>
          {finished.map((g) => g.name).join(' and ')}: road finished
        </p>
      )}
      <div className="cr-map" style={{ height }}>
        <svg width={W} height={height} viewBox={`0 0 ${W} ${height}`} aria-hidden="true">
          {shown.map((g, road) => (
            <g key={g.key} className={tone(road) + (litRoad(road) ? '' : ' cr-dim')}>
              <path className="cr-bed" d={path(road, rows)} />
              <path className="cr-ahead" d={path(road, rows)} />
              <path className="cr-done" d={path(road, reached[road])} />
            </g>
          ))}
        </svg>
        {shown.map((g, road) => (
          <div key={g.key} className={`cr-sign ${tone(road)}${litRoad(road) ? '' : ' cr-dim'}`} style={{ left: x(at[road][0]), top: 0 }}>Start</div>
        ))}
        {shown.map((g, road) => (
          <div key={g.key} className={`cr-sign cr-end ${tone(road)}${litRoad(road) ? '' : ' cr-dim'}`} style={{ left: x(at[road][rows]), top: y(rows) - 4 }}>
            {g.name}{windows[road].more > 0 && <small>+{windows[road].more} more</small>}
          </div>
        ))}
        {nodes.map((node) => {
          const done = nodeDone(node), cross = node.roads.length === 2
          return (
            <button
              key={node.id} type="button"
              className={'cr-stop' + (cross ? ' cr-cross' : '') + (done ? ' is-done' : '') + (current?.id === node.id ? ' is-sel' : '') + (node.roads.some(litRoad) ? '' : ' cr-dim')}
              style={{ left: x(node.x), top: y(node.row) }}
              aria-label={`${node.title}, ${names(node.roads)}${done ? ', done' : ''}`}
              onClick={() => setSel(node.id)}
            >
              <span className={`cr-dot ${tone(node.roads[0])}`} style={cross ? { borderRightColor: `var(--cr-c${keys.indexOf(shown[node.roads[1]].key)})`, borderBottomColor: `var(--cr-c${keys.indexOf(shown[node.roads[1]].key)})` } : undefined}>
                {done ? '✓' : cross ? '2' : node.also.length ? '+' : ''}
              </span>
              <span className="cr-label">{node.title}</span>
            </button>
          )
        })}
        {shown.map((g, road) => reached[road] > 0 && reached[road] < rows && (
          <span key={g.key} className={`cr-here ${tone(road)}${litRoad(road) ? '' : ' cr-dim'}`} aria-hidden="true" style={{ left: x(at[road][reached[road]]), top: y(reached[road]) - 30 }}>▾</span>
        ))}
      </div>
      {current && (
        <div className="cr-card">
          <p className="cr-kick">{current.roads.length === 2 ? 'Shared: the roads cross here' : `On the road to ${names(current.roads)}`}</p>
          <h3>{current.title}</h3>
          <p>
            {current.roads.length === 2 && `Counts for ${names(current.roads)}. `}
            {current.also.length > 0 && `Also on ${names(current.also)}, too far apart to cross here.`}
          </p>
          {links.length ? (
            <div className="cr-links">
              {links.slice(0, 3).map((l) => (
                <button key={l.id} type="button" onClick={() => launch(current, l)}>{l.label || 'Open'}<span aria-hidden="true"> ↗</span></button>
              ))}
            </div>
          ) : <LaunchPopover key={current.id} taskId={tasksOf(current)[0].id} taskTitle={current.title} addLabel="+ Add link" />}
          {borrowed && <p>Link borrowed from a task with the same name.</p>}
          <div className="cr-actions">
            {followed >= 0 && <button type="button" className="rm-btn" disabled={stepAt <= 0} onClick={() => setSel(steps[stepAt - 1].id)}>Previous</button>}
            <button type="button" className="cr-mark" disabled={busy} onClick={() => void mark(current)}>
              {nodeDone(current) ? 'Undo' : current.roads.length === 2 ? 'Mark done on both roads' : 'Mark done'}
            </button>
            {followed >= 0 && <button type="button" className="rm-btn" disabled={stepAt < 0 || stepAt >= steps.length - 1} onClick={() => setSel(steps[stepAt + 1].id)}>Next</button>}
          </div>
        </div>
      )}
    </section>
  )
}
