// SEC1-D: a single reminder lifetime, independent of the native hub's
// long-lived task/address cache. No native writes or second Auth session.
import { supabase, createReminderClient } from './supabase.ts'
import type { Session } from '@supabase/supabase-js'
import type { TaskRow, WfAddr } from '../types.ts'

type Seed = { sourceTaskId: string; title: string; type: string; category: string; url: string; body: string }
type Panel = { mount(): Panel; openTask(seed: Seed): Promise<void>; unmount(): void }
type Overlay = { start(): unknown; stop(): void }
type ReminderWindow = Window & {
  AkatsukiBroadcastPanel?: (client: typeof supabase, options: { app: string; hideLauncher: boolean; isCurrent: () => boolean }) => Panel
  AkatsukiBroadcast?: (client: typeof supabase, app: string, options: { owner: string; isCurrent: () => boolean }) => Overlay
}
type SourceTask = Pick<TaskRow, 'id' | 'title' | 'tags'>
type Account = { owner: string; token: string; overlay: Overlay | null; timer?: ReturnType<typeof setTimeout> }
type Opening = { account: Account; panel: Panel | null }
type Watch = { revision: number; unsubscribe?: () => void; removeAssetListener?: () => void }
let watch: Watch | null = null
let account: Account | null = null
let opening: Opening | null = null

function current(a: Account) { return !!watch && account === a && !!a.token }
function currentOpening(o: Opening) { return opening === o && current(o.account) }
function retireEditor() {
  const old = opening
  opening = null
  try { old?.panel?.unmount() } catch { /* already retired */ }
}
function retireAccount() {
  const old = account
  account = null
  retireEditor()
  if (!old) return
  old.token = ''
  clearTimeout(old.timer)
  try { old.overlay?.stop() } catch { /* already retired */ }
  old.overlay = null
}
function transport(a: Account, isCurrent: () => boolean) {
  return createReminderClient(async () => {
    if (!isCurrent()) throw Error('Reminder account or editor changed. Reopen after signing in.')
    return a.token
  }, isCurrent)
}
function scheduleFeed(a: Account) {
  if (!current(a) || a.overlay || !(window as ReminderWindow).AkatsukiBroadcast) return
  clearTimeout(a.timer)
  a.timer = setTimeout(() => {
    const factory = (window as ReminderWindow).AkatsukiBroadcast
    if (!current(a) || a.overlay || !factory) return
    try {
      const isCurrent = () => current(a)
      a.overlay = factory(transport(a, isCurrent), 'rm', { owner: a.owner, isCurrent })
      a.overlay.start()
    } catch {
      try { a.overlay?.stop() } catch { /* optional overlay */ }
      a.overlay = null
    }
  }, 0)
}
function acceptSession(w: Watch, session: Session | null) {
  if (watch !== w) return
  const owner = session?.user?.id, token = session?.access_token
  if (!owner || typeof owner !== 'string' || !token || typeof token !== 'string' || session?.user?.is_anonymous === true) {
    retireAccount()
    return
  }
  if (account?.owner === owner) {
    account.token = token
    scheduleFeed(account)
    return
  }
  retireAccount()
  account = { owner, token, overlay: null }
  scheduleFeed(account)
}

// Mirror addresses use exactly the same tuple as Weekly Focus; titles never identify tasks.
export function reminderOrigin(task: SourceTask, address: WfAddr | null) {
  if (task.tags.includes('wf')) {
    if (!address || ![address.board_id,address.item_key,address.sub_id].every(v=>typeof v==='string'&&!!v.trim()))
      throw Error('Weekly Focus link is not ready. Reconnect before scheduling this reminder.')
    if (task.tags.some(t => ['orphaned','wf-orphan','parked'].includes(t)))
      throw Error('This Weekly Focus task is unavailable. Check the original task first.')
    return { app: 'wf', id: JSON.stringify([address.board_id,address.item_key,address.sub_id]), url: 'https://celeritas7.github.io/Weekly_focus/' }
  }
  return { app: 'rm', id: 'task:'+task.id, url: location.origin+location.pathname }
}

export async function openTaskReminder(task: SourceTask) {
  const w = window as ReminderWindow
  const a = account
  if (!a || !current(a)) throw Error('Sign in before setting a reminder.')
  if (!w.AkatsukiBroadcastPanel) throw Error('Reminder editor did not load. Reopen online.')
  retireEditor()
  const o: Opening = { account: a, panel: null }
  opening = o
  const isCurrent = () => currentOpening(o)
  try {
    const client = transport(a, isCurrent)
    // A previously rendered native row is not authorization or a title
    // source. Verify the current task by exact id and owner; no foreign
    // application table is queried and no native data is changed.
    const {data: row,error} = await client.from('roadmap_tasks').select('id,user_id,title,kind,tags')
      .eq('id',task.id).eq('user_id',a.owner).maybeSingle()
    if (!isCurrent()) return
    if (error) throw Error(error.message)
    if (!row || row.id!==task.id || row.user_id!==a.owner || row.kind!=='task' ||
      typeof row.title!=='string' || !row.title.trim() || !Array.isArray(row.tags) ||
      !row.tags.every((t:unknown)=>typeof t==='string'))
      throw Error('This task is not verified for the signed-in account.')
    const fresh: SourceTask = { id: row.id, title: row.title, tags: row.tags }
    // Never silently convert a stale mirror into a native reminder or vice versa.
    if (fresh.tags.includes('wf')!==task.tags.includes('wf')) throw Error('Task changed. Refresh before setting a reminder.')
    let address: WfAddr | null = null
    if (fresh.tags.includes('wf')) {
      if (fresh.tags.some(t=>['orphaned','wf-orphan','parked'].includes(t)))
        throw Error('This Weekly Focus task is unavailable. Check the original task first.')
      // Read the existing hub pair under this same scoped token. Do not use
      // rmHub.addrByRm (it can outlive a session), or guess from title/ID.
      const links = await client.from('akatsuki_links').select('user_id,a_app,b_app,a_addr,b_addr,orphaned_at')
        .eq('user_id',a.owner).eq('a_app','wf').eq('b_app','rm').eq('b_addr->>id',fresh.id).limit(2)
      if (!isCurrent()) return
      if (links.error) throw Error(links.error.message)
      const link = Array.isArray(links.data)&&links.data.length===1 ? links.data[0] : null
      if (!link || link.user_id!==a.owner || link.a_app!=='wf' || link.b_app!=='rm' ||
        link.b_addr?.id!==fresh.id || link.orphaned_at!==null)
        throw Error('Weekly Focus link is not ready or is unavailable. Reconnect before scheduling this reminder.')
      address = link.a_addr
    }
    if (!isCurrent()) return
    const origin = reminderOrigin(fresh,address)
    o.panel = w.AkatsukiBroadcastPanel(client,{app:origin.app,hideLauncher:true,isCurrent}).mount()
    await o.panel.openTask({sourceTaskId:origin.id,title:fresh.title.slice(0,120),type:'do',category:'general',
      url:origin.url,body:'Reminder status is separate from the task checkbox in its original app.'})
  } catch(error) {
    if (!isCurrent()) return // stale errors must not replace the next owner's UI
    retireEditor()
    throw error instanceof Error ? error : Error('Reminder could not be opened.')
  }
}

// App owns the single subscription and disposer (including StrictMode's
// setup/cleanup cycle). Subscribe before getSession; newer Auth events win.
export function startTaskBroadcasts(): () => void {
  if (watch) return () => {}
  const w: Watch = { revision: 0 }
  watch = w
  const stop = () => {
    if (watch!==w) return
    watch = null
    retireAccount()
    w.removeAssetListener?.()
    w.unsubscribe?.()
  }
  const assetReady = (e: Event) => {
    const src = (e.target as HTMLScriptElement|null)?.src || ''
    if (watch===w && account && /\/akatsuki-broadcast\.js(?:[?#]|$)/.test(src)) scheduleFeed(account)
  }
  document.addEventListener('load',assetReady,true)
  w.removeAssetListener = () => document.removeEventListener('load',assetReady,true)
  try {
    const initialRevision=w.revision
    const {data}=supabase.auth.onAuthStateChange((_event,session)=>{
      if (watch!==w) return
      ++w.revision
      acceptSession(w,session)
    })
    w.unsubscribe=()=>data.subscription.unsubscribe()
    void supabase.auth.getSession().then(({data,error})=>{
      if (watch===w && w.revision===initialRevision) acceptSession(w,error?null:data.session)
    }).catch(()=>{if(watch===w && w.revision===initialRevision)acceptSession(w,null)})
  } catch { stop() } // optional reminder failure must not block the native app
  return stop
}
