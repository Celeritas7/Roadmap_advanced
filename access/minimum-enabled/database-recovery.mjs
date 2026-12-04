// Logical recovery rehearsal for this process's synthetic containers only.
// No archive, credentials, hosted target or apply mode is accepted from users.
// Roles/schema/data are restored; fixture passwords are reset separately.
// This does not qualify Supabase Auth, Storage, provider configuration or a
// production backup. Source containers remain intact throughout the rehearsal.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash,createHmac} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';

const owner='a5c00000-0000-4000-8000-000000000001';
const schemas="('auth','public','ga_private')";
const hash=value=>createHash('sha256').update(value).digest('hex');
const lit=value=>"'"+String(value).replaceAll("'","''")+"'";
const ident=value=>'"'+String(value).replaceAll('"','""')+'"';
const aggregate=query=>"select coalesce(jsonb_agg(to_jsonb(q) order by to_jsonb(q)::text collate \"C\"),'[]'::jsonb)::text from ("+query+") q;";
const role=expression=>"case when "+expression+"=0 then 'PUBLIC' else pg_get_userbyid("+expression+") end";
// aclexplode rejects zero-dimensional empty arrays; NULL yields no ACL rows.
const acl=expression=>"(select coalesce(jsonb_agg(jsonb_build_array("+role('a.grantor')+","+role('a.grantee')+",a.privilege_type,a.is_grantable) order by "+role('a.grantor')+","+role('a.grantee')+",a.privilege_type,a.is_grantable),'[]'::jsonb) from aclexplode(nullif("+expression+",'{}'::aclitem[])) a)";

// Name-based identities and effective ACL entries intentionally exclude OIDs,
// physical heap positions, transaction counters and password hashes.
const catalogQueries={
 database:"select d.datname,pg_get_userbyid(d.datdba) as owner,ts.spcname as tablespace,"+
  "to_jsonb(d)-array['oid','datdba','dattablespace','datfrozenxid','datminmxid','datacl'] as properties,"+
  acl("coalesce(d.datacl,acldefault('d',d.datdba))")+" as acl from pg_database d join pg_tablespace ts on ts.oid=d.dattablespace where d.datname=current_database()",
 roles:"select to_jsonb(r)-array['oid','rolpassword'] as properties from pg_roles r",
 memberships:"select pg_get_userbyid(m.roleid) as role,pg_get_userbyid(m.member) as member,pg_get_userbyid(m.grantor) as grantor,"+
  "m.admin_option,m.inherit_option,m.set_option from pg_auth_members m",
 roleSettings:"select case when s.setrole=0 then 'ALL' else pg_get_userbyid(s.setrole) end as role,"+
  "case when s.setdatabase=0 then 'ALL' else d.datname end as database,s.setconfig from pg_db_role_setting s left join pg_database d on d.oid=s.setdatabase",
 schemas:"select n.nspname,pg_get_userbyid(n.nspowner) as owner,"+acl("coalesce(n.nspacl,acldefault('n',n.nspowner))")+" as acl from pg_namespace n where n.nspname in "+schemas,
 relations:"select n.nspname,c.relname,c.relkind,pg_get_userbyid(c.relowner) as owner,c.relpersistence,c.relrowsecurity,c.relforcerowsecurity,c.relreplident,c.reloptions,"+
  acl("coalesce(c.relacl,case when c.relkind='S' then acldefault('s',c.relowner) else acldefault('r',c.relowner) end)")+" as acl,"+
  "case when c.relkind in ('v','m') then pg_get_viewdef(c.oid,true) else null end as view_definition,"+
  "obj_description(c.oid,'pg_class') as comment from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in "+schemas+" and c.relkind in ('r','p','v','m','S','f')",
 columns:"select n.nspname,c.relname,a.attnum,a.attname,format_type(a.atttypid,a.atttypmod) as type,a.attnotnull,a.attidentity,a.attgenerated,a.attstorage,a.attcompression,"+
  "pg_get_expr(d.adbin,d.adrelid,true) as default_expression,"+acl('a.attacl')+" as acl,"+
  "col_description(c.oid,a.attnum) as comment from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace "+
  "left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum where n.nspname in "+schemas+" and c.relkind in ('r','p','v','m','f') and a.attnum>0 and not a.attisdropped",
 constraints:"select n.nspname,c.relname,k.conname,k.contype,k.condeferrable,k.condeferred,k.convalidated,k.connoinherit,pg_get_constraintdef(k.oid,true) as definition "+
  "from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in "+schemas,
 indexes:"select n.nspname,c.relname as table_name,i.relname as index_name,x.indisunique,x.indisprimary,x.indisvalid,x.indisready,pg_get_indexdef(i.oid) as definition "+
  "from pg_index x join pg_class c on c.oid=x.indrelid join pg_class i on i.oid=x.indexrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in "+schemas,
 policies:"select n.nspname,c.relname,p.polname,p.polcmd,p.polpermissive,(select jsonb_agg("+role('r.id')+" order by "+role('r.id')+") from unnest(p.polroles) r(id)) as roles,"+
  "pg_get_expr(p.polqual,p.polrelid,true) as using_expression,pg_get_expr(p.polwithcheck,p.polrelid,true) as check_expression from pg_policy p join pg_class c on c.oid=p.polrelid "+
  "join pg_namespace n on n.oid=c.relnamespace where n.nspname in "+schemas,
 triggers:"select n.nspname,c.relname,t.tgname,t.tgenabled,pg_get_triggerdef(t.oid,true) as definition from pg_trigger t join pg_class c on c.oid=t.tgrelid "+
  "join pg_namespace n on n.oid=c.relnamespace where n.nspname in "+schemas+" and not t.tgisinternal",
 functions:"select n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) as arguments,pg_get_userbyid(p.proowner) as owner,pg_get_functiondef(p.oid) as definition,"+
  acl("coalesce(p.proacl,acldefault('f',p.proowner))")+" as acl,obj_description(p.oid,'pg_proc') as comment from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in "+schemas+" and p.prokind<>'a'",
 defaultGrants:"select pg_get_userbyid(d.defaclrole) as owner,n.nspname,d.defaclobjtype,"+acl('d.defaclacl')+" as acl from pg_default_acl d left join pg_namespace n on n.oid=d.defaclnamespace",
 sequences:"select s.schemaname,s.sequencename,s.sequenceowner,s.data_type::text,s.start_value,s.min_value,s.max_value,s.increment_by,s.cycle,s.cache_size "+
  "from pg_sequences s where s.schemaname in "+schemas,
 sequenceOwners:"select ns.nspname,seq.relname,nt.nspname as table_schema,t.relname as table_name,a.attname,d.deptype from pg_class seq join pg_namespace ns on ns.oid=seq.relnamespace "+
  "join pg_depend d on d.classid='pg_class'::regclass and d.objid=seq.oid and d.refclassid='pg_class'::regclass and d.deptype in ('a','i') "+
  "join pg_class t on t.oid=d.refobjid join pg_namespace nt on nt.oid=t.relnamespace join pg_attribute a on a.attrelid=t.oid and a.attnum=d.refobjsubid "+
  "where seq.relkind='S' and ns.nspname in "+schemas,
 extensions:"select e.extname,e.extversion,e.extrelocatable,n.nspname,pg_get_userbyid(e.extowner) as owner,e.extcondition,"+
  "(select jsonb_agg(c::regclass::text order by c::regclass::text) from unnest(e.extconfig) c) as configuration_tables from pg_extension e join pg_namespace n on n.oid=e.extnamespace",
};

// Include only the first bounded stderr line, never stdout/archive bytes or a
// child-process error object (which can retain those bytes).
const failureDetail=error=>String(error?.stderr?.toString()||error?.message||'unknown failure').trim().split(/\r?\n/,1)[0].slice(0,360);
function witness(read){
 const query=(statement,group)=>{
  try{return read(statement)}catch(error){throw Error('Recovery witness '+group+' failed: '+failureDetail(error))}
 };
 const result={catalog:{},tables:[],sequences:[]};
 for(const [name,source] of Object.entries(catalogQueries))result.catalog[name]=hash(query("set timezone='UTC';"+aggregate(source),'catalog.'+name));
 const tables=JSON.parse(query(aggregate("select n.nspname,c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in "+schemas+" and c.relkind in ('r','p')"),'table-inventory'));
 assert.ok(tables.some(t=>t.nspname==='ga_private'&&t.relname==='rm_min_receipts'),'Recovery receipt table missing');
 assert.equal(query("select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind in ('r','p','f','m') and n.nspname not in "+schemas+" and n.nspname not like 'pg_%' and n.nspname<>'information_schema';",'schema-boundary'),'0','Unknown fixture schema needs recovery review');
 for(const table of tables){
  const name=ident(table.nspname)+'.'+ident(table.relname);
  const data=JSON.parse(query("set timezone='UTC';select jsonb_build_object('rows',count(*),'sha256',encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text collate \"C\"),'[]'::jsonb)::text,'UTF8')),'hex'))::text from "+name+' r;','table.'+table.nspname+'.'+table.relname));
  result.tables.push({schema:table.nspname,name:table.relname,...data});
 }
 const sequences=JSON.parse(query(aggregate("select schemaname,sequencename from pg_sequences where schemaname in "+schemas),'sequence-inventory'));
 for(const sequence of sequences){
  const value=JSON.parse(query('select jsonb_build_object(\'last_value\',last_value::text,\'is_called\',is_called)::text from '+ident(sequence.schemaname)+'.'+ident(sequence.sequencename)+';','sequence.'+sequence.schemaname+'.'+sequence.sequencename));
  result.sequences.push({schema:sequence.schemaname,name:sequence.sequencename,...value});
 }
 return result;
}

const binaryDocker=(args,input)=>{
 try{return execFileSync('docker',args,{input,encoding:null,stdio:['pipe','pipe','pipe'],timeout:180000,maxBuffer:32*1024*1024})}
 catch(error){throw Error('Recovery '+args.find(arg=>/^pg_(dumpall|dump|restore)$/.test(arg))+' failed: '+failureDetail(error))}
};
async function waitFor(check,label){
 const deadline=Date.now()+30000;let last='not ready';
 while(Date.now()<deadline){
  try{if(await check())return}catch(error){last=String(error?.message??error).slice(0,180)}
  await delay(250);
 }
 throw Error(label+': '+last);
}

export function createDatabaseRecovery({t,names,db,api,origin,password,secret,docker,sql,psqlArgs}){
 assert.match(names,/^rm-min-[0-9a-f]{12}$/);assert.equal(db,names+'-db');assert.equal(api,names+'-api');
 assert.deepEqual(psqlArgs,['exec','-i',db,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','rm_min_fixture']);
 assert.match(password,/^[0-9a-f]{48}$/);assert.match(secret,/^[0-9a-f]{64}$/);
 const url=new URL(origin);assert.equal(url.protocol,'http:');assert.equal(url.hostname,'127.0.0.1');assert.equal(url.pathname,'/');
 assert.ok(url.port&&!url.username&&!url.password&&!url.search&&!url.hash);
 const restoredDb=names+'-restore-db',restoredApi=names+'-restore-api';
 let saved=null,restoring=false,restored=false,dbCreated=false,apiCreated=false,sourceApiStopped=false;
 const originalQuery=statement=>docker(['exec','-i',db,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','rm_min_fixture'],statement);
 const restoredQuery=(statement,database='rm_min_fixture')=>docker(['exec','-i',restoredDb,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d',database],statement);
 const diagnostic=(phase,stage,details={})=>t?.diagnostic(JSON.stringify({minimumDatabaseRecoveryProgress:{phase,stage,...details}}));
 function sourcePort(){
  try{const port=docker(['port',api,'3000/tcp']);return /^127\.0\.0\.1:\d+$/.test(port)?port:'unavailable'}catch{return 'unavailable'}
 }
 function restartSourceAfterFailure(phase){
  if(!sourceApiStopped)return;
  const before=sourcePort();
  try{
   docker(['start',api]);sourceApiStopped=false;
   const after=sourcePort();
   diagnostic(phase,'source-api-restarted',{portBefore:before,portAfter:after,originalPort:'127.0.0.1:'+url.port,originalPortRetained:after==='127.0.0.1:'+url.port});
  }catch{diagnostic(phase,'source-api-restart-failed',{portBefore:before})}
  // An automatically published host port can change after stop/start. The
  // original test failure takes priority; root owns final source cleanup.
 }
 function guard(query){
  assert.equal(query("select current_database()='rm_min_fixture' and current_user='postgres' and session_user='postgres' and current_setting('server_version_num')::int=170006 "+
   "and to_regprocedure('ga_private.rm_min_fence()') is not null and to_regprocedure('public.ga_roadmap_minimum_snapshot()') is not null "+
   "and exists(select from pg_roles where rolname='rm_min_writer' and not rolcanlogin and not rolsuper and not rolbypassrls);"),'t','Recovery target is not the synthetic minimum fixture');
 }
 function token(){
  const header=Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url');
  const claims=Buffer.from(JSON.stringify({sub:owner,role:'authenticated',is_anonymous:false,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url');
  return header+'.'+claims+'.'+createHmac('sha256',secret).update(header+'.'+claims).digest('base64url');
 }
 async function ready(){
  await waitFor(async()=>{
   const response=await fetch(origin+'/rpc/ga_roadmap_minimum_snapshot',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token()},body:'{}',redirect:'error',signal:AbortSignal.timeout(1000)});
   if(response.status!==200)return false;
   const body=await response.json();return body?.protocol==='rm-a5c-minimum-snapshot-v1'&&body.owner_id===owner&&body.complete===true&&body.productionQualified===false;
  },'Signed API did not recover');
 }
 async function quiescent(){
  await waitFor(()=>originalQuery("select count(*) from pg_stat_activity where datname='rm_min_fixture' and backend_type='client backend' and pid<>pg_backend_pid();")==='0','Fixture has other database clients');
 }
 function summary(){return {databaseArchiveSha256:saved.archiveHash,rolesSha256:saved.rolesHash,tableCount:saved.witness.tables.length,
  sequenceCount:saved.witness.sequences.length,catalogGroups:Object.keys(saved.witness.catalog).length,productionQualified:false};}
 async function checkpoint(){
  assert.equal(saved,null,'Only one checkpoint is allowed');assert.equal(restoring,false);assert.equal(restored,false);guard(originalQuery);
  let stage='stop-source-api';
  try{
   docker(['stop',api]);sourceApiStopped=true;diagnostic('checkpoint','source-api-stopped');
   stage='quiescent';
   await quiescent();
   stage='capture-witness';
   const before=witness(originalQuery);
   diagnostic('checkpoint','witness-captured',{catalogGroups:Object.keys(before.catalog).length,tableCount:before.tables.length,sequenceCount:before.sequences.length});
   stage='capture-roles';
   const roles=binaryDocker(['exec',db,'pg_dumpall','-U','postgres','--roles-only','--no-role-passwords']).toString('utf8');
   assert.equal(roles.split(/^CREATE ROLE postgres;$/m).length,2,'Expected the one bootstrap role');
   assert.ok(roles.includes('CREATE ROLE rm_min_writer;')&&roles.includes('CREATE ROLE authenticator;'));
   assert.ok(!/\bPASSWORD\s+/i.test(roles),'Role archive must exclude passwords');
   stage='capture-database';
   const archive=binaryDocker(['exec',db,'pg_dump','-U','postgres','-d','rm_min_fixture','--format=custom']);
   assert.equal(archive.subarray(0,5).toString('ascii'),'PGDMP');
   stage='verify-checkpoint-source';
   assert.deepEqual(witness(originalQuery),before,'Checkpoint source changed while capturing');
   saved={archive,roles,archiveHash:hash(archive),rolesHash:hash(roles),witness:before};
   diagnostic('checkpoint','captured');
   // Keep the source API quiescent until the replacement binds this exact
   // origin. Restarting an ephemeral publication can silently change its port.
  }catch(error){
   diagnostic('checkpoint','failed',{operation:stage});restartSourceAfterFailure('checkpoint');throw error;
  }
  return summary();
 }
 async function restore(){
  assert.ok(saved,'Capture the exact fixture checkpoint first');assert.equal(restoring,false);assert.equal(restored,false);assert.equal(psqlArgs[2],db);assert.equal(sourceApiStopped,true);restoring=true;
  let stage='verify-source';
  try{
   guard(originalQuery);await quiescent();
   assert.deepEqual(witness(originalQuery),saved.witness,'Source changed after checkpoint; restore must be reviewed again');
   assert.equal(hash(saved.archive),saved.archiveHash,'Database archive changed');assert.equal(hash(saved.roles),saved.rolesHash,'Role archive changed');
   stage='create-fresh-database';diagnostic('restore','source-verified');
   // Record ownership after creation, before starting. A start/port-bind
   // failure must still remove our container without claiming an existing name.
   docker(['create','--name',restoredDb,'--network',names,'-e','POSTGRES_PASSWORD='+password,'postgres:17.6']);dbCreated=true;
   docker(['start',restoredDb]);
   await waitFor(()=>docker(['exec',restoredDb,'pg_isready','-h','127.0.0.1','-U','postgres','-d','postgres']).includes('accepting connections')&&restoredQuery('select current_database();','postgres')==='postgres','Fresh recovery database not ready');
   assert.equal(restoredQuery("select count(*) from pg_database where datname='rm_min_fixture';",'postgres'),'0');
   stage='restore-roles';
   // The official image already created only its bootstrap postgres role.
   // Keep every ALTER ROLE and membership grant from the captured role script.
   restoredQuery(saved.roles.replace(/^CREATE ROLE postgres;$/m,'-- Bootstrap role already exists in the fresh cluster.'),'postgres');
   restoredQuery('alter role authenticator password '+lit(password)+';','postgres');
   stage='restore-database';
   binaryDocker(['exec','-i',restoredDb,'pg_restore','-U','postgres','--dbname=postgres','--create','--exit-on-error'],saved.archive);
   stage='verify-restored-witness';
   guard(restoredQuery);
   assert.deepEqual(witness(restoredQuery),saved.witness,'Restored database identity, data or permissions differ');
   diagnostic('restore','witness-verified');stage='start-replacement-api';
   psqlArgs[2]=restoredDb;
   docker(['create','--name',restoredApi,'--network',names,'-p','127.0.0.1:'+url.port+':3000',
    '-e','PGRST_DB_URI=postgres://authenticator:'+password+'@'+restoredDb+':5432/rm_min_fixture',
    '-e','PGRST_DB_SCHEMAS=public','-e','PGRST_DB_ANON_ROLE=anon','-e','PGRST_JWT_SECRET='+secret,'-e','PGRST_DB_POOL=10','postgrest/postgrest:v12.2.3']);apiCreated=true;
   docker(['start',restoredApi]);
   stage='signed-readiness';
   await ready();restored=true;
   const result={...summary(),freshCluster:true,rowsAndCatalogEqual:true,sourceRetained:true,fixtureCredentialsReset:true};
   t?.diagnostic(JSON.stringify({minimumDatabaseRecovery:result}));return result;
  }catch(error){
   diagnostic('restore','failed',{operation:stage});
   try{cleanup()}catch{diagnostic('restore','replacement-cleanup-failed')}
   restartSourceAfterFailure('restore');
   throw error;
  }finally{restoring=false;}
 }
 function cleanup(){
  const failures=[];
  if(apiCreated){try{docker(['rm','-f',restoredApi])}catch(error){failures.push(error)}finally{apiCreated=false}}
  if(dbCreated){try{docker(['rm','-f',restoredDb])}catch(error){failures.push(error)}finally{dbCreated=false}}
  psqlArgs[2]=db;
  if(failures.length)throw new AggregateError(failures,'Disposable recovery cleanup failed');
 }
 return Object.freeze({checkpoint,restore,cleanup});
}
