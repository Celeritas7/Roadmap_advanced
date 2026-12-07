import assert from 'node:assert/strict';
import {test} from 'node:test';
import {verifySources,composeDraft} from './compose.mjs';
test('all source pins are present and review renderer rejects non-held or unrecognized transaction inputs',async()=>{
 await verifySources();
 await assert.rejects(composeDraft({f:'begin;\ncommit;\n',i:'begin;\ncommit;\n'},'hosted-review'),/RM_PACKAGE_BASE_BOUNDARY/);
 await assert.rejects(composeDraft({f:'',i:''},'live'),/RM_PACKAGE_PROFILE/);
});
