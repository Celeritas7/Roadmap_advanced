// Read only the sealed existing private draft, write a new HOLD packet beside
// it. No database driver, HTTP, process execution or credential prompt.
import {readFile,lstat,mkdtemp,writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join,dirname} from 'node:path';
import {composeDraft,sha,revision} from './compose.mjs';
const prior='1dd2c3bd7cef0f7d5a000d0216082a09479b4062223009e98a70394196bfbae1';
const forward='aeccdd7f207ae85068d34c00e9380d423c7d95123fc78e77b200af7c195a394e';
const inverse='e2b351e34d1f993897ffde86f1d2a131c72b329bbc1fc7b0e3b4db8f5db4a3dc';
const directory=join(homedir(),'private-recovery/General_apps/rm-a5c-recovery-47z0b_ex/focused-recovery-c6qurwev/install-draft-zxy4ovhc/consolidated-assembly-b9ymb3us/integrated-candidate-k2ku4g3q/production-shaped-review-gX9baE/final-commit-shaped-draft-C71wwc');
const need=(ok,code)=>{if(!ok)throw Error(code)};
try{
 need(process.argv.length===2,'RM_PACKAGE_ARGUMENTS');process.umask(0o077);
 const file=join(directory,'final-draft-PRIVATE.json');
 for(let p=file;p!==dirname(p);p=dirname(p))need(!(await lstat(p)).isSymbolicLink(),'RM_PACKAGE_SYMLINK');
 const st=await lstat(file);need(st.isFile()&&st.size<=32*1024*1024,'RM_PACKAGE_PRIVATE_FILE');
 const bytes=await readFile(file);need(sha(bytes)===prior,'RM_PACKAGE_PRIVATE_PIN');
 const p=JSON.parse(bytes);
 need(p.protocol==='rm.a5c.final-commit-shaped-draft.v1'&&p.status==='HOLD'&&p.entry_refusal_retained===true&&
  p.installation_authorized===false&&p.activation_authorized===false&&p.private_semantic_writer_closure_verified===false&&
  p.forward_sha256===forward&&p.inverse_sha256===inverse&&sha(p.forward)===forward&&sha(p.inverse)===inverse,'RM_PACKAGE_PRIOR_STATE');
 const result=await composeDraft({f:p.forward,i:p.inverse},'hosted-review');
 const packet={...result.manifest,status:'HOLD',prior_private_draft_sha256:prior,base_revision:revision,
  forward_review:result.f,inverse_review:result.i,installation_authorized:false,activation_authorized:false,production_qualified:false,
  database_connected:false,sql_executed:false,executable_sql_emitted:false,private_semantic_writer_closure_verified:false};
 const out=await mkdtemp(join(directory,'app-contract-successor-'));
 const payload=JSON.stringify(packet,null,2)+'\n',comment=s=>s.split(/\r\n|\r|\n/).map(l=>'-- '+l).join('\n')+'\n';
 for(const [name,value] of [['successor-PRIVATE.json',payload],['forward-REVIEW-ONLY.txt',comment(result.f)],['inverse-REVIEW-ONLY.txt',comment(result.i)]])await writeFile(join(out,name),value,{flag:'wx',mode:0o600});
 console.log('Private successor directory (keep local): '+out);
 console.log('=== SHAREABLE SUMMARY ONLY ===');
 console.log(JSON.stringify({status:'HOLD_APP_CONTRACT_SUCCESSOR_PREPARED',prior_draft_verified:true,private_packet_sha256:sha(payload),
  forward_sha256:sha(result.f),inverse_sha256:sha(result.i),added_public_routines:5,added_private_routines:4,added_private_tables:2,replaced_routines:2,
  entry_refusal_retained:true,empty_state_inverse_only:true,database_connected:false,sql_executed:false,installation_authorized:false,
  activation_authorized:false,production_changes:false},null,2));
}catch(e){console.log(JSON.stringify({status:'HOLD_APP_CONTRACT_SUCCESSOR_STOPPED',reason:/^RM_PACKAGE_[A-Z_]+$/.test(e.message)?e.message:'RM_PACKAGE_LOCAL_INPUT_OR_SOURCE_HOLD',database_connected:false,installation_authorized:false}));process.exitCode=1}
