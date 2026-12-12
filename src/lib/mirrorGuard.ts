// Stops duplicate Weekly Focus mirrors. Pure apart from the injected deps.
//
// The hub client polls on a timer, on tab focus and on reconnect, with no
// guard against overlap, so one pending task.upsert can reach Roadmap's
// handler twice at once; a second tab or a reload after a lost ack can
// deliver it again before the hub link exists. Each delivery that found no
// row created one, and only the last got linked: the rest became orphans
// (68 of them by Dec 2026). Three layers:
//   1. serial(): deliveries for one WF address run one after another in this
//      tab, so the second sees the row the first made.
//   2. createOnce(): the create step runs under a cross-tab lock and first
//      reads a short-lived claim (same device, other tab or before a reload),
//      then the hub's links (another device whose ack already landed).
//   3. The caller validates an adopted id by reading the row; a claim that
//      points nowhere falls through to a normal create.
// Two devices creating in the same instant can still race; that needs a
// server-side unique key (the staged access/ work), not a client guard.

export type MirrorGuardDeps = {
  lock: <T>(name: string, fn: () => Promise<T>) => Promise<T>
  claimGet: (key: string) => string | null
  claimSet: (key: string, id: string) => void
}

export type CreateResult = { id: string; adopted: boolean }

export function createMirrorGuard(deps: MirrorGuardDeps) {
  const inflight = new Map<string, Promise<unknown>>()

  function serial<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = inflight.get(key) ?? Promise.resolve()
    const run = prev.catch(() => undefined).then(fn)
    inflight.set(key, run)
    const clear = () => { if (inflight.get(key) === run) inflight.delete(key) }
    run.then(clear, clear)
    return run
  }

  /** find: an id another device already linked (or null). create: insert and return the new id. */
  function createOnce(key: string, find: () => Promise<string | null>, create: () => Promise<string>): Promise<CreateResult> {
    return deps.lock('rm-mirror:' + key, async () => {
      const claimed = deps.claimGet(key)
      if (claimed) return { id: claimed, adopted: true }
      const linked = await find()
      if (linked) { deps.claimSet(key, linked); return { id: linked, adopted: true } }
      const id = await create()
      deps.claimSet(key, id)
      return { id, adopted: false }
    })
  }

  return { serial, createOnce }
}

const CLAIM_PREFIX = 'rm-mirror-claim:'
const CLAIM_TTL_MS = 7 * 24 * 3600 * 1000   // long enough to outlive a lost ack and a reload

/** Browser deps: Web Locks across tabs (falls back to no lock), claims in localStorage. */
export function browserMirrorDeps(): MirrorGuardDeps {
  const locks = typeof navigator !== 'undefined' ? (navigator as Navigator & { locks?: LockManager }).locks : undefined
  return {
    lock: (name, fn) => (locks ? (locks.request(name, fn) as Promise<Awaited<ReturnType<typeof fn>>>) : fn()),
    claimGet: (key) => {
      try {
        const raw = localStorage.getItem(CLAIM_PREFIX + key)
        if (!raw) return null
        const { id, at } = JSON.parse(raw) as { id?: string; at?: number }
        if (!id || !at || Date.now() - at > CLAIM_TTL_MS) { localStorage.removeItem(CLAIM_PREFIX + key); return null }
        return id
      } catch { return null }
    },
    claimSet: (key, id) => {
      try { localStorage.setItem(CLAIM_PREFIX + key, JSON.stringify({ id, at: Date.now() })) } catch { /* private mode: lock + serial still apply */ }
    },
  }
}
