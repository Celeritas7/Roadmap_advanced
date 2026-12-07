// Copied to src/lib in the disposable real-SDK integration only. No hosted
// endpoint can be configured here; the production environment stays unchanged.
import {createClient} from '@supabase/supabase-js'
import {createSdkAccountGate} from '../../access/google-auth-integration/gate.ts'
const origin=new URL(window.location.origin)
if(origin.protocol!=='http:'||origin.hostname!=='127.0.0.1'||!origin.port)throw Error('The account qualification is loopback only.')
export const fixtureOrigin=origin.origin
export const candidateAnonKey='synthetic-loopback-only'
const authKey='rm_sb_auth'
const allowed=new Map<string,string[]>([
 ['/auth/v1/user',['GET']],['/auth/v1/token',['POST']],['/auth/v1/logout',['POST']],
 ['/auth/v1/otp',['POST']],['/auth/v1/verify',['POST']],
])
const authFetch:typeof fetch=async(input,init)=>{
 const u=new URL(input instanceof Request?input.url:String(input))
 const method=(init?.method??(input instanceof Request?input.method:'GET')).toUpperCase()
 if(u.origin!==fixtureOrigin||u.username||u.password||u.hash||!allowed.get(u.pathname)?.includes(method))throw Error('Auth request outside account qualification.')
 const signal=AbortSignal.any([...(input instanceof Request?[input.signal]:[]),...(init?.signal?[init.signal]:[]),AbortSignal.timeout(15000)])
 return fetch(input,{...init,signal,credentials:'omit',cache:'no-store',redirect:'error'})
}
// Same locked SDK, existing Roadmap-only storage key and original OAuth
// callback/auto-refresh settings. This is the only Auth-owning client.
export const authClient=createClient(fixtureOrigin,candidateAnonKey,{
 auth:{storageKey:authKey,persistSession:true,autoRefreshToken:true,detectSessionInUrl:true},
 global:{headers:{'x-akatsuki-app':'rm'},fetch:authFetch},
})
export const authGate=createSdkAccountGate({
 subscribe(f){const {data}=authClient.auth.onAuthStateChange((event,session)=>{f(event,session)});return()=>data.subscription.unsubscribe()},
 async read(){const {data,error}=await authClient.auth.getSession();if(error)throw Error('Session unavailable');return data.session},
 async verify(token){const {data,error}=await authClient.auth.getUser(token);if(error)throw Error('Session verification unavailable');return data.user},
},{online:()=>navigator.onLine!==false,defer:f=>{window.setTimeout(f,0)}})
window.addEventListener('offline',()=>authGate.retire('offline'))
window.addEventListener('pagehide',()=>authGate.retire('page-hidden'))
window.addEventListener('pageshow',event=>{if(event.persisted)authGate.retire('page-restored')})
window.addEventListener('storage',event=>{if(event.key===null||event.key===authKey)authGate.retire('auth-storage-changed')})
export async function signOutCurrent(){
 // Immediately stop native/checked lanes; a failed logout cannot revive them.
 authGate.retire('sign-out-requested')
 let ok=false
 try{const {error}=await authClient.auth.signOut({scope:'local'});ok=!error}
 finally{authGate.finishSignOut(ok)}
}
