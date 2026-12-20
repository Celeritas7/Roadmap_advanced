// Unit test for the morning roads in lib/focus.ts. Run: node --experimental-strip-types scripts/harness/roads.test.mjs
import { blockReason, buildRoads, placeFromHub, roadKey, roadPool, stopMinutes, stopTime, uniqueByTitle } from '../../src/lib/focus.ts'

let n = 0
const row = (title, tags, extra = {}) => ({ id: 't' + ++n, parent_id: null, title, done: false, kind: 'task', position: n, expanded: true, tags, streak: 0, streak_day: null, created_at: '', updated_at: '', ...extra })
const tasks = [
  row('Japanese app study · 5 min', ['lang', 'ja', 'ph-quick', 'train', 'short-burst', 'daily-routine'], { streak: 1 }),
  row('Burmese app study · 5 min', ['lang', 'my', 'ph-quick', 'train', 'short-burst', 'daily-routine'], { streak: 1 }),
  row('Chinese app study · 5 min', ['lang', 'zh', 'ph-quick', 'train', 'short-burst', 'daily-routine']),
  row('Chinese HSK-1, 5 words today', ['lang', 'zh', 'ph-quick', 'train', 'audio-only', 'short-burst', 'daily-routine']),
  row('Japanese app study · 5 min', ['lang', 'app', 'short-burst', 'daily-routine', 'train']),   // the Quick study copy
  row('HSK-1 audio drill', ['lang', 'zh', 'ph-listening', 'train', 'audio-only']),
  row('Shadowing · 10 min', ['lang', 'ja', 'ph-speaking', 'home', 'audio-only']),
  row('Writing test · 5 min', ['lang', 'ja', 'ph-writing', 'home', 'keyboard', 'short-burst']),
  row('Script practice · 1 row', ['lang', 'my', 'ph-writing', 'home', 'short-burst']),
  row('Offline check: airplane mode, reopen the app', ['phone-only', 'short-burst', 'high']),
  row('Deploy live demos', ['dx', 'fullstack', 'home', 'deep-focus']),
  row('Map the bridge-role market — 20 listings', ['dx', 'home', 'short-burst']),
  row('Iron shirts for the week', ['fashion', 'home', 'short-burst']),
  row('Read 15 min before bed', ['sleep', 'home', 'short-burst']),
  row('Drink 2L water · all day', ['food', 'daily-routine']),
  row('Idea: a quantum glow for apps', ['wf', 'dx']),
]
const roadmap = (t) => (t.tags.includes('ja') ? 'Japanese' : t.tags.includes('zh') ? 'Chinese' : t.tags.includes('my') ? 'Burmese' : 'Other')
const stops = uniqueByTitle(roadPool(tasks)).map((t) => ({ task: t, roadmap: roadmap(t), hue: 0, ...stopMinutes(t) }))

let fail = 0
const check = (name, ok, got) => { if (ok) console.log('ok  ', name); else { fail++; console.log('FAIL', name, got === undefined ? '' : JSON.stringify(got)) } }

check('pool drops idea notes and all-day habits', !stops.some((s) => /Idea|all day/.test(s.task.title)))
check('a copied task is one stop, the richer copy', stops.filter((s) => s.task.title.startsWith('Japanese app')).length === 1 && stops.find((s) => s.task.title.startsWith('Japanese app')).task.tags.includes('ph-quick'))
check('minutes from the title', stopMinutes({ title: '30-min easy run', tags: [] }).minutes === 30 && stopMinutes({ title: 'Shadowing · 10 min', tags: [] }).minutes === 10)
check('minutes from a min: tag', stopMinutes({ title: 'Anything', tags: ['min:7'] }).minutes === 7)
check('estimated minutes are marked', stopMinutes({ title: 'Deploy live demos', tags: ['deep-focus'] }).estimated === true)
check('evening from the title', stopTime({ title: 'Read 15 min before bed', tags: [] }) === 'evening' && stopTime({ title: 'Lights out by 11 pm', tags: [] }) === 'evening')
check('a road mixes roadmaps by kind of practice', roadKey(tasks[0]) === 'quick' && roadKey(tasks[2]) === 'quick')

const train = buildRoads(stops, { place: 'train', mood: 'steady', budget: 20, when: 'morning' })
const best = train.roads[0]
check('train: the quick review round is best', best?.key === 'quick', best?.key)
check('train: it has the three languages and fits 20 min', best && new Set(best.stops.map((s) => s.roadmap)).size === 3 && best.minutes <= 20, best && best.stops.map((s) => s.task.title))
const trainTitles = train.roads.flatMap((r) => r.stops.map((s) => s.task.title))
check('train: no typing, talking, pen or home-only tasks', !trainTitles.some((t) => /Writing test|Shadowing|Script practice|Iron shirts|Map the bridge|Deploy/.test(t)), trainTitles)
const why = Object.fromEntries(train.waiting.flatMap((w) => w.stops.map((s) => [s.task.title, w.reason])))
check('train: reasons are given', why['Shadowing · 10 min'] === 'Talking out loud on a train' && why['Writing test · 5 min'] === 'Needs the computer' && why['Script practice · 1 row'] === 'Needs pen and paper', why)
check('train: home-tagged desk task waits', why['Map the bridge-role market — 20 listings'] === 'Not tagged for the train', why)
check('morning: an evening task waits', why['Read 15 min before bed'] === 'Evening task')

const home = buildRoads(stops, { place: 'home', mood: 'fresh', budget: 60, when: 'morning' })
check('home, fresh, an hour: deep work and speaking are offered', home.roads.some((r) => r.key === 'deep') && home.roads.some((r) => r.key === 'speak'), home.roads.map((r) => r.key))
const low = buildRoads(stops, { place: 'home', mood: 'low', budget: 60, when: 'morning' })
check('low mood: deep focus, writing and speaking wait', !low.roads.some((r) => ['deep', 'write', 'speak'].includes(r.key)), low.roads.map((r) => r.key))
check('time limit trims a road and keeps the rest for later', buildRoads(stops, { place: 'train', mood: 'steady', budget: 10, when: 'morning' }).roads[0].minutes <= 10)
check('office: long tasks wait', blockReason(tasks[10], { place: 'office', mood: 'fresh', budget: 60, when: 'day' }) === 'Too long for a break')
check('hub place classes', placeFromHub('home') === 'home' && placeFromHub('transit') === 'train' && placeFromHub('cafe') === 'office' && placeFromHub('anywhere') === null)

console.log(fail ? `${fail} failed` : 'all passed')
process.exit(fail ? 1 : 0)
