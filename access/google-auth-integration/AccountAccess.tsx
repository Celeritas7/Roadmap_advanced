export function AccountAccess(){
 return <button type="button" className="rm-tab" aria-label="Account" onClick={()=>{
  const u=new URL(window.location.href);u.searchParams.set('login','1');u.hash='';window.location.assign(u.toString())
 }}>Account</button>
}
