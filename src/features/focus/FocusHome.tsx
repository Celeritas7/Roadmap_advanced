// Focus road — Roadmap's home screen. One task in front of you as a road
// sign, a timer you can feel running, and the plan's progress strip on top.
// Everything else (the long road, plan overview cards, context inputs) moved
// behind Menu → Full road (view 'road').
//
// Writes happen only on your press: Done ticks the task (toggleTask, which
// also closes a live suggestion and records a manual study session for
// dailies) and logs the minutes; the time window editor saves window tags.
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { useStore } from '../../store/useStore.ts'
import { PROJECT_BY_ID } from '../../seed.ts'
import { LANG_BY_ID, taskLang } from '../plan/langMeta.ts'
import { buildTree, type TreeNode } from '../../lib/tree.ts'
import { categoryIndex } from '../../lib/category.ts'
import { dayKey } from '../../lib/dailyReset.ts'
import { needsCheckin, readCheckin, saveCheckin } from '../../lib/suggester.ts'
import { hubInstance, ORPHAN_TAG, PARKED_TAG } from '../../lib/rmHub.ts'
import type { Energy, TaskRow } from '../../types.ts'
import {
  LANES, NO_WINDOW, PRESETS, WEEKDAY_LABEL, addSkip, clock, defaultMinutes, effortOf, elapsedMs, hasWindow, isHigh,
  lineup, readAway, readPick, readSkips, readTimer, readWindow, saveAway, savePick, saveTimer, windowLabel, withWindow,
  type TimeWindow, type TimerState,
} from '../../lib/focus.ts'
import './focus.css'

const FALLBACK_MOOD = ['down', 'even', 'up']
const AWAY_MIN_MS = 60_000

function renderOrder(tasks: TaskRow[]): TaskRow[] {
  const out: TaskRow[] = []
  const walk = (nodes: TreeNode[]) => {
    for (const n of nodes) {
      if (n.kind === 'task') out.push(n)
      else walk(n.children)
    }
  }
  walk(buildTree(tasks))
  return out
}

const timeOf = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })

type Sheet = null | 'next' | 'menu' | 'window'

export function FocusHome() {
  const tree = useStore((s) => s.tree)
  const toggleTask = useStore((s) => s.toggleTask)
  const updateTask = useStore((s) => s.updateTask)
  const addLog = useStore((s) => s.addLog)
  const setView = useStore((s) => s.setView)
  const setSearchOpen = useStore((s) => s.setSearchOpen)
  const setCaptureOpen = useStore((s) => s.setCaptureOpen)
  useStore((s) => s.hubRev) // the check-in and hub vocab can change under us

  const [timer, setTimerState] = useState<TimerState | null>(() => readTimer())
  const [, setTick] = useState(0)
  const [rev, setRev] = useState(0) // bumped after device-local writes (skip, pick, lane)
  const [sheet, setSheet] = useState<Sheet>(null)
  const [laneOpen, setLaneOpen] = useState(false)
  const [mood, setMood] = useState<string>(() => readCheckin()?.mood ?? 'even')
  const [awayMs, setAwayMs] = useState<number | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [mins, setMins] = useState<number | null>(null)

  const running = !!timer && timer.pausedAt == null
  const setTimer = (t: TimerState | null) => {
    saveTimer(t)
    setTimerState(t)
  }

  // Clock: every second while the timer runs, every 30 s otherwise (windows open and close).
  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), running ? 1000 : 30_000)
    return () => window.clearInterval(id)
  }, [running])

  // "You left the road" — measured from when the page went hidden while the
  // timer was running, also across a reload.
  useEffect(() => {
    const showAway = () => {
      const a = readAway()
      saveAway(null)
      if (a && Date.now() - a.at >= AWAY_MIN_MS) setAwayMs(Date.now() - a.at)
    }
    showAway()
    const onVis = () => {
      if (document.visibilityState === 'hidden') {
        const t = readTimer()
        if (t && t.pausedAt == null) saveAway(Date.now())
      } else showAway()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])
  useEffect(() => {
    if (awayMs == null) return
    const id = window.setTimeout(() => setAwayMs(null), 8000)
    return () => window.clearTimeout(id)
  }, [awayMs])
  useEffect(() => {
    if (!toast) return
    const id = window.setTimeout(() => setToast(null), 2600)
    return () => window.clearTimeout(id)
  }, [toast])

  const cat = useMemo(() => categoryIndex(tree), [tree])
  const ordered = useMemo(() => renderOrder(tree).filter((t) => cat.get(t.id) != null), [tree, cat])
  const pool = useMemo(
    () => ordered.filter((t) => !t.done && !t.tags.includes(PARKED_TAG) && !t.tags.includes(ORPHAN_TAG)),
    [ordered],
  )

  const now = new Date()
  const day = dayKey()
  const checkin = readCheckin()
  const askLane = laneOpen || needsCheckin()
  const energy: Energy = checkin?.energy ?? 'mid'
  void rev
  const lu = lineup(pool, energy, now, readSkips(day), readPick(day))

  // The timer's task stays current while it runs, even if the order shifts.
  const timerTask = timer ? pool.find((t) => t.id === timer.taskId) ?? null : null
  useEffect(() => {
    if (timer && !timerTask && tree.length > 0) setTimer(null) // done or deleted elsewhere
  }, [timer, timerTask, tree.length])
  const current = timerTask ?? lu.open[0] ?? null
  const next = lu.open.filter((t) => t.id !== current?.id)

  // Planned minutes reset to the effort default when the current task changes.
  const curId = current?.id ?? null
  useEffect(() => setMins(null), [curId])
  const planned = timer?.minutes ?? mins ?? (current ? defaultMinutes(effortOf(current)) : 25)
  const elapsed = timer ? elapsedMs(timer) : 0
  const plannedMs = planned * 60_000
  const frac = Math.min(1, elapsed / plannedMs)
  const over = elapsed > plannedMs
  const warn = !over && frac >= 0.75
  const remaining = plannedMs - elapsed

  const hub = hubInstance()
  const vocab = hub?.enums('mood') ?? []
  const moods = vocab.length >= 3 ? vocab.slice(0, 3) : FALLBACK_MOOD

  // ── actions ──
  const pickLane = (e: Energy) => {
    saveCheckin(e, mood)
    setLaneOpen(false)
    setRev((n) => n + 1)
  }
  const start = () => {
    if (!current) return
    if (!timer) setTimer({ taskId: current.id, minutes: planned, startedAt: Date.now(), pausedAt: null, pausedMs: 0 })
    else if (timer.pausedAt != null) setTimer({ ...timer, pausedMs: timer.pausedMs + (Date.now() - timer.pausedAt), pausedAt: null })
    else setTimer({ ...timer, pausedAt: Date.now() })
  }
  const skip = () => {
    if (!current) return
    addSkip(day, current.id)
    if (readPick(day) === current.id) savePick(day, null)
    if (timer?.taskId === current.id) setTimer(null)
    setRev((n) => n + 1)
    setToast('Moved to the end of today’s road')
  }
  const done = async () => {
    if (!current) return
    const t = current
    const minutes = timer?.taskId === t.id ? Math.max(1, Math.round(elapsedMs(timer) / 60_000)) : null
    setTimer(null)
    if (readPick(day) === t.id) savePick(day, null)
    try {
      await toggleTask(t.id)
      if (minutes != null) await addLog({ task_id: t.id, duration_minutes: minutes, notes: 'Focus road timer' })
      setToast(minutes != null ? `Done · ${minutes} min logged` : 'Done')
    } catch {
      /* the store shows its own error banner and rolls the tick back */
    }
  }
  const doNow = (id: string) => {
    if (timer && timer.taskId !== id) setTimer(null)
    savePick(day, id)
    setRev((n) => n + 1)
    setSheet(null)
  }

  // ── plan progress strip (the DX Engineer journey, for whichever plan is current) ──
  const plan = (() => {
    if (!current) return null
    const pid = cat.get(current.id)
    if (!pid) return null
    const lang = pid === 'lang' ? taskLang(current) : null
    const tasks = ordered.filter((t) => cat.get(t.id) === pid && (!lang || taskLang(t) === lang))
    const doneN = tasks.filter((t) => t.done).length
    const name = lang ? LANG_BY_ID[lang]?.name ?? 'Languages' : PROJECT_BY_ID[pid]?.label ?? pid
    return { name, done: doneN, total: tasks.length, pct: tasks.length ? (doneN / tasks.length) * 100 : 0, href: `?plan=${pid}`, hue: PROJECT_BY_ID[pid]?.hue ?? 150 }
  })()

  const cls = 'fr' + (running ? ' run' : '') + (timer ? ' started' : '') + (warn ? ' warn' : '') + (over ? ' over' : '')
  const carTop = 78 - 50 * frac // % from the top of the road scene
  const w = current ? readWindow(current) : NO_WINDOW

  return (
    <section className={cls} aria-label="Focus road">
      {awayMs != null && (
        <button type="button" className="fr-away" onClick={() => setAwayMs(null)}>
          You left the road for {Math.round(awayMs / 60_000)} min. The clock kept running.
        </button>
      )}

      {plan && (
        <a className="fr-trip" href={plan.href} style={{ '--h': plan.hue } as CSSProperties} aria-label={`${plan.name}: ${plan.done} of ${plan.total} stops done. Open the full journey`}>
          <span className="fr-tl">{plan.name}</span>
          <span className="fr-track"><i style={{ width: `${plan.pct}%` }} /><b style={{ left: `${plan.pct}%` }} /></span>
          <span className="fr-tn">{plan.done} of {plan.total} stops</span>
        </a>
      )}

      <div className="fr-scene">
        <svg className="fr-road" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <polygon className="fr-asphalt" points="2,100 98,100 56,8 44,8" />
          <line className="fr-edge" x1="4" y1="100" x2="44.6" y2="8" />
          <line className="fr-edge" x1="96" y1="100" x2="55.4" y2="8" />
          <line className="fr-dash" x1="50" y1="100" x2="50" y2="8" />
        </svg>
        <div className="fr-meter" aria-hidden="true"><i style={{ height: `${frac * 100}%` }} /></div>
        <div className="fr-car" style={{ top: `${carTop}%`, transform: `translateX(-50%) scale(${1 - frac * 0.45})` }} aria-hidden="true">
          <svg viewBox="0 0 40 56"><rect x="6" y="4" width="28" height="48" rx="9" /><rect className="fr-glass" x="10" y="12" width="20" height="10" rx="3" /><rect className="fr-glass" x="10" y="36" width="20" height="8" rx="3" /></svg>
        </div>

        {current ? (
          <div className="fr-sign">
            <div className="fr-sign-top">
              <span>{plan?.name ?? 'Next stop'}</span>
              {isHigh(current) && <span className="fr-hi">High priority</span>}
            </div>
            <h2 className="fr-title">{current.title}</h2>
            <button type="button" className="fr-plate" onClick={() => setSheet('window')}>
              {hasWindow(w) ? windowLabel(w) : 'Set day and hours'}
            </button>
          </div>
        ) : (
          <div className="fr-sign fr-closed">
            <div className="fr-sign-top"><span>Road closed for now</span></div>
            <h2 className="fr-title">{lu.closed.length ? 'Nothing is open right now' : 'All clear'}</h2>
            {lu.closed[0] && <p className="fr-sub">{lu.closed[0].task.title} · {lu.closed[0].why}</p>}
            {lu.tired.length > 0 && <p className="fr-sub">{lu.tired.length} deep tasks wait for a faster lane.</p>}
          </div>
        )}

        {current && (
          <div className="fr-clock" role="timer" aria-live="off">
            <div className="fr-time">{over ? '+' + clock(-remaining) : clock(timer ? remaining : plannedMs)}</div>
            <div className="fr-cap">
              {!timer ? `${planned} min to the next stop` : over ? 'Over time. Finish or skip.' : timer.pausedAt != null ? 'Paused' : `Arrive by ${timeOf(Date.now() + remaining)}`}
            </div>
            {!timer && (
              <div className="fr-presets" role="radiogroup" aria-label="Minutes">
                {PRESETS.map((m) => (
                  <button key={m} type="button" role="radio" aria-checked={planned === m} className={planned === m ? 'on' : ''} onClick={() => setMins(m)}>{m}</button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {current && (
        <div className="fr-actions">
          <button type="button" className="fr-btn" onClick={skip}>Skip</button>
          <button type="button" className="fr-btn fr-go" onClick={start}>{!timer ? 'Start' : timer.pausedAt != null ? 'Resume' : 'Pause'}</button>
          <button type="button" className="fr-btn fr-done" onClick={() => void done()}>Done</button>
        </div>
      )}

      <nav className="fr-bar" aria-label="Focus road">
        <button type="button" onClick={() => setSheet('next')}>Next stops <span className="n">{next.length}</span></button>
        <button type="button" onClick={() => setLaneOpen(true)}>{LANES.find((l) => l.energy === energy)?.name ?? 'Lane'}</button>
        <button type="button" onClick={() => setSheet('menu')}>Menu</button>
      </nav>

      {toast && <div className="fr-toast" role="status">{toast}</div>}

      {askLane && (
        <div className="fr-over" role="dialog" aria-modal="true" aria-label="Pick your lane">
          <div className="fr-panel">
            <h3>Pick your lane</h3>
            <p className="fr-muted">How is your energy right now? The road changes its order to fit.</p>
            <div className="fr-moods" role="radiogroup" aria-label="Mood">
              {moods.map((m) => (
                <button key={m} type="button" role="radio" aria-checked={mood === m} className={mood === m ? 'on' : ''} onClick={() => setMood(m)}>{m}</button>
              ))}
            </div>
            {LANES.map((l) => (
              <button key={l.energy} type="button" className={'fr-lane fr-lane-' + l.energy} onClick={() => pickLane(l.energy)}>
                <strong>{l.name}</strong><span>{l.hint}</span>
              </button>
            ))}
            {!needsCheckin() && <button type="button" className="fr-link" onClick={() => setLaneOpen(false)}>Keep my lane</button>}
          </div>
        </div>
      )}

      {sheet && (
        <div className="fr-over fr-sheet-wrap" onClick={() => setSheet(null)}>
          <div className="fr-panel fr-sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            {sheet === 'next' && (
              <NextSheet next={next.slice(0, 8)} closed={lu.closed.slice(0, 6)} tired={lu.tired.length} onPick={doNow} />
            )}
            {sheet === 'menu' && (
              <div className="fr-menu">
                <h3>Menu</h3>
                <button type="button" onClick={() => { setSheet(null); setView('road') }}>Full road<span>Every open stop, plan overview, context</span></button>
                <button type="button" onClick={() => { setSheet(null); setView('plan') }}>Plan<span>Folders and journeys</span></button>
                <button type="button" onClick={() => { setSheet(null); setView('inbox') }}>Inbox<span>Captured items to sort</span></button>
                <button type="button" onClick={() => { setSheet(null); setSearchOpen(true) }}>Search</button>
                <button type="button" onClick={() => { setSheet(null); setCaptureOpen(true) }}>Capture a task</button>
              </div>
            )}
            {sheet === 'window' && current && (
              <WindowSheet
                key={current.id}
                task={current}
                onSave={async (win) => {
                  setSheet(null)
                  try {
                    await updateTask(current.id, { tags: withWindow(current.tags, win) })
                    setToast(hasWindow(win) ? `Open ${windowLabel(win)}` : 'Open every day')
                  } catch { /* store banner */ }
                }}
              />
            )}
          </div>
        </div>
      )}
    </section>
  )
}

function NextSheet({ next, closed, tired, onPick }: {
  next: TaskRow[]
  closed: { task: TaskRow; why: string }[]
  tired: number
  onPick: (id: string) => void
}) {
  return (
    <div className="fr-next">
      <h3>Next stops</h3>
      {next.length === 0 && <p className="fr-muted">Nothing else is open right now.</p>}
      <ol>
        {next.map((t) => (
          <li key={t.id}>
            <span className="fr-nt">{t.title}{isHigh(t) && <em> · high</em>}</span>
            <button type="button" onClick={() => onPick(t.id)}>Do now</button>
          </li>
        ))}
      </ol>
      {closed.length > 0 && (
        <>
          <h4>Closed right now</h4>
          <ul>
            {closed.map((c) => (
              <li key={c.task.id}><span className="fr-nt">{c.task.title}</span><em>{c.why}</em></li>
            ))}
          </ul>
        </>
      )}
      {tired > 0 && <p className="fr-muted">{tired} deep tasks are hidden in the slow lane.</p>}
    </div>
  )
}

type Mode = 'every' | 'days' | 'date'
const HOURS = Array.from({ length: 25 }, (_, h) => h)

function WindowSheet({ task, onSave }: { task: TaskRow; onSave: (w: TimeWindow) => void }) {
  const init = readWindow(task)
  const [mode, setMode] = useState<Mode>(init.date ? 'date' : init.days ? 'days' : 'every')
  const [days, setDays] = useState<number[]>(init.days ?? [1, 2, 3, 4, 5])
  const [date, setDate] = useState<string>(init.date ?? '')
  const [anyTime, setAnyTime] = useState(init.from == null)
  const [from, setFrom] = useState<number>(init.from ?? 9)
  const [to, setTo] = useState<number>(init.to ?? 17)
  const toggleDay = (d: number) => setDays((ds) => (ds.includes(d) ? ds.filter((x) => x !== d) : [...ds, d].sort()))
  const win: TimeWindow = {
    days: mode === 'days' && days.length && days.length < 7 ? days : null,
    date: mode === 'date' && date ? date : null,
    from: anyTime || from === to ? null : from,
    to: anyTime || from === to ? null : to,
  }
  const valid = !(mode === 'date' && !date) && !(mode === 'days' && days.length === 0)
  return (
    <div className="fr-win">
      <h3>When can this stop be open?</h3>
      <p className="fr-muted">{task.title}</p>
      <div className="fr-seg" role="radiogroup" aria-label="Days">
        {(['every', 'days', 'date'] as Mode[]).map((m) => (
          <button key={m} type="button" role="radio" aria-checked={mode === m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>
            {m === 'every' ? 'Every day' : m === 'days' ? 'Weekdays I pick' : 'One date'}
          </button>
        ))}
      </div>
      {mode === 'days' && (
        <div className="fr-days">
          {[1, 2, 3, 4, 5, 6, 0].map((d) => (
            <button key={d} type="button" aria-pressed={days.includes(d)} className={days.includes(d) ? 'on' : ''} onClick={() => toggleDay(d)}>{WEEKDAY_LABEL[d]}</button>
          ))}
        </div>
      )}
      {mode === 'date' && <input className="fr-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Date" />}
      <label className="fr-check"><input type="checkbox" checked={anyTime} onChange={(e) => setAnyTime(e.target.checked)} /> Any time of day</label>
      {!anyTime && (
        <div className="fr-hours">
          <select value={from} onChange={(e) => setFrom(Number(e.target.value))} aria-label="From">
            {HOURS.slice(0, 24).map((h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}
          </select>
          <span>to</span>
          <select value={to} onChange={(e) => setTo(Number(e.target.value))} aria-label="To">
            {HOURS.slice(1).map((h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}
          </select>
        </div>
      )}
      <p className="fr-muted">{valid ? `Shows ${windowLabel(win)}.` : 'Pick at least one day or a date.'}</p>
      <button type="button" className="fr-btn fr-go fr-wide" disabled={!valid} onClick={() => onSave(win)}>Save</button>
    </div>
  )
}
