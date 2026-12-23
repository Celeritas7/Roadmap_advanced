import {test} from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,mkdir,cp,readFile,writeFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {fileURLToPath} from 'node:url';
import {leftToTick,tickFinished} from '../../src/lib/finishedTick.ts';import {dayKey,prevDayKey} from '../../src/lib/dailyReset.ts';
import {prepareStudyReports} from '../staging/prepare-study-reports.mjs';import {prepareCompletions} from '../staging/prepare-completions.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url));
const row=(id,parent_id,title,extra={})=>({id,parent_id,title,kind:parent_id?'task':'group',done:false,position:0,tags:[],...extra});
const rows=()=>[row('g1',null,'One'),row('g2',null,'Two'),row('a','g1','App study'),row('b','g2',' app study'),row('d','g2','App study',{tags:['daily-routine']}),row('x','g2','Other')];
const today=dayKey(),ids=list=>list.map(t=>t.id).sort();
test('a finished task ticks its open same-title copies; a daily one only for today',async()=>{
 assert.deepEqual(ids(leftToTick(rows(),'a',today)),['a','b','d']);assert.deepEqual(ids(leftToTick(rows(),'a',prevDayKey(today))),['a','b']);
 assert.deepEqual(leftToTick(rows(),'d',prevDayKey(today)).some(t=>t.id==='d'),false);assert.deepEqual(leftToTick(rows(),'gone',today),[]);
 const state={tree:rows(),toggleTask:async id=>{state.tree=state.tree.map(t=>t.id===id?{...t,done:!t.done}:t)}},store={getState:()=>state};
 await tickFinished(store,'a',today);await tickFinished(store,'a',today);assert.deepEqual(ids(state.tree.filter(t=>t.done)),['a','b','d']);
 await assert.rejects(tickFinished({getState:()=>({tree:rows(),toggleTask:async()=>{throw Error('save failed')}})},'a',today),/save failed/);
});
test('staging cuts leave no stale hub import and refuse a changed source',async()=>{
 const temporary=await mkdtemp(join(tmpdir(),'rm-finished-tick-'));let n=0;
 const stage=async edit=>{const at=join(temporary,String(n++));await mkdir(at);for(const p of ['src','public'])await cp(join(root,p),join(at,p),{recursive:true});
  const hub=join(at,'src/lib/rmHub.ts');await writeFile(hub,edit(await readFile(hub,'utf8')));return at};
 try{
  const good=await stage(s=>s);await prepareCompletions(good);await prepareStudyReports(good);
  const hub=await readFile(join(good,'src/lib/rmHub.ts'),'utf8');assert.doesNotMatch(hub,/dailyReset|finishedTick|crossing/);assert.match(hub,/receiveStudyReport\(p,seq\)/);
  const imports=s=>s.replace("import { dayKey } from","import { dayKey, isDaily } from");
  await assert.rejects(prepareStudyReports(await stage(imports)),/Study handler import changed/);
  await assert.rejects(prepareStudyReports(await stage(s=>s+'\nexport const later = () => dayKey()\n')),/helpers are still used/);
  await assert.rejects(prepareCompletions(await stage(s=>s.replace('// session.completed →','export async function extra() {}\n// session.completed →'))),/Orphan source changed/);
  await assert.rejects(prepareCompletions(await stage(s=>s.replace("import * as sync from","import * as  sync from"))),/Completion source changed/);
 }finally{await rm(temporary,{recursive:true,force:true})}
});
