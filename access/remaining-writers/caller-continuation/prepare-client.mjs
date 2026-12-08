// Add a bounded observed-queue guard to the staged WF source. This does not
// edit the companion checkout, make localStorage atomic, or retire old tabs.
import assert from 'node:assert/strict';
import {renderServerHandler} from '../server-journal/prepare-client.mjs';

const guards=String.raw`  function rmTaskQueueChanged() {
    var error=new Error("Task work changed while sending. Sending has paused. Keep this tab open and review its unsent changes before retrying.");
    error.rmTaskQueueChanged=true; return error;
  }
  function rmTaskQueueKept() {
    var keep={}; Object.keys(outbox).forEach(function(key) { if(obKeep(key)) keep[key]=outbox[key]; });
    return keep;
  }
  function rmTaskQueueWitness() {
    var key=obKey(); if(!key) throw rmTaskQueueChanged();
    var raw=localStorage.getItem(key), stored=JSON.parse(raw===null ? "{}" : raw);
    if(!taskObject(stored) || !rmSame(stored,rmTaskQueueKept())) throw rmTaskQueueChanged();
    return {key:key,raw:raw,memory:JSON.stringify(outbox)};
  }
  function rmTaskQueueCurrent(witness,memoryMayChange) {
    try {
      return !!witness && obKey()===witness.key && localStorage.getItem(witness.key)===witness.raw &&
        (memoryMayChange || JSON.stringify(outbox)===witness.memory);
    } catch(e) { return false; }
  }
  function rmTaskQueueMemory(witness) {
    if(!rmTaskQueueCurrent(witness,true)) throw rmTaskQueueChanged();
    witness.memory=JSON.stringify(outbox);
  }
  function rmTaskQueueSave(witness) {
    if(!rmTaskQueueCurrent(witness)) throw rmTaskQueueChanged();
    var keep=rmTaskQueueKept(), expected=Object.keys(keep).length ? JSON.stringify(keep) : null;
    if(!saveOutbox()) return false;
    // Derive the bytes this call wrote; never adopt a new external queue as
    // the expected result merely because it appeared after an awaited write.
    witness.raw=expected;
    if(!rmTaskQueueCurrent(witness)) throw rmTaskQueueChanged();
    return true;
  }
  function rmTaskQueueStop() {
    OB_ERR=rmTaskQueueChanged().message; flushing=false; updateCloudStatus();
  }

`;
function once(source,before,after){
 assert.equal(source.split(before).length,2,'Caller source anchor drift: '+before);
 return source.replace(before,()=>after);
}

export async function renderCallerContinuation(){
 const previous=await renderServerHandler();
 let source=previous.source;
 assert.ok(!source.includes('function rmTaskQueueChanged('));
 const start='  async function flushOutbox() {',end='  function boardSig()';
 assert.equal(source.split(start).length,2);assert.equal(source.split(end).length,2);
 const a=source.indexOf(start),b=source.indexOf(end,a);
 let flush=source.slice(a,b);
 flush=once(flush,
  '    try { taskRestoreConfirmed(); }\n    catch (e) { OB_ERR = "Task confirmation recovery could not be read; queue retained."; updateCloudStatus(); return; }',
  '    var taskQueueWitness;\n    try {\n      taskQueueWitness=rmTaskQueueWitness();\n      taskRestoreConfirmed();\n      taskQueueWitness=rmTaskQueueWitness();\n    } catch (e) {\n      OB_ERR=e && e.rmTaskQueueChanged ? e.message : "Task confirmation recovery could not be read; queue retained.";\n      updateCloudStatus(); return;\n    }');
 flush=once(flush,'    for (var i = 0; i < keys.length; i++) {',
  '    for (var i = 0; i < keys.length; i++) {\n      if(!rmTaskQueueCurrent(taskQueueWitness)) return rmTaskQueueStop();');
 flush=once(flush,'          if (!op.taskOpId) op.taskOpId = crypto.randomUUID();',
  '          if (!op.taskOpId) op.taskOpId = crypto.randomUUID();\n          rmTaskQueueMemory(taskQueueWitness);');
 flush=once(flush,'          var confirmed = await taskLocalWrite(op,keys[i]);',
  '          var confirmed = await taskLocalWrite(op,keys[i],taskQueueWitness);\n          if(!rmTaskQueueCurrent(taskQueueWitness)) return rmTaskQueueStop();');
 flush=once(flush,'          taskLocalConfirmed(taskKey,op,confirmed,keys[i]);',
  '          taskLocalConfirmed(taskKey,op,confirmed,keys[i],taskQueueWitness);\n          rmTaskQueueMemory(taskQueueWitness);');
 flush=once(flush,'          boardRestoreConfirmed();',
  '          if(!rmTaskQueueCurrent(taskQueueWitness)) return rmTaskQueueStop();\n          boardRestoreConfirmed();\n          taskQueueWitness=rmTaskQueueWitness();');
 flush=once(flush,'          if (!op.boardOpId) op.boardOpId=crypto.randomUUID();',
  '          if (!op.boardOpId) op.boardOpId=crypto.randomUUID();\n          rmTaskQueueMemory(taskQueueWitness);');
 flush=once(flush,'          boardConfirmWrite(op,submitted); // durable before any dequeue',
  '          if(!rmTaskQueueCurrent(taskQueueWitness)) return rmTaskQueueStop();\n          boardConfirmWrite(op,submitted); // durable before any dequeue');
 flush=once(flush,'        if (scope !== boardScope || !active()) return;\n        if (r.error) throw r.error;',
  '        if(!rmTaskQueueCurrent(taskQueueWitness)) return rmTaskQueueStop();\n        if (scope !== boardScope || !active()) return;\n        if (r.error) throw r.error;');
 flush=once(flush,'          if (confirmation.error) throw confirmation.error;',
  '          if(!rmTaskQueueCurrent(taskQueueWitness)) return rmTaskQueueStop();\n          if (confirmation.error) throw confirmation.error;');
 flush=once(flush,'        if (outbox[keys[i]] === op) delete outbox[keys[i]];',
  '        if(!rmTaskQueueCurrent(taskQueueWitness)) return rmTaskQueueStop();\n        if (outbox[keys[i]] === op) delete outbox[keys[i]];');
 flush=once(flush,'        if (!saveOutbox()) throw new Error(OB_ERR || "Local queue update could not be stored.");',
  '        rmTaskQueueMemory(taskQueueWitness);\n        if (!saveOutbox()) throw new Error(OB_ERR || "Local queue update could not be stored.");');
 assert.equal(flush.split('saveOutbox()').length,4,'Exact three existing flusher saves');
 flush=flush.replaceAll('saveOutbox()','rmTaskQueueSave(taskQueueWitness)');
 flush=once(flush,'      } catch (e) { if (scope !== boardScope || !active()) return;',
  '      } catch (e) { if ((e && e.rmTaskQueueChanged) || !rmTaskQueueCurrent(taskQueueWitness)) return rmTaskQueueStop(); if (scope !== boardScope || !active()) return;');
 source=source.slice(0,a)+guards+flush+source.slice(b);
 source=once(source,'  async function taskLocalWrite(op,qkey) {',
  '  async function taskLocalWrite(op,qkey,taskQueueWitness) {');
 source=once(source,'      if (STALE || outbox[qkey]!==op) throw new Error("Task edit superseded or update required; kept unsent.");',
  '      if (STALE || outbox[qkey]!==op) throw new Error("Task edit superseded or update required; kept unsent.");\n      if(taskQueueWitness && !rmTaskQueueCurrent(taskQueueWitness)) throw rmTaskQueueChanged();');
 source=once(source,'  function taskLocalConfirmed(key,op,payload,qkey) {',
  '  function taskLocalConfirmed(key,op,payload,qkey,taskQueueWitness) {\n    if(taskQueueWitness && !rmTaskQueueCurrent(taskQueueWitness)) throw rmTaskQueueChanged();');
 source=once(source,'    taskStoreConfirmed(rows); // synchronous, before memory changes or dequeue',
  '    if(taskQueueWitness && !rmTaskQueueCurrent(taskQueueWitness)) throw rmTaskQueueChanged();\n    taskStoreConfirmed(rows); // synchronous, before memory changes or dequeue');
 return {
  source,predecessorSource:previous.source,original:previous.original,handler:previous.handler,
  companionSourceUnchanged:true,observedQueueGuard:true,
  crossTabAtomicityVerified:false,oldClientQuiescenceVerified:false,
  installationAuthorized:false,activationAuthorized:false,
 };
}
