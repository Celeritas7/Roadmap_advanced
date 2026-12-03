// Candidate-only account leases. They never authorize a server operation and
// never read, migrate, remove or persist a browser queue.
export type CandidateSession = {access_token:string;user:{id:string;is_anonymous?:boolean}} | null
export type CandidateStatus = 'signed-out'|'loading'|'ready'|'stale'|'offline'|'reload-required'
export type CandidateAccountSnapshot = Readonly<{
  status:CandidateStatus;reason:string;canRead:boolean;canWrite:boolean;generation:number
}>
export type CandidateLease = Readonly<{owner:string;generation:number;signal:AbortSignal}>
type LeaseEvidence = {token:string;started:number;generation:number}
const ownerId=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const refused=()=>Error('Account or connection changed. Refresh current data; saved attempts remain with their original account.')

export function createCandidateAccountLifecycle({now=()=>Date.now(),online=()=>true,maxAgeMs=30_000}:{
  now?:()=>number;online?:()=>boolean;maxAgeMs?:number
}={}){
  if(!Number.isFinite(maxAgeMs)||maxAgeMs<=0||maxAgeMs>30_000)throw Error('Invalid candidate freshness bound.')
  let owner:string|null=null,token:string|null=null,generation=0,authRevision=0,observed=false,reload=false
  let controller=new AbortController(),readyAt:number|null=null
  let view:CandidateAccountSnapshot=Object.freeze({status:'loading',reason:'auth-pending',canRead:false,canWrite:false,generation})
  const listeners=new Set<()=>void>(),leases=new WeakMap<CandidateLease,LeaseEvidence>(),authReads=new WeakMap<object,number>()
  const clock=()=>{const value=now();if(!Number.isFinite(value))throw refused();return value}
  const notify=()=>{for(const listener of listeners){try{listener()}catch{/* Observers cannot prevent retirement. */}}}
  function publish(status:CandidateStatus,reason:string){
    const canRead=!!owner&&!!token&&!reload&&online(),canWrite=status==='ready'&&canRead
    if(view.status===status&&view.reason===reason&&view.canRead===canRead&&view.canWrite===canWrite&&view.generation===generation)return
    view=Object.freeze({status,reason,canRead,canWrite,generation});notify()
  }
  function retire(){controller.abort();controller=new AbortController();generation++;readyAt=null}
  function idleStatus():CandidateStatus{return reload?'reload-required':!owner?'signed-out':!online()?'offline':'stale'}
  function invalidate(reason='view-changed'){
    const status=idleStatus()
    if(view.status===status&&view.reason===reason&&readyAt===null)return view
    retire();publish(status,reason);return view
  }
  function observeSession(session:CandidateSession,event='AUTH_EVENT'){
    authRevision++
    const valid=session&&ownerId.test(session.user?.id)&&session.user.is_anonymous!==true&&
      typeof session.access_token==='string'&&session.access_token.length>0&&session.access_token.length<=16_384
    const nextOwner=valid?session.user.id:null,nextToken=valid?session.access_token:null
    const ownerChanged=owner!==nextOwner,changed=ownerChanged||token!==nextToken||event==='TOKEN_REFRESHED'
    if(observed&&ownerChanged)reload=true // existing native controllers require a new document too.
    const first=!observed;observed=true
    owner=nextOwner;token=nextToken
    if(changed||first)retire()
    if(reload)publish('reload-required','account-changed')
    else if(!owner)publish('signed-out',session?'invalid-session':'signed-out')
    else if(!online())publish('offline','offline')
    else if(first)publish('loading','account-ready')
    else if(changed)publish('stale',ownerChanged?'account-changed':'auth-refreshed')
    return view
  }
  function expire(){
    if(readyAt!==null){const age=clock()-readyAt;if(age<0||age>=maxAgeMs)invalidate('expired')}
  }
  function capture(write=false):CandidateLease{
    expire()
    if(!owner||!token||reload||!online()||write&&!view.canWrite)throw refused()
    const lease=Object.freeze({owner,generation,signal:controller.signal})
    leases.set(lease,{token,started:clock(),generation});return lease
  }
  function isCurrent(lease:CandidateLease){
    const evidence=leases.get(lease)
    return !!evidence&&evidence.generation===generation&&lease.generation===generation&&
      lease.owner===owner&&evidence.token===token&&!lease.signal.aborted&&!reload
  }
  function assert(lease:CandidateLease,write=false){
    expire()
    const evidence=leases.get(lease),age=evidence?clock()-evidence.started:-1
    if(!isCurrent(lease)||!online()||age<0||age>=maxAgeMs||write&&!view.canWrite)throw refused()
  }
  function beginRead(){
    if(!owner||!token||reload||!online())throw refused()
    retire();publish('loading','reading-view');return capture()
  }
  function markReady(lease:CandidateLease){
    assert(lease);readyAt=leases.get(lease)!.started;publish('ready','current');return view
  }
  return Object.freeze({
    snapshot:()=>view,owner:()=>owner,subscribe(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener)}},
    observeSession,invalidate,capture,assert,isCurrent,beginRead,markReady,expire,
    authorization(lease:CandidateLease){assert(lease);return 'Bearer '+leases.get(lease)!.token},
    beginAuthRead(){const ticket=Object.freeze({});authReads.set(ticket,authRevision);return ticket},
    acceptAuthRead(ticket:object,session:CandidateSession){
      const revision=authReads.get(ticket);authReads.delete(ticket)
      if(revision===undefined||revision!==authRevision)return false
      observeSession(session,'BOOTSTRAP');return true
    },
    remainingMs(){return readyAt===null?null:Math.max(0,maxAgeMs-(clock()-readyAt))},
  })
}

export type CandidateAccount = ReturnType<typeof createCandidateAccountLifecycle>
type RpcReply={data:unknown;error:{message?:string;code?:string}|null}
type BoundRpc=PromiseLike<RpcReply>&{setHeader(name:string,value:string):BoundRpc;abortSignal(signal:AbortSignal):BoundRpc}
export type CandidateRpcSource={rpc(name:string,args:Record<string,unknown>):BoundRpc}
const inFlight=new WeakMap<CandidateAccount,number>()
export const candidateRpcPending=(account:CandidateAccount)=>inFlight.get(account)??0

// Capture at invocation, before the SDK's lazy builder or any token acquisition
// can await. Even a root creation/detached log cannot borrow the next account.
export function bindCandidateRpc(client:CandidateRpcSource,account:CandidateAccount){
  return {rpc:async(name:string,args:Record<string,unknown>)=>{
    const lease=account.capture(true),copy=structuredClone(args),authorization=account.authorization(lease)
    inFlight.set(account,candidateRpcPending(account)+1)
    try{
      const request=client.rpc(name,copy).setHeader('Authorization',authorization).abortSignal(lease.signal)
      account.assert(lease,true)
      const result=await request
      account.assert(lease,true)
      if(result.error)account.invalidate('write-unconfirmed')
      return result
    }catch(error){
      if(account.isCurrent(lease))account.invalidate('write-unconfirmed')
      throw error
    }finally{inFlight.set(account,Math.max(0,candidateRpcPending(account)-1))}
  }}
}

// A passive singleton: no subscription, request or timer starts on import.
// Keeping it free of Supabase/store imports also permits transport checks before
// the SDK or any native controller has finished initializing.
export const candidateAccount=createCandidateAccountLifecycle({online:()=>typeof navigator!=='undefined'&&navigator.onLine!==false})
