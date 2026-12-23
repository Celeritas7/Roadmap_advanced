// "+ Add link" on the Roads and Goals cards, at phone width: saves through the store and shows the Open button at once.
// Run Vite first (see crossing.tsx), then: node scripts/harness/add-link.smoke.mjs [screenshot folder]
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
const base = process.env.BASE ?? 'http://localhost:5173', shots = process.argv[2]
const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {})
const URL_ = 'https://celeritas7.github.io/Chinese_study_app_simple/'
for (const width of [360, 390]) for (const theme of ['trailhead', 'summit', 'fieldguide']) for (const screen of ['roads', 'goals']) {
  const page = await browser.newPage({ viewport: { width, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })
  page.setDefaultTimeout(5000)
  const errs = [], saved = []
  let fail = true
  page.on('pageerror', (e) => errs.push(e.message))
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
  await page.route(/x\.supabase\.co/, (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 200, headers: cors })
    if (!r.request().url().includes('roadmap_task_resources') || r.request().method() !== 'POST') return r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '[]' })
    if (fail) { fail = false; return r.fulfill({ status: 500, headers: cors, contentType: 'application/json', body: '{"message":"boom"}' }) }
    const b = r.request().postDataJSON(); saved.push(b)
    return r.fulfill({ status: 201, headers: cors, contentType: 'application/json', body: JSON.stringify({ id: 'new', created_at: '', ...(Array.isArray(b) ? b[0] : b) }) })
  })
  await page.goto(`${base}/scripts/harness/${screen === 'roads' ? 'roads.html?where=home&budget=60&' : 'crossing.html?'}theme=${theme}`)
  if (screen === 'goals') await page.locator('.cr-stop', { hasText: 'App study · Chinese' }).first().click()
  const add = page.locator('.lr-addlink').first()
  await add.waitFor()
  assert.equal(await page.getByText('No link saved yet').count(), 0)
  const card = page.locator(screen === 'roads' ? '.mr-card' : '.cr-card').filter({ has: add }).first()
  const title = await card.locator(screen === 'roads' ? '.mr-c-title' : 'h3').textContent()
  const same = page.locator(screen === 'roads' ? '.mr-card' : '.cr-card').filter({ hasText: title })
  const snap = (n) => shots && width === 390 && page.screenshot({ path: `${shots}/${screen}-${theme}-${n}.png` })
  await snap('1-button')
  const enter = async () => {
    await page.getByPlaceholder('Label (optional)').fill('Chinese app')
    await page.getByPlaceholder('https://… or app://').fill(URL_.replace('https://', ''))   // typed the way people do
  }
  await add.tap()
  await enter()
  await page.waitForTimeout(300)
  await snap('2-form')
  const fit = await page.evaluate(() => {
    const els = [...document.querySelectorAll('.lr-addlink, .lr-pop, .lr-pop input, .lr-pop button')]
    return { wide: document.documentElement.scrollWidth > innerWidth, off: els.filter((e) => { const r = e.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth }).length, small: els.filter((e) => e.getBoundingClientRect().height < 44).length }
  })
  assert.deepEqual(fit, { wide: false, off: 0, small: 0 })
  const contrast = await page.evaluate(() => {
    const lum = (c) => { const x = document.createElement('canvas').getContext('2d'); x.fillStyle = c; x.fillRect(0, 0, 1, 1); const [r, g, b] = [...x.getImageData(0, 0, 1, 1).data].map((v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 }); return .2126 * r + .7152 * g + .0722 * b }
    return Math.min(...[...document.querySelectorAll('.lr-popform input, .lr-popadd')].map((e) => { const s = getComputedStyle(e), [a, b] = [lum(s.color), lum(s.backgroundColor)].sort((p, q) => q - p); return (a + .05) / (b + .05) }))
  })
  assert.ok(contrast >= 4.5, `form text is readable in ${theme}: ${contrast}`)
  await page.locator('.lr-popadd').tap()                         // this save fails: the form says so and keeps what was typed
  await page.locator('.lr-poperr').waitFor()
  assert.equal(saved.length, 0)
  assert.equal(await page.getByPlaceholder('Label (optional)').inputValue(), 'Chinese app')
  assert.equal(await page.getByPlaceholder('https://… or app://').inputValue(), URL_.replace('https://', ''))
  await snap('4-failed')
  await page.locator('.lr-popadd').tap()
  const open = screen === 'roads' ? same.locator('a.mr-lk') : same.locator('.cr-links button')
  await open.first().waitFor()
  assert.match(await open.first().textContent(), /Chinese app/)
  assert.equal(await same.locator('.lr-pop').count(), 0)
  await page.waitForTimeout(300)
  await snap('3-saved')
  const row = Array.isArray(saved[0]) ? saved[0][0] : saved[0]
  assert.deepEqual([saved.length, row.url, row.label, row.kind, row.position], [1, URL_, 'Chinese app', 'web', 0])
  await page.evaluate(() => { window.open = (u) => { window.opened = u } })
  await open.first().tap()
  assert.ok((await page.evaluate(() => window.opened)).includes('rm_task=' + row.task_id), 'opens against the same task')
  // a link saved without https:// before this was fixed opens as a web page too
  await page.evaluate(() => { const s = window.rmStore; s.setState({ resources: s.getState().resources.map((r) => (r.id === 'new' ? { ...r, url: 'www.nhk.or.jp/news', kind: 'app' } : r)) }) })
  const at = page.url()
  await open.first().tap()
  assert.equal(await page.evaluate(() => window.opened), 'https://www.nhk.or.jp/news')
  assert.equal(page.url(), at)
  assert.deepEqual(errs, [])
  console.log(width, theme, screen, title, '→', row.task_id)
  await page.close()
}
await browser.close()
console.log('add link: all checks passed')
