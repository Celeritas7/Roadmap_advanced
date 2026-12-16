// Focus road — the logic behind the phone home screen (src/features/focus).
// Pure functions over TaskRow plus a little device-local state (timer, skips,
// pick). Nothing here writes to the database: the screen does that through
// the store (toggleTask / updateTask / addLog), only when you press a button.
//
// Time windows live in the task's existing `tags` array, so no new column:
//   @days:mon,wed   only on those weekdays
//   @date:2026-12-18 only on that date
//   @hours:19-22    only between those hours (to < from wraps past midnight)
// A task with no window is open every day, all day.
import type { Energy, TaskRow } from '../types.ts'

export const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const
export const WEEKDAY_LABEL = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
const DAYS_TAG = '@days:'
const DATE_TAG = '@date:'
const HOURS_TAG = '@hours:'

export type TimeWindow = { days: number[] | null; date: string | null; from: number | null; to: number | null }
export const NO_WINDOW: TimeWindow = { days: null, date: null, from: null, to: null }

export const isWindowTag = (tag: string): boolean =>
  tag.startsWith(DAYS_TAG) || tag.startsWith(DATE_TAG) || tag.startsWith(HOURS_TAG)

export function readWindow(t: Pick<TaskRow, 'tags'>): TimeWindow {
  const w: TimeWindow = { ...NO_WINDOW }
  for (const tag of t.tags) {
    if (tag.startsWith(DAYS_TAG)) {
      const days = tag.slice(DAYS_TAG.length).split(',')
        .map((d) => WEEKDAYS.indexOf(d.trim().toLowerCase() as (typeof WEEKDAYS)[number]))
        .filter((d) => d >= 0)
      if (days.length) w.days = [...new Set(days)].sort()
    } else if (tag.startsWith(DATE_TAG)) {
      const d = tag.slice(DATE_TAG.length)
      if (/^\d{4}-\d{2}-\d{2}$/.test(d)) w.date = d
    } else if (tag.startsWith(HOURS_TAG)) {
      const m = /^(\d{1,2})-(\d{1,2})$/.exec(tag.slice(HOURS_TAG.length))
      if (m) {
        const from = Number(m[1])
        const to = Number(m[2])
        if (from >= 0 && from <= 24 && to >= 0 && to <= 24 && from !== to) {
          w.from = from
          w.to = to
        }
      }
    }
  }
  return w
}

export function windowTags(w: TimeWindow): string[] {
  const out: string[] = []
  if (w.date) out.push(DATE_TAG + w.date)
  else if (w.days && w.days.length && w.days.length < 7) out.push(DAYS_TAG + w.days.map((d) => WEEKDAYS[d]).join(','))
  if (w.from != null && w.to != null && w.from !== w.to) out.push(`${HOURS_TAG}${w.from}-${w.to}`)
  return out
}

/** The task's tags with its old window replaced by `w`. */
export const withWindow = (tags: string[], w: TimeWindow): string[] =>
  [...tags.filter((t) => !isWindowTag(t)), ...windowTags(w)]

export const hasWindow = (w: TimeWindow): boolean => !!w.date || !!w.days || w.from != null

export function localDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export function dayOk(w: TimeWindow, now: Date): boolean {
  if (w.date) return w.date === localDate(now)
  if (w.days) return w.days.includes(now.getDay())
  return true
}

export function hourOk(w: TimeWindow, now: Date): boolean {
  if (w.from == null || w.to == null) return true
  const h = now.getHours() + now.getMinutes() / 60
  return w.from < w.to ? h >= w.from && h < w.to : h >= w.from || h < w.to
}

export const isOpen = (w: TimeWindow, now: Date): boolean => dayOk(w, now) && hourOk(w, now)

/** When the window next opens, looking up to 15 days ahead (hour steps). */
export function nextOpening(w: TimeWindow, now: Date): Date | null {
  const t = new Date(now)
  t.setMinutes(0, 0, 0)
  for (let i = 1; i <= 24 * 15; i++) {
    t.setHours(t.getHours() + 1)
    if (isOpen(w, t)) return new Date(t)
  }
  return null
}

const hh = (h: number) => `${String(h % 24).padStart(2, '0')}:00`

export function windowLabel(w: TimeWindow): string {
  const parts: string[] = []
  if (w.date) {
    const d = new Date(w.date + 'T00:00:00')
    parts.push(d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }))
  } else if (w.days) {
    const wk = [1, 2, 3, 4, 5]
    const we = [0, 6]
    if (w.days.length === 5 && wk.every((d) => w.days!.includes(d))) parts.push('Weekdays')
    else if (w.days.length === 2 && we.every((d) => w.days!.includes(d))) parts.push('Weekends')
    else parts.push(w.days.map((d) => WEEKDAY_LABEL[d]).join(', '))
  } else parts.push('Every day')
  parts.push(w.from != null && w.to != null ? `${hh(w.from)}–${hh(w.to)}` : 'any time')
  return parts.join(' · ')
}

/** Why a closed task is closed now, in a few words. */
export function closedReason(w: TimeWindow, now: Date): string {
  const next = nextOpening(w, now)
  if (!next) return 'no opening in the next two weeks'
  const sameDay = localDate(next) === localDate(now)
  const time = next.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  if (sameDay) return `opens at ${time}`
  const day = next.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
  return `opens ${day}, ${time}`
}

// ── Effort and lanes ──────────────────────────────────────────────────
export type Effort = 'deep' | 'light' | 'any'
export function effortOf(t: Pick<TaskRow, 'tags'>): Effort {
  if (t.tags.includes('deep-focus') || t.tags.includes('needs-energy')) return 'deep'
  if (t.tags.includes('short-burst') || t.tags.includes('low-ok')) return 'light'
  return 'any'
}
export const isHigh = (t: Pick<TaskRow, 'tags'>): boolean => t.tags.includes('high')

/** Minutes the timer starts at, before you pick another preset. */
export const defaultMinutes = (e: Effort): number => (e === 'deep' ? 45 : e === 'light' ? 10 : 25)
export const PRESETS = [10, 25, 45, 90]

export const LANES: { energy: Energy; name: string; hint: string }[] = [
  { energy: 'high', name: 'Fast lane', hint: 'Fresh. Deep work first.' },
  { energy: 'mid', name: 'Middle lane', hint: 'Steady. Your usual order.' },
  { energy: 'low', name: 'Slow lane', hint: 'Tired. Deep work waits.' },
]

const EFFORT_RANK: Record<Energy, Record<Effort, number>> = {
  high: { deep: 0, any: 1, light: 2 },
  mid: { deep: 0, any: 0, light: 0 },
  low: { light: 0, any: 1, deep: 9 },
}

export type Lineup = { open: TaskRow[]; closed: { task: TaskRow; why: string }[]; tired: TaskRow[] }

/**
 * `tasks` arrive open-only, in render order (= priority order). Returns the
 * order the road shows them in: high-priority first, then by how well the
 * effort fits the lane, then skipped-today last. The slow lane parks deep
 * tasks in `tired` instead of showing them.
 */
export function lineup(tasks: TaskRow[], energy: Energy, now: Date, skipped: string[], pick: string | null): Lineup {
  const open: { t: TaskRow; i: number }[] = []
  const closed: Lineup['closed'] = []
  const tired: TaskRow[] = []
  tasks.forEach((t, i) => {
    const w = readWindow(t)
    if (!isOpen(w, now)) {
      // Only list what has a real window; "never today" stays quiet.
      if (hasWindow(w)) closed.push({ task: t, why: closedReason(w, now) })
      return
    }
    if (energy === 'low' && effortOf(t) === 'deep') {
      tired.push(t)
      return
    }
    open.push({ t, i })
  })
  const score = (x: { t: TaskRow; i: number }) => {
    if (x.t.id === pick) return -1e9
    const skip = skipped.indexOf(x.t.id)
    return (skip >= 0 ? 1e6 + skip * 1e5 : 0) + (isHigh(x.t) ? 0 : 1e4) + EFFORT_RANK[energy][effortOf(x.t)] * 1e3 + x.i
  }
  open.sort((a, b) => score(a) - score(b))
  closed.sort((a, b) => (isHigh(a.task) ? 0 : 1) - (isHigh(b.task) ? 0 : 1))
  return { open: open.map((x) => x.t), closed, tired }
}

// ── Device-local state ────────────────────────────────────────────────
const K_TIMER = 'rm-focus-timer'
const K_SKIPS = 'rm-focus-skips'
const K_PICK = 'rm-focus-pick'
const K_AWAY = 'rm-focus-away'

export type TimerState = { taskId: string; minutes: number; startedAt: number; pausedAt: number | null; pausedMs: number }

function readJson<T>(key: string): T | null {
  try { return JSON.parse(localStorage.getItem(key) || 'null') as T | null } catch { return null }
}
function writeJson(key: string, v: unknown) {
  try {
    if (v == null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(v))
  } catch { /* storage full or blocked: the timer still runs this session */ }
}

export const readTimer = () => readJson<TimerState>(K_TIMER)
export const saveTimer = (t: TimerState | null) => writeJson(K_TIMER, t)
export function elapsedMs(t: TimerState, now = Date.now()): number {
  return Math.max(0, (t.pausedAt ?? now) - t.startedAt - t.pausedMs)
}

type DayList = { day: string; ids: string[] }
export function readSkips(day: string): string[] {
  const s = readJson<DayList>(K_SKIPS)
  return s && s.day === day ? s.ids : []
}
export function addSkip(day: string, id: string) {
  const ids = readSkips(day).filter((x) => x !== id)
  writeJson(K_SKIPS, { day, ids: [...ids, id] })
}
export function readPick(day: string): string | null {
  const p = readJson<{ day: string; id: string }>(K_PICK)
  return p && p.day === day ? p.id : null
}
export const savePick = (day: string, id: string | null) => writeJson(K_PICK, id ? { day, id } : null)

export const readAway = () => readJson<{ at: number }>(K_AWAY)
export const saveAway = (at: number | null) => writeJson(K_AWAY, at == null ? null : { at })

export function clock(ms: number): string {
  const s = Math.floor(Math.abs(ms) / 1000)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const p = (n: number) => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${p(m)}:${p(sec)}` : `${p(m)}:${p(sec)}`
}
