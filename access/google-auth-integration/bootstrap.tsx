// One React root. The real existing login page is the only pre-auth UI. Do
// not even evaluate native store/checked-action modules until verified.
import {StrictMode,useEffect,useState,useSyncExternalStore,type ComponentType} from 'react'
import {createRoot} from 'react-dom/client'
import {LoginPage} from '../../src/features/auth/LoginPage.tsx'
import {authGate,signOutCurrent} from '../../src/lib/auth-client.ts'
import '../../src/index.css'
const login=new URLSearchParams(window.location.search).has('login')
authGate.start()
function AccountGate(){
 const state=useSyncExternalStore(authGate.subscribe,authGate.snapshot,authGate.snapshot)
 const [App,setApp]=useState<ComponentType|null>(null)
 const [failed,setFailed]=useState(false)
 useEffect(()=>{
  if(state.status!=='verified'||login)return
  let current=true
  void import('../../src/App.tsx').then(mod=>{if(current&&authGate.snapshot().status==='verified')setApp(()=>mod.default)}).catch(()=>{if(current)setFailed(true)})
  return()=>{current=false}
 },[state.status])
 const reload=()=>window.location.reload()
 if(state.status==='reload-required')return <div className="rm"><section className="empty" role="alert">
  <h2>Reload required</h2>
  <p>{state.reason==='sign-out-requested'?'Signing out…':state.reason==='sign-out-unconfirmed'?'Sign-out could not be confirmed. Reload to review the account.':'Account or connection changed. Saved requests remain with their original account.'}</p>
  <button type="button" disabled={state.reason==='sign-out-requested'} onClick={reload}>Reload Roadmap</button>
 </section></div>
 if(state.status==='unavailable'||failed)return <div className="rm"><section className="empty" role="alert">
  <h2>Account verification unavailable</h2><p>Roadmap data remains held until a current account is verified.</p>
  <button type="button" onClick={reload}>Retry account verification</button>
  <button type="button" onClick={()=>void signOutCurrent().catch(()=>{})}>Sign out</button>
 </section></div>
 if(state.status==='signed-out'||(state.status==='verified'&&login))return <div className="rm"><LoginPage /></div>
 if(state.status==='verified'&&App)return <App />
 return <div className="rm"><section className="empty" role="status"><h2>Checking account…</h2></section></div>
}
createRoot(document.getElementById('root')!).render(<StrictMode><AccountGate /></StrictMode>)
