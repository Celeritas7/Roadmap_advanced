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

// ── Morning roads ──────────────────────────────────────────────────────
// The home screen groups open tasks from every roadmap into roads that fit
// where you are, your mood, the minutes you have and the time of day. All of
// it is read from tags; nothing here touches the store or the database.
//   place  train | home | office   (live location through the hub, or a pick)
//   mood   low | steady | fresh    (the energy check-in)
// Optional tags make it exact: min:N, voice, pen, outside, morning, evening.

export type RoadPlace = 'train' | 'home' | 'office'
export type RoadMood = 'low' | 'steady' | 'fresh'
export type RoadWhen = 'morning' | 'day' | 'evening'
export type Situation = { place: RoadPlace; mood: RoadMood; budget: number; when: RoadWhen }
export type RoadKey = 'quick' | 'listen' | 'read' | 'write' | 'speak' | 'phone' | 'deep' | 'desk' | 'move' | 'chores' | 'evening'
export type RoadStop = { task: TaskRow; roadmap: string; hue: number; minutes: number; estimated: boolean }
export type Road = { key: RoadKey; stops: RoadStop[]; more: RoadStop[]; minutes: number; score: number }
export type Waiting = { reason: string; stops: RoadStop[] }

export const ROAD_INFO: Record<RoadKey, { name: string; blurb: string }> = {
  quick: { name: 'Quick review round', blurb: 'Each language’s quick review, back to back' },
  listen: { name: 'Listening', blurb: 'Earphones in, eyes free' },
  read: { name: 'Short reads', blurb: 'One short text per language' },
  write: { name: 'Writing practice', blurb: 'Writing tests across languages' },
  speak: { name: 'Speak aloud', blurb: 'Talking practice for a quiet room' },
  phone: { name: 'Phone checks', blurb: 'Things you can do on the phone' },
  deep: { name: 'Deep work', blurb: 'Longer tasks for the computer' },
  desk: { name: 'Desk quick wins', blurb: 'Short tasks for the computer' },
  move: { name: 'Move', blurb: 'Exercise' },
  chores: { name: 'Home chores', blurb: 'Things to sort out at home' },
  evening: { name: 'Wind down', blurb: 'Evening routine' },
}
export const PLACE_LABEL: Record<RoadPlace, string> = { train: 'Train', home: 'Home', office: 'Office' }
const PLACE_CAN: Record<RoadPlace, string[]> = { train: [], home: ['laptop', 'voice', 'pen', 'home'], office: ['laptop', 'pen'] }

const tagged = (t: Pick<TaskRow, 'tags'>, x: string) => t.tags.includes(x)
const phoneOk = (t: Pick<TaskRow, 'tags'>) => tagged(t, 'phone-only') || tagged(t, 'audio-only')

/** Open tasks that can be a stop: not done, parked, orphaned, a Weekly Focus idea note or an all-day habit. */
export const roadPool = (tasks: TaskRow[]): TaskRow[] =>
  tasks.filter((t) => t.kind === 'task' && !t.done && !['parked', 'orphaned', 'wf', 'all-day'].some((x) => tagged(t, x)) && !/\ball day\b/i.test(t.title))

/** One stop per title: copies of a folder repeat the same task, so keep the copy with the most tags. */
export function uniqueByTitle(tasks: TaskRow[]): TaskRow[] {
  const best = new Map<string, TaskRow>()
  for (const t of tasks) {
    const k = t.title.trim().toLowerCase()
    const b = best.get(k)
    if (!b || t.tags.length > b.tags.length) best.set(k, t)
  }
  return tasks.filter((t) => best.get(t.title.trim().toLowerCase()) === t)
}

export function stopMinutes(t: Pick<TaskRow, 'tags' | 'title'>): { minutes: number; estimated: boolean } {
  const tag = t.tags.find((x) => /^min:\d+$/.test(x))
  if (tag) return { minutes: Number(tag.slice(4)), estimated: false }
  const m = /(\d+)\s*-?\s*min\b/i.exec(t.title)
  if (m) return { minutes: Number(m[1]), estimated: false }
  if (tagged(t, 'deep-focus')) return { minutes: 45, estimated: true }
  if (tagged(t, 'short-burst') || tagged(t, 'phone-only')) return { minutes: 10, estimated: true }
  if (tagged(t, 'keyboard')) return { minutes: 20, estimated: true }
  return { minutes: 15, estimated: true }
}

/** Morning or evening, from a tag or the title ("before bed", "tomorrow's", "11 pm"). */
export function stopTime(t: Pick<TaskRow, 'tags' | 'title'>): 'morning' | 'evening' | null {
  if (tagged(t, 'evening')) return 'evening'
  if (tagged(t, 'morning')) return 'morning'
  return /\b(evening|before bed|tomorrow|lights out|\d{1,2}\s*pm)\b/i.test(t.title) ? 'evening' : null
}

/** What a task needs, from its tags: the computer, talking out loud, pen and paper, going out, or home. */
export function stopNeeds(t: Pick<TaskRow, 'tags'>): Set<string> {
  const n = new Set<string>()
  if (tagged(t, 'keyboard') || (tagged(t, 'dx') && !tagged(t, 'short-burst') && !phoneOk(t))) n.add('laptop')
  if (tagged(t, 'voice') || tagged(t, 'ph-speaking')) n.add('voice')
  if (tagged(t, 'pen') || (tagged(t, 'ph-writing') && !tagged(t, 'keyboard'))) n.add('pen')
  if (tagged(t, 'outside')) n.add('out')
  if ((tagged(t, 'home') || tagged(t, 'exercise')) && !tagged(t, 'train') && !phoneOk(t) && !tagged(t, 'lang') && !tagged(t, 'dx')) n.add('home')
  return n
}

/** Why a task can't be a stop right now, or null when it fits. The train only takes tasks tagged for it or for the phone. */
export function blockReason(t: Pick<TaskRow, 'tags' | 'title'>, s: Situation): string | null {
  const n = stopNeeds(t), can = PLACE_CAN[s.place], when = stopTime(t), min = stopMinutes(t).minutes
  if (when === 'evening' && s.when !== 'evening') return 'Evening task'
  if (when === 'morning' && s.when === 'evening') return 'Morning task'
  if (n.has('out')) return 'Done outside'
  if (n.has('voice') && !can.includes('voice')) return s.place === 'train' ? 'Talking out loud on a train' : 'Talking out loud at work'
  if (n.has('laptop') && !can.includes('laptop')) return 'Needs the computer'
  if (n.has('pen') && !can.includes('pen')) return 'Needs pen and paper'
  if (n.has('home') && !can.includes('home')) return 'Only at home'
  if (s.place === 'train' && !tagged(t, 'train') && !tagged(t, 'phone-only')) return 'Not tagged for the train'
  if (s.place === 'office' && (tagged(t, 'deep-focus') || min >= 30)) return 'Too long for a break'
  if (s.mood === 'low' && tagged(t, 'deep-focus')) return 'Needs a fresh head'
  if (s.mood === 'low' && (tagged(t, 'ph-writing') || n.has('voice'))) return 'Needs more energy'
  if (min > s.budget) return `Longer than ${s.budget} min`
  return null
}

/** The kind of practice a task is, so a road can mix roadmaps: all quick reviews together, all listening together. */
export function roadKey(t: Pick<TaskRow, 'tags' | 'title'>): RoadKey {
  if (stopTime(t) === 'evening') return 'evening'
  if (tagged(t, 'ph-quick')) return 'quick'
  if (tagged(t, 'ph-listening')) return 'listen'
  if (tagged(t, 'ph-reading')) return 'read'
  if (tagged(t, 'ph-writing')) return 'write'
  if (tagged(t, 'ph-speaking')) return 'speak'
  if (tagged(t, 'phone-only')) return 'phone'
  if (stopNeeds(t).has('laptop')) return tagged(t, 'deep-focus') || stopMinutes(t).minutes >= 30 ? 'deep' : 'desk'
  if (tagged(t, 'exercise')) return 'move'
  return 'chores'
}

function roadScore(key: RoadKey, stops: RoadStop[], s: Situation): number {
  let n = 0
  for (const { task: t } of stops) {
    if (s.place === 'train' && tagged(t, 'train')) n += 3
    if (s.place === 'home' && tagged(t, 'home')) n += 1
    if (tagged(t, 'high')) n += 4
    if (t.streak > 0) n += 3
    if (tagged(t, 'daily-routine') && s.when === 'morning') n += 2
    if (s.mood === 'fresh' && tagged(t, 'deep-focus')) n += 8
    if (s.mood === 'fresh' && (tagged(t, 'ph-writing') || tagged(t, 'ph-speaking'))) n += 4
    if (s.mood === 'low' && (tagged(t, 'audio-only') || tagged(t, 'ph-quick'))) n += 3
  }
  if (['quick', 'listen', 'read', 'write', 'speak'].includes(key)) n += new Set(stops.map((x) => x.roadmap)).size * 2
  if (key === 'evening' && s.when !== 'evening') n -= 50
  return n / Math.sqrt(stops.length)
}
const stopOrder = (s: Situation) => (a: RoadStop, b: RoadStop) =>
  (Number(tagged(b.task, 'high')) - Number(tagged(a.task, 'high'))) ||
  (s.mood === 'fresh' ? Number(tagged(b.task, 'deep-focus')) - Number(tagged(a.task, 'deep-focus')) : 0) ||
  ((b.task.streak || 0) - (a.task.streak || 0)) ||
  (Number(tagged(b.task, 'daily-routine')) - Number(tagged(a.task, 'daily-routine'))) ||
  (a.minutes - b.minutes)

/** Roads for this situation, best first, each trimmed to the free minutes; the rest wait with a reason. */
export function buildRoads(stops: RoadStop[], s: Situation): { roads: Road[]; waiting: Waiting[] } {
  const groups = new Map<RoadKey, RoadStop[]>(), wait = new Map<string, RoadStop[]>()
  for (const st of stops) {
    const why = blockReason(st.task, s)
    if (why) wait.set(why, [...(wait.get(why) ?? []), st])
    else { const k = roadKey(st.task); groups.set(k, [...(groups.get(k) ?? []), st]) }
  }
  const roads: Road[] = []
  for (const [key, list] of groups) {
    list.sort(stopOrder(s))
    const take: RoadStop[] = [], more: RoadStop[] = []
    let sum = 0
    for (const st of list) {
      if (sum + st.minutes <= s.budget) { take.push(st); sum += st.minutes } else more.push(st)
    }
    if (take.length) roads.push({ key, stops: take, more, minutes: sum, score: roadScore(key, take, s) })
  }
  roads.sort((a, b) => b.score - a.score)
  const waiting = [...wait].map(([reason, list]) => ({ reason, stops: list })).sort((a, b) => b.stops.length - a.stops.length)
  return { roads, waiting }
}

/** One line on why a road fits. */
export function roadWhy(road: Pick<Road, 'key' | 'stops'>, s: Situation): string {
  const bits: string[] = [], L = road.stops.map((x) => x.task)
  if (s.place === 'train') bits.push(L.every((t) => tagged(t, 'audio-only')) ? 'Earphones: fine when the train is full' : 'Phone only: no typing, no talking')
  else bits.push(s.place === 'home' ? 'At home: everything works' : 'Office break: quiet and short')
  if (L.some((t) => t.streak > 0)) bits.push('keeps a streak going')
  if (L.some((t) => tagged(t, 'high'))) bits.push('high priority')
  if (s.mood === 'low') bits.push('light enough for a low day')
  if (s.mood === 'fresh' && L.some((t) => tagged(t, 'deep-focus') || tagged(t, 'ph-writing') || tagged(t, 'ph-speaking'))) bits.push('good use of a fresh head')
  return bits.join(' · ')
}

/** The hub's place class as a road place: a café counts as a quiet break, being out as the phone-only road. */
export function placeFromHub(cls: string): RoadPlace | null {
  return cls === 'home' ? 'home' : cls === 'office' || cls === 'cafe' ? 'office' : cls === 'transit' || cls === 'out' ? 'train' : null
}
export const dayPartOf = (d: Date): RoadWhen => (d.getHours() < 11 ? 'morning' : d.getHours() < 17 ? 'day' : 'evening')
export const moodOf = (e: Energy | undefined): RoadMood => (e === 'high' ? 'fresh' : e === 'low' ? 'low' : 'steady')
export const energyOf = (m: RoadMood): Energy => (m === 'fresh' ? 'high' : m === 'low' ? 'low' : 'mid')

// Device-local road state: the road you're driving today, a place pick (2 h) and your usual free minutes.
const K_ROAD_RUN = 'rm-road-run'
const K_ROAD_PLACE = 'rm-road-place'
const K_ROAD_BUDGET = 'rm-road-budget'
const PLACE_PICK_MS = 2 * 3600_000
/** A road under way today. `last` = when the latest stop was ticked (minutes for the log count from it). */
export type RoadRun = { day: string; key: RoadKey; start: number; ids: string[]; done: string[]; last?: number }
export function readRoadRun(day: string): RoadRun | null {
  const r = readJson<RoadRun>(K_ROAD_RUN)
  return r && r.day === day && Array.isArray(r.ids) && Array.isArray(r.done) ? r : null
}
export const saveRoadRun = (r: RoadRun | null) => writeJson(K_ROAD_RUN, r)
export function readRoadPlace(now = Date.now()): RoadPlace | null {
  const p = readJson<{ place: RoadPlace; at: number }>(K_ROAD_PLACE)
  return p && p.place in PLACE_CAN && now - p.at < PLACE_PICK_MS ? p.place : null
}
export const saveRoadPlace = (p: RoadPlace | null) => writeJson(K_ROAD_PLACE, p ? { place: p, at: Date.now() } : null)
export function readRoadBudget(): number {
  const n = readJson<number>(K_ROAD_BUDGET)
  return typeof n === 'number' && n > 0 ? n : 20
}
export const saveRoadBudget = (m: number) => writeJson(K_ROAD_BUDGET, m)
