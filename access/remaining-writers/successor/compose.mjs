// One synthetic full-package transaction and its pre-admission inverse.
// There is intentionally no hosted profile or owner-local SQL output path.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {composeDraft} from '../../private-package-successor/compose.mjs';
import {serverJournalDelta} from '../server-journal/prepare.mjs';
import {serverJournalInverse,serverJournalInstalledGuardSql} from '../server-journal/inverse.mjs';
import {fenceForward,fenceInverse} from '../suggestion-containment/prepare.mjs';
import {aclForward,aclInverse} from '../suggestion-containment/acl.mjs';
import {lit,privateTables,fenceFunctions,fenceTriggers,beforeWitness,afterWitness} from './witness.mjs';
const sha=s=>createHash('sha256').update(s).digest('hex');
const blob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const exact=(s,a,b)=>{assert.equal(s.split(a).length,2,'Containment package anchor: '+a);return s.replace(a,()=>b)};
export const sourcePins={
 '../../private-package-successor/compose.mjs':'0b1718000baf2ebf796865653d6b83b0f3857095',
 '../server-journal/prepare.mjs':'7e52ad131b98e0520a12fdfe37d2e05023ad8d8d',
 '../server-journal/component.sql':'8e536283c40f733b8c2f14518c6c661a588511bd',
 '../suggestion-containment/prepare.mjs':'cc52051d6acff2adcc7e92f45a01f704ddf8cd64',
 '../suggestion-containment/component.sql':'427872eb42a88f8a3b2c1690883a7f0042a79964',
 '../suggestion-containment/acl.mjs':'f74bb9a50874ea0b6111ba436c7f9d61e3c8ac10'
};
export async function verifySources(){
 for(const [path,pin] of Object.entries(sourcePins))assert.equal(blob(await readFile(new URL(path,import.meta.url),'utf8')),pin,path);
}
const fail=(test,code)=>'if not coalesce(('+test+'),false) then raise exception '+lit(code)+';end if;\n';
export const emptyGuard="do $rm_containment_empty$ begin\n"+privateTables.map(t=>
 fail('not exists(select from ga_private.'+t+')','RM_CONTAINMENT_INVERSE_NONEMPTY')).join('')+"end $rm_containment_empty$;\n";
const locks='lock table '+privateTables.map(t=>'ga_private.'+t).join(',')+' in access exclusive mode;\n';
export function componentBody(s,marker){
 assert.equal((s.match(/^begin;$/gm)||[]).length,1);
 assert.equal((s.match(/^commit;$/gm)||[]).length,1);
 assert.ok(s.startsWith('begin;\n')&&/\ncommit;\s*$/.test(s)&&!/^rollback;$/m.test(s));
 const body=s.replace(/^begin;\n/,'').replace(/\ncommit;\s*$/,'\n');
 assert.ok(!/^begin;|^commit;|^rollback;/m.test(body));
 return 'set local '+marker+"='synthetic-only';\n"+body;
}
async function fenceShapeGuard(){
 const component=await readFile(new URL('../suggestion-containment/component.sql',import.meta.url),'utf8');
 let s='';
 for(const [sig,tag,result,definer,allowed] of fenceFunctions){
  const name=sig.split('(')[0];
  const re=new RegExp('^create function '+name.replaceAll('.','\\.')+'\\(([^\\n]*)\\) returns [^\\n]+\\nlanguage [^\\n]+ as \\$'+tag+'\\$([\\s\\S]*?)\\$'+tag+'\\$;','gm');
  const matches=[...component.matchAll(re)];assert.equal(matches.length,1,name);
  const args=matches[0][1].trim()?matches[0][1].split(',').map(x=>x.trim().split(/\s+/)[0]):[];
  const body=matches[0][2],config=['search_path=""',...(tag==='effect'?['TimeZone=UTC']:[])];
  s+=fail("exists(select from pg_proc p where p.oid=to_regprocedure("+lit(sig)+") and p.proowner='postgres'::regrole and p.prokind='f' and p.prolang=(select oid from pg_language where lanname='plpgsql') and p.prorettype="+lit(result)+"::regtype and p.prosecdef="+definer+" and p.provolatile='v' and p.proparallel='u' and not p.proleakproof and not p.proisstrict and not p.proretset and p.provariadic=0 and p.pronargdefaults=0 and p.prosupport=0 and p.procost=100 and p.prorows=0 and p.proargdefaults is null and p.proargmodes is null and p.proallargtypes is null and p.probin is null and p.prosqlbody is null and p.proconfig=array["+config.map(lit).join(',')+"]::text[] and coalesce(p.proargnames,array[]::text[])=array["+args.map(lit).join(',')+"]::text[] and p.prosrc="+lit(body)+")",'RM_CONTAINMENT_FENCE_ROUTINE_SHAPE');
  s+=fail("exists(select from pg_proc p where p.oid=to_regprocedure("+lit(sig)+") and p.proacl is not null) and (select count(*)="+(allowed.length+1)+" from pg_proc p cross join lateral aclexplode(nullif(p.proacl,'{}'::aclitem[])) a where p.oid=to_regprocedure("+lit(sig)+")) and not exists(select from pg_proc p cross join lateral aclexplode(nullif(p.proacl,'{}'::aclitem[])) a where p.oid=to_regprocedure("+lit(sig)+") and (a.grantor<>p.proowner or a.grantee=0 or pg_get_userbyid(a.grantee) not in ("+['postgres',...allowed].map(lit).join(',')+") or a.privilege_type<>'EXECUTE' or a.is_grantable))",'RM_CONTAINMENT_FENCE_ACL');
  for(const actor of ['anon','authenticated','service_role','authenticator','cp_excel_owner','rm_min_writer','rm_wf_command_writer'])
   s+=fail((allowed.includes(actor)?'':'not ')+"has_function_privilege("+lit(actor)+","+lit(sig)+",'EXECUTE')",'RM_CONTAINMENT_FENCE_EFFECTIVE');
 }
 for(const [table,name,fn,type] of fenceTriggers)s+=fail("exists(select from pg_trigger where tgrelid="+lit('public.'+table)+"::regclass and tgname="+lit(name)+" and tgfoid="+lit('ga_private.'+fn+'()')+"::regprocedure and tgtype="+type+" and tgenabled='A' and not tgisinternal and not tgdeferrable and not tginitdeferred and tgconstraint=0 and tgconstrrelid=0 and tgconstrindid=0 and tgparentid=0 and tgnargs=0 and tgargs='\\x'::bytea and tgattr=''::int2vector and tgqual is null and tgoldtable is null and tgnewtable is null)",'RM_CONTAINMENT_FENCE_TRIGGER_SHAPE');
 return 'do $rm_containment_fence_shape$ begin\n'+s+'end $rm_containment_fence_shape$;\n';
}
export async function composeFixturePackage(base){
 await verifySources();
 const prior=await composeDraft(base,'fixture');
 const stages=[
  ['server-journal',await serverJournalDelta(),'rm_wf_server_journal.fixture'],
  ['suggestion-fences',fenceForward(),'rm_suggestion_containment.fixture'],
  ['ten-privilege-cells',aclForward(),'rm_suggestion_containment.fixture']
 ];
 const forward=stages.map(([name,sql,marker])=>'-- Containment stage: '+name+'\n'+componentBody(sql,marker)).join('\n');
 const journalGuard=await serverJournalInstalledGuardSql();
 const fenceGuard=await fenceShapeGuard();
 const inverseFence=componentBody(fenceInverse(),'rm_suggestion_containment.fixture');
 const fenceGuardEnd=inverseFence.indexOf('end $guard$;');assert.ok(fenceGuardEnd>0);
 // The old component guard also pins the exact modified command guard and
 // journal bodies. Keep it alongside the full new helper/trigger checks.
 const fenceBodies=inverseFence.slice(0,fenceGuardEnd+'end $guard$;'.length)+'\n';
 const inverse=[
  '-- Containment inverse: ten-privilege-cells',componentBody(aclInverse(),'rm_suggestion_containment.fixture'),
  '-- Containment inverse: suggestion-fences',inverseFence,
  '-- Containment inverse: server-journal',componentBody(await serverJournalInverse(),'rm_wf_server_journal.fixture')
 ].join('\n');
 const f=exact(prior.f,'\ncommit;\n','\n'+beforeWitness+forward+'\n'+locks+emptyGuard+journalGuard+fenceGuard+fenceBodies+afterWitness+'commit;\n');
 // All old locks/target checks precede this hook. Every new component is
 // removed before the old successor checks its exact installed predecessor.
 const markers="set local rm_wf_server_journal.fixture='synthetic-only';\nset local rm_suggestion_containment.fixture='synthetic-only';\n";
 const i=exact(prior.i,'do $rm_pkg_installed$ begin\n',markers+locks+emptyGuard+journalGuard+fenceGuard+beforeWitness+inverse+'\n'+afterWitness+'do $rm_pkg_installed$ begin\n');
 for(const s of [f,i]){
  assert.equal((s.match(/^begin;$/gm)||[]).length,1);
  assert.equal((s.match(/^commit;$/gm)||[]).length,1);
  assert.equal(s.split("raise exception 'RM_A5C_REVIEW_ONLY_NOT_APPROVED'").length,2);
  assert.ok(s.includes("current_database()='rm_min_fixture'")&&!s.includes("'supabase_admin'::regrole"));
 }
 assert.ok(i.indexOf('RM_CONTAINMENT_INVERSE_NONEMPTY')<i.indexOf('-- Containment inverse: ten-privilege-cells'));
 return {f,i,manifest:{protocol:'rm.a5c.containment-package-fixture.v1',sourcePins,
  predecessor:{forward:sha(prior.f),inverse:sha(prior.i)},components:stages.map(([name,sql])=>({name,sha256:sha(sql)})),
  forward:sha(f),inverse:sha(i),singleTransaction:true,entryRefusalRetained:true,emptyStateInverseOnly:true,
  privateBytesBound:false,privateSemanticWriterClosureVerified:false,productionQualified:false,
  installationAuthorized:false,activationAuthorized:false,hostedProfileAvailable:false}};
}
