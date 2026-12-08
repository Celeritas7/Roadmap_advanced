// Execute the complete retained suggestion controller against a disposable
// signed endpoint. TypeScript erasure changes no receipt or queue decisions.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';
import {createClient} from '@supabase/supabase-js';

const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
export const suggestionControllerPins=Object.freeze({
 'suggestion-contract.ts':'9e8f8eba4a5bf156c44c1efa0bb24b4327e93175',
 'consumer-ack.ts':'32d2326e65b91e4d0e66353beadfb6bc9e5d6cd0',
});
const routes=new Set([
 '/rpc/ga_roadmap_answer_local_suggestion','/rpc/ga_roadmap_receive_suggestion_event',
 '/rpc/ga_roadmap_ack_consumer_event','/rpc/akatsuki_publish',
]);

export async function loadSuggestionCaller({fetch:send=globalThis.fetch}={}){
 assert.equal(typeof send,'function');
 const modules={};
 for(const file of ['consumer-ack.ts','suggestion-contract.ts']){
  const source=await readFile(new URL('../../staging/'+file,import.meta.url),'utf8');
  assert.equal(blob(source),suggestionControllerPins[file],'Suggestion caller source drift: '+file);
  const compiled=ts.transpileModule(source,{fileName:file,reportDiagnostics:true,
   compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}});
  assert.deepEqual(compiled.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error),[]);
  modules[file]=new vm.Script(compiled.outputText,{filename:file});
 }
 return function mount({origin,owner,token,storage,trace=[],fault={}}){
  assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
  assert.ok(typeof owner==='string'&&owner&&typeof token==='string'&&token);
  assert.ok(storage instanceof Map,'Disposable storage must be an explicit Map');
  const sdk=createClient(origin,'synthetic-loopback-only',{
   accessToken:async()=>token,
   auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
   global:{headers:{'x-akatsuki-app':'rm'},fetch:async(input,init)=>{
    const request=new Request(input,init),url=new URL(request.url);
    assert.equal(url.origin,origin);assert.ok(url.pathname.startsWith('/rest/v1/'));
    const path=url.pathname.slice('/rest/v1'.length);
    assert.ok(routes.has(path),'Unexpected suggestion caller route: '+path);
    assert.equal(request.method,'POST');assert.equal(request.headers.get('authorization'),'Bearer '+token);
    const body=await request.text(),signal=AbortSignal.timeout(15000);
    let response;
    try{
     response=await send(origin+path+url.search,{method:request.method,headers:request.headers,
      body,redirect:'error',signal});
    }catch(error){
     // Record transport evidence before the SDK converts a thrown fetch error
     // to status 0 / empty code. No response, payload or server code is invented.
     const errorName=typeof error?.name==='string'?error.name:'Error';
     const signalReason=signal.reason?.name??null;
     trace.push({actor:'rm-suggestion',owner,method:request.method,path,status:0,
      errorName,signalAborted:signal.aborted,signalReason,
      timeout:errorName==='TimeoutError'&&signal.aborted&&signalReason==='TimeoutError'});
     throw error;
    }
    trace.push({actor:'rm-suggestion',owner,method:request.method,path,status:response.status});
    const receive=path==='/rpc/ga_roadmap_answer_local_suggestion'||path==='/rpc/ga_roadmap_receive_suggestion_event';
    if((receive&&fault.loseAnswer)||(path==='/rpc/ga_roadmap_ack_consumer_event'&&fault.loseAck)){
     assert.ok(response.ok,'Lost response requires a successful real database commit');
     const committed=await response.clone().json();
     assert.ok(committed&&typeof committed==='object');
     if(receive){assert.ok(committed.receipt_id);fault.loseAnswer=false;fault.answerLost=true}
     else{assert.equal(committed.status,'delivered');fault.loseAck=false;fault.ackLost=true}
     return new Response(JSON.stringify({code:'FIXTURE_LOST_SUGGESTION_COMMIT',message:'Response lost after actual database commit'}),
      {status:502,headers:{'content-type':'application/json'}});
    }
    return response;
   }},
  });
  const loaded={};
  for(const file of ['consumer-ack.ts','suggestion-contract.ts']){
   const exports={},context={exports,module:{exports},TextEncoder,console,
    require:specifier=>{
     assert.equal(file,'suggestion-contract.ts');assert.equal(specifier,'./consumer-ack.ts');
     return loaded['consumer-ack.ts'];
    }};
   modules[file].runInNewContext(context);loaded[file]=context.module.exports;
  }
  const localStorage={
   get length(){return storage.size},key:index=>[...storage.keys()][index]??null,
   getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,String(value)),
   removeItem:key=>storage.delete(key),
  };
  const answers=loaded['suggestion-contract.ts'].createSuggestionAnswers({client:sdk,storage:localStorage,uuid:randomUUID});
  answers.bind(owner);
  return {answers,storage,reload:()=>mount({origin,owner,token,storage,trace,fault})};
 };
}
