// Unit test for the goal roads layout. Run: node --experimental-strip-types scripts/harness/crossing.test.mjs
import assert from 'node:assert/strict'
import { defaultPick, goalsOf, layoutRoads, orderLanes, roadStops } from '../../src/lib/crossing.ts'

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
