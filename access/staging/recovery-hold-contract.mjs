// RM-A4D2D disposable/staging presentation guard. This is not server authority.
// No storage, browser globals, private recovery evidence, or activation mechanism.
export const holdStates = Object.freeze(['held', 'unresolved', 'conflict', 'paired-review-required']);
const mirrorTags = new Set(['wf', 'orphaned', 'wf-orphan']);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const digest = /^[0-9a-f]{64}$/;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value) &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));
const id = value => typeof value === 'string' && uuid.test(value);
const own = (value, key) => Object.hasOwn(value, key);
const keys = (value, required, optional = []) => object(value) &&
  required.every(key => own(value, key)) && Object.keys(value).every(key => [...required, ...optional].includes(key));
const stamp = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
const day = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
const text = value => typeof value === 'string' && value.trim().length > 0;
const tags = value => Array.isArray(value) && value.length <= 32 && new Set(value).size === value.length &&
  value.every(tag => text(tag) && !mirrorTags.has(tag));
const freeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
};
function fail(code, message = 'Recovery review is required. The original request stays saved.') {
  const error = Error(message);
  error.code = code;
  throw error;
}
function requireValue(condition, code = 'RM_HOLD_TARGET_UNAVAILABLE') { if (!condition) fail(code); }
// Reject exotic values/getters/prototypes instead of executing them while copying.
function clone(value, depth = 0, seen = new Set()) {
  requireValue(depth <= 32, 'RM_HOLD_VIEW_INVALID');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') { requireValue(Number.isFinite(value), 'RM_HOLD_VIEW_INVALID'); return value; }
  requireValue((Array.isArray(value) || object(value)) && !seen.has(value), 'RM_HOLD_VIEW_INVALID');
  seen.add(value);
  const descriptors = Object.getOwnPropertyDescriptors(value);
  const out = Array.isArray(value) ? [] : {};
  for (const key of Object.keys(value)) {
    requireValue(!['__proto__', 'constructor', 'prototype'].includes(key) && own(descriptors[key], 'value'), 'RM_HOLD_VIEW_INVALID');
    out[key] = clone(descriptors[key].value, depth + 1, seen);
  }
  seen.delete(value);
  return out;
}
const canonical = value => JSON.stringify(value, (_key, item) => object(item)
  ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);

/** Accept only the current owner-only public RPC shape; never private evidence. */
export function parseHoldProjection(value, owner) {
  requireValue(id(owner), 'RM_HOLD_PROJECTION_INVALID');
  const projection = clone(value);
  requireValue(keys(projection, ['owner_id', 'qualified', 'revision', 'records']) &&
    projection.owner_id === owner && projection.qualified === false &&
    typeof projection.revision === 'string' && digest.test(projection.revision) &&
    Array.isArray(projection.records), 'RM_HOLD_PROJECTION_INVALID');
  const seen = new Set();
  for (const row of projection.records) {
    requireValue(keys(row, ['task_id', 'state', 'row_digest']) && id(row.task_id) &&
      holdStates.includes(row.state) && typeof row.row_digest === 'string' && digest.test(row.row_digest) &&
      !seen.has(row.task_id), 'RM_HOLD_PROJECTION_INVALID');
    seen.add(row.task_id);
  }
  // Sorting is for comparisons/export; revisions are opaque, never ordered.
  projection.records.sort((a, b) => a.task_id.localeCompare(b.task_id));
  return freeze(projection);
}

function parseView(value, owner) {
  const view = clone(value);
  requireValue(keys(view, ['tasks'], ['resources', 'log', 'sessions', 'comparisons', 'comparisonItems']) &&
    Array.isArray(view.tasks), 'RM_HOLD_VIEW_INVALID');
  const maps = {};
  for (const name of ['tasks', 'resources', 'log', 'sessions', 'comparisons', 'comparisonItems']) {
    if (!own(view, name)) continue;
    requireValue(Array.isArray(view[name]), 'RM_HOLD_VIEW_INVALID');
    const map = new Map();
    for (const row of view[name]) {
      requireValue(object(row) && id(row.id) && !map.has(row.id) &&
        (!own(row, 'user_id') || row.user_id === owner), 'RM_HOLD_VIEW_INVALID');
      if (name === 'tasks') requireValue(own(row, 'parent_id') && (row.parent_id === null || id(row.parent_id)) &&
        typeof row.title === 'string' && ['task', 'group'].includes(row.kind) &&
        Array.isArray(row.tags) && row.tags.every(tag => typeof tag === 'string'), 'RM_HOLD_VIEW_INVALID');
      else if (name === 'comparisonItems') requireValue(id(row.comparison_id), 'RM_HOLD_VIEW_INVALID');
      else requireValue(own(row, 'task_id') && (id(row.task_id) || name !== 'resources' && row.task_id === null), 'RM_HOLD_VIEW_INVALID');
      map.set(row.id, row);
    }
    view[name].sort((a, b) => a.id.localeCompare(b.id));
    maps[name] = map;
  }
  // A complete current tree cannot omit parents, contain cycles, or include a
  // child under an ordinary task. Absent related tasks are not guessed later.
  for (const row of maps.tasks.values()) {
    const visited = new Set([row.id]);
    let parent = row.parent_id;
    while (parent !== null) {
      const ancestor = maps.tasks.get(parent);
      requireValue(ancestor && ancestor.kind === 'group' && !visited.has(parent), 'RM_HOLD_VIEW_INVALID');
      visited.add(parent); parent = ancestor.parent_id;
    }
  }
  return {view: freeze(view), maps, fingerprint: canonical(view)};
}

/**
 * setView accepts only a complete read captured with context() before the read.
 * Rows may omit user_id because the existing native reads omit it; the caller
 * must reject stale/foreign read contexts before publishing the view. Explicit
 * foreign owners are rejected here as a second check. Optional lists contain
 * verified loaded rows, not necessarily complete histories. Only present rows
 * resolve indirect references; omission or absence supplies no such proof.
 */
export function createRecoveryHolds({client, online = () => true}) {
  requireValue(client && typeof client.rpc === 'function' && typeof online === 'function', 'RM_HOLD_CLIENT_INVALID');
  let owner = null, epoch = 0, viewGeneration = 0, refreshGeneration = 0;
  let currentView = null, projection = null, status = 'signed-out', reason = 'signed-out';
  let cached = null;
  const listeners = new Set(), proofs = new WeakSet(), revisions = new Map();
  const isOnline = () => { try { return online() === true; } catch { return false; } };
  const notify = () => {
    cached = null;
    // A subscriber cannot prevent invalidation or another subscriber update.
    for (const listener of listeners) { try { listener(); } catch { /* UI observer only. */ } }
  };
  const context = () => freeze({owner, epoch});
  function assertContext(actor) {
    requireValue(owner !== null && object(actor) && actor.owner === owner && actor.epoch === epoch, 'RM_HOLD_ACCOUNT_CHANGED');
  }
  function invalidate(nextReason = 'invalidated') {
    refreshGeneration++;
    projection = null; status = owner === null ? 'signed-out' : 'unavailable';
    reason = typeof nextReason === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(nextReason) ? nextReason : 'invalidated';
    notify(); return snapshot();
  }
  function ensureOnline() {
    if (!isOnline()) {
      if (reason !== 'offline' || projection !== null) invalidate('offline');
      fail('RM_HOLD_OFFLINE', 'Connect and refresh recovery holds before continuing.');
    }
  }
  function snapshot() {
    if (!isOnline() && owner !== null && reason !== 'offline') invalidate('offline');
    if (!cached) {
      const counts = Object.fromEntries(holdStates.map(state => [state, 0]));
      if (status === 'ready') for (const row of projection.records) counts[row.state]++;
      counts.protected = status === 'ready' ? projection.records.length : 0;
      counts.total = status === 'ready' ? currentView.maps.tasks.size : 0;
      counts.ordinary = counts.total - counts.protected;
      cached = freeze({status, owner, epoch, viewGeneration, refreshGeneration, projection, counts, reason, qualified: false});
    }
    return cached;
  }
  function bind(next) {
    requireValue(next === null || id(next), 'RM_HOLD_ACCOUNT_INVALID');
    if (next !== owner) {
      owner = next; epoch++; viewGeneration++; refreshGeneration++;
      currentView = null; projection = null; revisions.clear();
      status = next === null ? 'signed-out' : 'unavailable'; reason = next === null ? 'signed-out' : 'view-required';
      notify();
    }
    return context();
  }
  function setView(actor, value) {
    assertContext(actor);
    let parsed;
    try { parsed = parseView(value, owner); }
    catch (error) { currentView = null; viewGeneration++; invalidate('invalid-view'); throw error; }
    if (parsed.fingerprint !== currentView?.fingerprint) {
      currentView = parsed; viewGeneration++; invalidate('view-changed');
    }
    return snapshot();
  }
  async function refresh() {
    if (owner === null) return snapshot();
    try { ensureOnline(); } catch { return snapshot(); }
    const actor = context(), viewAtStart = viewGeneration, refreshAtStart = ++refreshGeneration;
    status = 'loading'; reason = 'refreshing'; projection = null; notify();
    const current = () => actor.owner === owner && actor.epoch === epoch &&
      viewAtStart === viewGeneration && refreshAtStart === refreshGeneration;
    try {
      const reply = await client.rpc('ga_roadmap_recovery_hold_projection', {});
      if (!current()) return snapshot();
      ensureOnline();
      requireValue(object(reply) && !reply.error && own(reply, 'data'), 'RM_HOLD_READ_FAILED');
      const next = parseHoldProjection(reply.data, owner);
      requireValue(currentView !== null, 'RM_HOLD_VIEW_REQUIRED');
      const protectedIds = new Set(next.records.map(row => row.task_id));
      requireValue(next.records.every(row => currentView.maps.tasks.has(row.task_id)) &&
        [...currentView.maps.tasks.values()].every(row => !row.tags.some(tag => mirrorTags.has(tag)) || protectedIds.has(row.id)),
      'RM_HOLD_VIEW_MISMATCH');
      const contents = canonical(next.records), previous = revisions.get(next.revision);
      requireValue(previous === undefined || previous === contents, 'RM_HOLD_REVISION_CONFLICT');
      revisions.set(next.revision, contents);
      // Bound memory without turning a revision into a monotonic sequence.
      if (revisions.size > 64) revisions.delete(revisions.keys().next().value);
      projection = next; status = 'ready'; reason = 'current'; notify();
    } catch (error) {
      if (current()) invalidate(error?.code === 'RM_HOLD_OFFLINE' ? 'offline' :
        error?.code === 'RM_HOLD_VIEW_REQUIRED' ? 'view-required' :
        error?.code === 'RM_HOLD_VIEW_MISMATCH' ? 'view-mismatch' :
        error?.code === 'RM_HOLD_REVISION_CONFLICT' ? 'revision-conflict' : 'read-unavailable');
    }
    return snapshot();
  }
  function ready() {
    assertContext(context()); ensureOnline();
    requireValue(status === 'ready' && projection !== null && currentView !== null, 'RM_HOLD_REFRESH_REQUIRED',
      'Refresh current recovery holds before continuing.');
  }
  function proof(mode = 'native') {
    const result = freeze({owner, epoch, viewGeneration, refreshGeneration, revision: projection?.revision ?? null, mode});
    proofs.add(result); return result;
  }
  function assertProof(value) {
    assertContext(value); ensureOnline();
    requireValue(proofs.has(value), 'RM_HOLD_PROOF_INVALID');
    if (value.mode === 'native') {
      ready();
      requireValue(value.viewGeneration === viewGeneration && value.refreshGeneration === refreshGeneration &&
        value.revision === projection.revision, 'RM_HOLD_STALE_RESPONSE');
    }
  }
  function task(taskId) {
    requireValue(id(taskId), 'RM_HOLD_TARGET_UNAVAILABLE');
    const row = currentView.maps.tasks.get(taskId);
    requireValue(row && !projection.records.some(record => record.task_id === taskId) &&
      !row.tags.some(tag => mirrorTags.has(tag)), 'RM_HOLD_TARGET_PROTECTED');
    return row;
  }
  function destination(taskId) {
    if (taskId === null) return;
    let row = task(taskId);
    requireValue(row.kind === 'group', 'RM_HOLD_DESTINATION_UNAVAILABLE');
    while (row.parent_id !== null) row = task(row.parent_id);
  }
  function indirectTarget(kind, targetId) {
    const name = {'resource': 'resources', 'log': 'log', 'session': 'sessions', 'comparison': 'comparisons', 'comparison-item': 'comparisonItems'}[kind];
    requireValue(name && id(targetId), 'RM_HOLD_INDIRECT_TARGET_UNAVAILABLE');
    const row = currentView.maps[name]?.get(targetId);
    requireValue(row, 'RM_HOLD_INDIRECT_TARGET_UNAVAILABLE');
    if (kind === 'comparison-item') return indirectTarget('comparison', row.comparison_id);
    if (row.task_id !== null) task(row.task_id);
    return row;
  }
  function assertIntent(intent) {
    ready();
    requireValue(keys(intent, ['taskIds'], ['descendants', 'destinationId', 'indirect']) &&
      Array.isArray(intent.taskIds) && intent.taskIds.every(id) && new Set(intent.taskIds).size === intent.taskIds.length &&
      (!own(intent, 'descendants') || typeof intent.descendants === 'boolean') &&
      (!own(intent, 'destinationId') || intent.destinationId === null || id(intent.destinationId)) &&
      (!own(intent, 'indirect') || Array.isArray(intent.indirect)), 'RM_HOLD_INTENT_INVALID');
    requireValue(intent.taskIds.length > 0 || own(intent, 'destinationId') || intent.indirect?.length > 0, 'RM_HOLD_INTENT_INVALID');
    const selected = new Set(intent.taskIds);
    for (const taskId of selected) task(taskId);
    if (intent.descendants) {
      let changed = true;
      while (changed) {
        changed = false;
        for (const row of currentView.maps.tasks.values()) if (selected.has(row.parent_id) && !selected.has(row.id)) {
          task(row.id); selected.add(row.id); changed = true;
        }
      }
    }
    if (own(intent, 'destinationId')) destination(intent.destinationId);
    for (const reference of intent.indirect ?? []) {
      requireValue(keys(reference, ['kind', 'id']), 'RM_HOLD_INDIRECT_TARGET_UNAVAILABLE');
      indirectTarget(reference.kind, reference.id);
    }
    return proof();
  }
  function request(args, required, optional = []) {
    requireValue(keys(args, required, optional), 'RM_HOLD_RPC_UNSUPPORTED');
    if (own(args, 'p_request_id')) requireValue(id(args.p_request_id), 'RM_HOLD_RPC_UNSUPPORTED');
  }
  function expected(targetId, value) {
    const row = task(targetId);
    requireValue(stamp(value), 'RM_HOLD_RPC_UNSUPPORTED');
    // A stale version remains for the original contract/server to reject or
    // reconcile as an exact retained retry; it never supplies hold permission.
    return row;
  }
  function assertRecoveryRead(name, args, savedIntent) {
    assertContext(context()); ensureOnline();
    if (name === 'ga_roadmap_done_recovery') request(args, []);
    else if (name === 'ga_roadmap_reconcile_done') request(args, ['p_request_id']);
    else if (name === 'ga_roadmap_prepare_done') {
      request(args, ['p_task_id', 'p_request_id', 'p_suggestion_id']);
      requireValue(object(savedIntent) && savedIntent.version === 1 && savedIntent.owner === owner &&
        id(savedIntent.requestId) && id(savedIntent.taskId) &&
        (savedIntent.suggestionId === null || typeof savedIntent.suggestionId === 'string') &&
        args.p_request_id === savedIntent.requestId && args.p_task_id === savedIntent.taskId &&
        args.p_suggestion_id === savedIntent.suggestionId, 'RM_HOLD_SAVED_REVIEW_REQUIRED');
      // The caller supplies the existing completion controller's list() entry;
      // that controller checks its exact persisted slot again before transport.
    }
    else fail('RM_HOLD_RPC_UNSUPPORTED');
    // This permits only calling the original checked reconciliation endpoint.
    // It does not infer task ownership, completion, or publication permission.
    return proof('recovery-review');
  }
  function assertRpc(name, args) {
    if (name === 'ga_roadmap_recovery_hold_projection') {
      assertContext(context()); ensureOnline(); request(args, []); return proof('projection-read');
    }
    ready();
    if (name === 'ga_roadmap_edit_tasks') {
      request(args, ['p_tasks', 'p_request_id']);
      requireValue(Array.isArray(args.p_tasks) && args.p_tasks.length > 0 && args.p_tasks.length <= 100, 'RM_HOLD_RPC_UNSUPPORTED');
      for (const entry of args.p_tasks) {
        requireValue(keys(entry, ['id', 'expected_updated_at', 'patch']) && keys(entry.patch, [], ['title', 'tags', 'expanded']) &&
          Object.keys(entry.patch).length > 0 && (!own(entry.patch, 'title') || text(entry.patch.title)) &&
          (!own(entry.patch, 'tags') || tags(entry.patch.tags)) && (!own(entry.patch, 'expanded') || typeof entry.patch.expanded === 'boolean'), 'RM_HOLD_RPC_UNSUPPORTED');
        expected(entry.id, entry.expected_updated_at);
      }
      return assertIntent({taskIds: args.p_tasks.map(entry => entry.id)});
    }
    if (name === 'ga_roadmap_set_daily_task') {
      request(args, ['p_task_id', 'p_expected_updated_at', 'p_done', 'p_day_key', 'p_request_id']);
      requireValue(typeof args.p_done === 'boolean' && day(args.p_day_key), 'RM_HOLD_RPC_UNSUPPORTED');
      expected(args.p_task_id, args.p_expected_updated_at); return assertIntent({taskIds: [args.p_task_id]});
    }
    if (name === 'ga_roadmap_reset_daily_tasks') {
      request(args, ['p_tasks', 'p_day_key', 'p_timezone', 'p_request_id']);
      requireValue(day(args.p_day_key) && text(args.p_timezone) && Array.isArray(args.p_tasks) &&
        args.p_tasks.length > 0 && args.p_tasks.length <= 100, 'RM_HOLD_RPC_UNSUPPORTED');
      for (const entry of args.p_tasks) { requireValue(keys(entry, ['id', 'expected_updated_at']), 'RM_HOLD_RPC_UNSUPPORTED'); expected(entry.id, entry.expected_updated_at); }
      return assertIntent({taskIds: args.p_tasks.map(entry => entry.id)});
    }
    if (name === 'roadmap_start_session' || name === 'roadmap_complete_session') {
      request(args, ['p_task_id', 'p_day_key', 'p_source', ...(name === 'roadmap_complete_session' ? ['p_duration', 'p_feedback', 'p_verification'] : [])]);
      requireValue(day(args.p_day_key) && args.p_source === 'roadmap', 'RM_HOLD_RPC_UNSUPPORTED');
      if (name === 'roadmap_complete_session') requireValue(Number.isInteger(args.p_duration) && args.p_duration > 0 &&
        keys(args.p_feedback, []) && args.p_verification === 'manual', 'RM_HOLD_RPC_UNSUPPORTED');
      return assertIntent({taskIds: [args.p_task_id]});
    }
    if (name === 'ga_roadmap_create_tasks') {
      request(args, ['p_payload', 'p_request_id']);
      const payload = args.p_payload;
      // Capture resolves named folders on the server. There is no explicit
      // current destination proof, so this phase cannot admit that route.
      requireValue(keys(payload, ['kind', 'parent_id', 'items']) && payload.kind === 'task' &&
        Array.isArray(payload.items) && payload.items.length === 1, 'RM_HOLD_RPC_UNSUPPORTED');
      destination(payload.parent_id);
      for (const entry of payload.items) {
        requireValue(keys(entry, ['id', 'title', 'tags']) && id(entry.id) && text(entry.title) && tags(entry.tags), 'RM_HOLD_RPC_UNSUPPORTED');
        if (currentView.maps.tasks.has(entry.id)) task(entry.id);
      }
      return proof();
    }
    if (name === 'ga_roadmap_structure') {
      request(args, ['p_payload', 'p_request_id']);
      const payload = args.p_payload;
      requireValue(keys(payload, ['kind', 'tasks'], ['folder']) && ['move', 'delete'].includes(payload.kind) &&
        Array.isArray(payload.tasks) && payload.tasks.length <= 100 && (payload.tasks.length > 0 || own(payload, 'folder')), 'RM_HOLD_RPC_UNSUPPORTED');
      const folder = payload.folder;
      if (own(payload, 'folder')) {
        requireValue(payload.kind === 'move' && keys(folder, ['id', 'title', 'parent_id', 'tags']) && id(folder.id) &&
          text(folder.title) && tags(folder.tags), 'RM_HOLD_RPC_UNSUPPORTED');
        destination(folder.parent_id);
        if (currentView.maps.tasks.has(folder.id)) destination(folder.id);
      }
      for (const entry of payload.tasks) {
        requireValue(keys(entry, ['id', 'expected_updated_at', 'label', ...(payload.kind === 'move' ? ['parent_id', 'position'] : [])]) &&
          typeof entry.label === 'string' && (!folder || entry.id !== folder.id), 'RM_HOLD_RPC_UNSUPPORTED');
        expected(entry.id, entry.expected_updated_at);
        if (payload.kind === 'move') {
          requireValue(Number.isInteger(entry.position) && entry.position >= 0, 'RM_HOLD_RPC_UNSUPPORTED');
          if (!folder || entry.parent_id !== folder.id) destination(entry.parent_id);
        }
      }
      if (payload.tasks.length) assertIntent({taskIds: payload.tasks.map(entry => entry.id), descendants: true});
      return proof();
    }
    if (name === 'ga_roadmap_add_log') {
      request(args, ['p_entry_id', 'p_entry', 'p_request_id']);
      const entry = args.p_entry;
      requireValue(id(args.p_entry_id) && keys(entry, ['task_id', 'log_date', 'context', 'duration_minutes', 'notes']) &&
        (entry.task_id === null || id(entry.task_id)) && day(entry.log_date) &&
        (entry.context === null || typeof entry.context === 'string') && (entry.notes === null || typeof entry.notes === 'string') &&
        Number.isInteger(entry.duration_minutes) && entry.duration_minutes >= 1 && entry.duration_minutes <= 1440 && currentView.maps.log,
      'RM_HOLD_RPC_UNSUPPORTED');
      if (entry.task_id !== null) task(entry.task_id);
      if (currentView.maps.log.has(args.p_entry_id)) indirectTarget('log', args.p_entry_id);
      return proof();
    }
    if (name === 'ga_roadmap_edit_comparison' || name === 'ga_roadmap_preview_import') {
      request(args, name === 'ga_roadmap_edit_comparison' ? ['p_comparison_id', 'p_expected_updated_at', 'p_patch', 'p_request_id'] : ['p_comparison_id']);
      indirectTarget('comparison', args.p_comparison_id);
      if (name === 'ga_roadmap_edit_comparison') {
        const patch = args.p_patch;
        requireValue(stamp(args.p_expected_updated_at) && keys(patch, [], ['weights', 'chosen_item']) && Object.keys(patch).length > 0,
          'RM_HOLD_RPC_UNSUPPORTED');
        if (own(patch, 'weights')) requireValue(object(patch.weights) && Object.values(patch.weights).every(value => typeof value === 'number' && Number.isFinite(value)), 'RM_HOLD_RPC_UNSUPPORTED');
        if (own(patch, 'chosen_item') && patch.chosen_item !== null) {
          const selected = currentView.maps.comparisonItems?.get(patch.chosen_item);
          requireValue(selected?.comparison_id === args.p_comparison_id, 'RM_HOLD_INDIRECT_TARGET_UNAVAILABLE');
          indirectTarget('comparison-item', patch.chosen_item);
        }
      }
      return proof();
    }
    if (name === 'ga_roadmap_import_comparison') {
      request(args, ['p_comparison_id', 'p_task_id', 'p_expected_revision', 'p_document', 'p_request_id']);
      requireValue(id(args.p_comparison_id) && (args.p_task_id === null || id(args.p_task_id)) && currentView.maps.comparisons &&
        currentView.maps.comparisonItems && (args.p_expected_revision === null || typeof args.p_expected_revision === 'string' && digest.test(args.p_expected_revision)), 'RM_HOLD_RPC_UNSUPPORTED');
      const previous = currentView.maps.comparisons.get(args.p_comparison_id);
      if (previous) indirectTarget('comparison', args.p_comparison_id);
      else requireValue(args.p_expected_revision === null && args.p_task_id !== null, 'RM_HOLD_INDIRECT_TARGET_UNAVAILABLE');
      if (args.p_task_id !== null) task(args.p_task_id);
      const document = args.p_document;
      requireValue(keys(document, ['title', 'items'], ['need', 'source', 'notes', 'clear_missing_choice']) && text(document.title) &&
        Array.isArray(document.items) && document.items.length > 0 && document.items.length <= 100, 'RM_HOLD_RPC_UNSUPPORTED');
      const productIds = new Set();
      for (const item of document.items) {
        requireValue(object(item) && id(item.id) && text(item.name) && !productIds.has(item.id) &&
          Object.keys(item).every(key => ['id', 'name', 'price', 'quality', 'life_years', 'warranty_months', 'rating', 'review_count',
            'brand', 'model', 'image_url', 'url', 'shop', 'currency', 'size', 'notes', 'pros', 'cons', 'extra'].includes(key)), 'RM_HOLD_RPC_UNSUPPORTED');
        productIds.add(item.id);
        const existing = currentView.maps.comparisonItems.get(item.id);
        if (existing) {
          requireValue(existing.comparison_id === args.p_comparison_id, 'RM_HOLD_INDIRECT_TARGET_UNAVAILABLE');
          indirectTarget('comparison-item', item.id);
        }
      }
      return proof();
    }
    fail('RM_HOLD_RPC_UNSUPPORTED', 'This route needs a checked recovery review. The original request stays saved.');
  }
  return Object.freeze({bind, context, assertContext, setView, refresh, invalidate, snapshot, assertIntent, assertRpc, assertRecoveryRead, assertProof,
    subscribe(listener) { requireValue(typeof listener === 'function', 'RM_HOLD_LISTENER_INVALID'); listeners.add(listener); return () => { listeners.delete(listener); }; },
    label(taskId) { return status === 'ready' && isOnline() && id(taskId) ? currentView.maps.tasks.get(taskId)?.title ?? null : null; },
    exportInventory() { ready(); return parseHoldProjection(projection, owner); },
  });
}
