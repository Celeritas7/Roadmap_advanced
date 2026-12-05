// Fixture-only adapter for the existing account UI. No login provider calls.
import {documentAccount} from './native-document.ts'
export type WfAuthState='unknown'|'signed-out'|'signed-in'
export async function hasWfSession(){return documentAccount.active()}
export async function wfAuthState():Promise<WfAuthState>{return documentAccount.active()?'signed-in':'signed-out'}
export async function wfUserEmail():Promise<string|null>{return null}
export function onWfAuthChange(cb:(s:WfAuthState)=>void){return documentAccount.subscribe(()=>cb(documentAccount.active()?'signed-in':'signed-out'))}
export async function signOutWf(){documentAccount.observe(null)}
const held='Login providers are outside this disposable qualification.'
export async function signInWf(_email:string,_password:string){return held}
export async function signInWfMagic(_email:string,_redirectTo?:string){return held}
export async function signInWfGoogle(_redirectTo?:string){return held}
