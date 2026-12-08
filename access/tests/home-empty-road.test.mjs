import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {roadGeometry as originalGeometry,workCap,ROAD_ROW_H,ROAD_XMID} from '../../src/features/home/road.ts'
import {renderEmptyHomeRoad,roadSourceBlob} from '../remaining-writers/empty-home/prepare.mjs'

const roadPath=new URL('../../src/features/home/road.ts',import.meta.url)
const original=await readFile(roadPath,'utf8')
const rendered=renderEmptyHomeRoad(original)
const temporary=await mkdtemp(join(tmpdir(),'rm-home-empty-'))
await writeFile(join(temporary,'road.ts'),rendered)
const {roadGeometry}=await import(pathToFileURL(join(temporary,'road.ts')).href)

test('original empty-stop road reproduces the confirmed undefined-coordinate crash',()=>{
 assert.throws(()=>originalGeometry(0,workCap(12)),TypeError)
})

test('candidate has finite, canonical geometry at zero eligible stops across all road views and dayparts',()=>{
 for(const hour of [0,6,12,19,21,23]){
  const g=roadGeometry(0,workCap(hour))
  assert.deepEqual(g,{dOpen:'',dClosed:'',H:0,xs:[],cap:0,boundaryY:0})
 }
 assert.deepEqual(roadGeometry(-1,6),{dOpen:'',dClosed:'',H:0,xs:[],cap:0,boundaryY:0})
})

test('nonempty geometry unchanged exactly, including capped barrier and one stop',()=>{
 for(const [n,cap] of [[1,6],[2,6],[9,4],[9,1],[3,0]]){
  const expected=originalGeometry(n,cap),actual=roadGeometry(n,cap)
  assert.deepEqual(actual,expected)
  assert.equal(actual.H,n*ROAD_ROW_H)
  assert.ok(actual.xs.every(x=>Number.isFinite(x)&&Math.abs(x-ROAD_XMID)<=22))
  for(const path of [actual.dOpen,actual.dClosed])assert.doesNotMatch(path,/NaN|undefined|Infinity/)
 }
})

test('original Home keeps empty-state UI and hides road SVG when there is no open stop',async()=>{
 const source=await readFile(new URL('../../src/features/home/HomeView.tsx',import.meta.url),'utf8')
 assert.match(source,/const geo = roadGeometry\(stops\.length, clearedOnRoad \+ workCap\(hour\)\)/)
 assert.match(source,/openOnRoad === 0 && \(/)
 assert.match(source,/All clear on this road/)
 assert.match(source,/openOnRoad > 0 && \(\s*<div className="rows home-rows road">/)
 assert.match(source,/<PlanCards \/>/)
 assert.match(source,/<TodaysLog \/>/)
})

test('candidate refuses unpinned source or a changed function anchor',()=>{
 assert.match(roadSourceBlob,/^[a-f0-9]{40}$/)
 assert.throws(()=>renderEmptyHomeRoad(original+'\n'),/source drift/)
 assert.throws(()=>renderEmptyHomeRoad(original.replace('roadGeometry','roadGeometryRenamed')),/source drift/)
})

test('cleanup generated source',async()=>{await rm(temporary,{recursive:true,force:true})})
