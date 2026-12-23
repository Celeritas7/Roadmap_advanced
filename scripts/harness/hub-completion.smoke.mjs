// A finished study session ticks its task (and same-title copies) once it arrives through the hub.
// Run Vite first (see crossing.tsx), then: node scripts/harness/hub-completion.smoke.mjs [published.json]
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
const { chromium } = createRequire(import.meta.url)('playwright')
const base = process.env.BASE ?? 'http://localhost:5173'
const p2 = (n) => String(n).padStart(2, '0')
const key = (d) => { const x = new Date(d - 4 * 3600e3); return `${x.getFullYear()}-${p2(x.getMonth() + 1)}-${p2(x.getDate())}` }
const today = key(Date.now()), yesterday = key(Date.now() - 864e5)
const sent = process.argv[2] ? JSON.parse(readFileSync(process.argv[2], 'utf8')) : { payload: { task_id: 'a', day_key: today, duration: 5, mode: 'goi', source: 'japanese-study-app-advanced' }, src_addr: { task_id: 'a', day_key: today } }

const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {})
const page = await browser.newPage()
const queue = [
  { seq: 1, kind: 'session.completed', from_app: 'jlpt', to_app: 'rm', src_addr: sent.src_addr, payload: sent.payload },
  { seq: 2, kind: 'session.completed', from_app: 'jlpt', to_app: 'rm', src_addr: {}, payload: { task_id: 'd', day_key: yesterday, duration: 5, mode: 'goi' } },
]
const acks = [], completes = [], defers = []
let sessions = [], failOnce = true
await page.route(/x\.supabase\.co/, async (route) => {
  const url = new URL(route.request().url()), name = url.pathname.split('/').pop(), method = route.request().method()
  const body = () => JSON.parse(route.request().postData() || '{}')
  const ok = (v) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, body: JSON.stringify(v) })
  if (method === 'OPTIONS') return ok({})
  if (name === 'akatsuki_consume') return ok(queue)
  if (name === 'akatsuki_ack') { const b = body(); acks.push(b); queue.splice(queue.findIndex((r) => r.seq === b.p_seq), 1); return ok(null) }
  if (name === 'akatsuki_defer') { defers.push(body()); return ok(null) }
  if (name === 'roadmap_complete_session') { const b = body(); completes.push(b); sessions = [...sessions.filter((s) => s.task_id !== b.p_task_id), { id: 's', task_id: b.p_task_id, day_key: b.p_day_key, completed_at: '2026-01-01', verification: b.p_verification }]; return ok('s') }
  if (name === 'roadmap_study_sessions') return ok(sessions)
  if (name === 'roadmap_tasks' && method === 'PATCH') {
    const id = url.searchParams.get('id').slice(3)
    if (id === 'a2' && failOnce) { failOnce = false; return route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: '{"message":"boom"}' }) }
    return ok({ ...(await page.evaluate(() => null)), id, title: 'App study', parent_id: id === 'a2' ? 'g2' : 'g1', kind: 'task', tags: [], position: 0, ...body() })
  }
  return ok([])
})
const errs = []; page.on('pageerror', (e) => errs.push(e.message))
await page.goto(base + '/scripts/harness/hub-completion.html')
await page.addScriptTag({ url: base + '/akatsuki/akatsuki-client.js' })
await page.addScriptTag({ url: base + '/akatsuki/rm-adapter.js' })
await page.addScriptTag({ url: base + '/akatsuki/akatsuki-banner.js' })
await page.waitForFunction(() => window.t)
await page.evaluate(() => window.t.boot())
await page.waitForTimeout(1500)
assert.equal(defers.length, 1, 'a failed save keeps the message pending')
await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))   // the retry
await page.waitForFunction(() => window.t.done().length === 2)
await page.waitForTimeout(500)
assert.deepEqual((await page.evaluate(() => window.t.done())).sort(), ['a', 'a2'], 'both copies ticked; yesterday’s daily and other tasks untouched')
assert.deepEqual(acks.map((a) => [a.p_seq, a.p_status]).sort(), [[1, 'delivered'], [2, 'delivered']])
assert.ok(completes.every((c) => c.p_verification === 'app'))
const opened = await page.evaluate(() => { let u; window.open = (x) => { u = x }; window.t.launchResource({ url: 'https://celeritas7.github.io/Japanese_study_app_advanced/#', kind: 'web', label: 'J' }, 'a'); return u })
assert.match(opened, new RegExp(`\\?rm_task=a&rm_day=${today}&`))
console.log('hub completion: all checks passed', opened, 'page errors', errs)
await browser.close()
