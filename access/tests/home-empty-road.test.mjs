import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { roadGeometry, workCap, ROAD_ROW_H, ROAD_XMID } from '../../src/features/home/road.ts'

test('zero eligible Home stops renders finite empty geometry for every pacing cap', () => {
  for (const hour of [0, 6, 12, 19, 21, 23]) {
    const geo = roadGeometry(0, workCap(hour))
    assert.deepEqual(geo, { dOpen: '', dClosed: '', H: 0, xs: [], cap: 0, boundaryY: 0 })
    for (const value of Object.values(geo)) {
      if (typeof value === 'number') assert.ok(Number.isFinite(value))
    }
  }
  assert.deepEqual(roadGeometry(-1, 4), { dOpen: '', dClosed: '', H: 0, xs: [], cap: 0, boundaryY: 0 })
})

test('normal one-stop and paced multi-stop roads preserve their existing shape', () => {
  const one = roadGeometry(1, 6)
  assert.equal(one.H, ROAD_ROW_H)
  assert.equal(one.xs.length, 1)
  assert.equal(one.cap, 1)
  assert.equal(one.dClosed, '')
  assert.match(one.dOpen, /^M /)
  const many = roadGeometry(9, 4)
  assert.equal(many.H, 9 * ROAD_ROW_H)
  assert.equal(many.cap, 4)
  assert.equal(many.boundaryY, 4 * ROAD_ROW_H)
  assert.equal(many.xs.length, 9)
  assert.ok(many.xs.every(x => Number.isFinite(x) && Math.abs(x - ROAD_XMID) <= 22))
  assert.match(many.dOpen, /^M /)
  assert.match(many.dClosed, /^M /)
  for (const path of [one.dOpen, many.dOpen, many.dClosed]) assert.doesNotMatch(path, /(?:NaN|undefined|Infinity)/)
})

test('Home keeps original empty-road message and never mounts the SVG without open stops', async () => {
  const source = await readFile(new URL('../../src/features/home/HomeView.tsx', import.meta.url), 'utf8')
  assert.match(source, /const geo = roadGeometry\(stops\.length, clearedOnRoad \+ workCap\(hour\)\)/)
  assert.match(source, /openOnRoad === 0 && \(/)
  assert.match(source, /All clear on this road/)
  assert.match(source, /openOnRoad > 0 && \(\s*<div className="rows home-rows road">/)
  assert.match(source, /<PlanCards \/>/)
  assert.match(source, /<TodaysLog \/>/)
})
