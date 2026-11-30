// SEC1-D isolated tests: actual locked SDK, actual production reminder code,
// actual pinned shared panel/feed. Only native Auth and HTTP data are fixtures.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),ts=require('typescript');
const {createClient}=require('@supabase/supabase-js');
const root=path.resolve(__dirname,'..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
const source=read('src/lib/taskReminders.ts'),backend=read('src/lib/supabase.ts');
const manifest=JSON.parse(read('.github/fixtures/sec1/manifest.json'));
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
const nativeId='33333333-3333-4333-8333-333333333333',mirrorId='44444444-4444-4444-8444-444444444444';
const address={board_id:'board/a',item_key:'study:MEDICINE/Neurology',sub_id:'same-leaf'};
const base='https://fixture.supabase.co';
const token=(owner,rev)=>['eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9',Buffer.from(JSON.stringify({sub:owner,role:'authenticated',exp:4102444800,rev})).toString('base64url'),'fixture-signature'].join('.');
const session=(owner,rev=1)=>owner?{user:{id:owner},access_token:token(owner,rev)}:null;
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(predicate,label){for(let i=0;i<400;i++){const x=predicate();if(x)return x;await sleep(10);}assert.fail('Timed out: '+label);}
const panel=w=>w.document.querySelector('[data-akatsuki-broadcast-panel]')?.shadowRoot;
const alarm=w=>w.document.querySelector('[data-akatsuki-broadcast]')?.shadowRoot;
const button=(r,label)=>[...(r?.querySelectorAll('button')||[])].find(b=>b.textContent===label);
const due=(owner,id,title)=>({user_id:owner,id,title,category:'general',state:'scheduled',show_at:new Date(Date.now()-5000).toISOString(),due_at:new Date(Date.now()-5000).toISOString()});
const task=(owner,id,title,tags=[])=>({user_id:owner,id,title,kind:'task',tags});
const link=(owner,id,a=address,orphaned_at=null)=>({user_id:owner,a_app:'wf',b_app:'rm',a_addr:a,b_addr:{id},orphaned_at});
const saves=f=>f.calls.filter(c=>c.name==='akatsuki_app_task_save');
const native=task(A,nativeId,'Stale native title');
const mirror=task(A,mirrorId,'Stale mirror title',['wf']);
const transpile=s=>ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
async function fixture({assets=true}={}){
  const {Window}=await import('happy-dom');
  const w=new Window({url:'https://roadmap-fixture.test/Roadmap_advanced/'});
  const calls=[],clients=[],holds=[],warnings=[],subscriptions=[],initial=[];
  const byName=new Map();
  const rows={[A]:[task(A,nativeId,'Current native title'),task(A,mirrorId,'Current mirror title',['wf'])],[B]:[]};
  const links={[A]:[link(A,mirrorId)],[B]:[]},alarms={[A]:[],[B]:[]};
  let online=true,override=null,fetchFailure=false;
  Object.defineProperty(w.navigator,'onLine',{configurable:true,get:()=>online});
  Object.assign(w,{Request,Response,Headers,AbortController,TextEncoder,TextDecoder,WebSocket});
  w.console={...console,warn:(...args)=>warnings.push(args.map(String).join(' '))};
  w.fetch=async(input,init)=>{
    const req=new Request(input,init),u=new URL(req.url),name=u.pathname.split('/').at(-1);
    assert.equal(u.origin,base);assert.match(u.pathname,/^\/rest\/v1\//);
    const authorization=req.headers.get('authorization');assert(authorization?.startsWith('Bearer '));
    const claims=JSON.parse(Buffer.from(authorization.slice(7).split('.')[1],'base64url').toString());
    assert([A,B].includes(claims.sub),'no anonymous/public-key fallback');assert.equal(req.cache,'no-store');
    assert.equal(req.headers.get('x-akatsuki-app'),'rm');
    const owner=claims.sub,c={owner,rev:claims.rev,name,method:req.method,args:req.method==='POST'?await req.json():null,url:req.url,cache:req.cache};
    calls.push(c);
    if(fetchFailure)throw Error('Fixture network failure');
    let data;
    if(name==='roadmap_tasks'){
      assert.equal(req.method,'GET');assert.equal(u.searchParams.get('user_id'),'eq.'+owner);
      data=rows[owner].filter(x=>'eq.'+x.id===u.searchParams.get('id'));
    }else if(name==='akatsuki_links'){
      assert.equal(req.method,'GET');assert.equal(u.searchParams.get('user_id'),'eq.'+owner);assert.equal(u.searchParams.get('a_app'),'eq.wf');assert.equal(u.searchParams.get('b_app'),'eq.rm');assert.equal(u.searchParams.get('limit'),'2');
      data=links[owner].filter(x=>'eq.'+x.b_addr.id===u.searchParams.get('b_addr->>id')).slice(0,2);
    }else if(name==='akatsuki_broadcast_feed')data=alarms[owner];
    else if(name==='akatsuki_broadcast_done'){alarms[owner]=alarms[owner].filter(x=>x.id!==c.args.p_id);data=null;}
    else if(name==='akatsuki_broadcast_shown')data=null;
    else if(name==='akatsuki_app_task_save')data='fixture-occurrence';
    else if(['akatsuki_task_status','akatsuki_broadcasts','akatsuki_task_conditions','akatsuki_places','akatsuki_areas','akatsuki_task_events','akatsuki_reminder_settings','akatsuki_push_subscriptions'].includes(name))data=[];
    else throw Error('Unexpected route '+name);
    if(override?.name===name)data=override.data;
    const response=new Response(JSON.stringify(data),{headers:{'content-type':'application/json'}});
    if(byName.has(name)){const h=byName.get(name);byName.delete(name);h.call=c;await h.release.promise;}
    return response;
  };
  function loadAssets(){
    for(const f of manifest.files){
      const bytes=fs.readFileSync(path.join(root,'.github/fixtures/sec1',f.path));
      assert.equal(bytes.length,f.bytes);
      assert.equal(crypto.createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),f.gitBlobSha);
      w.eval(bytes.toString('utf8'));
    }
  }
  if(assets)loadAssets();
  const auth={onAuthStateChange(callback){const s={callback,unsubscribed:false};subscriptions.push(s);return {data:{subscription:{unsubscribe(){s.unsubscribed=true;}}}};},
    getSession(){const d=deferred();initial.push(d);return d.promise;}};
  const factory=backend.slice(backend.indexOf('export function createReminderClient'),backend.indexOf('// Akatsuki broadcast overlay:'));
  assert(factory.startsWith('export function'));
  const createCode=transpile(factory),reminderCode=transpile(source.replace(/^import .*$/gm,''));
  const clientFactory=(url,key,options)=>{
    assert.equal(url,base);assert.equal(key,'synthetic-key');
    const client=createClient(url,key,options);clients.push({client,options});return client;
  };
  w.__fixture={auth,clientFactory,base};
  const api=w.eval('(function(){const {auth,clientFactory,base}=window.__fixture; const supabase={auth};const url=base,anonKey="synthetic-key",createClient=clientFactory;const exports={};'+createCode+'\n'+reminderCode+'\nreturn exports;})()');
  const stops=[];
  const start=()=>{const stop=api.startTaskBroadcasts();stops.push(stop);return stop;};
  const emit=(owner,rev=1,event=owner?'SIGNED_IN':'SIGNED_OUT',sub=subscriptions.at(-1))=>sub.callback(event,session(owner,rev));
  const resolveInitial=(owner,rev=1,i=initial.length-1)=>initial[i].resolve({data:{session:session(owner,rev)},error:null});
  const hold=name=>{assert(!byName.has(name));const h={call:null,release:deferred()};holds.push(h);byName.set(name,h);return h;};
  return {w,api,calls,clients,rows,links,alarms,warnings,subscriptions,initial,start,emit,resolveInitial,hold,
    loadAssets,setOnline:v=>{online=v;},setOverride:(name,data)=>{override=name?{name,data}:null;},setFailure:v=>{fetchFailure=v;},
    async close(){for(const stop of stops)stop();for(const h of holds)h.release.resolve();for(const d of initial)d.resolve({data:{session:null},error:null});await w.happyDOM.abort();}};
}
test('SEC1-D exact native/mirror identity; live source verification and same-owner refresh preserve the editor',async()=>{
  const f=await fixture();
  try{
    assert.equal(f.api.reminderOrigin(native,null).id,'task:'+nativeId);
    assert.equal(f.api.reminderOrigin(mirror,address).id,JSON.stringify([address.board_id,address.item_key,address.sub_id]));
    assert.throws(()=>f.api.reminderOrigin(mirror,null),/link is not ready/);
    assert.throws(()=>f.api.reminderOrigin({...mirror,tags:['wf','orphaned']},address),/unavailable/);
    f.start();assert.equal(f.clients.length,0);
    f.emit(A);await until(()=>f.calls.some(c=>c.name==='akatsuki_broadcast_feed'),'owner feed');
    f.resolveInitial(B);await sleep(30);assert.equal(f.clients.length,1);
    await f.api.openTaskReminder(native);
    const p=panel(f.w),save=await until(()=>button(p,'Add task'),'native editor');
    const title=p.querySelector('input[placeholder="What needs doing"]');assert.equal(title.value,'Current native title');
    title.value='Same-owner unsaved draft';
    f.emit(A,2,'TOKEN_REFRESHED');assert.equal(panel(f.w),p);assert.equal(title.value,'Same-owner unsaved draft');
    save.click();const saved=await until(()=>saves(f)[0],'native save');
    assert.equal(saved.owner,A);assert.equal(saved.rev,2);assert.equal(saved.args.p_source_app,'rm');assert.equal(saved.args.p_source_task_id,'task:'+nativeId);
    await f.api.openTaskReminder(mirror);
    const p2=panel(f.w),save2=await until(()=>button(p2,'Add task'),'mirror editor');
    assert.equal(p2.querySelector('input[placeholder="What needs doing"]').value,'Current mirror title');
    save2.click();const shared=await until(()=>saves(f)[1],'mirror save');
    assert.equal(shared.args.p_source_app,'wf');assert.equal(shared.args.p_source_task_id,JSON.stringify([address.board_id,address.item_key,address.sub_id]));
    assert.equal(shared.args.p_source_url,'https://celeritas7.github.io/Weekly_focus/');
    assert.equal(f.calls.filter(c=>c.name==='akatsuki_broadcast_feed').length,1);
    assert(f.clients.every(c=>!c.options.auth.persistSession&&!c.options.auth.autoRefreshToken));
    assert.equal(f.rows[A][0].title,'Current native title');
    assert(f.calls.filter(c=>['roadmap_tasks','akatsuki_links'].includes(c.name)).every(c=>c.method==='GET'));
  }finally{await f.close();}
});
test('SEC1-D old feed/editor acknowledgements, lazy dispatch and old rendered task cannot cross A→B→A',async()=>{
  const f=await fixture();
  try{
    f.alarms[A]=[due(A,'a-alarm','Owner A private')];f.alarms[B]=[due(B,'b-alarm','Owner B private')];
    const feed=f.hold('akatsuki_broadcast_feed');f.start();f.emit(A);await until(()=>feed.call,'held A feed');
    await f.api.openTaskReminder(mirror);const p=panel(f.w),save=await until(()=>button(p,'Add task'),'A mirror editor');
    const ack=f.hold('akatsuki_app_task_save');save.click();await until(()=>ack.call,'A acknowledgement');
    const old=f.clients.at(-1),lazy=old.client.rpc('akatsuki_app_task_save',{p_title:'stale intent'});
    f.emit(B);assert.equal(panel(f.w),undefined);
    await until(()=>alarm(f.w)?.textContent.includes('Owner B private'),'B feed');
    feed.release.resolve();ack.release.resolve();await sleep(40);
    assert(!alarm(f.w).textContent.includes('Owner A private'));assert.equal(panel(f.w),undefined);
    const n=f.calls.length;save.click();await assert.rejects(old.options.accessToken(),/changed/);
    try{await lazy;}catch{}
    assert.equal(f.calls.length,n);assert.equal(saves(f).length,1);
    await assert.rejects(f.api.openTaskReminder(mirror),/not verified/);
    assert.equal(panel(f.w),undefined);
    f.emit(A,3);await until(()=>alarm(f.w)?.textContent.includes('Owner A private'),'new A feed');
    const oldDone=button(alarm(f.w),'Done');f.emit(null);assert.equal(alarm(f.w),undefined);
    const count=f.calls.length;oldDone.click();await sleep(30);assert.equal(f.calls.length,count);
    assert.equal(f.alarms[A][0].id,'a-alarm');
  }finally{await f.close();}
});
test('SEC1-D delayed task/link reads and a superseded same-account editor cannot reopen the old context',async()=>{
  const f=await fixture();
  try{
    f.start();f.emit(A);await until(()=>f.calls.length,'feed');
    const row=f.hold('roadmap_tasks'),opening=f.api.openTaskReminder(mirror);await until(()=>row.call,'held task');
    f.emit(B);row.release.resolve();await opening;assert.equal(panel(f.w),undefined);
    f.emit(A,3);
    const pair=f.hold('akatsuki_links'),opening2=f.api.openTaskReminder(mirror);await until(()=>pair.call,'held link');
    await f.api.openTaskReminder(native);const p=panel(f.w);
    await until(()=>button(p,'Add task'),'superseding native editor');
    assert.equal(p.querySelector('input[placeholder="What needs doing"]').value,'Current native title');
    pair.release.resolve();await opening2;assert.equal(panel(f.w),p);
    const stale=button(p,'Add task'),old=f.clients.at(-1);
    await f.api.openTaskReminder(mirror);assert.notEqual(panel(f.w),p);
    await until(()=>button(panel(f.w),'Add task'),'replacement mirror editor');
    const n=f.calls.length;stale.click();await assert.rejects(old.options.accessToken(),/changed/);await sleep(25);assert.equal(f.calls.length,n);
    assert.equal(saves(f).length,0);
  }finally{await f.close();}
});
test('SEC1-D live mirror lookup fails closed for missing, foreign, ambiguous, orphaned or malformed pairs and changed tasks',async()=>{
  const f=await fixture();
  try{
    f.start();f.emit(A);await until(()=>f.calls.length,'feed');
    for(const rows of [[],[link(A,mirrorId),link(A,mirrorId,{...address,sub_id:'different'})],[link(A,mirrorId,address,'2026-11-30')],[link(A,mirrorId,{...address,sub_id:''})]]){
      f.links[A]=rows;await assert.rejects(f.api.openTaskReminder(mirror),/link is not ready/i);assert.equal(panel(f.w),undefined);
    }
    for(const wrong of [link(B,mirrorId),{...link(A,mirrorId),b_addr:{id:nativeId}},{...link(A,mirrorId),a_app:'rm'}]){
      f.setOverride('akatsuki_links',[wrong]);await assert.rejects(f.api.openTaskReminder(mirror),/link is not ready/);
    }
    f.setOverride(null);f.links[A]=[link(A,mirrorId)];
    for(const tags of [['wf','orphaned'],['wf','wf-orphan'],['wf','parked'],[]]){
      f.rows[A][1]=task(A,mirrorId,'Live',tags);await assert.rejects(f.api.openTaskReminder(mirror),/unavailable|Task changed/);
    }
    f.setOverride('roadmap_tasks',[task(B,mirrorId,'Foreign',['wf'])]);await assert.rejects(f.api.openTaskReminder(mirror),/not verified/);
    assert.equal(panel(f.w),undefined);assert.equal(saves(f).length,0);
  }finally{await f.close();}
});
test('SEC1-D subscription disposal, old initial reads, optional asset arrival and offline retry remain bounded',async()=>{
  const f=await fixture({assets:false});
  try{
    const stop=f.start();f.emit(A);await sleep(30);assert.equal(f.clients.length,0);
    f.loadAssets();const script=f.w.document.createElement('script');
    // Simulate the asset event without initiating any external script download.
    Object.defineProperty(script,'src',{value:'https://fixture.invalid/Akatsuki/js/akatsuki-broadcast.js?v=test'});
    f.w.document.head.append(script);script.dispatchEvent(new f.w.Event('load'));
    await until(()=>f.calls.some(c=>c.name==='akatsuki_broadcast_feed'),'late optional asset');
    const sub=f.subscriptions[0];stop();assert(sub.unsubscribed);assert.equal(panel(f.w),undefined);
    const stop2=f.start();f.emit(B);f.resolveInitial(A,9,0);f.emit(A,10,'TOKEN_REFRESHED',sub);f.resolveInitial(A,11,1);
    await until(()=>f.calls.some(c=>c.owner===B&&c.name==='akatsuki_broadcast_feed'),'B feed');
    assert.equal(f.calls.filter(c=>c.owner===A&&c.name==='akatsuki_broadcast_feed').length,1);
    f.rows[B]=[task(B,nativeId,'B live title')];f.setOnline(false);const before=f.calls.length;
    await assert.rejects(f.api.openTaskReminder(native),/live connection|fetch/i);assert.equal(f.calls.length,before);
    f.setOnline(true);await f.api.openTaskReminder(native);
    await until(()=>button(panel(f.w),'Add task'),'B editor after reconnect');
    assert.equal(panel(f.w).querySelector('input[placeholder="What needs doing"]').value,'B live title');
    stop2();assert.equal(panel(f.w),undefined);assert.equal(alarm(f.w),undefined);
  }finally{await f.close();}
});
test('SEC1-D production wiring has one owner, no cached mirror address and no automatic staged consumption',()=>{
  assert.doesNotMatch(backend,/document\.createElement\('script'\)|AkatsukiBroadcast\?\./);
  assert.doesNotMatch(read('src/lib/rmHub.ts'),/startTaskBroadcasts/);
  assert.match(read('src/App.tsx'),/if \(!loginParam\) return startTaskBroadcasts\(\)/);
  assert.doesNotMatch(source,/hubAddrOf\(/);
  assert.match(source,/\.eq\('b_addr->>id',fresh\.id\)\.limit\(2\)/);
  assert.match(read('access/prepare-staging.mjs'),/replace\("import \{ startTaskBroadcasts \}/);
  console.log('PASS SEC1-D locked SDK and pinned shared scripts: one owner-bound feed, live native/mirror identity, stale action and scope retirement');
});
