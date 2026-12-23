// Unit test for the goal roads layout. Run: node --experimental-strip-types scripts/harness/crossing.test.mjs
import assert from 'node:assert/strict'
import { copiesOf, defaultPick, goalsOf, layoutRoads, linksFor, orderLanes, roadStops, webUrl } from '../../src/lib/crossing.ts'

const stop = (key) => ({ key, title: key, tasks: [] })
const road = (s) => s.split(' ').filter(Boolean).map(stop)

/** Roads may only meet at a crossing node, and every stop is drawn once. */
function check(roads) {
  const { nodes, rows, at } = layoutRoads(roads)
  const n = roads.length
  roads.forEach((r, i) => assert.deepEqual(nodes.filter((x) => x.roads.includes(i)).map((x) => x.title), r.map((s) => s.key), `order of road ${i}`))
  for (let row = 0; row <= rows; row++) for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
    const node = nodes.find((x) => x.row === row && x.roads.length === 2 && x.roads.includes(a) && x.roads.includes(b))
    assert.equal(at[a][row] === at[b][row], !!node, `roads ${a},${b} meet only at a crossing (row ${row})`)
    if (row === rows) continue
    const before = Math.sign(at[a][row] - at[b][row]), after = Math.sign(at[a][row + 1] - at[b][row + 1])
    assert.ok(before || after, `roads ${a},${b} never run on top of each other (row ${row})`)
    if (before && after) assert.equal(before, after, `roads ${a},${b} do not cross between rows ${row} and ${row + 1}`)
  }
  return nodes
}

const two = check([road('a x b'), road('c d x')])
assert.equal(two.filter((x) => x.roads.length === 2).length, 1)
assert.equal(check([road('s t u v'), road('s t u v')]).filter((x) => x.roads.length === 2).length, 4)
check([road('x y'), road('y x')])                                   // opposite order: no deadlock
assert.equal(check([road('x a'), road('b c'), road('d x')]).filter((x) => x.roads.length === 2).length, 0)   // not neighbours
check([road('x'), road('x'), road('x')])
check([road('a'), road('')])

let seed = 7
const rnd = (k) => (seed = (seed * 48271) % 2147483647) % k
for (let t = 0; t < 4000; t++) {
  check(Array.from({ length: 1 + rnd(4) }, () => road([...new Set(Array.from({ length: rnd(8) }, () => 'k' + rnd(9)))].join(' '))))
}

let id = 0
const row = (title, parent_id, kind = 'task', extra = {}) => ({ id: 'r' + ++id, parent_id, title, kind, done: false, position: id, tags: [], ...extra })
const A = row('Languages', null, 'group'), B = row('Quick study', null, 'group'), C = row('Food', null, 'group'), C2 = row('Food ', null, 'group')
const tree = [A, B, C, C2, row('Drill', A.id), row('Shared one', A.id), row('shared one ', B.id), row('Cook', C.id), row('Cook', C2.id), row('Shop', C2.id), row('Old', A.id, 'task', { done: true }), row('Gone', A.id, 'task', { tags: ['parked'] })]
const goals = goalsOf(tree)
assert.deepEqual(goals.map((g) => g.name), ['Languages', 'Quick study', 'Food'])
assert.deepEqual(goals[2].stops.map((s) => [s.key, s.tasks.length]), [['cook', 2], ['shop', 1]])
assert.deepEqual(defaultPick(goals).slice(0, 2).sort(), ['languages', 'quick study'])
assert.deepEqual(orderLanes([goals[0], goals[2], goals[1]]).map((g) => g.key).indexOf('food') !== 1, true)
assert.deepEqual(roadStops(goals[0], goals, new Set()).stops.map((s) => s.key), ['drill', 'shared one'])
console.log('crossing: all checks passed')

// launch links and copies
{
  const f = row('F1', null, 'group'), g = row('F2', null, 'group')
  const a = row('App study', f.id), b = row(' app study', g.id), c = row('Other', g.id), w = row('App study', g.id, 'task', { tags: ['wf'] })
  const rows = [f, g, a, b, c, w]
  const link = (id, task_id, url, position = 0) => ({ id, task_id, url, position, label: id, kind: 'web', created_at: '' })
  const res = [link('one', a.id, 'https://x.io/App/'), link('two', a.id, 'https://x.io/App/index.html', 1), link('three', a.id, 'https://x.io/App/#', 2), link('pc', a.id, 'http://localhost:5180/', 3)]
  assert.deepEqual(copiesOf(rows, a.id).map((t) => t.id), [a.id, b.id])
  assert.deepEqual(copiesOf(rows, w.id).map((t) => t.id), [w.id])            // a Weekly Focus mirror ticks only itself
  assert.deepEqual(copiesOf(rows, 'gone'), [])
  assert.deepEqual(linksFor([a], rows, res).links.map((l) => l.id), ['one', 'pc'])
  assert.deepEqual(linksFor([a], rows, res, true), { links: [res[0]], borrowed: false })
  assert.equal(linksFor([b], rows, res).borrowed, true)
  assert.deepEqual(linksFor([c], rows, res), { links: [], borrowed: false })
}

// a web address typed without https:// gets one; everything else stays as typed
{
  for (const [typed, url] of [
    ['www.nhk.or.jp', 'https://www.nhk.or.jp'], [' celeritas7.github.io/App/?a=b.c#x ', 'https://celeritas7.github.io/App/?a=b.c#x'],
    ['example.com:8080/x', 'https://example.com:8080/x'], ['example.com?q=1', 'https://example.com?q=1'], ['例え.jp/本', 'https://例え.jp/本'],
    ['localhost:5173/x', 'http://localhost:5173/x'], ['192.168.0.4', 'http://192.168.0.4'],
  ]) assert.equal(webUrl(typed), url)
  for (const same of ['https://a.com/x', 'HTTP://a.com', 'app://a.b/c', 'shortcuts://run-shortcut?name=a.b', 'mailto:me@a.com', 'me@a.com', 'tel:123', 'anki', 'my note.txt here', '/local/path.html', '']) assert.equal(webUrl(same), same)
}
