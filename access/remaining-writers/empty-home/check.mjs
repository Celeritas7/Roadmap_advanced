import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {rm,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {prepareEmptyHomeCandidate,roadSourceBlob} from './prepare.mjs'

assert.deepEqual(process.argv.slice(2),['--fixture'],'Only a disposable app fixture is supported')
const prepared=await prepareEmptyHomeCandidate()
try{
 const manifest=JSON.parse(await readFile(join(prepared.root,'EMPTY-HOME-REVIEW.json'),'utf8'))
 assert.equal(manifest.originalBlob,roadSourceBlob)
 assert.equal(manifest.originalUi,true)
 assert.equal(manifest.productionQualified,false)
 assert.equal(manifest.installationAuthorized,false)
 const cmd=(executable,args)=>execFileSync(executable,args,{stdio:'inherit',timeout:180000})
 cmd('npx',['--no-install','tsc','--noEmit','--project',join(prepared.root,'tsconfig.json')])
 cmd('npx',['--no-install','vite','build',prepared.root,'--config',join(prepared.root,'vite.config.ts')])
 console.log(JSON.stringify({status:'PASS_ISOLATED_EMPTY_HOME',sourcePreserved:true,
  candidateTypecheck:true,candidateBuild:true,hostedDatabaseConnected:false,
  installationAuthorized:false,activationAuthorized:false}))
}finally{await rm(prepared.workspace,{recursive:true,force:true})}
