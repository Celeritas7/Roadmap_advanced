// Compare the server planner with the exact current WF flat-task logic.
// No companion repository changes, network requests or application startup.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {join,resolve} from 'node:path';
import vm from 'node:vm';
export const wfRevision='a2ea7a15f54b8fe930cbe9a32fc466f8c3e51232';
const pins={'weekly-focus-app.js':'4868d1d50db3ce13d5a34e5a15345e9286a48614',
 'wf-task-data.js':'e523f431594539983b93c7aea4a14946c3f96fab','wf-task-engine.js':'ca9088fb048d378ec49a53491b3b2c8741d270ea'};
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const copy=x=>JSON.parse(JSON.stringify(x));
export async function loadSources(){
 const root=resolve(process.env.RM_A5C_WEEKLY_FOCUS_PHASE3B_ROOT??'missing');
 assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),wfRevision);
 const files={};for(const [name,pin] of Object.entries(pins)){const s=await readFile(join(root,'js',name),'utf8');assert.equal(blob(s),pin,name);files[name]=s}
 return files;
}
export async function loadPlanner(){
 const files=await loadSources();
 const source=files['weekly-focus-app.js'];
 const between=(a,b)=>{assert.equal(source.split(a).length,2,a);const start=source.indexOf(a),end=source.indexOf(b,start);assert.ok(end>start,b);return source.slice(start,end)};
 const c=vm.createContext({Date,console,CTX:[]});
 vm.runInContext(files['wf-task-data.js'],c);vm.runInContext(files['wf-task-engine.js'],c);
 c.TaskData=c.WFTaskData;c.TaskEngine=c.WFTaskEngine;
 // Exact context vocabulary helpers; fixture sets the known context rows.
 vm.runInContext(between('  function ctxRow(id) {','  function mergeSubs('),c);
 c.rmDefer=defer=>({defer});
 vm.runInContext(between('  function rmPayload(s) {','  function rmSeenKey('),c);
 vm.runInContext(between('  function rmPlan(payload,intent,at) {','  function rmReply('),c);
 return {
  projection(payload,sub,contexts=[]){c.CTX=copy(contexts);const node=c.normSubs(payload.subtasks).find(s=>String(s.id)===sub);assert.ok(node);return copy(c.rmPayload(node))},
  transition(payload,sub,kind,at,contexts=[]){c.CTX=copy(contexts);return copy(c.rmPlan(payload,{sub,kind,createdAt:at,requestedAt:at},at))}
 };
}
