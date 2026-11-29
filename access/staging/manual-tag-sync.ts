import {hubAccounts,preparedHubClient} from './hub-account-sync.ts'
import {sharedCanonical,type SharedSnapshot,type SharedResult} from './shared-writer-contract.ts'
import {manualTagTarget,manualTagValue,manualTagChange,type ManualTagPatch,type ManualTagVocab} from './manual-tag-contract.ts'
import type {AccountScope} from './hub-account.ts'
type Json=Record<string,unknown>
const object=(v:unknown):v is Json=>!!v&&typeof v==='object'&&!Array.isArray(v)
export type ManualTagReview={title:string;address:Json;snapshot:SharedSnapshot;vocab:ManualTagVocab}
const reviews=new WeakMap<ManualTagReview,{scope:AccountScope;encoded:string}>()
export async function reviewCurrentTag():Promise<ManualTagReview>{
 const client=preparedHubClient(),{scope,shared}=client.__hubAccount
 const suggestion=await shared.read({kind:'document',doc:'roadmap_now',path:'suggestion',key:''});scope.assert()
 const value=suggestion.record?.value
 if(!suggestion.record||suggestion.record.deleted_at!==null||!object(value)||
  typeof value.title!=='string'||typeof value.until!=='string'||!Number.isFinite(Date.parse(value.until))||Date.parse(value.until)<=Date.now()||!object(value.task))
  throw Error('No live published suggestion to review. No tag was changed.')
 const address=JSON.parse(sharedCanonical(value.task)) as Json
 const snapshot=await shared.read(manualTagTarget(address));scope.assert();manualTagValue(snapshot)
 const rows=await client.from('akatsuki_vocab').select('id,schema').eq('user_id',scope.owner).eq('ns','enum').in('id',['task_type','effort'])
 scope.assert()
 if(rows.error||!Array.isArray(rows.data))throw Error('Tag vocabulary is unavailable.')
 const vocab:ManualTagVocab={type:[],effort:[]}
 for(const field of ['type','effort'] as const){
  const matches=rows.data.filter((r:unknown)=>object(r)&&r.id===(field==='type'?'task_type':field))
  const values=matches.length===1&&object(matches[0].schema)?matches[0].schema.values:null
  if(!Array.isArray(values)||!values.length||!values.every((v:unknown)=>typeof v==='string'&&v.length>0)||new Set(values).size!==values.length)
   throw Error('Tag vocabulary requires review.')
  vocab[field]=values.slice()
 }
 const result={title:value.title,address,snapshot,vocab}
 reviews.set(result,{scope,encoded:JSON.stringify(result)})
 return result
}
export async function correctTag(review:ManualTagReview,patch:ManualTagPatch,render:(r:SharedResult)=>void,assertView:()=>void){
 const proof=reviews.get(review)
 if(!proof||proof.encoded!==JSON.stringify(review))throw Error('Review the original tag before saving.')
 const {scope,shared}=preparedHubClient().__hubAccount
 const check=()=>{proof.scope.assert();scope.assert();if(scope!==proof.scope||scope!==hubAccounts.scope())throw Error('Account changed. Original draft was kept.');assertView()}
 check()
 if(sharedCanonical(manualTagTarget(review.address))!==sharedCanonical(review.snapshot.target))throw Error('Original tag target changed.')
 const change=manualTagChange(review.snapshot,patch,review.vocab)
 const intent=await shared.prepare(review.snapshot,change);check()
 const result=await shared.run(intent);check()
 // The calling NowStrip must flush the actual current row, not an optimistic
 // old value or just a success flag. If its view is gone, recovery stays saved.
 render(result);check()
 if(result.status==='conflict')throw Error('A newer tag was kept. Resolve the original saved draft in Shared changes.')
 await shared.acknowledge(result);check()
 return result
}
