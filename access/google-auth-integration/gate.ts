// Bind one verified SDK credential to one document. No storage or data RPCs
// are owned here. The previous qualified document retirement is reused.
import {createOwnerDocument,type DocumentSession} from '../minimum-document/owner-document.ts'
type Session={access_token:string;expires_at?:number;user:{id:string;is_anonymous?:boolean}}|null
type User={id:string;is_anonymous?:boolean;email?:string}|null
type Port={read:()=>Promise<Session>;verify:(token:string)=>Promise<User>;subscribe:(f:(event:string,s:Session)=>void)=>()=>void}
type Status='checking'|'signed-out'|'verified'|'unavailable'|'reload-required'
type View=Readonly<{status:Status;owner:string|null;email:string|null;reason:string}>
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const refused=()=>Error('A verified current account is required.')
export function createSdkAccountGate(port:Port,{online=()=>true,now=()=>Date.now(),defer=(f:()=>void)=>queueMicrotask(f)}:{online?:()=>boolean;now?:()=>number;defer?:(f:()=>void)=>void}={}){
 let view:View=Object.freeze({status:'checking',owner:null,email:null,reason:'initial-session'})
 let revision=0,started=false,terminal=false,explicit=false
 let doc:ReturnType<typeof createOwnerDocument>|null=null
 let pending:{session:DocumentSession;expires:number}|null=null
 const listeners=new Set<()=>void>()
 function publish(status:Status,reason:string,owner:string|null=null,email:string|null=null){
  view=Object.freeze({status,reason,owner,email})
  for(const f of listeners)try{f()}catch{/* no observer may prevent retirement */}
 }
 function finishRetirement(reason:string){
  if(terminal)return
  terminal=true;revision++;pending=null
  publish('reload-required',reason)
 }
 function retire(reason:string){
  if(doc?.active())doc.retire(reason)
  else finishRetirement(reason)
 }
 function normalize(raw:Session){
  if(!raw||!uuid.test(raw.user?.id)||raw.user.is_anonymous===true||typeof raw.access_token!=='string'||!raw.access_token.length||raw.access_token.length>16384||
   typeof raw.expires_at!=='number'||!Number.isSafeInteger(raw.expires_at)||raw.expires_at*1000<=now())return null
  return {session:Object.freeze({owner:raw.user.id,token:raw.access_token}),expires:raw.expires_at}
 }
 function observe(event:string,raw:Session){
  if(terminal)return
  if(event==='INITIAL_SESSION'&&explicit)return
  if(event!=='INITIAL_SESSION'&&event!=='BOOTSTRAP')explicit=true
  const next=normalize(raw)
  if(doc){
   if(event==='SIGNED_OUT'||!next)doc.retire('signed-out-or-invalid')
   else if(event==='TOKEN_REFRESHED')doc.retire('credential-refreshed')
   else doc.observe(next.session)
   return
  }
  if(event==='SIGNED_OUT'||!raw){
   revision++;pending=null;publish('signed-out','no-session');return
  }
  if(!next||!online()){
   revision++;pending=null;publish('unavailable','session-unverified');return
  }
  if(pending&&pending.session.owner===next.session.owner&&pending.session.token===next.session.token&&pending.expires===next.expires)return
  const ticket=++revision;pending=next;publish('checking','verify-user')
  // Never await another SDK operation inside onAuthStateChange. The actual
  // adapter schedules this outside the Auth callback/lock.
  defer(()=>{void (async()=>{
   try{
    if(terminal||ticket!==revision)return
    const user=await port.verify(next.session.token)
    if(terminal||ticket!==revision)return
    if(!user||user.id!==next.session.owner||user.is_anonymous===true||!online()||next.expires*1000<=now())throw refused()
    doc=createOwnerDocument(next.session,{online:()=>online()&&next.expires*1000>now()})
    doc.subscribe(()=>{if(doc&&!doc.active())finishRetirement(doc.snapshot().reason)})
    pending=null
    publish('verified','verified-user',next.session.owner,typeof user.email==='string'?user.email:null)
   }catch{
    if(!terminal&&ticket===revision){pending=null;publish('unavailable','session-unverified')}
   }
  })()})
 }
 function start(){
  if(started)return
  started=true
  const ticket=revision
  port.subscribe(observe)
  void (async()=>{
   try{
    const s=await port.read()
    if(!terminal&&revision===ticket&&!doc)observe('BOOTSTRAP',s)
   }catch{if(!terminal&&revision===ticket&&!doc)publish('unavailable','session-unverified')}
  })()
 }
 return Object.freeze({
  start,snapshot:()=>view,subscribe(f:()=>void){listeners.add(f);return()=>{listeners.delete(f)}},
  retire,finishSignOut(ok:boolean){if(terminal)publish('reload-required',ok?'signed-out':'sign-out-unconfirmed')},
  boundDocument(){if(view.status!=='verified'||!doc?.active())throw refused();return doc},
 })
}
