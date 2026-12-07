// Existing account UI API, now backed by the single real SDK Auth client.
// The data client never performs an Auth lookup. No email-based authorization.
import {authClient as supabase,authGate,signOutCurrent} from './auth-client.ts'
export type WfAuthState='unknown'|'signed-out'|'signed-in'
function state():WfAuthState{
 const s=authGate.snapshot().status
 return s==='verified'?'signed-in':s==='signed-out'?'signed-out':'unknown'
}
export async function hasWfSession(){return state()==='signed-in'}
export async function wfAuthState():Promise<WfAuthState>{return state()}
export async function wfUserEmail(){return authGate.snapshot().email}
export function onWfAuthChange(cb:(s:WfAuthState)=>void){return authGate.subscribe(()=>cb(state()))}
export async function signInWf(email:string,password:string):Promise<string|null>{
 try{const {error}=await supabase.auth.signInWithPassword({email,password});return error?'Sign-in could not be confirmed.':null}catch{return 'Sign-in could not be confirmed.'}
}
export async function signInWfMagic(email:string,redirectTo?:string):Promise<string|null>{
 try{
  const {error}=await supabase.auth.signInWithOtp({email,options:{shouldCreateUser:false,emailRedirectTo:redirectTo??window.location.origin+window.location.pathname}})
  return error?'Sign-in link could not be requested.':null
 }catch{return 'Sign-in link could not be requested.'}
}
export async function signInWfGoogle(redirectTo?:string):Promise<string|null>{
 try{
  const {error}=await supabase.auth.signInWithOAuth({
   provider:'google',options:{redirectTo:redirectTo??window.location.origin+window.location.pathname,queryParams:{prompt:'select_account'}},
  })
  return error?'Google sign-in could not start.':null
 }catch{return 'Google sign-in could not start.'}
}
export async function signOutWf(){try{await signOutCurrent()}catch{/* terminal gate shows the unconfirmed outcome */}}
