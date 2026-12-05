// Native-document boundary. This is local lifecycle containment, not an Auth
// verifier. The signed server retains all authorization responsibility.
export type DocumentSession=Readonly<{owner:string;token:string;anonymous?:boolean}>
type Status='loading'|'ready'|'reload-required'
export type DocumentView=Readonly<{status:Status;owner:string|null;reason:string}>
const validOwner=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const validSession=(s:DocumentSession|null):s is DocumentSession=>!!s&&validOwner.test(s.owner)&&
 typeof s.token==='string'&&s.token.length>0&&s.token.length<=16384&&s.anonymous!==true

export function createOwnerDocument(initial:DocumentSession,{online=()=>true}:{online?:()=>boolean}={}){
 if(!validSession(initial))throw Error('A non-anonymous signed document identity is required.')
 const owner=initial.owner
 let token=initial.token,revision=0
 const controller=new AbortController()
 let view:DocumentView=Object.freeze({status:'loading',owner,reason:'initial-read'})
 const listeners=new Set<()=>void>(),tickets=new WeakMap<object,number>()
 const publish=(next:DocumentView)=>{view=Object.freeze(next);for(const f of listeners)f()}
 const active=()=>view.status!=='reload-required'&&!controller.signal.aborted
 const assertActive=(write=false)=>{
  if(!active()||!online()||write&&view.status!=='ready')throw Error('Account or connection changed. Reload before acting; saved queues were retained.')
 }
 function retire(reason:string){
  if(!active())return
  revision++;token=''
  // Change the view before abort callbacks can run. No retired document can
  // return to ready even if a delayed auth read or same-owner event arrives.
  view=Object.freeze({status:'reload-required',owner:null,reason})
  controller.abort()
  for(const f of listeners)f()
 }
 function observe(session:DocumentSession|null){
  revision++
  if(!active())return
  if(!validSession(session))retire('signed-out')
  else if(session.owner!==owner)retire('account-changed')
  else if(session.token!==token)retire('credential-changed')
 }
 return Object.freeze({
  snapshot:()=>view,active,assertActive,retire,observe,
  subscribe(f:()=>void){listeners.add(f);return()=>{listeners.delete(f)}},
  token(){assertActive();return token},
  capture(write=false){
   assertActive(write)
   const header='Bearer '+token
   return Object.freeze({header,signal:controller.signal,assert(){assertActive(write);if('Bearer '+token!==header)throw Error('Original credential is unavailable.')}})
  },
  ready(){assertActive();if(view.status==='loading')publish({status:'ready',owner,reason:'current'})},
  beginAuthRead(){const t=Object.freeze({});tickets.set(t,revision);return t},
  acceptAuthRead(t:object,s:DocumentSession|null){const old=tickets.get(t);tickets.delete(t);if(!active()||old===undefined||old!==revision)return false;observe(s);return true},
 })
}
