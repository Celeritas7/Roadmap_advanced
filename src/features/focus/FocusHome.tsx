// Morning roads — Roadmap's home screen. Open tasks from every roadmap are
// grouped into roads that fit where you are (live location through the hub,
// or your own pick for 2 hours), your mood (the energy check-in), the minutes
// you have and the time of day. The best road is drawn stop by stop with each
// stop's links; other roads that fit sit in a row underneath. The grouping
// rules are pure functions in lib/focus.ts.
//
// Writes happen only on your press: "Mark done" ticks the task (toggleTask,
// so Weekly Focus mirrors, suggestions and daily resets behave as anywhere
// else) and, on a road you started, logs the minutes since the last stop as
// the old focus timer did; a mood change saves the check-in. Everything else
// is device-local.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useStore } from '../../store/useStore.ts'
import { PROJECT_BY_ID } from '../../seed.ts'
import { LANG_BY_ID, taskLang } from '../plan/langMeta.ts'
import { launchResource } from '../plan/launch.ts'
import { LaunchPopover } from '../plan/LaunchPopover.tsx'
import { webUrl } from '../../lib/crossing.ts'
import { categoryIndex } from '../../lib/category.ts'
import { dayKey } from '../../lib/dailyReset.ts'
import { readCheckin, resolvePlace, saveCheckin } from '../../lib/suggester.ts'
import { hubInstance } from '../../lib/rmHub.ts'
import type { ResourceRow, TaskRow } from '../../types.ts'
import {
  PLACE_LABEL, ROAD_INFO, buildRoads, dayPartOf, energyOf, moodOf, placeFromHub, readRoadBudget, readRoadPlace, readRoadRun,
  roadPool, roadWhy, saveRoadBudget, saveRoadPlace, saveRoadRun, stopMinutes, uniqueByTitle,
  type Road, type RoadMood, type RoadPlace, type RoadRun, type RoadStop, type RoadWhen, type Situation,
} from '../../lib/focus.ts'
import './focus.css'

const LANG_HUE: Record<string, number> = { ja: 354, zh: 30, my: 172 }
const MOODS: [RoadMood, string][] = [['low', 'Low'], ['steady', 'Steady'], ['fresh', 'Fresh']]
const BUDGETS: [number, string][] = [[10, '10 min'], [20, '20 min'], [30, '30 min'], [60, '1 hour']]
const WHENS: [RoadWhen | null, string][] = [[null, 'Now'], ['morning', 'Morning'], ['day', 'Daytime'], ['evening', 'Evening']]
const GREETING: Record<RoadWhen, string> = { morning: 'Good morning', day: 'Good afternoon', evening: 'Good evening' }

const hm = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
const ago = (ms: number | null) => {
  if (ms == null) return ''
  const m = Math.max(0, Math.round((Date.now() - ms) / 60_000))
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`
}
const short = (title: string) => title.replace(/ · \d+ min$/, '')

const PICK_LABEL: Record<RoadPlace, string> = { train: 'On the train', home: 'At home', office: 'At the office' }
type Sheet = null | 'ctx' | 'menu'
type Where = { place: RoadPlace; label: string; src: string; live: boolean; warn: boolean; picked: boolean }

/** Where you are: your pick (2 h), else the hub's live location, else a recent visit, else unknown. */
function where(pick: RoadPlace | null): Where {
  if (pick) return { place: pick, label: PICK_LABEL[pick], src: 'Set by you for 2 hours', live: false, warn: false, picked: true }
  const r = resolvePlace()
  const p = placeFromHub(r.cls)
  if (r.src === 'hub' && p) return { place: p, label: p === 'train' ? `On the way · ${r.label}` : `At ${r.label}`, src: `Live location · ${ago(r.at)}`, live: true, warn: false, picked: false }
  if (r.src === 'pick' && p) return { place: p, label: `At ${r.label}`, src: 'Picked in suggestions', live: false, warn: false, picked: true }
  if (r.src === 'stale' && !r.open && r.cls !== 'anywhere') return { place: 'train', label: 'Probably on the way', src: `No stop now · left ${r.label} ${ago(r.at)}`, live: true, warn: false, picked: false }
  if (r.src === 'stale' && p) return { place: p, label: `At ${r.label}`, src: `Last seen ${ago(r.at)}`, live: true, warn: false, picked: false }
  if (r.src === 'hub' || (r.src === 'stale' && r.open)) return { place: 'train', label: r.label === 'unnamed spot' || r.label === 'anywhere' ? 'At an unnamed spot' : `At ${r.label}`, src: 'Live location · roads that work anywhere', live: true, warn: false, picked: false }
  return { place: 'train', label: 'Location unknown', src: 'No signal · roads that work anywhere', live: false, warn: true, picked: false }
}

export function FocusHome() {
  const tree = useStore((s) => s.tree)
  const resources = useStore((s) => s.resources)
  const toggleTask = useStore((s) => s.toggleTask)
  const addLog = useStore((s) => s.addLog)
  const setView = useStore((s) => s.setView)
  const setSearchOpen = useStore((s) => s.setSearchOpen)
  const setCaptureOpen = useStore((s) => s.setCaptureOpen)
  useStore((s) => s.hubRev) // live location and the check-in arrive through the hub

  const [, setTick] = useState(0)
  const [budget, setBudget] = useState(() => readRoadBudget())
  const [whenPick, setWhenPick] = useState<RoadWhen | null>(null)
  const [placePick, setPlacePick] = useState<RoadPlace | null>(() => readRoadPlace())
  const [sel, setSel] = useState<string | null>(null)
  const day = dayKey()
  const [run, setRunState] = useState<RoadRun | null>(() => readRoadRun(day))
  const [sheet, setSheet] = useState<Sheet>(null)
  const [toast, setToast] = useState<string | null>(null)

  // Times and the location line age; a pick runs out after 2 h.
  useEffect(() => {
    const id = window.setInterval(() => { setTick((n) => n + 1); setPlacePick(readRoadPlace()) }, 30_000)
    return () => window.clearInterval(id)
  }, [])
  useEffect(() => {
    if (!toast) return
    const id = window.setTimeout(() => setToast(null), 2600)
    return () => window.clearTimeout(id)
  }, [toast])
  const sheetRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!sheet) return
    const back = document.activeElement as HTMLElement | null
    sheetRef.current?.querySelector<HTMLElement>('button')?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); setSheet(null) }
      if (e.key === 'Tab' && sheetRef.current) {   // keep Tab inside the sheet
        const all = [...sheetRef.current.querySelectorAll<HTMLElement>('button')]
        const first = all[0], last = all[all.length - 1]
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus() }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus() }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); back?.focus?.() }
  }, [sheet])

  const setRun = (r: RoadRun | null) => { saveRoadRun(r); setRunState(r) }

  // Roadmap of a task: its language, else its top folder; colour from the language or category.
  const cat = useMemo(() => categoryIndex(tree), [tree])
  const roadmapOf = useMemo(() => {
    const byId = new Map(tree.map((t) => [t.id, t]))
    const top = (t: TaskRow) => { let cur = t; for (let i = 0; i < 40 && cur.parent_id && byId.has(cur.parent_id); i++) cur = byId.get(cur.parent_id)!; return cur }
    return (t: TaskRow): { roadmap: string; hue: number } => {
      const lang = taskLang(t)
      if (lang) return { roadmap: LANG_BY_ID[lang]?.name ?? lang, hue: LANG_HUE[lang] ?? 140 }
      const root = top(t), pid = cat.get(t.id) ?? null
      return { roadmap: root.id !== t.id ? root.title : PROJECT_BY_ID[pid ?? '']?.label ?? 'Tasks', hue: PROJECT_BY_ID[pid ?? '']?.hue ?? 210 }
    }
  }, [tree, cat])
  const stopOf = (t: TaskRow): RoadStop => ({ task: t, ...roadmapOf(t), ...stopMinutes(t) })
  const stops = useMemo(
    () => uniqueByTitle(roadPool(tree).filter((t) => cat.get(t.id) != null || taskLang(t) != null)).map(stopOf),
    [tree, cat, roadmapOf], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const linksOf = useMemo(() => {
    const m = new Map<string, ResourceRow[]>()
    for (const r of [...resources].sort((a, b) => a.position - b.position)) m.set(r.task_id, [...(m.get(r.task_id) ?? []), r])
    return m
  }, [resources])

  const w = where(placePick)
  const checkin = readCheckin()
  const mood = moodOf(checkin?.energy)
  const when = whenPick ?? dayPartOf(new Date())
  const sit: Situation = { place: w.place, mood, budget, when }
  const { roads, waiting } = buildRoads(stops, sit)

  // The road on screen: the one you're driving today, else your pick, else the best.
  const byId = useMemo(() => new Map(tree.map((t) => [t.id, t])), [tree])
  const runRoad: Road | null = run
    ? (() => {
        const list = run.ids.map((id) => byId.get(id)).filter((t): t is TaskRow => !!t).map(stopOf)
        return list.length ? { key: run.key, stops: list, more: [], minutes: list.reduce((s, x) => s + x.minutes, 0), score: 0 } : null
      })()
    : null
  useEffect(() => { if (run && !runRoad) setRun(null) })   // every task on today's road was deleted
  const hero = runRoad ?? roads.find((r) => r.key === sel) ?? roads[0] ?? null
  const others = roads.filter((r) => r.key !== hero?.key)
  // Ticked here, or ticked since by a study app reporting through the hub.
  const done = new Set([...(run?.done ?? []), ...(run ? run.ids.filter((id) => byId.get(id)?.done) : [])])
  const nextI = hero ? hero.stops.findIndex((s) => !done.has(s.task.id)) : -1
  const allDone = !!run && !!hero && nextI < 0
  const start = run?.start ?? Math.ceil(Date.now() / 60_000) * 60_000
  const times = hero ? hero.stops.reduce<number[]>((acc, s, i) => [...acc, (acc[i] ?? start) + s.minutes * 60_000], [start]) : [start]
  const doneMin = hero ? hero.stops.filter((s) => done.has(s.task.id)).reduce((n, s) => n + s.minutes, 0) : 0

  // ── actions ──
  const begin = (road: Road) => { if (!run) setRun({ day, key: road.key, start: Date.now(), ids: road.stops.map((s) => s.task.id), done: [] }) }
  const mark = async (s: RoadStop) => {
    if (!hero) return
    const now = Date.now()
    const base: RoadRun = run ?? { day, key: hero.key, start: now, ids: hero.stops.map((x) => x.task.id), done: [] }
    const id = s.task.id, was = done.has(id)
    const next = { ...base, done: was ? [...done].filter((x) => x !== id) : [...done, id], last: was ? base.last : now }
    setRun(next)
    // Minutes since the road started or the last stop, logged like the old focus timer. Only on a road
    // you started, and not when the gap is clearly more than time spent on this stop.
    const mins = run && !was ? Math.round((now - (run.last ?? run.start)) / 60_000) : 0
    const logIt = mins >= 1 && mins <= Math.max(s.minutes * 3, s.minutes + 15)
    const finished = !was && next.done.length === next.ids.length
    const t = byId.get(id)
    let logged = false
    if (t && t.done === was) {
      try {
        await toggleTask(id)
        if (logIt) { await addLog({ task_id: id, duration_minutes: mins, notes: `Morning road · ${ROAD_INFO[base.key].name}` }); logged = true }
      } catch { /* the store shows its own banner and rolls the tick back */ }
    }
    if (finished) setToast(`Road done · ${hero.minutes} min`)
    else if (logged) setToast(`Done · ${mins} min logged`)
  }
  const pickRoad = (key: string) => {
    if (run) { if (run.done.length) { setToast('End this road first'); return } setRun(null) }
    setSel(key); document.getElementById('mr-hero-h')?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }) }
  const skipRoad = () => { if (!hero) return; const i = roads.findIndex((r) => r.key === hero.key); setSel(roads[(i + 1) % roads.length]?.key ?? null); setToast('Showing the next road') }
  const changePlace = (p: RoadPlace | null) => { saveRoadPlace(p); setPlacePick(p) }
  const changeMood = (m: RoadMood) => saveCheckin(energyOf(m), checkin?.mood ?? hubInstance()?.enums('mood')?.[1] ?? 'even')
  const changeBudget = (m: number) => { saveRoadBudget(m); setBudget(m) }

  const d = new Date()
  return (
    <section className="mr" aria-label="Morning roads">
      <div className="fr-top"><FocusRoadTabs active="home" /></div>
      <header className="mr-hd">
        <p className="mr-date">{d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        <h1 className="mr-greet">{GREETING[when]}</h1>
        <button type="button" className="mr-ctx" aria-haspopup="dialog" onClick={() => setSheet('ctx')}>
          <span className="mr-ctx-ic" aria-hidden="true"><PlaceIcon place={w.place} /></span>
          <span className="mr-ctx-t">
            <b>{w.label}</b>
            <em>{MOODS.find(([m]) => m === mood)?.[1]} mood · {budget < 60 ? `${budget} min` : '1 hour'} free</em>
            <small className={w.warn ? 'warn' : ''}>{w.live && <i className="mr-live" aria-hidden="true" />}{w.src}</small>
          </span>
          <span className="mr-ctx-ch">{w.warn ? 'Set' : 'Not right?'}</span>
        </button>
      </header>

      {hero ? (
        <RoadView
          road={hero} sit={sit} best={!run && hero.key === roads[0]?.key} running={!!run} done={done} nextI={nextI} allDone={allDone}
          times={times} start={start} doneMin={doneMin} linksOf={linksOf}
          onBegin={() => begin(hero)} onMark={mark} onSkip={skipRoad} onEnd={() => setRun(null)}
        />
      ) : (
        <div className="mr-empty"><b>No road fits right now</b>Try more time or another place.</div>
      )}

      {others.length > 0 && <OtherRoads roads={others} onPick={pickRoad} />}

      {waiting.length > 0 && (
        <details className="mr-fold">
          <summary>{waiting.reduce((n, w2) => n + w2.stops.length, 0)} tasks wait for another time</summary>
          <div className="mr-fold-b">
            {waiting.map((g) => (
              <div key={g.reason} className="mr-grp">
                <h4>{g.reason}</h4>
                <ul>{g.stops.slice(0, 12).map((s) => <li key={s.task.id} style={{ '--c': hue(s.hue) } as CSSProperties}><i aria-hidden="true" />{short(s.task.title)}</li>)}
                  {g.stops.length > 12 && <li>+{g.stops.length - 12} more</li>}</ul>
              </div>
            ))}
          </div>
        </details>
      )}

      <details className="mr-fold">
        <summary>How these roads are chosen</summary>
        <div className="mr-fold-b">
          <p>Each road groups the same kind of practice from any roadmap, and keeps only what fits right now. It all comes from your tags.</p>
          <ul className="mr-rules">
            <li><b>Where you are</b> comes from your live location through Akatsuki. A train ride has no stop, so “probably on the way” means you just left a place. Your own pick holds for 2 hours.</li>
            <li><b>Train:</b> only tasks tagged train or phone-only; no typing, talking out loud or pen and paper.</li>
            <li><b>Mood:</b> low hides deep focus, writing and speaking; fresh puts them first.</li>
            <li><b>Time:</b> each road is trimmed to your free minutes. Minutes marked “est.” are guesses; add a tag like min:5 to fix one.</li>
          </ul>
        </div>
      </details>

      <nav className="mr-nav" aria-label="Focus road">
        <button type="button" className="mr-menu-btn" aria-label="Menu" onClick={() => setSheet('menu')}>Menu<span aria-hidden="true"> · full road, plan, search</span></button>
      </nav>

      {toast && <div className="mr-toast" role="status">{toast}</div>}

      {sheet && (
        <div className="mr-sheet-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) setSheet(null) }}>
          <div className="mr-sheet" role="dialog" aria-modal="true" aria-labelledby="mr-sheet-h" ref={sheetRef}>
            <div className="mr-grab" aria-hidden="true" />
            {sheet === 'menu' ? (
              <>
                <h3 id="mr-sheet-h">Menu</h3>
                <div className="mr-menu">
                  <button type="button" onClick={() => { setSheet(null); setView('road') }}>Full road<span>Every open stop, plan overview, context</span></button>
                  <button type="button" onClick={() => { setSheet(null); setView('plan') }}>Plan<span>Folders and journeys</span></button>
                  <button type="button" onClick={() => { setSheet(null); setView('inbox') }}>Inbox<span>Captured items to sort</span></button>
                  <button type="button" onClick={() => { setSheet(null); setSearchOpen(true) }}>Search</button>
                  <button type="button" onClick={() => { setSheet(null); setCaptureOpen(true) }}>Capture a task</button>
                </div>
              </>
            ) : (
              <>
                <h3 id="mr-sheet-h">Fix what doesn’t fit</h3>
                <p>Your place comes from your live location. Pick one only if it’s wrong; the pick holds for 2 hours.</p>
                <Opts label={`Place · ${w.picked ? 'your pick' : 'detected: ' + w.label}`} n={4}>
                  <button type="button" aria-pressed={!placePick} onClick={() => changePlace(null)}><PinIcon />Use location</button>
                  {(['train', 'home', 'office'] as RoadPlace[]).map((p) => (
                    <button key={p} type="button" aria-pressed={placePick === p} onClick={() => changePlace(p)}><PlaceIcon place={p} />{PLACE_LABEL[p]}</button>
                  ))}
                </Opts>
                <Opts label="Mood" n={3}>
                  {MOODS.map(([m, l]) => <button key={m} type="button" aria-pressed={mood === m} onClick={() => changeMood(m)}><MoodIcon mood={m} />{l}</button>)}
                </Opts>
                <Opts label="Time free" n={4}>
                  {BUDGETS.map(([m, l]) => <button key={m} type="button" aria-pressed={budget === m} onClick={() => changeBudget(m)}>{l}</button>)}
                </Opts>
                <Opts label="Time of day" n={4}>
                  {WHENS.map(([v, l]) => <button key={l} type="button" aria-pressed={whenPick === v} onClick={() => setWhenPick(v)}>{l}</button>)}
                </Opts>
                <button type="button" className="mr-sheet-done" onClick={() => setSheet(null)}>Show my roads</button>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  )
}

// Roadmap colour per theme (focus.css sets the variables). Greens and yellows
// are darkened and blues lightened so the number or link text keeps 4.5:1.
/** Roads | Full road | Goals — the faces of Home, switched like the header's views (App.tsx shows it on the full road too). */
export function FocusRoadTabs({ active }: { active: 'home' | 'road' | 'goals' }) {
  const setView = useStore((s) => s.setView)
  return (
    <div className="rm-tabs fr-tabs" role="tablist" aria-label="Home view">
      {(['home', 'road', 'goals'] as const).map((id) => (
        <button key={id} type="button" role="tab" aria-selected={active === id} className={'rm-tab' + (active === id ? ' active' : '')} onClick={() => setView(id)}>
          {id === 'home' ? 'Roads' : id === 'road' ? 'Full road' : 'Goals'}
        </button>
      ))}
    </div>
  )
}

const hue = (h: number) => {
  const g = h >= 35 && h <= 200 ? 1 : 0, b = h >= 205 && h <= 290 ? 1 : 0
  return `hsl(${h} var(--mr-cs) calc(var(--mr-cl) + ${g} * var(--mr-g) + ${b} * var(--mr-b)))`
}

function Opts({ label, n, children }: { label: string; n: number; children: React.ReactNode }) {
  return (
    <div className="mr-opts-g" role="group" aria-label={label.split(' · ')[0]}>
      <span>{label}</span>
      <div className="mr-opts" style={{ '--n': n } as CSSProperties}>{children}</div>
    </div>
  )
}

function RoadView({ road, sit, best, running, done, nextI, allDone, times, start, doneMin, linksOf, onBegin, onMark, onSkip, onEnd }: {
  road: Road; sit: Situation; best: boolean; running: boolean; done: Set<string>; nextI: number; allDone: boolean
  times: number[]; start: number; doneMin: number; linksOf: Map<string, ResourceRow[]>
  onBegin: () => void; onMark: (s: RoadStop) => void; onSkip: () => void; onEnd: () => void
}) {
  const info = ROAD_INFO[road.key]
  const maps = [...new Map(road.stops.map((s) => [s.roadmap, s.hue])).entries()]
  const first = linksOf.get(road.stops[0]?.task.id ?? '')?.[0]
  const trail = useRef<HTMLDivElement>(null)
  const geo = useTrail(trail, road.stops.map((s) => s.task.id).join(), road.stops.map((s) => done.has(s.task.id)), running)
  return (
    <section className="mr-hero" aria-labelledby="mr-hero-h">
      <p className="mr-kick">{running ? 'The road you’re on' : best ? 'Best road for right now' : 'Road you picked'}</p>
      <h2 id="mr-hero-h">{info.name}</h2>
      <p className="mr-meta"><b>{road.minutes} min</b><span>{road.stops.length} stop{road.stops.length > 1 ? 's' : ''}</span><span>{maps.length} roadmap{maps.length > 1 ? 's' : ''}</span><span>Done by {hm(times[times.length - 1])}</span></p>
      <div className="mr-pills">{maps.map(([m, h]) => <span key={m} className="mr-pill" style={{ '--c': hue(h) } as CSSProperties}><i aria-hidden="true" />{m}</span>)}</div>
      <p className="mr-why">{info.blurb}. {roadWhy(road, sit)}.</p>

      <div className="mr-trail" ref={trail}>
        <svg aria-hidden="true" viewBox={`0 0 ${geo.w} ${geo.h}`}>
          {geo.trees.map((t, i) => (
            <g key={i} transform={`translate(${t[0]} ${t[1]}) scale(${t[2]})`}>
              <ellipse cx="3" cy="2" rx="13" ry="3" className="mr-tsh" /><circle className="mr-t2" cx="-5" cy="-6" r="8" /><circle className="mr-t1" cx="4" cy="-9" r="10" /><circle className="mr-t1" cx="-1" cy="-16" r="7" />
            </g>
          ))}
          <path className="mr-r-sh" d={geo.d} transform="translate(0 4)" /><path className="mr-r-e" d={geo.d} /><path className="mr-r-a" d={geo.d} /><path className="mr-r-l" d={geo.d} />
          {geo.trav && <path className="mr-r-done" d={geo.trav} />}
        </svg>
        <div className="mr-car" aria-hidden="true" style={{ transform: geo.car, transition: geo.carMoved ? undefined : 'none' }}><CarIcon /></div>
        <div className="mr-node mr-start"><span>{running ? `Started ${hm(start)}` : `You · ${hm(start)}`}</span></div>
        <ol className="mr-stops" aria-label="Stops on this road">
          {road.stops.map((s, j) => {
            const isDone = done.has(s.task.id), links = linksOf.get(s.task.id) ?? []
            return (
              <li key={s.task.id} className={`mr-st ${j % 2 ? 'R' : 'L'}${isDone ? ' done' : ''}${running && j === nextI ? ' next' : ''}`} style={{ '--c': hue(s.hue) } as CSSProperties}>
                <span className="mr-st-node" aria-hidden="true">{isDone ? <CheckIcon /> : j + 1}</span>
                <div className="mr-card">
                  <div className="mr-c-top"><span className="mr-c-time">{hm(times[j])}</span><span className="mr-c-map"><i aria-hidden="true" />{s.roadmap}</span><span>{s.minutes} min{s.estimated ? ' est.' : ''}</span></div>
                  <b className="mr-c-title">{short(s.task.title)}</b>
                  <div className="mr-c-act">
                    {links.length ? links.slice(0, 3).map((l, i) => (
                      <a key={l.id} className={'mr-lk' + (i ? ' alt' : '')} href={webUrl(l.url)} target="_blank" rel="noopener noreferrer" onClick={(e) => { e.preventDefault(); launchResource(l, s.task.id) }}>{l.label || 'Open'}<ExtIcon /></a>
                    )) : <LaunchPopover taskId={s.task.id} taskTitle={s.task.title} addLabel="+ Add link" />}
                    <button type="button" className="mr-ck" aria-pressed={isDone} onClick={() => onMark(s)}><CheckIcon />{isDone ? 'Done' : 'Mark done'}</button>
                  </div>
                </div>
              </li>
            )
          })}
        </ol>
        <div className="mr-node mr-fin"><span><FlagIcon />{allDone ? 'Road done' : `Done by ${hm(times[times.length - 1])}`}</span></div>
        {road.more.length > 0 && <p className="mr-more">+{road.more.length} more stop{road.more.length > 1 ? 's' : ''} ({road.more.reduce((n, s) => n + s.minutes, 0)} min) with more time: {road.more.map((s) => short(s.task.title)).join(', ')}</p>}
      </div>

      <div className="mr-cta">
        {!running ? (
          <>
            {first
              ? <a className="mr-go" href={webUrl(first.url)} target="_blank" rel="noopener noreferrer" onClick={(e) => { e.preventDefault(); launchResource(first, road.stops[0].task.id); onBegin() }}>Start road · {first.label || 'open link'}</a>
              : <button type="button" className="mr-go" onClick={onBegin}>Start road</button>}
            <button type="button" className="mr-skip" onClick={onSkip}>Not now</button>
          </>
        ) : (
          <>
            <div className="mr-prog"><b>{allDone ? 'Road done' : `Stop ${nextI + 1} of ${road.stops.length}`} · {doneMin} of {road.minutes} min</b><span className="mr-bar"><i style={{ width: `${Math.round((done.size / road.stops.length) * 100)}%` }} /></span></div>
            <button type="button" className="mr-skip" onClick={onEnd}>{allDone ? 'Close' : 'End'}</button>
          </>
        )}
      </div>
    </section>
  )
}

/** The winding road through the stop markers, trees beside it, and where the car is. */
function useTrail(ref: React.RefObject<HTMLDivElement | null>, ids: string, doneFlags: boolean[], running: boolean) {
  const [geo, setGeo] = useState({ w: 1, h: 1, d: '', trav: '', trees: [] as [number, number, number][], car: 'none', carMoved: false })
  const placed = useRef(false)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const draw = () => {
      const box = el.getBoundingClientRect()
      if (!box.width) return
      const c = (q: Element | null): [number, number] => { const r = q!.getBoundingClientRect(); return [r.left + r.width / 2 - box.left, r.top + r.height / 2 - box.top] }
      const nodes = [...el.querySelectorAll('.mr-st-node')]
      const pts = [c(el.querySelector('.mr-start span')), ...nodes.map(c), c(el.querySelector('.mr-fin span'))]
      const seg: string[] = []
      for (let i = 1; i < pts.length; i++) {
        const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], k = (y1 - y0) * 0.62
        seg.push(`M${x0.toFixed(1)} ${y0.toFixed(1)} C${x0.toFixed(1)} ${(y0 + k).toFixed(1)} ${x1.toFixed(1)} ${(y1 - k).toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`)
      }
      // how far the car has come: the start, then every stop done in order
      let reach = 0
      if (running) { reach = 1; for (let j = 0; j < doneFlags.length && doneFlags[j]; j++) reach = j + 2 }
      // the car waits just before the next stop, beside the cards rather than under them
      const si = !running ? 0 : Math.min(Math.max(reach - 1, 0), pts.length - 2), t = 0.8
      const [x0, y0] = pts[si], [x1, y1] = pts[si + 1], k = (y1 - y0) * 0.62, u = 1 - t
      const cx = (u * u * u + 3 * u * u * t) * x0 + (3 * u * t * t + t * t * t) * x1
      const cy = u * u * u * y0 + 3 * u * u * t * (y0 + k) + 3 * u * t * t * (y1 - k) + t * t * t * y1
      const dx = 6 * u * t * (x1 - x0), dy = 3 * u * u * k + 6 * u * t * (y1 - y0 - 2 * k) + 3 * t * t * k
      const rot = (Math.atan2(dy, dx) * 180) / Math.PI + 90
      let seed = 7
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
      const trees: [number, number, number][] = []
      for (let i = 0; i < pts.length - 1; i++) {
        const my = (pts[i][1] + pts[i + 1][1]) / 2, mx = (pts[i][0] + pts[i + 1][0]) / 2
        for (const side of [-1, 1]) {
          const x = mx + side * (60 + rnd() * 50), y = my + (rnd() - 0.5) * 30, s = 0.7 + rnd() * 0.6
          if (x > 14 && x < box.width - 14) trees.push([+x.toFixed(1), +y.toFixed(1), +s.toFixed(2)])
        }
      }
      const next = {
        w: Math.round(box.width), h: Math.round(box.height), d: seg.join(' '), trav: running ? seg.slice(0, Math.max(0, reach - 1)).join(' ') : '', trees,
        car: `translate(${cx.toFixed(1)}px, ${cy.toFixed(1)}px) rotate(${rot.toFixed(1)}deg)`, carMoved: placed.current,
      }
      placed.current = true
      setGeo((g) => (g.d === next.d && g.car === next.car && g.trav === next.trav && g.w === next.w ? g : next))
    }
    draw()
    const ro = new ResizeObserver(draw)
    ro.observe(el)
    void document.fonts?.ready.then(draw)
    return () => ro.disconnect()
  }, [ids, doneFlags.join(), running]) // eslint-disable-line react-hooks/exhaustive-deps
  return geo
}

function OtherRoads({ roads, onPick }: { roads: Road[]; onPick: (k: string) => void }) {
  const rail = useRef<HTMLDivElement>(null)
  const move = (dir: number) => rail.current?.scrollBy({ left: dir * rail.current.clientWidth * 0.8, behavior: 'smooth' })
  return (
    <section className="mr-others" aria-labelledby="mr-oth-h">
      <div className="mr-sec-h">
        <h3 id="mr-oth-h">Other roads that fit</h3>
        <div className="mr-navb"><button type="button" aria-label="Previous road" onClick={() => move(-1)}><ChevIcon dir={-1} /></button><button type="button" aria-label="Next road" onClick={() => move(1)}><ChevIcon dir={1} /></button></div>
      </div>
      <div className="mr-rail" ref={rail} tabIndex={0} aria-label="Other roads"
        onKeyDown={(e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); move(e.key === 'ArrowRight' ? 1 : -1) } }}>
        {roads.map((r) => (
          <button key={r.key} type="button" className="mr-mini" onClick={() => onPick(r.key)}>
            <MiniRoad road={r} />
            <b>{ROAD_INFO[r.key].name}</b>
            <small>{r.minutes} min · {r.stops.length} stop{r.stops.length > 1 ? 's' : ''} · {[...new Set(r.stops.map((s) => s.roadmap))].join(', ')}</small>
          </button>
        ))}
      </div>
    </section>
  )
}

function MiniRoad({ road }: { road: Road }) {
  const n = road.stops.length, W = 260, H = 58
  const pts = road.stops.map((_, j) => [n > 1 ? 20 + (W - 40) * (j / (n - 1)) : W - 20, n > 1 && j % 2 ? 16 : n > 1 ? 42 : 16])
  const way = n > 1 ? pts : [[20, 42], ...pts]   // a one-stop road still starts from the left
  let d = `M${way[0][0]} ${way[0][1]}`
  for (let i = 1; i < way.length; i++) { const [x0, y0] = way[i - 1], [x1, y1] = way[i], k = (x1 - x0) * 0.5; d += ` C${x0 + k} ${y0} ${x1 - k} ${y1} ${x1} ${y1}` }
  return (
    <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <path d={d} className="mr-m-e" /><path d={d} className="mr-m-a" /><path d={d} className="mr-m-l" />
      {pts.map(([x, y], j) => <circle key={j} cx={x} cy={y} r="7" className="mr-m-dot" style={{ fill: hue(road.stops[j].hue) }} />)}
    </svg>
  )
}

/* ── icons ── */
const svgProps = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true }
function PlaceIcon({ place }: { place: RoadPlace }) {
  if (place === 'home') return <svg {...svgProps}><path d="M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z" /></svg>
  if (place === 'office') return <svg {...svgProps}><rect x="5" y="3" width="14" height="18" rx="1.5" /><path d="M9 7h2M13 7h2M9 11h2M13 11h2M10 21v-4h4v4" /></svg>
  return <svg {...svgProps}><rect x="5" y="3" width="14" height="14" rx="3" /><path d="M5 11h14M9 21l1.5-4M15 21l-1.5-4" /></svg>
}
function MoodIcon({ mood }: { mood: RoadMood }) {
  const mouth = mood === 'low' ? 'M8.5 16c1.8-1.6 5.2-1.6 7 0' : mood === 'fresh' ? 'M8 14c1.8 2.4 6.2 2.4 8 0' : 'M8.5 15h7'
  return <svg {...svgProps}><circle cx="12" cy="12" r="9" /><path d={mouth} /><path d="M9 10h.01M15 10h.01" /></svg>
}
const PinIcon = () => <svg {...svgProps}><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></svg>
const CheckIcon = () => <svg {...svgProps} viewBox="0 0 20 20" strokeWidth={2.6}><path d="M4.5 10.5l3.5 3.5 7.5-8" /></svg>
const ExtIcon = () => <svg {...svgProps} viewBox="0 0 16 16"><path d="M6 3h7v7M13 3L5 11" /></svg>
const ChevIcon = ({ dir }: { dir: number }) => <svg {...svgProps} viewBox="0 0 20 20" strokeWidth={2.2}><path d={dir < 0 ? 'M12.5 4.5L7 10l5.5 5.5' : 'M7.5 4.5L13 10l-5.5 5.5'} /></svg>
const FlagIcon = () => (
  <svg className="mr-flag" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 1v14" stroke="currentColor" strokeWidth="1.6" /><path d="M3.8 2h9.7v7H3.8z" fill="currentColor" opacity=".25" /><path d="M3.8 2h3.2v2.3H3.8zM10.2 2h3.3v2.3h-3.3zM7 4.3h3.2v2.4H7zM3.8 6.7h3.2V9H3.8zM10.2 6.7h3.3V9h-3.3z" fill="currentColor" /></svg>
)
const CarIcon = () => (
  <svg viewBox="0 0 30 42" aria-hidden="true"><rect x="3" y="2" width="24" height="38" rx="9" className="mr-car-body" /><rect x="7" y="9" width="16" height="8" rx="3" className="mr-car-glass" /><rect x="7" y="27" width="16" height="6" rx="2.5" className="mr-car-glass" opacity=".8" /><rect x="6" y="3.5" width="5" height="3" rx="1.5" fill="#ffe9a8" /><rect x="19" y="3.5" width="5" height="3" rx="1.5" fill="#ffe9a8" /></svg>
)
