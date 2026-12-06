// Real PostgreSQL and signed PostgREST, entirely disposable containers.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {execFileSync,spawn} from 'node:child_process';
import {createHash,createHmac,randomBytes} from 'node:crypto';
import {resolve,join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
const options=process.argv.slice(2);
const privilegeScope=options.join(' ')==='--fixture --client-recovery --caller-compatibility --native-safety --native-document --app-stream --source-witness --install-review --privilege-scope';
const installReview=privilegeScope||options.join(' ')==='--fixture --client-recovery --caller-compatibility --native-safety --native-document --app-stream --source-witness --install-review';
const sourceWitness=installReview||options.join(' ')==='--fixture --client-recovery --caller-compatibility --native-safety --native-document --app-stream --source-witness';
const appStream=sourceWitness||options.join(' ')==='--fixture --client-recovery --caller-compatibility --native-safety --native-document --app-stream';
const nativeDocument=appStream||options.join(' ')==='--fixture --client-recovery --caller-compatibility --native-safety --native-document';
const nativeSafety=nativeDocument||options.join(' ')==='--fixture --client-recovery --caller-compatibility --native-safety';
const callerCompatibility=nativeSafety||options.join(' ')==='--fixture --client-recovery --caller-compatibility';
const clientRecovery=callerCompatibility||options.join(' ')==='--fixture --client-recovery';
assert.deepEqual(options,privilegeScope?['--fixture','--client-recovery','--caller-compatibility','--native-safety','--native-document','--app-stream','--source-witness','--install-review','--privilege-scope']:installReview?['--fixture','--client-recovery','--caller-compatibility','--native-safety','--native-document','--app-stream','--source-witness','--install-review']:sourceWitness?['--fixture','--client-recovery','--caller-compatibility','--native-safety','--native-document','--app-stream','--source-witness']:appStream?['--fixture','--client-recovery','--caller-compatibility','--native-safety','--native-document','--app-stream']:nativeDocument?['--fixture','--client-recovery','--caller-compatibility','--native-safety','--native-document']:nativeSafety?['--fixture','--client-recovery','--caller-compatibility','--native-safety']:callerCompatibility?['--fixture','--client-recovery','--caller-compatibility']:clientRecovery?['--fixture','--client-recovery']:['--fixture']);
const callerModule=callerCompatibility?await import('../minimum-callers/acceptance.mjs'):null;
const root=resolve(process.env.RM_A5C_COMMONPLACE_ROOT??'missing');
assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),'d11e95ea77c42dfb2ef7e83ae17d1e4f3e387e8a');
const pins={
 'roadmap-session-fixture.sql':'82dded76c2d4120bb80190c1a67d1c03e7593c21',
 'roadmap-hub-fixture.sql':'de3704a42eeae4d680a2efec23fa970fb216dff4',
 'roadmap-hub-protocol-fixture.sql':'c0d55ba8c96932965da52db8589af00529b003a4',
 'rm-a3b-audio-fixture.sql':'7fa4477d9740ada271306e00ca8086f794da436d'
};
const files=[];
for(const [file,sha] of Object.entries(pins)){
 const s=await readFile(join(root,'platform/tests',file),'utf8');
 assert.equal(createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex'),sha,file);
 files.push(s);
}
const fixture=await readFile(new URL('./enabled-fixture.sql',import.meta.url),'utf8');
const owner='a5c00000-0000-4000-8000-000000000001',other='a5c00000-0000-4000-8000-000000000002';
const id=n=>'a5c10000-0000-4000-8000-'+String(n).padStart(12,'0');
const address=n=>({board_id:'synthetic',item_key:'app:synthetic',sub_id:String(n),opaque:{keep:'exact'}});
const lit=v=>"'"+String(v).replaceAll("'","''")+"'",json=v=>lit(JSON.stringify(v))+'::jsonb';
const names='rm-min-'+randomBytes(6).toString('hex'),db=names+'-db',api=names+'-api';
const password=randomBytes(24).toString('hex'),secret=randomBytes(32).toString('hex');
const docker=(args,input)=>execFileSync('docker',args,{input,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:180000,maxBuffer:16*1024*1024}).trim();
const psqlArgs=['exec','-i',db,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','rm_min_fixture'];
const sql=s=>docker(psqlArgs,s);
const startSql=s=>new Promise((resolve,reject)=>{
 const p=spawn('docker',psqlArgs,{stdio:['pipe','pipe','pipe']});let out='',err='';
 p.stdout.on('data',x=>out+=x);p.stderr.on('data',x=>err+=x);
 p.on('error',reject);p.on('exit',code=>code===0?resolve(out.trim()):reject(Error(err)));p.stdin.end(s);
});
const wait=async(fn,label)=>{for(let n=0;n<120;n++){try{if(await fn())return}catch{}await delay(250)}throw Error(label)};
const signed=(sub,key=secret,anon=false)=>{
 const h=Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url');
 const p=Buffer.from(JSON.stringify({sub,role:'authenticated',is_anonymous:anon,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url');
 return h+'.'+p+'.'+createHmac('sha256',key).update(h+'.'+p).digest('base64url');
};
const receive='ga_roadmap_receive_task_event',ack='ga_roadmap_ack_task_event';
const send=(seq,a,p,who=owner)=>sql('insert into public.akatsuki_requests(seq,user_id,from_app,to_app,kind,src_addr,src_clock,payload,idempotency_key) values('+
 [seq,lit(who),"'wf'","'rm'","'task.upsert'",json(a),lit('clock-'+seq),json(p),lit('synthetic:'+seq)].join(',')+');');
const permit=(seq,source,who=owner)=>sql('insert into ga_private.rm_min_permits(owner_id,seq,source_id,before_image,review_ref) select user_id,seq,'+lit(source)+",to_jsonb(e),'Synthetic independently reviewed event' from public.akatsuki_requests e where user_id="+lit(who)+' and seq='+seq+';');
const digest=expr=>sql("select encode(sha256(convert_to(("+expr+")::text,'UTF8')),'hex');");
const rows=table=>"(select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]') from "+table+" t)";
test('minimum enabled path: signed independent requests, preservation, retry and compatibility',{timeout:callerCompatibility?720000:420000},async t=>{
 try{
  docker(['network','create',names]);
  docker(['run','-d','--name',db,'--network',names,'--network-alias','db','-e','POSTGRES_PASSWORD='+password,'-e','POSTGRES_DB=rm_min_fixture','postgres:17.6']);
  // The official image starts a temporary socket-only server while creating POSTGRES_DB.
  // A socket pg_isready can succeed before the named database exists. Require the
  // final TCP listener AND a successful query against the exact fixture database.
  await wait(()=>docker(['exec',db,'pg_isready','-h','127.0.0.1','-U','postgres','-d','rm_min_fixture']).includes('accepting connections')
   && sql('select current_database();')==='rm_min_fixture','PostgreSQL fixture database not ready');
  sql("create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;create role authenticator login noinherit password "+lit(password)+";grant anon,authenticated to authenticator;"+
   "alter default privileges in schema public grant all on tables to anon,authenticated,service_role;alter default privileges grant execute on functions to anon,authenticated,service_role;"+
   "create schema auth;create table auth.users(id uuid primary key,email_confirmed_at timestamptz,is_anonymous boolean not null default false);"+
   "create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub'$$;".replace("select nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub'","select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid")+
   "grant usage on schema public,auth to anon,authenticated,service_role;grant execute on function auth.uid() to anon,authenticated,service_role;"+
   "create table public.roadmap_tasks(id uuid);create table public.roadmap_study_sessions(id uuid);"+
   "insert into auth.users(id,email_confirmed_at) values("+lit(owner)+",now()),("+lit(other)+",now());");
  for(const f of files)sql(f);
  for(let n=1;n<=5;n++)sql("insert into roadmap_tasks(id,user_id,title,kind,tags) values("+[lit(id(n)),lit(owner),lit('Synthetic root '+n),"'group'",n<=4?"array['dx']":"'{}'"].join(',')+");");
  for(const [n,parent,tags] of [[10,1,"array['wf','dx']"],[11,2,"'{}'"],[12,5,"'{}'"],[13,3,"array['wf']"],[14,5,"array['wf']"]])
   sql("insert into roadmap_tasks(id,user_id,parent_id,title,tags) values("+[lit(id(n)),lit(owner),lit(id(parent)),lit('Synthetic retained '+n),tags].join(',')+");");
  sql("insert into roadmap_tasks(id,user_id,title,tags) values("+lit(id(20))+","+lit(other)+",'Other owner',array['wf']);");
  send(100,address(100),{title:'Legacy'});
  sql("update akatsuki_requests set status='delivered',delivered_at=now() where seq=100;insert into akatsuki_links(id,user_id,a_app,a_addr,b_app,b_addr,kind,seq,source) values("+[lit(id(30)),lit(owner),"'wf'",json(address(100)),"'rm'",json({id:id(11)}),"'task.upsert'",100,"'wf'"].join(',')+");");
  sql("insert into akatsuki_cursors(user_id,app,last_seq) values("+lit(owner)+",'rm',100);insert into akatsuki_vocab(user_id,ns,id,schema) values("+lit(owner)+",'enum','tts_voice',"+json({values:{ja:{default:'synthetic-voice'}}})+");"+
   "create function public.rm_min_fixture_definer(p_id uuid) returns void language sql security definer set search_path='' as $$update public.roadmap_tasks set title='Definer changed' where id=p_id$$;grant execute on function public.rm_min_fixture_definer(uuid) to authenticated;");
  if(callerModule)callerModule.seedCallerBeforeFence({sql,owner,id,address,lit,json});
  const publicTables=['roadmap_tasks','roadmap_study_sessions','akatsuki_requests','akatsuki_links','akatsuki_cursors','akatsuki_audio'];
  const publicState=()=>digest("jsonb_build_array("+publicTables.map(rows).join(',')+")");
  const baseline=publicState();
  sql("set rm_min.fixture='synthetic-only';\n"+fixture);
  assert.equal(publicState(),baseline);
  assert.equal(sql("select count(*) from ga_private.rm_min_sources;"),'0');
  assert.equal(sql("select count(*) from pg_auth_members where roleid=(select oid from pg_roles where rolname='rm_min_writer');"),'0');
  assert.equal(sql("select has_schema_privilege('rm_min_writer','public','CREATE');"),'f');
  sql("insert into ga_private.rm_min_roots select user_id,id,to_jsonb(t) from roadmap_tasks t where id in ("+[1,2,3,4].map(n=>lit(id(n))).join(',')+");");
  // Every fixture source and event is individually reviewed; no real evidence
  // or automatic source-creation attestation is asserted.
  for(const [n,a,seq] of [[41,address(1),101],[42,address(2),102]]){
   send(seq,a,{title:'Same title',done:false});
   sql("insert into ga_private.rm_min_sources(id,owner_id,address,root_id,first_seq,creation_review,enabled) values("+[lit(id(n)),lit(owner),json(a),lit(id(1)),seq,"'Synthetic independent creation review'",'true'].join(',')+");");
   permit(seq,id(n));
  }
  send(103,address(3),{title:'Unreviewed'});
  const protectedState=()=>digest("jsonb_build_array((select jsonb_agg(to_jsonb(t) order by id) from roadmap_tasks t where id in ("+
    [1,2,3,4,10,11,13,14,20].map(n=>lit(id(n))).join(',')+")), (select to_jsonb(l) from akatsuki_links l where id="+lit(id(30))+"),(select to_jsonb(e) from akatsuki_requests e where seq=100))");
  const preserved=protectedState();
  docker(['run','-d','--name',api,'--network',names,'-p','127.0.0.1::3000','-e','PGRST_DB_URI=postgres://authenticator:'+password+'@db:5432/rm_min_fixture','-e','PGRST_DB_SCHEMAS=public','-e','PGRST_DB_ANON_ROLE=anon','-e','PGRST_JWT_SECRET='+secret,'-e','PGRST_DB_POOL=10','postgrest/postgrest:v12.2.3']);
  const port=docker(['port',api,'3000/tcp']);assert.match(port,/^127\.0\.0\.1:\d+$/);
  const origin='http://'+port;
  const rpc=async(name,args={},token=signed(owner))=>{
   const response=await fetch(origin+'/rpc/'+name,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(args),redirect:'error',signal:AbortSignal.timeout(45000)});
   const body=await response.json().catch(()=>null);
   return {status:response.status,body};
  };
  const good=r=>{assert.equal(r.status,200,JSON.stringify(r.body));return r.body};
  const denied=(r,code)=>{assert.ok(r.status>=400,JSON.stringify(r));if(code)assert.equal(r.body?.code,code,JSON.stringify(r))};
  const conflict=(r,message)=>{assert.equal(r.status,409,JSON.stringify(r));assert.equal(r.body?.code,'PT409',JSON.stringify(r));assert.equal(r.body?.message,message,JSON.stringify(r))};
  await wait(async()=>{const r=await rpc('ga_roadmap_stream_next');return r.status===200},'Signed PostgREST not ready');
  denied(await rpc(receive,{p_seq:101},null));
  denied(await rpc(receive,{p_seq:101},signed(owner,'not-the-fixture-secret')));
  denied(await rpc(receive,{p_seq:101},signed(other)),'42501');
  denied(await rpc(receive,{p_seq:101},signed(owner,secret,true)),'42501');
  denied(await rpc(receive,{p_seq:103}),'42501');
  const beforeEarlyAck=publicState();
  conflict(await rpc(ack,{p_seq:101}),'RM_MIN_RECEIVE_REQUIRED');
  assert.equal(publicState(),beforeEarlyAck);
  assert.equal(sql("select count(*) from ga_private.rm_min_pairs;"),'0');
  assert.equal(sql("select count(*) from ga_private.rm_min_receipts;"),'0');
  const as=s=>"begin;set local role authenticated;set local request.jwt.claims="+lit(JSON.stringify({sub:owner,role:'authenticated',is_anonymous:false}))+";"+s+";commit;";
  for(const statement of ["insert into roadmap_tasks(title,tags) values('Duplicate',array['wf'])",
   "update roadmap_tasks set title='Changed' where id="+lit(id(11)),
   "select public.rm_min_fixture_definer("+lit(id(10))+")",
   "delete from roadmap_tasks where id="+lit(id(1)),
   "delete from roadmap_tasks where id="+lit(id(5)),
   "select public.akatsuki_ack('rm',101,'{}'::jsonb)",
   "update akatsuki_requests set status='delivered' where seq=101",
   "truncate public.akatsuki_cursors"]){
   assert.throws(()=>sql(as(statement)),/RM_MIN_/);
  }
  assert.equal(protectedState(),preserved);
  assert.equal(JSON.parse(good(await rpc('ga_roadmap_stream_next')).event_text).seq,101);
  // Explicitly observe two signed HTTP sessions blocked at the same owner
  // advisory lock, rather than assuming Promise.all proves overlap.
  sql("create table public.rm_min_fixture_barrier(released boolean not null);insert into public.rm_min_fixture_barrier values(false);");
  const blocker=startSql("begin;set application_name='rm-min-barrier';select pg_advisory_xact_lock(hashtextextended("+lit(owner)+"::text,15015));do $$begin for i in 1..400 loop if exists(select from public.rm_min_fixture_barrier where released) then return;end if;perform pg_sleep(0.05);end loop;raise exception 'fixture barrier timeout';end$$;commit;");
  // Handle a failed barrier immediately and release on every path.
  const held=blocker.then(()=>null,e=>e);
  await wait(()=>sql("select exists(select from pg_stat_activity a join pg_locks l on l.pid=a.pid where a.application_name='rm-min-barrier' and l.locktype='advisory' and l.granted);")==='t','Barrier did not acquire owner lock');
  const simultaneous=Promise.all([rpc(receive,{p_seq:101}),rpc(receive,{p_seq:101})]);
  try{await wait(()=>sql("select count(*)>=2 from pg_stat_activity where wait_event_type='Lock' and wait_event='advisory' and query like '%ga_roadmap_receive_task_event%';")==='t','Two independent signed sessions did not block')}
  finally{sql("update public.rm_min_fixture_barrier set released=true;");assert.equal(await held,null);}
  const [a,b]=(await simultaneous).map(good);assert.equal(a.task_id,b.task_id);assert.deepEqual([a.replayed,b.replayed].sort(),[false,true]);
  const taskA=a.task_id;
  const acked=(await Promise.all([rpc(ack,{p_seq:101}),rpc(ack,{p_seq:101})])).map(good);
  assert.deepEqual(acked.map(r=>r.replayed).sort(),[false,true]);
  const second=good(await rpc(receive,{p_seq:102}));assert.notEqual(second.task_id,taskA);good(await rpc(ack,{p_seq:102}));const taskB=second.task_id;
  assert.equal(sql("select count(*) from ga_private.rm_min_pairs;"),'2');
  assert.equal(sql("select count(*) from ga_private.rm_min_receipts;"),'2');
  assert.equal(sql("select count(*) from public.roadmap_tasks where user_id="+lit(owner)+" and id in ("+lit(taskA)+","+lit(taskB)+");"),'2');
  const linkA=sql("select id from akatsuki_links where user_id="+lit(owner)+" and a_addr="+json(address(1))+";");
  for(const [seq,addr,p,source] of [[104,address(1),{title:'Updated A',done:true},id(41)],[105,address(2),{del:true},id(42)],[106,address(2),{title:'Restored B',done:false},id(42)]]){
   send(seq,addr,p);permit(seq,source);
  }
  conflict(await rpc(receive,{p_seq:106}),'RM_MIN_EVENT_ORDER');
  for(const [seq,task,orphan] of [[104,taskA,false],[105,taskB,true],[106,taskB,false]]){
   const r=good(await rpc(receive,{p_seq:seq}));assert.equal(r.task_id,task);assert.equal(r.source_deleted,orphan);
   const state=publicState();assert.equal(good(await rpc(receive,{p_seq:seq})).replayed,true);assert.equal(publicState(),state);
   good(await rpc(ack,{p_seq:seq}));const after=publicState();assert.equal(good(await rpc(ack,{p_seq:seq})).replayed,true);assert.equal(publicState(),after);
  }
  assert.equal(good(await rpc(receive,{p_seq:101})).last_seq,104);
  assert.equal(sql("select id from akatsuki_links where user_id="+lit(owner)+" and a_addr="+json(address(1))+";"),linkA);
  // Failed genuine receipt rolls back the new task update and pair progress.
  send(107,address(1),{title:'Retry after failure'});permit(107,id(41));
  sql("create function public.rm_min_fixture_fail() returns trigger language plpgsql as $$begin return null;end$$;create trigger rm_min_fixture_fail before insert on ga_private.rm_min_receipts for each row execute function public.rm_min_fixture_fail();");
  const beforeFail=publicState();conflict(await rpc(receive,{p_seq:107}),'RM_MIN_RECEIPT_NOT_SAVED');assert.equal(publicState(),beforeFail);
  assert.equal(sql("select last_seq from ga_private.rm_min_pairs where source_id="+lit(id(41))+";"),'104');
  sql("drop trigger rm_min_fixture_fail on ga_private.rm_min_receipts;drop function public.rm_min_fixture_fail();");
  assert.equal(good(await rpc(receive,{p_seq:107})).task_id,taskA);good(await rpc(ack,{p_seq:107}));
  sql("update ga_private.rm_min_sources set enabled=false where id="+lit(id(41))+";");
  denied(await rpc(receive,{p_seq:101}),'42501');
  send(108,address(2),{title:'Other source continues'});permit(108,id(42));
  assert.equal(good(await rpc(receive,{p_seq:108})).task_id,taskB);good(await rpc(ack,{p_seq:108}));
  assert.equal(sql("select status from akatsuki_requests where seq=103;"),'pending');
  assert.equal(sql("select count(*) from ga_private.rm_min_pairs;"),'2');
  assert.equal(sql("select count(*) from ga_private.rm_min_receipts where ack_result is not null;"),'7');
  sql(as("update roadmap_tasks set title='Ordinary edit' where id="+lit(id(12))));
  sql(as("insert into roadmap_tasks(id,title,parent_id) values("+lit(id(31))+",'Ordinary create',"+lit(id(5))+")"));
  sql(as("delete from roadmap_tasks where id="+lit(id(31))));
  sql(as("insert into akatsuki_requests(seq,from_app,to_app,kind,src_addr,payload,idempotency_key) values(109,'study','rm','session.completed',"+json(address(109))+",'{}','synthetic:109');select public.akatsuki_ack('rm',109)"));
  sql(as("insert into akatsuki_requests(seq,from_app,to_app,kind,src_addr,payload,idempotency_key) values(110,'study','tts','audio.wanted',"+json(address(110))+","+json({lang:'ja',voice:'synthetic-voice',items:[{key:'fixture-audio',text:'Synthetic'}]})+",'synthetic:110')"));
  assert.equal(sql("select status from akatsuki_requests where seq=110;"),'delivered');
  assert.equal(sql("select count(*) from akatsuki_audio where status='wanted';"),'1');
  assert.equal(protectedState(),preserved);
  t.diagnostic(JSON.stringify({independentSignedWaiters:2,sameOwnerSources:2,newTasks:2,acknowledgedEvents:7,duplicateTasks:0,oldReceiptsFabricated:0,preservedLegacy:true,ordinaryWrites:true,productionQualified:false}));
  if(clientRecovery){
   const {clientRecoveryAcceptance}=await import('./client-recovery.mjs');
   await clientRecoveryAcceptance({t,names,db,api,origin,password,secret,docker,psqlArgs,sql,
    owner,other,signed,id,address,lit,json,send,permit,publicState,protectedState,
    commonplaceRoot:root,
    // Only the integrated App stream fixture retains one extra ordinary row
    // for the second signed owner. The original qualification expects id(20).
    expectedOtherTaskIds:appStream?[id(20),id(481)]:[id(20)],
    callerQualification:nativeSafety?async context=>{
      let installWitness=null;
      if(installReview){const {createInstallReviewWitness}=await import('../minimum-install-review/acceptance.mjs');installWitness=await createInstallReviewWitness(context);}
      let aclWitness=null;
      const acl=privilegeScope?await import('../minimum-privilege-scope/acceptance.mjs'):null;
      let preparePlan=null;
      if(privilegeScope){
        const {prepareAcl}=await import('../minimum-closure/prepare.mjs');
        const {parseInstallCatalog}=await import('../minimum-install-review/review.mjs');
        const query=await readFile(new URL('../minimum-install-review/catalog-metadata.sql',import.meta.url),'utf8');
        preparePlan=()=>prepareAcl(parseInstallCatalog(context.sql(query)));
      }
      await callerModule.callerCompatibilityAcceptance({...context,installReviewBefore:()=>{
        installWitness?.before();
        if(acl)aclWitness=acl.rehearseScopedPrivileges(context,preparePlan);
      }});
      const {nativeSafetyAcceptance}=await import('../minimum-native-safety/acceptance.mjs');
      await nativeSafetyAcceptance(context);
      if(nativeDocument){const {nativeDocumentAcceptance}=await import('../minimum-document/acceptance.mjs');await nativeDocumentAcceptance(context);}
      if(appStream){const {appStreamAcceptance}=await import('../minimum-app-stream/acceptance.mjs');await appStreamAcceptance(context);}
      if(sourceWitness){const {sourceWitnessAcceptance}=await import('../minimum-source-witness/acceptance.mjs');await sourceWitnessAcceptance(context);}
      if(installWitness)installWitness.after();
      if(aclWitness)aclWitness.verifyScopedAcl();
     }:callerModule?.callerCompatibilityAcceptance});
  }
 }finally{
  for(const name of [api,db])try{docker(['rm','-f',name])}catch{}
  try{docker(['network','rm',names])}catch{}
 }
});
