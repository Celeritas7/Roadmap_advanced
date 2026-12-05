// Synthetic browser Auth events only, never a real Auth or hosted configuration.
import {createOwnerDocument,type DocumentSession} from '../../access/minimum-document/owner-document.ts'
const raw=JSON.parse(sessionStorage.getItem('rm-a5c-native-document-session')??'null')
if(!raw||typeof raw.origin!=='string')throw Error('Synthetic native document session required')
const url=new URL(raw.origin)
if(url.origin!==raw.origin||url.protocol!=='http:'||url.hostname!=='127.0.0.1'||!url.port||url.username||url.password)throw Error('Only the owned loopback fixture is supported')
export const fixtureOrigin=url.origin
export const documentAccount=createOwnerDocument({owner:raw.owner,token:raw.token,anonymous:raw.anonymous},{online:()=>navigator.onLine!==false})
export const fixtureOwner:string=raw.owner
export function observeFixtureSession(s:DocumentSession|null){documentAccount.observe(s)}
const offline=()=>documentAccount.retire('offline')
const hide=()=>documentAccount.retire('page-hidden')
const restore=(e:PageTransitionEvent)=>{if(e.persisted)documentAccount.retire('page-restored')}
const storage=(e:StorageEvent)=>{if(e.key===null||e.key==='rm_sb_auth')documentAccount.retire('auth-storage-changed')}
window.addEventListener('offline',offline)
window.addEventListener('pagehide',hide)
window.addEventListener('pageshow',restore)
window.addEventListener('storage',storage)
documentAccount.subscribe(()=>{
 if(documentAccount.active())return
 window.removeEventListener('offline',offline)
 window.removeEventListener('pagehide',hide)
 window.removeEventListener('pageshow',restore)
 window.removeEventListener('storage',storage)
})
