import {cp,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
const replace=(s,a,b)=>{if(s.split(a).length!==2)throw Error('Publication source drift: '+a.slice(0,100));return s.replace(a,b)}
export async function preparePublication(stage){
 for(const f of ['publication-contract.ts','publication-sync.ts','PublicationRecovery.tsx'])
  await cp(new URL('./'+f,import.meta.url),join(stage,'src/store',f))
 const path=join(stage,'src/lib/suggester.ts');let source=await readFile(path,'utf8')
 source="import {publicationReady} from '../store/publication-sync.ts'\nimport {hubAccounts} from '../store/hub-account-sync.ts'\nimport type {PublicationChange,PublicationSnapshot} from '../store/publication-contract.ts'\nimport {sharedCanonical} from '../store/shared-writer-contract.ts'\n"+source
 source=replace(source,"import { STALE_TAG, staleIds } from './stale.ts'\n",'')
 source=replace(source,"AkBanner, Device, Energy, PlaceSource, RmHubInstance, SuggestCtx","Device, Energy, PlaceSource, SuggestCtx")
 source=replace(source,'const TICK_MS = 60_000\n','')
 source=replace(source,'let hub: RmHubInstance | null = null\nlet banner: AkBanner | null = null\nlet timer: number | undefined\nlet busy = false\n','')
 const stale=source.indexOf('async function latestRow()'),history=source.indexOf('// Fair-rotation input:',stale)
 if(stale<0||history<0)throw Error('Publication history source drift')
 source=source.slice(0,stale)+source.slice(history)
 source=replace(source,"async function servedHistory(): Promise<Served[]> {\n  const { data, error } = await supabase\n    .from('roadmap_suggestions')\n    .select('task, answered_at, done_at')","async function servedHistory(client:ReturnType<typeof publicationReady>): Promise<Served[]> {\n  const { data, error } = await client\n    .from('roadmap_suggestions')\n    .select('task, answered_at, done_at').eq('user_id',client.__hubAccount.scope.owner)")
 const begin=source.indexOf('// ── The loop'),end=source.indexOf('/** suggestion.answered',begin)
 if(begin<0||end<0)throw Error('Publication loop source drift')
 source=source.slice(0,begin)+`// Explicit staged review only. Existing check-in/answer callbacks must not
// restart an unapproved timer or generate a publication automatically.
export async function tick():Promise<void>{}
export type PublicationReview={snapshot:PublicationSnapshot;change:PublicationChange}
const publicationReviews=new WeakMap<PublicationReview,{scope:ReturnType<typeof hubAccounts.scope>;store:Store;encoded:string;inputs:string}>()
function reviewInputs(s:Store){
 const state=s.getState()
 // Never synthesize a new base while saving an old proposal. Capture the
 // complete local ranking inputs that can change during the review.
 return JSON.stringify({tree:state.tree,role:state.selectedRole,settings:state.settings,context:buildCtx(),stuck:readStuck(),tags:hubTags()})
}
function plan(snap:PublicationSnapshot):PublicationChange{
 const now=Date.now(),prev=snap.suggestion
 let replacement:null|'not doable here'|'not enough time'=null
 const ctx=buildCtx(),pool=candidates(),stuck=readStuck()
 if(prev&&isLive(prev,now)){
  if(!prev.task||typeof prev.task.board_id!=='string'||typeof prev.task.item_key!=='string'||typeof prev.task.sub_id!=='string')
   throw Error('Existing live suggestion requires reconciliation.')
  const cur=!prev.answer?pool.find(c=>sharedCanonical(c.addr)===sharedCanonical(prev.task)):undefined
  replacement=!cur||cur.done?null:window.RmHub.score(cur,ctx)===-Infinity?'not doable here':
   stuck&&Date.parse(prev.made_at)<stuck.since&&!fits(cur,stuck)?'not enough time':null
  if(!replacement)return {op:'sync'}
 }
 const expiredMiss=!!prev&&!prev.answer&&!prev.done_at&&prev.missed===null&&Date.parse(prev.until)<=now
 const avoid=prev&&(replacement||prev.missed||prev.answer==='skip'||expiredMiss)?sharedCanonical(prev.task):null
 const t=ranked(pool.filter(c=>sharedCanonical(c.addr)!==avoid),ctx)[0]
 if(!t)return {op:'clear',replace_reason:replacement}
 const task=store!.getState().tree.find(r=>r.id===t.rmId)
 if(!task||task.title!==t.title||task.done||task.kind!=='task'||!task.updated_at)throw Error('Selected task changed. Review again.')
 const step=prev?window.RmHub.nextToneAt(prev.tone_step,{missed:replacement?false:!!prev.missed||expiredMiss,done:!!prev.done_at,energy:ctx.energy},ctx.hour):0
 const until=new Date(Math.min(now+UNTIL_MIN*60_000,stuck?.until??Infinity)).toISOString()
 return {op:'publish',replace_reason:replacement,suggestion:{id:'sg-'+crypto.randomUUID(),task:{...t.addr},rm_task_id:t.rmId,task_updated_at:task.updated_at,
  title:t.title,level:t.level??null,ctx:{...ctx},tone_step:step,say:window.RmHub.say(t.title,step,ctx.energy,ctx.hour),until}}
}
export async function reviewNextPublication():Promise<PublicationReview>{
 const client=publicationReady(),{scope,publication}=client.__hubAccount,active=store
 if(!active||!hubInstance()||!window.RmHub||!['localhost','127.0.0.1','[::1]'].includes(location.hostname))throw Error('Start the isolated hub fixture before reviewing suggestions.')
 const check=()=>{scope.assert();if(store!==active||!hubInstance())throw Error('Publication context changed.');publicationReady()}
 if(publication.pending())throw Error('Resolve the original saved publication first.')
 if(client.__hubAccount.shared.list().some(p=>p.target.kind==='document'&&p.target.doc==='roadmap_now'))throw Error('Legacy banner draft requires reconciliation. Original bytes were kept.')
 await refreshTags();check()
 const snapshot=await publication.read();check()
 served=await servedHistory(client);check()
 const inputs=reviewInputs(active)
 const result={snapshot,change:plan(snapshot)}
 publicationReviews.set(result,{scope,store:active,encoded:JSON.stringify(result),inputs})
 return result
}
export function validatePublicationReview(r:PublicationReview){
 const proof=publicationReviews.get(r)
 if(!proof||proof.encoded!==JSON.stringify(r))throw Error('Review the original proposal first.')
 proof.scope.assert();publicationReady()
 if(hubAccounts.scope()!==proof.scope||store!==proof.store||!hubInstance()||reviewInputs(proof.store)!==proof.inputs)throw Error('Suggestion inputs changed. Review again; no new request was sent.')
}
export function showLatestPublication(s:PublicationSnapshot){if(store&&hubInstance()){latest=s.suggestion;bump()}}
`+source.slice(end)
 const done=source.indexOf('/** WF confirmed a done.'),review=source.indexOf('// ── Friday review',done)
 if(done<0||review<0)throw Error('Publication completion source drift')
 source=source.slice(0,done)+`// Completion is handled by its checked candidate 19 path. Legacy direct
// suggestion completion and timer startup are deliberately unavailable.
export function attach(s:Store){store=s}
`+source.slice(review)
 const old=source.indexOf('async function publishSavedSuggestion('),after=source.indexOf('registerAnswerView(',old)
 if(old<0||after<0)throw Error('Old publication caller source drift')
 source=source.slice(0,old)+source.slice(after)
 source=replace(source,"export function stopHubContext(){if(timer)clearInterval(timer);timer=undefined;hub=null;banner=null;store=null;latest=null;served=[];busy=false}","export function stopHubContext(){store=null;latest=null;served=[]}")
 await writeFile(path,source)
 const app=join(stage,'src/App.tsx');let content=await readFile(app,'utf8')
 content="import {PublicationRecovery} from './store/PublicationRecovery.tsx'\n"+replace(content,'<AutomaticTagResults />','<AutomaticTagResults /><PublicationRecovery />')
 await writeFile(app,content)
}
