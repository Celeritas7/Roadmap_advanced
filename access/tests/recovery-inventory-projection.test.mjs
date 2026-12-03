import test from 'node:test';
import assert from 'node:assert/strict';
import {createRecoveryHolds, parseHoldProjection, holdStates} from '../staging/recovery-hold-contract.mjs';
import {createTaskEdits} from '../staging/task-edit-contract.ts';

const id = number => 'd4000000-0000-4000-8000-' + String(number).padStart(12, '0');
const owner = id(1), other = id(2), version = '2026-12-03T00:00:00Z';
const hash = number => Number(number).toString(16).padStart(64, '0');
const row = (number, parent = null, patch = {}) => ({id: id(number), parent_id: parent, title: 'Synthetic task ' + number,
  kind: 'task', tags: [], done: false, position: number, expanded: true, streak: 0, streak_day: null,
  created_at: version, updated_at: version, ...patch});
const projection = (actor = owner, revision = 1) => ({owner_id: actor, qualified: false, revision: hash(revision),
  records: holdStates.map((state, index) => ({task_id: id(20 + index), state, row_digest: hash(20 + index)}))});
const view = () => ({tasks: [row(10, null, {kind: 'group'}), row(11, id(10)), row(12, null, {kind: 'group'}),
  row(20, id(12)), row(21, null, {tags: ['wf']}), row(22), row(23, null, {tags: ['wf']})],
  resources: [{id: id(30), task_id: id(11)}, {id: id(31), task_id: id(20)}],
  log: [{id: id(40), task_id: id(11)}, {id: id(41), task_id: id(20)}, {id: id(42), task_id: null}],
  sessions: [{id: id(50), task_id: id(11)}, {id: id(51), task_id: id(21)}],
  comparisons: [{id: id(60), task_id: id(11)}, {id: id(61), task_id: id(23)}],
  comparisonItems: [{id: id(70), comparison_id: id(60)}, {id: id(71), comparison_id: id(61)}]});
function setup({rpc, online} = {}) {
  const calls = [];
  const holds = createRecoveryHolds({online, client: {rpc: (name, args) => {
    calls.push({name, args: structuredClone(args)});
    return rpc ? rpc(name, args) : Promise.resolve({data: projection(), error: null});
  }}});
  const context = holds.bind(owner);
  holds.setView(context, view());
  return {holds, calls, context};
}
const refusal = (call, code) => assert.throws(call, error => error.code === code);
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return {promise, resolve}; };
const request = extra => ({p_request_id: id(90), ...extra});
const edit = (target = id(11)) => request({p_tasks: [{id: target, expected_updated_at: version, patch: {title: 'Ordinary revised'}}]});

test('strict owner-only projection accepts all four states and exports no private or view data', async () => {
  const input = projection();
  const parsed = parseHoldProjection(input, owner);
  input.records[0].state = 'unresolved';
  assert.equal(parsed.records[0].state, 'held');
  assert.ok(Object.isFrozen(parsed.records[0]));
  assert.throws(() => { parsed.records[0].row_digest = hash(9); }, TypeError);
  const {holds, calls} = setup();
  const result = await holds.refresh();
  assert.equal(result.status, 'ready');
  assert.equal(result.qualified, false);
  assert.deepEqual(result.counts, {held: 1, unresolved: 1, conflict: 1, 'paired-review-required': 1, protected: 4, ordinary: 3, total: 7});
  assert.equal(holds.label(id(20)), 'Synthetic task 20');
  assert.deepEqual(holds.exportInventory(), projection());
  assert.deepEqual(Object.keys(holds.exportInventory()), ['owner_id', 'qualified', 'revision', 'records']);
  assert.deepEqual(calls, [{name: 'ga_roadmap_recovery_hold_projection', args: {}}]);
  assert.equal(holds.snapshot(), holds.snapshot(), 'stable immutable snapshot for subscriptions');
});

test('malformed, foreign, duplicated, private, and qualified projection shapes are refused', () => {
  for (const mutate of [
    value => { value.owner_id = other; }, value => { value.qualified = true; }, value => { value.qualified = 'false'; },
    value => { value.revision = 'revision-1'; }, value => { value.revision = 'A'.repeat(64); },
    value => { value.private_evidence = {decision_id: id(99)}; }, value => { value.records.push({...value.records[0]}); },
    value => { value.records[0].state = 'ordinary'; }, value => { value.records[0].state = 'paired'; },
    value => { value.records[0].task_id = 'not-a-uuid'; }, value => { value.records[0].row_digest = 'abc'; },
    value => { value.records[0].owner_id = owner; }, value => { delete value.records[0].row_digest; },
    value => { value.records = {}; }, value => { delete value.owner_id; },
  ]) {
    const bad = projection(); mutate(bad); assert.throws(() => parseHoldProjection(bad, owner));
  }
  let read = false;
  const getter = {...projection()}; Object.defineProperty(getter, 'records', {enumerable: true, get() { read = true; return []; }});
  assert.throws(() => parseHoldProjection(getter, owner)); assert.equal(read, false);
  assert.throws(() => parseHoldProjection(Object.assign(Object.create({extra: true}), projection()), owner));
  assert.throws(() => parseHoldProjection([projection()], owner));
});

test('only the fresh complete owned view supplies ordinary controls; all protected and unknown targets refuse', async () => {
  const {holds} = setup();
  refusal(() => holds.assertIntent({taskIds: [id(11)]}), 'RM_HOLD_REFRESH_REQUIRED');
  await holds.refresh();
  const accepted = holds.assertIntent({taskIds: [id(11)]}); holds.assertProof(accepted);
  for (const target of [id(20), id(21), id(22), id(23), id(999)]) {
    refusal(() => holds.assertIntent({taskIds: [target]}), 'RM_HOLD_TARGET_PROTECTED');
    refusal(() => holds.assertIntent({taskIds: [id(11), target]}), 'RM_HOLD_TARGET_PROTECTED');
  }
  refusal(() => holds.assertIntent({taskIds: []}), 'RM_HOLD_INTENT_INVALID');
  refusal(() => holds.assertProof({...accepted}), 'RM_HOLD_PROOF_INVALID');
  assert.equal(holds.snapshot().status, 'ready');
});

test('missing mirror projection and projection rows absent from current view never become ordinary', async () => {
  for (const transform of [value => { value.records = value.records.filter(row => row.task_id !== id(21)); },
    value => { value.records.push({task_id: id(99), state: 'held', row_digest: hash(99)}); }]) {
    const response = projection(); transform(response);
    const {holds} = setup({rpc: async () => ({data: response, error: null})});
    assert.equal((await holds.refresh()).reason, 'view-mismatch');
    assert.equal(holds.snapshot().projection, null);
    refusal(() => holds.assertIntent({taskIds: [id(11)]}), 'RM_HOLD_REFRESH_REQUIRED');
    refusal(() => holds.exportInventory(), 'RM_HOLD_REFRESH_REQUIRED');
  }
});

test('foreign, duplicated, incomplete and cyclic owned views invalidate all ordinary controls', async () => {
  for (const mutate of [
    value => { value.tasks[0].user_id = other; }, value => { value.tasks.push({...value.tasks[0]}); },
    value => { value.tasks[1].parent_id = id(999); }, value => { value.tasks[0].parent_id = id(12); value.tasks[2].parent_id = id(10); },
    value => { value.resources[0].user_id = other; }, value => { delete value.tasks[0].tags; },
    value => { value.tasks[0].parent_id = id(11); }, value => { value.comparisonItems[0].comparison_id = 'opaque'; },
  ]) {
    const {holds, context} = setup(); await holds.refresh(); const bad = view(); mutate(bad);
    assert.throws(() => holds.setView(context, bad));
    assert.equal(holds.snapshot().status, 'unavailable');
    assert.equal(holds.snapshot().projection, null);
    assert.equal(holds.label(id(20)), null);
  }
});

test('structure expansion checks protected descendants and every current destination before action', async () => {
  const {holds} = setup(); await holds.refresh();
  holds.assertIntent({taskIds: [id(10)], descendants: true, destinationId: null});
  holds.assertIntent({taskIds: [id(11)], destinationId: id(10)});
  refusal(() => holds.assertIntent({taskIds: [id(12)], descendants: true}), 'RM_HOLD_TARGET_PROTECTED');
  refusal(() => holds.assertIntent({taskIds: [id(11)], destinationId: id(20)}), 'RM_HOLD_TARGET_PROTECTED');
  refusal(() => holds.assertIntent({taskIds: [id(11)], destinationId: id(999)}), 'RM_HOLD_TARGET_PROTECTED');
  refusal(() => holds.assertIntent({taskIds: [id(11)], destinationId: id(11)}), 'RM_HOLD_DESTINATION_UNAVAILABLE');
});

test('indirect resources, logs, sessions, comparisons and items resolve through current owned rows only', async () => {
  const {holds} = setup(); await holds.refresh();
  for (const [kind, ordinaryId, protectedId] of [['resource', 30, 31], ['log', 40, 41], ['session', 50, 51],
    ['comparison', 60, 61], ['comparison-item', 70, 71]]) {
    holds.assertIntent({taskIds: [], indirect: [{kind, id: id(ordinaryId)}]});
    refusal(() => holds.assertIntent({taskIds: [], indirect: [{kind, id: id(protectedId)}]}), 'RM_HOLD_TARGET_PROTECTED');
    refusal(() => holds.assertIntent({taskIds: [id(11)], indirect: [{kind, id: id(999)}]}), 'RM_HOLD_INDIRECT_TARGET_UNAVAILABLE');
  }
  holds.assertIntent({taskIds: [], indirect: [{kind: 'log', id: id(42)}]});
  const missing = view(); delete missing.comparisons;
  holds.setView(holds.context(), missing); await holds.refresh();
  refusal(() => holds.assertIntent({taskIds: [], indirect: [{kind: 'comparison-item', id: id(70)}]}), 'RM_HOLD_INDIRECT_TARGET_UNAVAILABLE');
});

test('A to B to A rejects late owner reads and immediately hides labels and exports', async () => {
  const delayed = deferred(); let first = true;
  const {holds, context} = setup({rpc: () => first ? (first = false, delayed.promise) : Promise.resolve({data: projection(), error: null})});
  const pending = holds.refresh();
  const b = holds.bind(other);
  assert.equal(holds.snapshot().projection, null); assert.equal(holds.label(id(20)), null);
  refusal(() => holds.setView(context, view()), 'RM_HOLD_ACCOUNT_CHANGED');
  holds.bind(owner); holds.setView(holds.context(), view()); await holds.refresh();
  const current = holds.snapshot();
  delayed.resolve({data: projection(other, 99), error: null}); await pending;
  assert.equal(holds.snapshot(), current); assert.notEqual(holds.context().epoch, context.epoch);
  refusal(() => holds.assertContext(b), 'RM_HOLD_ACCOUNT_CHANGED');
  holds.bind(null);
  assert.equal(holds.snapshot().status, 'signed-out'); assert.equal(holds.snapshot().projection, null);
  refusal(() => holds.exportInventory(), 'RM_HOLD_ACCOUNT_CHANGED');
});

test('two concurrent projection replies use refresh generation rather than arrival order or revision ordering', async () => {
  const first = deferred(), second = deferred(); let count = 0;
  const {holds} = setup({rpc: () => ++count === 1 ? first.promise : second.promise});
  const older = holds.refresh(), newer = holds.refresh();
  second.resolve({data: projection(owner, 2), error: null}); await newer;
  const accepted = holds.snapshot();
  first.resolve({data: projection(other, 99), error: {code: '42501'}}); await older;
  assert.equal(holds.snapshot(), accepted);
  assert.equal(accepted.projection.revision, hash(2));
});

test('changed task view invalidates in-flight reads and mutation proofs while identical copied view does not', async () => {
  const deferredRead = deferred(); let next;
  const {holds} = setup({rpc: () => next === 'defer' ? deferredRead.promise : Promise.resolve({data: projection(), error: null})});
  await holds.refresh(); const proof = holds.assertRpc('ga_roadmap_edit_tasks', edit());
  const previous = holds.snapshot(); holds.setView(holds.context(), structuredClone(view()));
  assert.equal(holds.snapshot(), previous); holds.assertProof(proof);
  next = 'defer'; const pending = holds.refresh();
  const changed = view(); changed.tasks[1].title = 'New current title';
  holds.setView(holds.context(), changed);
  deferredRead.resolve({data: projection(), error: null}); await pending;
  assert.equal(holds.snapshot().reason, 'view-changed');
  refusal(() => holds.assertProof(proof), 'RM_HOLD_REFRESH_REQUIRED');
  next = null; await holds.refresh();
  refusal(() => holds.assertProof(proof), 'RM_HOLD_STALE_RESPONSE');
  assert.equal(holds.label(id(11)), 'New current title');
});

test('read error, malformed response, refresh loading and offline all clear previously accepted evidence', async () => {
  for (const response of [{data: null, error: {code: '42501', message: 'private detail must not display'}},
    {data: {...projection(), qualified: true}, error: null}, null]) {
    let reply = {data: projection(), error: null}; let connected = true;
    const {holds} = setup({rpc: async () => reply, online: () => connected});
    await holds.refresh(); const proof = holds.assertIntent({taskIds: [id(11)]});
    reply = response; const pending = holds.refresh();
    assert.equal(holds.snapshot().status, 'loading'); assert.equal(holds.snapshot().projection, null);
    refusal(() => holds.assertIntent({taskIds: [id(11)]}), 'RM_HOLD_REFRESH_REQUIRED');
    await pending; assert.equal(holds.snapshot().reason, 'read-unavailable');
    assert.equal(JSON.stringify(holds.snapshot()).includes('private detail'), false);
    connected = false;
    refusal(() => holds.assertProof(proof), 'RM_HOLD_OFFLINE');
    assert.equal(holds.snapshot().reason, 'offline');
    connected = true; reply = {data: projection(), error: null};
    refusal(() => holds.assertIntent({taskIds: [id(11)]}), 'RM_HOLD_REFRESH_REQUIRED');
    await holds.refresh(); holds.assertIntent({taskIds: [id(11)]});
  }
});

test('same opaque revision with contradictory protected records fails closed', async () => {
  let reply = projection(); const {holds} = setup({rpc: async () => ({data: reply, error: null})});
  await holds.refresh(); reply = projection(); reply.records[0].state = 'unresolved';
  assert.equal((await holds.refresh()).reason, 'revision-conflict');
  reply = projection(owner, 2); reply.records[0].state = 'unresolved';
  assert.equal((await holds.refresh()).status, 'ready');
  reply = projection(owner, 1); assert.equal((await holds.refresh()).status, 'ready', 'known unchanged revision can recur');
});

test('the projection RPC is callable before task loading; it grants no target permission', async () => {
  const holds = createRecoveryHolds({client: {rpc: async () => ({data: projection(), error: null})}});
  holds.bind(owner); holds.assertRpc('ga_roadmap_recovery_hold_projection', {});
  assert.equal((await holds.refresh()).reason, 'view-required');
  refusal(() => holds.assertRpc('ga_roadmap_recovery_hold_projection', {p_owner_id: owner}), 'RM_HOLD_RPC_UNSUPPORTED');
  refusal(() => holds.assertIntent({taskIds: [id(11)]}), 'RM_HOLD_REFRESH_REQUIRED');
});

test('explicit native writer routes admit ordinary controls and reject protected and mixed targets', async () => {
  const {holds} = setup(); await holds.refresh();
  const entries = [
    ['ga_roadmap_edit_tasks', target => edit(target)],
    ['ga_roadmap_set_daily_task', target => request({p_task_id: target, p_expected_updated_at: version, p_done: true, p_day_key: '2026-12-03'})],
    ['ga_roadmap_reset_daily_tasks', target => request({p_tasks: [{id: target, expected_updated_at: version}], p_day_key: '2026-12-03', p_timezone: 'Asia/Tokyo'})],
    ['roadmap_start_session', target => ({p_task_id: target, p_day_key: '2026-12-03', p_source: 'roadmap'})],
    ['roadmap_complete_session', target => ({p_task_id: target, p_day_key: '2026-12-03', p_source: 'roadmap', p_duration: 15, p_feedback: {}, p_verification: 'manual'})],
  ];
  for (const [name, args] of entries) {
    holds.assertProof(holds.assertRpc(name, args(id(11))));
    for (const target of [id(20), id(21), id(22), id(23), id(999)]) refusal(() => holds.assertRpc(name, args(target)), 'RM_HOLD_TARGET_PROTECTED');
  }
  const mixed = edit(); mixed.p_tasks.push({...mixed.p_tasks[0], id: id(20)});
  refusal(() => holds.assertRpc('ga_roadmap_edit_tasks', mixed), 'RM_HOLD_TARGET_PROTECTED');
});

test('creation and structure use explicit destination identity and reject opaque capture or protected descendants', async () => {
  const {holds} = setup(); await holds.refresh();
  const create = parent => request({p_payload: {kind: 'task', parent_id: parent, items: [{id: id(100), title: 'New task', tags: []}]}});
  holds.assertRpc('ga_roadmap_create_tasks', create(id(10))); holds.assertRpc('ga_roadmap_create_tasks', create(null));
  refusal(() => holds.assertRpc('ga_roadmap_create_tasks', create(id(20))), 'RM_HOLD_TARGET_PROTECTED');
  const capture = request({p_payload: {kind: 'capture', text: 'Shopping', items: [{id: id(100), title: 'New', tags: ['parked'], folder: 'Shopping'}]}});
  refusal(() => holds.assertRpc('ga_roadmap_create_tasks', capture), 'RM_HOLD_RPC_UNSUPPORTED');
  const structure = target => request({p_payload: {kind: 'move', tasks: [{id: target, expected_updated_at: version, label: 'Move', parent_id: null, position: 0}]}});
  holds.assertRpc('ga_roadmap_structure', structure(id(11)));
  refusal(() => holds.assertRpc('ga_roadmap_structure', structure(id(12))), 'RM_HOLD_TARGET_PROTECTED');
  const folder = structure(id(11)); folder.p_payload.folder = {id: id(101), title: 'New folder', parent_id: id(10), tags: []};
  folder.p_payload.tasks[0].parent_id = id(101); holds.assertRpc('ga_roadmap_structure', folder);
  folder.p_payload.folder.parent_id = id(20);
  refusal(() => holds.assertRpc('ga_roadmap_structure', folder), 'RM_HOLD_TARGET_PROTECTED');
});

test('log and comparison writers resolve both explicit and retained current targets', async () => {
  const {holds} = setup(); await holds.refresh();
  const log = (entryId, taskId) => request({p_entry_id: entryId, p_entry: {task_id: taskId, log_date: '2026-12-03', context: null, duration_minutes: 5, notes: null}});
  holds.assertRpc('ga_roadmap_add_log', log(id(100), id(11)));
  holds.assertRpc('ga_roadmap_add_log', log(id(100), null));
  refusal(() => holds.assertRpc('ga_roadmap_add_log', log(id(41), id(11))), 'RM_HOLD_TARGET_PROTECTED');
  refusal(() => holds.assertRpc('ga_roadmap_add_log', log(id(100), id(20))), 'RM_HOLD_TARGET_PROTECTED');
  const comparison = (comparisonId, itemId) => request({p_comparison_id: comparisonId, p_expected_updated_at: version, p_patch: {chosen_item: itemId}});
  holds.assertRpc('ga_roadmap_edit_comparison', comparison(id(60), id(70)));
  holds.assertRpc('ga_roadmap_preview_import', {p_comparison_id: id(60)});
  refusal(() => holds.assertRpc('ga_roadmap_edit_comparison', comparison(id(61), id(71))), 'RM_HOLD_TARGET_PROTECTED');
  refusal(() => holds.assertRpc('ga_roadmap_edit_comparison', comparison(id(60), id(71))), 'RM_HOLD_INDIRECT_TARGET_UNAVAILABLE');
  const imported = request({p_comparison_id: id(60), p_task_id: id(11), p_expected_revision: hash(2), p_document: {title: 'Product comparison', items: [{id: id(70), name: 'Product'}]}});
  holds.assertRpc('ga_roadmap_import_comparison', imported);
  imported.p_task_id = id(20);
  refusal(() => holds.assertRpc('ga_roadmap_import_comparison', imported), 'RM_HOLD_TARGET_PROTECTED');
  imported.p_task_id = id(11); imported.p_document.items[0].id = id(71);
  refusal(() => holds.assertRpc('ga_roadmap_import_comparison', imported), 'RM_HOLD_INDIRECT_TARGET_UNAVAILABLE');
});

test('unknown, shared and mirror routes and unexpected target-bearing RPC arguments are refused', async () => {
  const {holds} = setup(); await holds.refresh();
  for (const name of ['ga_roadmap_prepare_done', 'ga_roadmap_reconcile_done', 'ga_roadmap_done_recovery', 'akatsuki_publish',
    'ga_roadmap_shared_write', 'ga_roadmap_new_writer', 'rm_hold_apply']) refusal(() => holds.assertRpc(name, {}), 'RM_HOLD_RPC_UNSUPPORTED');
  refusal(() => holds.assertRpc('ga_roadmap_edit_tasks', {...edit(), p_task_id: id(20)}), 'RM_HOLD_RPC_UNSUPPORTED');
  const patch = edit(); patch.p_tasks[0].patch = {tags: ['wf']};
  refusal(() => holds.assertRpc('ga_roadmap_edit_tasks', patch), 'RM_HOLD_RPC_UNSUPPORTED');
  patch.p_tasks[0].patch = {parent_id: id(20)};
  refusal(() => holds.assertRpc('ga_roadmap_edit_tasks', patch), 'RM_HOLD_RPC_UNSUPPORTED');
});

test('retained completion review only reaches exact checked routes and never implies prepare or publication permission', () => {
  const {holds} = setup();
  holds.assertRecoveryRead('ga_roadmap_done_recovery', {});
  holds.assertRecoveryRead('ga_roadmap_reconcile_done', {p_request_id: id(90)});
  const saved = {version: 1, owner, requestId: id(90), taskId: id(999), suggestionId: null};
  const args = {p_request_id: saved.requestId, p_task_id: saved.taskId, p_suggestion_id: null};
  const accepted = holds.assertRecoveryRead('ga_roadmap_prepare_done', args, saved); holds.assertProof(accepted);
  refusal(() => holds.assertRecoveryRead('ga_roadmap_prepare_done', args), 'RM_HOLD_SAVED_REVIEW_REQUIRED');
  refusal(() => holds.assertRecoveryRead('ga_roadmap_prepare_done', args, {...saved, owner: other}), 'RM_HOLD_SAVED_REVIEW_REQUIRED');
  refusal(() => holds.assertRecoveryRead('ga_roadmap_prepare_done', {...args, p_task_id: id(11)}, saved), 'RM_HOLD_SAVED_REVIEW_REQUIRED');
  refusal(() => holds.assertRecoveryRead('ga_roadmap_reconcile_done', {...args}), 'RM_HOLD_RPC_UNSUPPORTED');
  refusal(() => holds.assertRecoveryRead('akatsuki_publish', {p: {task_id: id(999)}}, saved), 'RM_HOLD_RPC_UNSUPPORTED');
  holds.bind(other); holds.bind(owner);
  refusal(() => holds.assertProof(accepted), 'RM_HOLD_ACCOUNT_CHANGED');
});

test('actual native edit queue retains exact bytes on guard denial and ordinary edit still reaches checked transport', async () => {
  const storageMap = new Map([['offline-pack', 'preserve offline bytes'], ['rm-ak-pending-done', 'preserve unowned bytes']]);
  const storage = {get length() { return storageMap.size; }, key: i => [...storageMap.keys()][i] ?? null,
    getItem: key => storageMap.get(key) ?? null, setItem: (key, value) => storageMap.set(key, value), removeItem: key => storageMap.delete(key)};
  const {holds} = setup(); await holds.refresh(); let sent = 0;
  const edits = createTaskEdits({storage, requestId: () => id(90), client: {rpc: async (name, args) => {
    const checked = holds.assertRpc(name, args); sent++; holds.assertProof(checked);
    return {data: {request_id: args.p_request_id, replayed: false, tasks: [row(11, id(10), {title: args.p_tasks[0].patch.title, updated_at: '2026-12-03T00:00:01Z'})]}, error: null};
  }}});
  edits.bind(owner);
  const protectedEdit = edits.prepare([{id: id(20), expectedUpdatedAt: version, patch: {title: 'Retained attempted edit'}}]);
  const before = [...storageMap];
  await assert.rejects(() => edits.run(protectedEdit), error => error.code === 'RM_HOLD_TARGET_PROTECTED');
  assert.equal(sent, 0); assert.deepEqual([...storageMap], before); assert.deepEqual(edits.list(), [protectedEdit]);
  holds.invalidate('read-unavailable');
  await assert.rejects(() => edits.run(protectedEdit)); assert.deepEqual([...storageMap], before);
  await holds.refresh(); edits.discard(protectedEdit);
  const ordinary = edits.prepare([{id: id(11), expectedUpdatedAt: version, patch: {title: 'Ordinary updated'}}]);
  const confirmed = await edits.run(ordinary); assert.equal(sent, 1); assert.equal(edits.list().length, 1);
  edits.acknowledge(confirmed); assert.deepEqual(edits.list(), []);
  assert.equal(storageMap.get('offline-pack'), 'preserve offline bytes'); assert.equal(storageMap.get('rm-ak-pending-done'), 'preserve unowned bytes');
});

test('subscriptions observe invalidation and cannot keep another listener from receiving updates', async () => {
  const {holds} = setup(); let changes = 0;
  holds.subscribe(() => { throw Error('UI observer failed'); });
  const unsubscribe = holds.subscribe(() => { changes++; });
  await holds.refresh(); assert.equal(changes, 2);
  unsubscribe(); holds.invalidate('view-changed'); assert.equal(changes, 2);
});
