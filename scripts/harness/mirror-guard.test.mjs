// Unit test for lib/mirrorGuard.ts. Run: node --experimental-strip-types scripts/harness/mirror-guard.test.mjs
import { createMirrorGuard } from '../../src/lib/mirrorGuard.ts'
let fail = 0
const check = (name, ok) => { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) fail++ }
const tick = () => new Promise((r) => setTimeout(r, 5))
// One "device": a lock shared by its tabs, and one localStorage.
function device() {
  const store = new Map(), chains = new Map()
  return {
    lock: (name, fn) => { const run = (chains.get(name) ?? Promise.resolve()).catch(() => {}).then(fn); chains.set(name, run); return run },
    claimGet: (k) => store.get(k) ?? null,
    claimSet: (k, id) => store.set(k, id),
  }
}
function db() {
  const rows = [], links = new Map()
  return { rows, links, create: async () => { await tick(); const id = 'r' + (rows.length + 1); rows.push(id); return id } }
}

// 1. serial: same key never overlaps; different keys do.
{
  const g = createMirrorGuard(device()); let live = 0, peak = 0
  const job = async () => { live++; peak = Math.max(peak, live); await tick(); live-- }
  await Promise.all([g.serial('a', job), g.serial('a', job), g.serial('a', job)])
  check('serial: deliveries for one address never overlap', peak === 1)
  peak = 0
  await Promise.all([g.serial('a', job), g.serial('b', job)])
  check('serial: different addresses still run side by side', peak === 2)
  const order = []
  await Promise.all([g.serial('a', async () => { await tick(); throw new Error('x') }).catch(() => order.push('failed')), g.serial('a', async () => order.push('next'))])
  check('serial: a failed delivery does not block the next one', order.join() === 'failed,next')
}
// 2. createOnce in one tab and across tabs of one device.
{
  const d = db(), dev = device()
  const tab1 = createMirrorGuard(dev), tab2 = createMirrorGuard(dev)
  const none = async () => null
  const [a, b] = await Promise.all([tab1.createOnce('k', none, d.create), tab2.createOnce('k', none, d.create)])
  check('two tabs on one device: one row, the second adopts it', d.rows.length === 1 && a.id === b.id && a.adopted !== b.adopted)
  const reload = createMirrorGuard(dev)
  const c = await reload.createOnce('k', none, d.create)
  check('after a reload (same storage) the claim is adopted, no new row', d.rows.length === 1 && c.adopted && c.id === a.id)
}
// 3. Another device: the hub link decides.
{
  const d = db()
  const g1 = createMirrorGuard(device()), g2 = createMirrorGuard(device())
  const first = await g1.createOnce('k', async () => null, d.create)
  const second = await g2.createOnce('k', async () => first.id, d.create)
  check('another device adopts the linked row', d.rows.length === 1 && second.adopted && second.id === first.id)
  const other = await g2.createOnce('other', async () => null, d.create)
  check('a different address still creates its own row', d.rows.length === 2 && !other.adopted)
}
// 4. A failing link lookup creates nothing.
{
  const d = db(), g = createMirrorGuard(device())
  let threw = false
  try { await g.createOnce('k', async () => { throw new Error('offline') }, d.create) } catch { threw = true }
  check('if the link lookup fails, nothing is created (the hub retries later)', threw && d.rows.length === 0)
}
if (fail) { console.log(fail + ' failed'); process.exit(1) }
console.log('all passed')
