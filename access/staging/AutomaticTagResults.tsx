import {useEffect,useState} from 'react'
import {flushSync} from 'react-dom'
import {hubAccounts} from './hub-account-sync.ts'
import type {SharedResult} from './shared-writer-contract.ts'
let show:((r:SharedResult)=>void)|null=null
export const automaticTagViewReady=()=>show!==null
export function displayAutomaticTag(r:SharedResult){
 if(!show)throw Error('Automatic tag result view is unavailable. Original draft was kept.')
 show(r)
}
export function AutomaticTagResults(){
 const [result,setResult]=useState<SharedResult|null>(null)
 useEffect(()=>{
  const render=(r:SharedResult)=>{flushSync(()=>setResult(r))}
  show=render
  const off=hubAccounts.subscribe(()=>setResult(null))
  return ()=>{off();if(show===render)show=null}
 },[])
 if(!result)return null
 return <section aria-label="Automatic tag result">
  <h2>{result.status==='conflict'?'Newer shared tag kept':'Automatic tag saved'}</h2>
  <pre aria-label="Latest automatic tag result">{JSON.stringify(result.current.record,null,2)}</pre>
 </section>
}
