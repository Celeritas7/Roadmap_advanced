// Real locked SDK and signed PostgREST. The credential never changes in a
// document. No Auth, Storage, Functions, hub, provider or external requests.
import {createClient} from '@supabase/supabase-js'
import {documentAccount,fixtureOrigin,fixtureOwner} from './native-document.ts'
export const legacyOwner=fixtureOwner
const reads=new Set(['roadmap_tasks','roadmap_daily_logs','roadmap_user_settings','roadmap_task_resources',
 'roadmap_study_sessions','roadmap_comparisons','roadmap_comparison_items','roadmap_role_locations'])
const writes=new Map<string,string[]>([
 ['roadmap_tasks',['POST','PATCH','DELETE']],['roadmap_daily_logs',['POST','DELETE']],
 ['roadmap_user_settings',['POST']],['roadmap_task_resources',['POST','DELETE']],
 ['roadmap_study_sessions',['PATCH']],['roadmap_comparisons',['PATCH']],
 ['rpc/ga_roadmap_native_patch',['POST']],['rpc/roadmap_start_session',['POST']],
 ['rpc/roadmap_complete_session',['POST']],
])
const transport:typeof fetch=async(input,init)=>{
 const source=new URL(input instanceof Request?input.url:String(input))
 if(source.origin!==fixtureOrigin||source.username||source.password||source.hash||!source.pathname.startsWith('/rest/v1/'))throw Error('Native document transport is loopback only')
 const method=(init?.method??(input instanceof Request?input.method:'GET')).toUpperCase()
 const path=source.pathname.slice('/rest/v1/'.length),read=method==='GET'||method==='HEAD'
 if(read?!reads.has(path):!writes.get(path)?.includes(method))throw Error('This operation is held outside native document qualification.')
 const lease=documentAccount.capture(!read)
 const headers=new Headers(input instanceof Request?input.headers:undefined)
 new Headers(init?.headers).forEach((value,key)=>headers.set(key,value))
 if(headers.get('authorization')!==lease.header)throw Error('Native document credential changed.')
 const target=new URL(source);target.pathname='/'+path
 const signal=AbortSignal.any([lease.signal,...(init?.signal?[init.signal]:[]),...(input instanceof Request?[input.signal]:[]),AbortSignal.timeout(15000)])
 lease.assert()
 const response=await fetch(target,{...(input instanceof Request?{method:input.method,body:input.body}:{}),...init,headers,signal,credentials:'omit',redirect:'error',cache:'no-store'})
 lease.assert()
 return response
}
export const supabase=createClient(fixtureOrigin,'synthetic-loopback-only',{
 accessToken:async()=>documentAccount.token(),
 auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
 global:{headers:{'x-akatsuki-app':'rm'},fetch:transport},
})
export function createReminderClient(_accessToken:()=>Promise<string>,_isCurrent:()=>boolean):typeof supabase{
 throw Error('Reminder publication is held outside native document qualification.')
}
