// V2-R — FULL REPLACEMENT for src/lib/supabase.ts
// Delta vs V2-Q: storageKey 'rm_sb_auth' (STEP1-answers item 6). On GitHub Pages
// every app shares one origin, so Supabase's default key would be the SAME slot
// for Roadmap and Weekly Focus — signing out of one signed out the other.
// Side effect, once: the current session lives under the old key, so everyone
// is signed out on first load of this build and signs in again.
import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!url || !anonKey) {
  throw new Error(
    'Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY. Copy .env.example to .env.local and fill in the values.',
  )
}

export const supabase = createClient(url, anonKey, {
  auth: {
    storageKey: 'rm_sb_auth',
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
  global: { headers: { 'x-akatsuki-app': 'rm' } },
})

// Reminder-only transport: reuse the signed-in owner's token, but never
// let a lazy SDK operation look up a replacement account on the native client.
export function createReminderClient(accessToken:()=>Promise<string>,isCurrent:()=>boolean) {
  return createClient(url,anonKey,{
    accessToken,
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
    global:{headers:{'x-akatsuki-app':'rm'},fetch:async(input,init)=>{
      if(!isCurrent())throw Error('Reminder account or editor changed. Reopen after signing in.')
      if(navigator.onLine===false)throw Error('Reminders need a live connection. Reconnect and try again.')
      const response=await fetch(input,{...init,cache:'no-store'})
      if(!isCurrent())throw Error('Reminder account or editor changed. Reopen after signing in.')
      return response
    }}
  })
}

// Akatsuki broadcast overlay: started and retired by App's reminder effect.
