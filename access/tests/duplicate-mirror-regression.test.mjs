import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { createMirrors } from '../staging/mirror-contract.ts';

// No network, credentials, browser storage or production records. The legacy
// handler and classic consume/ack adapter are the actual checked-in source.
// Only their persistence and timer boundaries are synthetic.
const root = new URL('../../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const legacy = ts.transpileModule(read('src/lib/rmHub.ts').replace('import.meta.env.DEV', 'false'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
}).outputText;
const addr = { board_id: 'fixture-board', item_key: 'app:fixture-project', sub_id: 'fixture-task' };
const owner = 'f1000000-0000-4000-8000-000000000001';
const otherOwner = 'f1000000-0000-4000-8000-000000000002';
const id = n => 'f2000000-0000-4000-8000-' + String(n).padStart(12, '0');
const row = (n, patch) => ({ id: id(n), parent_id: null, title: '', done: false,
  kind: 'task', position: 0, expanded: true, tags: [], streak: 0, streak_day: null,
  created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', ...patch });
const folder = row(1, { kind: 'group', title: 'DX Engineer', tags: ['dx'] });
const event = (seq = 18, address = addr, payload = { title: 'Synthetic sync test', done: false }) =>
  ({ seq, src_addr: structuredClone(address), payload: structuredClone(payload),
    from_app: 'wf', to_app: 'rm', kind: 'task.upsert' });
const storage = () => {
  const map = new Map();
  return { get length() { return map.size; }, key: n => [...map.keys()][n] ?? null,
    getItem: k => map.get(k) ?? null, setItem: (k,v) => map.set(k,String(v)),
    removeItem: k => map.delete(k) };
};
const ok = data => ({ data, error: null });
const lost = () => ({ data: null, error: { code: '504', message: 'Synthetic lost acknowledgment' } });

function legacyDatabase() {
  const db = { rows: [structuredClone(folder)], link: null, pending: event(), failAck: false, next: 2 };
  db.rpc = async (name, args) => {
    if (name === 'akatsuki_consume') return ok(db.pending ? [structuredClone(db.pending)] : []);
    if (name === 'akatsuki_ack') {
      if (db.failAck) return lost();
      if (args.p_b_addr) db.link = { wf: structuredClone(addr), rmId: args.p_b_addr.id, orphaned: false };
      db.pending = null;
      return ok(null);
    }
    throw Error('Unexpected fixture RPC: ' + name);
  };
  db.sync = {
    insertTask: async patch => {
      const created = row(db.next++, structuredClone(patch));
      db.rows.push(created);
      return structuredClone(created);
    },
    updateTask: async (taskId, patch) => {
      const target = db.rows.find(t => t.id === taskId);
      assert.ok(target);
      Object.assign(target, structuredClone(patch));
      return structuredClone(target);
    }
  };
  return db;
}

async function legacyBrowser(db) {
  let state = { tree: structuredClone(db.rows), hubRev: 0 };
  const store = { getState: () => state, setState: patch => { state = { ...state, ...patch }; } };
  const client = { rpc: db.rpc };
  const exports = {};
  const imports = {
    './supabase.ts': { supabase: client },
    './dailyReset.ts': { dayKey: () => '2026-01-01' },
    '../seed.ts': { PROJECT_BY_ID: { dx: { label: 'DX Engineer', role: 'attackers' } }, applyVocabContexts() {} },
    '../store/sync.ts': db.sync,
    './suggester.ts': { attach() {}, start() {} }
  };
  const context = vm.createContext({
    exports, require: path => {
      if (!(path in imports)) throw Error('Unexpected fixture import: ' + path);
      return imports[path];
    },
    __BUILD_ID__: 'isolated-fixture', console, navigator: { onLine: true },
    document: { hidden: true, addEventListener() {} },
    localStorage: storage(), addEventListener() {}, setInterval: () => 0
  });
  context.window = context;
  vm.runInContext(read('public/akatsuki/akatsuki-client.js'), context);
  vm.runInContext(read('public/akatsuki/rm-adapter.js'), context);
  const factory = context.RmHub;
  // Preserve real onTask, actual adapter callback and actual hub.consume/ack.
  // Capture the listener so tests can drive delivery at an exact boundary.
  context.RmHub = Object.assign((supabase, opts) => {
    const instance = factory(supabase, opts);
    instance.loadVocab = async () => ({ context: [] });
    instance.hub.places = async () => [];
    instance.links = async () => db.link ? [structuredClone(db.link)] : [];
    instance.tags = async () => [];
    instance.hub.listen = handlers => {
      context.consume = () => instance.hub.consume(handlers);
      return () => {};
    };
    return instance;
  }, factory);
  context.AkatsukiBanner = () => ({ start() {} });
  vm.runInContext(legacy, context);
  await exports.bootHub(store);
  assert.equal(state.hubState, 'live');
  assert.equal(typeof context.consume, 'function');
  return { consume: context.consume, state: () => state };
}

function assertLegacyDuplicate(db) {
  const mirrors = db.rows.filter(t => t.tags.includes('wf'));
  assert.equal(mirrors.length, 2);
  assert.equal(new Set(mirrors.map(t => t.id)).size, 2);
  assert.equal(mirrors.filter(t => t.id === db.link.rmId).length, 1);
  assert.equal(mirrors.filter(t => t.id !== db.link.rmId).length, 1);
}

test('legacy reproduction: two device consumers receive one pending event and create two distinct rows', async () => {
  const db = legacyDatabase();
  const a = await legacyBrowser(db), b = await legacyBrowser(db);
  await Promise.all([a.consume(), b.consume()]);
  assertLegacyDuplicate(db);
});

test('legacy reproduction: overlapping consumes within one device create two distinct rows', async () => {
  const db = legacyDatabase();
  const a = await legacyBrowser(db);
  await Promise.all([a.consume(), a.consume()]);
  assertLegacyDuplicate(db);
});

test('legacy reproduction: committed insert, lost ack and reload leave an unlinked duplicate', async () => {
  const db = legacyDatabase();
  const a = await legacyBrowser(db);
  db.failAck = true;
  await assert.rejects(a.consume(), /Synthetic lost acknowledgment/);
  assert.equal(db.rows.filter(t => t.tags.includes('wf')).length, 1);
  assert.equal(db.link, null);
  db.failAck = false;
  const reopened = await legacyBrowser(db);
  await reopened.consume();
  assertLegacyDuplicate(db);
});

test('legacy reproduction: another device with a stale boot-time map creates a second identity on later delivery', async () => {
  const db = legacyDatabase();
  const a = await legacyBrowser(db), b = await legacyBrowser(db);
  await a.consume();
  db.pending = event(19);
  await b.consume();
  assertLegacyDuplicate(db);
});

// This fixture models the already-prepared server contract, not a PostgreSQL
// transaction test. The real concurrency/ownership/ordering authority is the
// paired Commonplace candidate-21 disposable database tests. These assertions
// check how independent actual Roadmap recovery controllers use that contract.
function preparedDatabase(events) {
  const db = { rows: new Map(), pairs: new Map(), acknowledged: new Set(), next: 20, calls: [] };
  const key = (actor, address) => JSON.stringify([actor, address.board_id, address.item_key, address.sub_id]);
  db.key = key;
  db.client = (actor, mode = {}) => ({
    rpc: async (name, args) => {
      db.calls.push({ actor, name, args: structuredClone(args) });
      const e = events.get(args.p_seq);
      if (!e || e.owner !== actor) return { data: null, error: { code: '42501' } };
      const k = key(actor, e.src_addr);
      if (name === 'ga_roadmap_receive_task_event') {
        const prior = db.pairs.get(k);
        const pair = prior ?? { id: id(db.next++), seq: e.seq };
        if (!prior) db.pairs.set(k, pair);
        if (!prior || e.seq >= pair.seq) {
          const existing = db.rows.get(pair.id);
          pair.seq = e.seq;
          db.rows.set(pair.id, { ...(existing ?? row(0, { id: pair.id, tags: ['wf', 'dx'], user_id: actor })),
            title: e.payload.title, done: e.payload.done });
        }
        if (mode.loseReceive) { mode.loseReceive = false; return lost(); }
        return ok({ seq: e.seq, address: e.src_addr, payload: e.payload, from_app: 'wf', to_app: 'rm', kind: 'task.upsert',
          last_seq: pair.seq, replayed: !!prior, task_id: pair.id, source_deleted: false, suppressed: false,
          tasks: [structuredClone(db.rows.get(pair.id))] });
      }
      if (name === 'ga_roadmap_ack_task_event') {
        const replayed = db.acknowledged.has(e.seq);
        db.acknowledged.add(e.seq);
        if (mode.loseAck) { mode.loseAck = false; return lost(); }
        return ok({ seq: e.seq, address: e.src_addr, status: 'delivered', outcome: 'paired', replayed });
      }
      throw Error('Unexpected prepared RPC ' + name);
    }
  });
  return db;
}
const owned = (actor, e) => ({ ...e, owner: actor });
const intent = e => ({ seq: e.seq, address: e.src_addr, payload: e.payload });
function preparedBrowser(db, actor, mode = {}, saved = storage()) {
  const controller = createMirrors({ client: db.client(actor, mode), storage: saved });
  controller.bind(actor);
  return controller;
}
async function apply(controller, e) {
  const result = await controller.run(controller.prepare(intent(e)));
  await controller.confirm(result);
  controller.acknowledge(result);
  return result;
}

test('prepared correction: independent controllers, repeated delivery, lost ack and reload reuse the same owner/source identity', async () => {
  const first = owned(owner, event());
  const second = owned(owner, event(19, addr, { title: 'Renamed synthetic task', done: true }));
  const db = preparedDatabase(new Map([[18, first], [19, second]]));
  const saved = storage(), a = preparedBrowser(db, owner, { loseAck: true }, saved);
  const b = preparedBrowser(db, owner);
  const aResult = await a.run(a.prepare(intent(first)));
  await assert.rejects(a.confirm(aResult), /acknowledgement was not confirmed/);
  assert.equal(a.list().length, 1);
  const bResult = await apply(b, first);
  assert.equal(aResult.taskId, bResult.taskId);
  const reopened = preparedBrowser(db, owner, {}, saved);
  assert.equal(reopened.list().length, 1);
  const retry = await reopened.run(reopened.list()[0]);
  await reopened.confirm(retry); reopened.acknowledge(retry);
  assert.equal(reopened.list().length, 0);
  const next = await apply(b, second);
  const old = await apply(reopened, first);
  assert.equal(next.taskId, retry.taskId);
  assert.equal(old.taskId, next.taskId);
  assert.equal(old.tasks[0].done, true);
  assert.equal(old.tasks[0].title, second.payload.title);
  assert.equal(db.rows.size, 1);
  assert.ok(db.calls.every(c => ['ga_roadmap_receive_task_event', 'ga_roadmap_ack_task_event'].includes(c.name)));
});

test('prepared correction: parallel controllers keep existing linked identity and unrelated equal titles/account identities separate', async () => {
  const first = owned(owner, event());
  const second = owned(owner, event(19, { ...addr, sub_id: 'another-task' }));
  const third = owned(otherOwner, event(20));
  const db = preparedDatabase(new Map([[18, first], [19, second], [20, third]]));
  const prior = row(90, { user_id: owner, tags: ['wf', 'dx', 'personal'], position: 7, streak: 3, expanded: false });
  db.pairs.set(db.key(owner, addr), { id: prior.id, seq: 1 });
  db.rows.set(prior.id, prior);
  const a = preparedBrowser(db, owner), b = preparedBrowser(db, owner);
  const [x, y] = await Promise.all([apply(a, first), apply(b, first)]);
  assert.equal(x.taskId, prior.id); assert.equal(y.taskId, prior.id);
  assert.equal(db.rows.get(prior.id).position, 7);
  assert.equal(db.rows.get(prior.id).streak, 3);
  assert.equal(db.rows.get(prior.id).expanded, false);
  assert.ok(db.rows.get(prior.id).tags.includes('personal'));
  const z = await apply(a, second);
  const foreign = preparedBrowser(db, otherOwner);
  await assert.rejects(foreign.run(foreign.prepare(intent(first))), /access is paused or reconciliation/);
  const q = await apply(foreign, third);
  assert.equal(new Set([x.taskId, z.taskId, q.taskId]).size, 3);
  assert.equal(db.rows.size, 3);
});

test('prepared correction: committed receive with lost reply can be retried in a reopened controller', async () => {
  const first = owned(owner, event());
  const db = preparedDatabase(new Map([[18, first]]));
  const saved = storage(), a = preparedBrowser(db, owner, { loseReceive: true }, saved);
  await assert.rejects(a.run(a.prepare(intent(first))), /not confirmed/);
  assert.equal(db.rows.size, 1);
  const reopened = preparedBrowser(db, owner, {}, saved);
  const result = await reopened.run(reopened.list()[0]);
  await reopened.confirm(result); reopened.acknowledge(result);
  assert.equal(db.rows.size, 1);
  assert.equal(reopened.list().length, 0);
});
