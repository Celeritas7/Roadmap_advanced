// RM-A5B source consistency review only. No source module is executed by this
// census, and no database, hosted endpoint, credential or browser queue is read.
// Exact reviewed bytes detect new aliases/dynamic paths even where an AST census
// cannot prove whole-program reachability. Installed writer closure is separate.
import ts from 'typescript';
import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {lstat,readdir,open,realpath} from 'node:fs/promises';
import {isAbsolute,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export const WRITER_REVIEW_PINS=Object.freeze({
  roadmap:'27545b2930e46184e784d6e94a34f5f146c22c99',
  commonplace:'335f347f43e8e9760ef5bd9bd6528b612a9bbb14',
});
const A5A_PINS={roadmap:'ce4694c86f44b05a97a96c1acbeb66b3b00e4696',commonplace:WRITER_REVIEW_PINS.commonplace};
const authority=Object.freeze({productionQualified:false,hostedExecutionAllowed:false,installationAllowed:false,
  deploymentAllowed:false,activationAllowed:false,pairAdoptionAllowed:false,receiptSynthesisAllowed:false,admissionEnabled:false});
const limits=Object.freeze({files:1500,fileBytes:2*1024*1024,totalBytes:32*1024*1024,astNodes:250_000,sites:20_000});
// Candidate means the complete, unbuilt prepareClientCandidate output. Configs,
// manifests and caller fixtures are part of the reviewed file set.
// No dist/node_modules/other added output is silently excluded by this API.
const surfacePaths=Object.freeze({production:['src','public','index.html'],handoff:['handoff'],candidate:['']});
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.getPrototypeOf(value)===Object.prototype;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const exact=(object,keys)=>plain(object)&&same(Object.keys(object).sort(),[...keys].sort());
const safePath=value=>typeof value==='string'&&value.length>0&&value.length<=1024&&!isAbsolute(value)&&
  !/[\\\x00-\x1f]/.test(value)&&value.split('/').every(part=>part&&part!=='.'&&part!=='..');
const issue=(code,message,extra={})=>({code,message,...extra});
function refusal(code){const error=Error(code);error.code=code;return error}
const text=bytes=>{try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{throw refusal('WRITER_SOURCE_ENCODING_INVALID')}};
const lineAt=(source,offset)=>source.slice(0,offset).split('\n').length;

function literal(node){
  if(node&&(ts.isStringLiteral(node)||ts.isNoSubstitutionTemplateLiteral(node)))return node.text;
  return null;
}
function member(node){
  if(ts.isPropertyAccessExpression(node))return {name:node.name.text,receiver:node.expression};
  if(ts.isElementAccessExpression(node))return {name:literal(node.argumentExpression),receiver:node.expression};
  return null;
}
function called(node){
  const property=member(node.expression);
  return property??(ts.isIdentifier(node.expression)?{name:node.expression.text,receiver:null}:null);
}
function fromTarget(node){
  let current=node;
  for(let depth=0;current&&depth<80;depth++){
    if(ts.isCallExpression(current)){
      const call=called(current);
      if(call?.name==='from')return {found:true,target:literal(current.arguments[0])};
      current=member(current.expression)?.receiver;continue;
    }
    if(ts.isPropertyAccessExpression(current)||ts.isElementAccessExpression(current)){current=current.expression;continue}
    if(ts.isParenthesizedExpression(current)||ts.isAsExpression(current)||ts.isTypeAssertionExpression(current)||ts.isNonNullExpression(current)){
      current=current.expression;continue;
    }
    break;
  }
  return {found:false,target:null};
}
const tableMutations=new Set(['insert','update','upsert','delete']);
const delegated=new Set(['publish','put','remove','ack','reply','orphan','addPlace','editPlace','retirePlace',
  'tag','suggest','clearSuggestion','done','skip','insertTask','updateTask','updateTasks','deleteTask','deleteTasks',
  'reorderTasks','addTask','addFolder','insertLog','deleteLog','insertResource','deleteResource','upsertSettings',
  // These are reviewed application writer entry points, including destructured
  // functions. Names alone do not establish a callee's identity or authority.
  'toggleTask','toggleGroup','reorderTask','addLog','addResource','cycleRole','capture','doCapture',
  'setCompareWeights','chooseCompareItem','updateComparison','startSession','setDailyTask',
  'completeSessionManually','uncompleteSessionToday','runSessionAction','runDailyReset',
  'saveTaskCreation','retryTaskCreation','editTaskMetadata','retryTaskEdits','saveStructure','retryStructure',
  'moveTaskStructures','reorderTaskStructure','queueTaskDeletion','saveDailyLog','retryDailyLog','retryDailyReset',
  'savePublication','sendPublication','receiveMirror','retryMirror','receiveStudyReport','retryStudyReport',
  'requestCompletion','retryCompletion','pollCompletionReplies','answerSuggestion','retrySuggestionAnswer',
  'correctTag','runAutoTagPass','markDone','onAnswer','tickMirror','pollReplies','bootHub','writeGuesses',
  'seedIfEmpty','seedTasksIfEmpty','seedLogsIfEmpty','consume','flush','defer','retryHubQueue',
  'openTaskReminder','startTaskBroadcasts','AkatsukiBroadcast','AkatsukiBroadcastPanel','openTask']);
const storageMutations=new Set(['setItem','removeItem','clear']);

/** Deterministic syntactic census, not an evaluator or reachability proof. */
export function scanWriterSource({path,source}){
  if(!safePath(path)||typeof source!=='string'||Buffer.byteLength(source)>limits.fileBytes)throw refusal('WRITER_SOURCE_INVALID');
  const sites=[];
  function add(kind,operation,target,start,end){
    if(sites.length>=limits.sites)throw refusal('WRITER_SOURCE_LIMIT');
    sites.push({id:kind+'@'+start,kind,operation,target,line:lineAt(source,start),sha256:hash(source.slice(start,end))});
  }
  function parse(code,offset,scriptKind){
    let file;
    try{file=ts.createSourceFile(path,code,ts.ScriptTarget.Latest,true,scriptKind)}catch{throw refusal('WRITER_SOURCE_PARSE_INVALID')}
    if(file.parseDiagnostics.length)throw refusal('WRITER_SOURCE_PARSE_INVALID');
    let nodes=0;const stack=[file];
    while(stack.length){
      const node=stack.pop();if(++nodes>limits.astNodes)throw refusal('WRITER_SOURCE_LIMIT');
      ts.forEachChild(node,child=>{stack.push(child)});
      const start=offset+node.getStart(file),end=offset+node.end;
      if(ts.isNewExpression(node)&&ts.isIdentifier(node.expression)&&['Function','Worker','SharedWorker'].includes(node.expression.text))
        add('dynamic-code',node.expression.text,null,start,end);
      if(!ts.isCallExpression(node))continue;
      if(node.expression.kind===ts.SyntaxKind.ImportKeyword){add('dynamic-code','import',literal(node.arguments[0]),start,end);continue}
      const call=called(node);if(!call)continue;
      const name=call.name,receiver=call.receiver;
      const builtin=receiver&&ts.isIdentifier(receiver)&&['Array','Buffer','Object','String'].includes(receiver.text);
      if(name==='rpc')add('rpc','rpc',literal(node.arguments[0]),start,end);
      else if(name==='from'&&!builtin)add('table-builder','from',literal(node.arguments[0]),start,end);
      else if(name==='schema'&&!builtin)add('schema-selector','schema',literal(node.arguments[0]),start,end);
      else if(tableMutations.has(name)){
        const target=fromTarget(receiver);
        if(target.found)add('table-mutation',name,target.target,start,end);
        else if(name!=='delete')add('delegated-mutation',name,null,start,end);
        // Map/Set.delete are not assumed to be database mutations. An added
        // alias anywhere still changes the exact reviewed file fingerprint.
      }else if(delegated.has(name))add('delegated-writer',name,null,start,end);
      else if(storageMutations.has(name))add('local-state-mutation',name,null,start,end);
      else if(name==='fetch')add('network-dispatch','fetch',null,start,end);
      else if(['eval','importScripts'].includes(name))add('dynamic-code',name,null,start,end);
      else if(name==='createElement'&&literal(node.arguments[0])==='script')add('dynamic-code','create-script',null,start,end);
    }
  }
  if(/\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(path))parse(source,0,/\.(?:tsx|jsx)$/.test(path)?ts.ScriptKind.TSX:ts.ScriptKind.TS);
  else if(/\.html$/.test(path)){
    const scripts=/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;let match;
    while((match=scripts.exec(source))){
      const attributes=match[1],src=/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attributes);
      const type=/\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attributes);
      if(src){const target=src[1]??src[2]??src[3];add(/^(?:https?:)?\/\//.test(target)?'external-script':'entry-script','load',target,match.index,match.index+match[0].length)}
      else if(!type||['module','text/javascript','application/javascript','text/babel'].includes(type[1]??type[2]??type[3]))
        parse(match[2],match.index+match[0].indexOf('>')+1,ts.ScriptKind.TSX);
    }
  }else if(/\.sql(?:\.txt)?$/.test(path))add('sql-template','unexecuted-schema-source',null,0,source.length);
  else if(/\.(?:ts|tsx|js|mjs|PATCH)\.txt$/.test(path))add('historical-template','unexecuted-source-template',null,0,source.length);
  return sites.sort((a,b)=>Number(a.id.split('@')[1])-Number(b.id.split('@')[1])||a.kind.localeCompare(b.kind));
}

async function boundedFile(path){
  let handle;
  try{
    handle=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);
    const before=await handle.stat({bigint:true});
    if(!before.isFile()||before.size>BigInt(limits.fileBytes))throw refusal('WRITER_SOURCE_LIMIT');
    const bytes=Buffer.alloc(Number(before.size)+1);let offset=0;
    while(offset<bytes.length){const read=await handle.read(bytes,offset,bytes.length-offset,null);if(!read.bytesRead)break;offset+=read.bytesRead}
    const after=await handle.stat({bigint:true});
    const named=await lstat(path,{bigint:true});
    if(offset!==Number(before.size)||before.dev!==after.dev||before.ino!==after.ino||before.size!==after.size||before.mtimeNs!==after.mtimeNs||
      !named.isFile()||named.dev!==after.dev||named.ino!==after.ino||named.size!==after.size||named.mtimeNs!==after.mtimeNs)
      throw refusal('WRITER_SOURCE_CHANGED_DURING_READ');
    return bytes.subarray(0,offset);
  }catch(error){
    if(error.code?.startsWith('WRITER_'))throw error;
    throw refusal(error.code==='ENOENT'?'WRITER_SOURCE_MISSING':'WRITER_SOURCE_UNSAFE');
  }finally{await handle?.close()}
}
async function collect(root,surface,blockers,budget){
  const files=[];
  try{
    if(typeof root!=='string'||!isAbsolute(root))throw refusal('WRITER_ROOT_UNSAFE');
    const info=await lstat(root);
    if(info.isSymbolicLink()||!info.isDirectory()||await realpath(root)!==resolve(root))throw refusal('WRITER_ROOT_UNSAFE');
  }
  catch{blockers.push(issue('WRITER_ROOT_UNSAFE','A required source root is missing or unsafe.',{surface}));return files}
  async function walk(path){
    if(!(surface==='candidate'&&path==='')&&!safePath(path))throw refusal('WRITER_SOURCE_UNSAFE');
    const full=join(root,path);let info;
    try{info=await lstat(full,{bigint:true})}catch{throw refusal('WRITER_SOURCE_MISSING')}
    if(info.isSymbolicLink())throw refusal('WRITER_SOURCE_UNSAFE');
    if(info.isDirectory()){
      const entries=(await readdir(full)).sort();
      for(const entry of entries)await walk(path?path+'/'+entry:entry);
      const after=await lstat(full,{bigint:true});
      if(!after.isDirectory()||after.dev!==info.dev||after.ino!==info.ino||after.mtimeNs!==info.mtimeNs||
        !same(entries,(await readdir(full)).sort()))throw refusal('WRITER_SOURCE_CHANGED_DURING_READ');
      return;
    }
    if(!info.isFile())throw refusal('WRITER_SOURCE_UNSAFE');
    if(++budget.files>limits.files)throw refusal('WRITER_SOURCE_LIMIT');
    const bytes=await boundedFile(full);budget.bytes+=bytes.length;
    if(budget.bytes>limits.totalBytes)throw refusal('WRITER_SOURCE_LIMIT');
    const executable=/\.(?:ts|tsx|js|jsx|mjs|cjs|html|sql|txt)$/.test(path);
    let sites=[];
    try{if(executable)sites=scanWriterSource({path,source:text(bytes)})}
    catch(error){blockers.push(issue(error.code??'WRITER_SOURCE_PARSE_INVALID','A source file cannot be safely parsed for review.',{surface,path}))}
    files.push({surface,path,sha256:hash(bytes),disposition:null,reviewed:false,sites});
  }
  for(const path of surfacePaths[surface]){
    try{await walk(path)}catch(error){blockers.push(issue(error.code??'WRITER_SOURCE_UNSAFE','A required source surface is missing, changed or unsafe.',{surface,path}))}
  }
  return files;
}
const dispositions=new Set(['production-native-direct','production-native-delegator','production-legacy-hub',
  'production-legacy-suggestion','production-dormant-seed','production-external-loader','production-reminder-delegator',
  'production-owned-read-or-auth','production-non-writer','historical-copy-not-runtime-entry','candidate-checked-controller',
  'candidate-guarded-legacy-source','candidate-disabled-hub','candidate-boundary','candidate-unavailable-surface','candidate-non-writer']);
function validReview(value){
  if(!exact(value,['schemaVersion','phase','sourcePins','scope','files'])||value.schemaVersion!==1||value.phase!=='RM-A5B'||
    !same(value.sourcePins,WRITER_REVIEW_PINS)||typeof value.scope!=='string'||!value.scope.length||value.scope.length>2000||
    !Array.isArray(value.files)||!value.files.length||value.files.length>limits.files)return false;
  const seen=new Set();
  for(const file of value.files){
    if(!exact(file,['surface','path','sha256','disposition','rationale','sites'])||!Object.hasOwn(surfacePaths,file.surface)||!safePath(file.path)||
      file.surface!=='candidate'&&!surfacePaths[file.surface].some(path=>file.path===path||file.path.startsWith(path+'/'))||
      !/^[a-f0-9]{64}$/.test(file.sha256)||!dispositions.has(file.disposition)||
      !(file.surface==='handoff'?file.disposition.startsWith('historical-'):file.disposition.startsWith(file.surface+'-'))||
      typeof file.rationale!=='string'||!file.rationale.length||file.rationale.length>2000||
      !Array.isArray(file.sites)||file.sites.length>limits.sites)return false;
    const key=file.surface+':'+file.path;if(seen.has(key))return false;seen.add(key);
    const ids=new Set();
    for(const site of file.sites){
      if(!exact(site,['id','kind','operation','target','line','sha256'])||typeof site.id!=='string'||typeof site.kind!=='string'||
        !site.id.startsWith(site.kind+'@')||!/^\d+$/.test(site.id.slice(site.kind.length+1))||ids.has(site.id)||
        typeof site.operation!=='string'||site.target!==null&&typeof site.target!=='string'||!Number.isSafeInteger(site.line)||site.line<1||!/^[a-f0-9]{64}$/.test(site.sha256))return false;
      ids.add(site.id);
    }
  }
  return true;
}
const cutoverBlockers=Object.freeze([
  issue('INSTALLED_WRITER_CLOSURE_UNVERIFIED','Current effective grants, policies, triggers, routines, views, jobs and privileged callers have not been inspected by this source review.'),
  issue('PRODUCTION_NATIVE_WRITERS_OPEN','Production direct native writers and missing checked replacements remain cutover requirements; the candidate transport does not retire an older browser.'),
  issue('HUB_AND_MIRROR_GATES_OPEN','Mirror, source, completion, shared publication and reminder delivery retain their independent evidence, admission and caller cutover requirements.'),
  issue('EXTERNAL_SCRIPT_BYTES_UNINSPECTED','The production R085-SEC1 external reminder script references are recorded, but their current hosted bytes and deployment are uninspected.'),
  issue('DEPLOYED_AND_HISTORICAL_COPIES_UNVERIFIED','Historical handoffs and already deployed or offline copies require separate custody, queue preservation and retirement review.'),
  issue('FOLDER_SELECTION_SEPARATE','Folder labels, tags and heuristic callers do not establish canonical identities; exact folder decisions remain separately reviewed.'),
]);

/** Read only. A true sourceReviewComplete is consistency with reviewed source,
 * never permission, deployed adoption, complete dynamic-call analysis or SQL closure. */
export async function inspectWriterInventory({roadmapRoot,candidateRoot}={}){
  const reviewBlockers=[],budget={files:0,bytes:0};let review=null;
  try{
    review=JSON.parse(text(await boundedFile(fileURLToPath(new URL('./writer-review.json',import.meta.url)))));
    if(!validReview(review))throw Error('invalid');
  }catch{review=null;reviewBlockers.push(issue('WRITER_REVIEW_UNAVAILABLE','The pinned writer review is missing or malformed.'))}
  const files=[...await collect(roadmapRoot,'production',reviewBlockers,budget),
    ...await collect(roadmapRoot,'handoff',reviewBlockers,budget),...await collect(candidateRoot,'candidate',reviewBlockers,budget)];
  try{
    if(typeof candidateRoot!=='string'||!isAbsolute(candidateRoot))throw Error('invalid');
    const rootInfo=await lstat(candidateRoot);if(rootInfo.isSymbolicLink()||!rootInfo.isDirectory()||await realpath(candidateRoot)!==resolve(candidateRoot))throw Error('invalid');
    const candidate=JSON.parse(text(await boundedFile(join(resolve(candidateRoot),'CLIENT-CANDIDATE.json'))));
    if(candidate.phase!=='RM-A5A'||candidate.profile!=='synthetic-loopback-only'||!same(candidate.sourcePins,A5A_PINS)||
      !plain(candidate.authority)||Object.values(candidate.authority).some(value=>value!==false)||
      !['productionQualified','hostedExecutionAllowed','deploymentAllowed','activationAllowed','pairAdoptionAllowed','receiptSynthesisAllowed','admissionEnabled']
        .every(key=>candidate.authority[key]===false)||!plain(candidate.files)||
      !same(Object.keys(candidate.files).sort(),files.filter(file=>file.surface==='candidate'&&file.path!=='CLIENT-CANDIDATE.json').map(file=>file.path).sort())||
      files.filter(file=>file.surface==='candidate'&&file.path!=='CLIENT-CANDIDATE.json').some(file=>candidate.files[file.path]!==file.sha256))throw Error('invalid');
  }catch{reviewBlockers.push(issue('WRITER_CANDIDATE_PROVENANCE_UNAVAILABLE','The unchanged local A5A candidate provenance could not be confirmed.'))}
  if(review){
    const expected=new Map(review.files.map(file=>[file.surface+':'+file.path,file]));
    for(const file of files){
      const key=file.surface+':'+file.path,entry=expected.get(key);expected.delete(key);
      if(!entry){reviewBlockers.push(issue('WRITER_EXTRA_FILE','An unreviewed source file is present.',{surface:file.surface,path:file.path}));continue}
      file.disposition=entry.disposition;
      if(file.sha256!==entry.sha256)reviewBlockers.push(issue('WRITER_SOURCE_DRIFT','A reviewed source file has changed.',{surface:file.surface,path:file.path}));
      else if(!same(file.sites,entry.sites))reviewBlockers.push(issue('WRITER_SITE_DRIFT','The source call-site census differs from its reviewed disposition.',{surface:file.surface,path:file.path}));
      else if(!reviewBlockers.some(blocker=>blocker.surface===file.surface&&blocker.path===file.path))file.reviewed=true;
    }
    for(const entry of expected.values())reviewBlockers.push(issue('WRITER_MISSING_FILE','A reviewed source file is absent.',{surface:entry.surface,path:entry.path}));
  }
  const counts={productionFiles:0,handoffFiles:0,candidateFiles:0,productionSites:0,handoffSites:0,candidateSites:0,
    externalScriptSites:0,reviewedFiles:0,unreviewedFiles:0};
  for(const file of files){counts[file.surface+'Files']++;counts[file.surface+'Sites']+=file.sites.length;
    counts.externalScriptSites+=file.sites.filter(site=>site.kind==='external-script').length;
    counts[file.reviewed?'reviewedFiles':'unreviewedFiles']++}
  return {schemaVersion:1,phase:'RM-A5B',sourcePins:{...WRITER_REVIEW_PINS},sourceReviewComplete:reviewBlockers.length===0,
    installedClosureVerified:false,authority:{...authority},counts,files,reviewBlockers,cutoverBlockers:structuredClone(cutoverBlockers)};
}
