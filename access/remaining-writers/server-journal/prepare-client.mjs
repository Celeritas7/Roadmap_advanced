// Staged paired-rollout source only; never edit the companion checkout.
import assert from 'node:assert/strict';
import {loadSources} from './source.mjs';
const replacement=String.raw`    var wait = akNotReady();
    if (wait) return rmDefer(wait);
    if (STALE || previewSync) return rmDefer("This writer is not enabled");
    var ctx=rmScope(),intent=ctx && rmIdentity(r,field,ctx);
    if (!intent) return rmDefer("Roadmap request identity or timestamp missing");
    if (intent.board!==ctx.board) return rmDefer("Requested board is not open");
    var key=intent.item;
    try {
      rmAssertScope(ctx);
      var durable=taskReadStoredQueue();
      // A local unsent edit is never supplied as server authority. Hold
      // until the existing ordinary writer or recovery resolves it.
      if (STALE || previewSync || rmPending(key) || durable["entry:"+key] ||
          durable["del:"+key] || taskWriteIssue(key))
        return rmDefer("Task has unsent changes or is not editable");
      var result=await rmQuery(ctx,ctx.client.rpc("ga_weekly_focus_apply_roadmap_command",{
        p_seq:intent.seq,p_board:ctx.board
      }));
      rmAssertScope(ctx);
      if (!result || result.error) return rmDefer("Roadmap server confirmation pending");
      var receipt=result.data;
      if (!taskObject(receipt) || receipt.protocol!=="rm-wf-server-receipt-v1" ||
          receipt.owner_id!==ctx.owner || String(receipt.seq)!==intent.seq ||
          receipt.board!==ctx.board || receipt.item!==key ||
          !rmValidReceipt(receipt) || ["applied","already"].indexOf(receipt.reply.status)<0 ||
          Object.keys(receipt.reply).sort().join(",")!=="at,status")
        return rmDefer("Roadmap server receipt identity mismatch");
      // Keep the existing authoritative reread, durable checkpoint, scope
      // fence and pending-outbox preservation before the hub ACK.
      return await rmConfirmIncoming(ctx,intent,receipt);
    } catch(e) {
      // Never fall back to browser-written claims, markers, or receipts.
      return rmDefer("Roadmap server confirmation pending");
    }
  }
`;
export async function renderServerHandler(){
 const files=await loadSources(),source=files['weekly-focus-app.js'];
 const start='  async function rmApply(r,field) {',end='  function pendingCount()';
 assert.equal(source.split(start).length,2);assert.equal(source.split(end).length,2);
 const i=source.indexOf(start),j=source.indexOf(end,i);assert.ok(j>i);
 const original=source.slice(i,j),anchor='    var wait = akNotReady();';
 assert.equal(original.split(anchor).length,2);
 const prefix=original.slice(0,original.indexOf(anchor));
 assert.ok(prefix.includes('previewSync.roadmapWriter.handle(enrolledIntent)'));
 assert.ok(original.includes('await rmStore(ctx,rmKey(intent,"intent")')&&original.includes('next.payload[RM_MARKERS]'));
 const handler=prefix+replacement;
 assert.ok(!handler.includes('rmStore(')&&!handler.includes('RM_MARKERS'));
 return {handler,source:source.slice(0,i)+handler+source.slice(j),original,companionSourceUnchanged:true,activationAuthorized:false};
}
