// Review facts only. No installer, executor, admission decision or future API.
const freeze=value=>{if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}return value;};

export const NATIVE_SOURCE_PINS=freeze({
 roadmap:'27545b2930e46184e784d6e94a34f5f146c22c99',
 commonplace:'335f347f43e8e9760ef5bd9bd6528b612a9bbb14',
});

export const CATALOG_AUTHORITY=freeze({
 installedClosureVerified:false,productionQualified:false,hostedExecutionAllowed:false,
 deploymentAllowed:false,activationAllowed:false,pairAdoptionAllowed:false,
 receiptSynthesisAllowed:false,admissionEnabled:false,
});

const base='platform/operations/general-apps/';
// PostgreSQL 17 pg_get_functiondef fingerprints captured with an empty search
// path from the unchanged, source-pinned native fixture. These cover the whole
// definition header (including COST/SUPPORT), not just prosrc.
const definitionPins={
 roadmap_start_session:'3a2252d17b7ea4d4251164a737edeacc39ebc8ccee27372439286b72703f5aca',
 ga_roadmap_set_daily_task:'f6b36c0ac540adc12f77a7da32a22a1a881dd6be9e73fa703d12d525579019b4',
 ga_roadmap_reset_daily_tasks:'67439ced24a471727ce9d4cf0221da5390374c2616bad8e708b7655f0c79f90a',
 ga_roadmap_edit_tasks:'7e57440ac636a178d01bb27e40e6dddd169a96049890dfa320460d7411dcd3ba',
 ga_roadmap_add_log:'30e432570041282ea1ebab20e9425dc81717f93b34dbadf4a484d0b9fdf44fd3',
 ga_roadmap_create_tasks:'6f641015fa9e20555b5a3880d210d3dface824a4d3247a901ba80de68e855882',
 ga_roadmap_structure:'2effae436e751c6727220a4638d583773172a4df90bfa3b3d9a5148b7bae7727',
 ga_roadmap_edit_comparison:'eedc5da8583c29b585ff32d6d244141aed6a57db59c93514107b5758f8b87057',
 ga_roadmap_preview_import:'6877865d7218eb4ca5b747d1263f0fd37d5b1866e3712622132ac37ae7115f7b',
 ga_roadmap_import_comparison:'28315015b9aa0606029daf9349219fc8c3163e8b36a14ba0bc4db5c232c0ff95',
};
const route=(name,candidate,arguments_,types,bodySha256,sourceSha256,extra={})=>({
 name,schema:'public',candidate,source:base+candidate,arguments:arguments_,types,
 result:'jsonb',defaultCount:0,securityDefiner:true,owner:'postgres',
 config:['search_path=""','TimeZone=UTC'],bodySha256,definitionSha256:definitionPins[name],sourceSha256,...extra,
});
// These are ORIGINAL native-chain definitions. A protected successor body is a
// different reviewed catalog, never silently accepted as this original body.
export const NATIVE_ROUTE_CONTRACTS=freeze([
 route('roadmap_start_session','03_roadmap_session_owner.sql',['p_task_id','p_day_key','p_source'],
  'uuid, text, text','6576d6f2349b1dbe1016384150f95c21383764b6f0a3a4576886f94e6aa682bf',
  '281f5155fcc8e0b0addf532e5a8578c2a7445d8def54a26c140680b18dc8eaa4',{result:'uuid',defaultCount:1,config:['search_path=""']}),
 route('ga_roadmap_set_daily_task','08_roadmap_daily_actions.sql',['p_task_id','p_expected_updated_at','p_done','p_day_key','p_request_id'],
  'uuid, timestamp with time zone, boolean, text, uuid','368a8e6f50ea1fda92e87b3549ad9d8ab40c3fb75cbfac54143d6ac94ad6ac49',
  '48209247c3df6d6d62a291a0ceb30c051d348aa8c8d5ca6292ecfc74debb50f3',{config:['search_path=""']}),
 route('ga_roadmap_reset_daily_tasks','12_roadmap_daily_reset.sql',['p_tasks','p_day_key','p_timezone','p_request_id'],
  'jsonb, text, text, uuid','0d4a5a1dd3d9933a6da38dacd12fc588e6da1b4c8bb395695047dc85cd9a37a0',
  'c54b236db34ea2d2b39f91d000efec43e65dcc07541c5ddb9a3faae8662bbff7'),
 route('ga_roadmap_edit_tasks','13_roadmap_task_edits.sql',['p_tasks','p_request_id'],
  'jsonb, uuid','02104e3ea26287de73739b227ca8f1b13fbf4171d46fd21fe0ade7dc5ac7b7bb',
  '0c44bab5ac5ec633653d5cf60b627bff7af868ec4cdef5e1dace6afc36fa7cfa'),
 route('ga_roadmap_add_log','14_roadmap_log_entries.sql',['p_entry_id','p_entry','p_request_id'],
  'uuid, jsonb, uuid','9451927152ea33741a87acaf4bdaa50457d8058cc30e1df8861c16d3162abb4f',
  'dc0a1e5bb9e5174a0ec3dd16583b7fb24f069a9cef62e55af89a110387f36d36'),
 route('ga_roadmap_create_tasks','15_roadmap_task_creation.sql',['p_payload','p_request_id'],
  'jsonb, uuid','3379e8771f146267d8635063d0a9c3984ec494df065c53204834c3ebb8017ef5',
  '782ff125d81423d76c7d9aced814ca0981de4935ed7d7f3a1ebe6169b6e529e6'),
 route('ga_roadmap_structure','16_roadmap_structure.sql',['p_payload','p_request_id'],
  'jsonb, uuid','a1a1a7da917fa75620fa9e89b9d9da87ca9c846a7163864db40775315b8b98b0',
  'a97794bd0057fb082717b0cfbac14f271038f9f6bb78adfd8161550664e7e51a'),
 route('ga_roadmap_edit_comparison','10_roadmap_comparison_edits.sql',['p_comparison_id','p_expected_updated_at','p_patch','p_request_id'],
  'uuid, timestamp with time zone, jsonb, uuid','08053b05367e1e435ff0363113dd23945792212804b8bd28d0973a4fa9066bb6',
  'c1a67b0ab57ddafe5997debd2bde20a99d4168d1ea7b47ba45b4ffb6a5c90e2a',{config:['search_path=""']}),
 route('ga_roadmap_preview_import','11_roadmap_comparison_imports.sql',['p_comparison_id'],
  'uuid','3541258b414902ee087694cf62a59efce3c4e8d70d54efdf0f3a896ea4696c41',
  '1f6a5c02768aa019d711d9ad1c31063ceed54ed472941e45fadd04f2cb9cd0c7'),
 route('ga_roadmap_import_comparison','11_roadmap_comparison_imports.sql',['p_comparison_id','p_task_id','p_expected_revision','p_document','p_request_id'],
  'uuid, uuid, text, jsonb, uuid','45ed374c482441e42b1d5fad7d3648e3932f6348959f811e80b81424e4eb1484',
  '1f6a5c02768aa019d711d9ad1c31063ceed54ed472941e45fadd04f2cb9cd0c7'),
]);

const commonRequirements=[
 'Current verified nonanonymous owner and current global control are checked before every first attempt and replay; identity locks precede advisory waits.',
 'Exact original owner/request/payload survives uncertainty; reused request IDs with changed payload fail, and replays return current state without repeating or resurrecting an effect.',
 'Current full target and indirect-reference protection, complete versions and exact row ownership are checked under locks; stale or mixed requests fail atomically.',
 'Full original evidence and immutable receipts are retained atomically; failed or suppressed history/receipt writes roll back the entire effect.',
 'New routines, history tables, dependencies, replay preflights and containment entries require explicit successor C1/C2/C3 catalog qualification; fixed historical inventories are not broadened implicitly.',
 'Original saved client work, account/token generation, deliberate retry, transport uncertainty and current-state application require actual controller/browser and signed same-stack acceptance.',
 'Direct legacy writers remain blocked in the candidate and require separately approved server/caller closure; no deployment, recovery or admission follows from preparing this contract.',
];
const gap=(id,operation,requirements,evidenceSources)=>({id,operation,status:'missing-reviewed-contract',requirements:[...requirements,...commonRequirements],evidenceSources});
export const NATIVE_GAPS=freeze([
 gap('ordinary-completion','Mark or unmark an ordinary non-daily native task',[
  'Use an exact task UUID and expected current version; refuse daily, mirror, held, unresolved, conflicted and unavailable identities rather than routing through another operation.',
  'Change only the reviewed native completion fields; do not manufacture a study proof, daily streak, source event, mirror receipt or shared-clock effect.',
  'Review the legacy markDone suggestion side effect separately. Any included suggestion must be explicitly identified and versioned; latest-title or latest-row inference is not identity.',
 ],[base+'08_roadmap_daily_actions.sql',base+'13_roadmap_task_edits.sql',base+'19_roadmap_completion_replies.sql','src/store/useStore.ts','src/lib/suggester.ts']),
 gap('resources','Add or delete an owned task resource',[
  'Preserve an original resource UUID and explicit owned task UUID; reserve deleted identities and refuse collisions instead of adopting an existing row.',
  'The current resource schema has no updated_at. Deletion needs an exact complete reviewed row/revision, not created_at as a guessed concurrency token.',
  'Retain the full removed resource and operation marker; define bounded label, URL, web/app kind and position handling without silently rewriting existing values.',
 ],[base+'09_roadmap_record_ownership.sql',base+'16_roadmap_structure.sql','platform/tests/roadmap-records-fixture.sql','src/store/resourceSync.ts']),
 gap('log-deletion','Delete a reviewed daily log entry',[
  'Use the original log UUID and full current row revision, including a nullable task reference, log_date and created_at; do not guess dates or normalize away retained nulls.',
  'Retain the complete removed log and deletion marker. Keep candidate14 creation receipts unchanged; an old creation retry must never recreate a removed entry.',
  'Distinguish first deletion, confirmed deletion replay, missing evidence and foreign identity without accepting a zero-row delete as success.',
 ],[base+'14_roadmap_log_entries.sql',base+'16_roadmap_structure.sql','platform/tests/roadmap-records-fixture.sql','src/store/sync.ts']),
 gap('settings','Persist account settings and role overrides',[
  'Distinguish an absent settings row from present nullable JSON fields/updated_at, and bind the original complete revision before an insert or update.',
  'Apply only explicitly reviewed fields or keys, preserve untouched and opaque JSON and nulls, and do not replay a stale full-object upsert over newer settings.',
  'Review role IDs against actual owner-qualified role identities and accepted override values. Local appearance/focus selection does not authorize persistent settings or hub place changes.',
 ],[base+'09_roadmap_record_ownership.sql','platform/tests/roadmap-records-fixture.sql','src/store/sync.ts','src/store/useStore.ts']),
 gap('explicit-capture','Capture tasks into explicitly reviewed folders',[
  'Candidate15 capture forbids parent_id and resolves Captured/category folders by title; a selected folder ID is not an argument accepted by that route.',
  'Preserve all four original roots and independently review exact destination, parent chain and full-row/set revisions; title/tag correlation is not authority.',
  'Review atomic explicit-folder batching or a separate exact migration contract before enabling capture; no automatic root/category creation, root merge or canonical-folder guess is authorized.',
 ],[base+'15_roadmap_task_creation.sql',base+'16_roadmap_structure.sql',base+'19_roadmap_completion_replies.sql','access/acceptance/RM-A5A-CLIENT-READINESS.md']),
]);

// Dependency REVIEW stages, deliberately not SQL commands or an installation
// recipe. The operations are one-shot catalog-checked candidates, not migrations.
export const NATIVE_INSTALLATION_ORDER=freeze([
 {id:'native-foundation-review',label:'Review original owner/control and record baselines',dependsOn:[],files:[base+'01_access_foundation.sql',base+'03_roadmap_session_owner.sql',base+'08_roadmap_daily_actions.sql',base+'09_roadmap_record_ownership.sql']},
 {id:'native-route-review',label:'Review unchanged native routes and their declared prerequisites',dependsOn:['native-foundation-review'],files:[base+'10_roadmap_comparison_edits.sql',base+'11_roadmap_comparison_imports.sql',base+'12_roadmap_daily_reset.sql',base+'13_roadmap_task_edits.sql',base+'14_roadmap_log_entries.sql',base+'15_roadmap_task_creation.sql',base+'16_roadmap_structure.sql']},
 {id:'protection-successor-review',label:'Review complete recovery guard, history, replay and identity prerequisites',dependsOn:['native-route-review'],files:['platform/acceptance/rm-a4d2c1-hold-prototype.sql','platform/acceptance/rm-a4d2c2-indirect-prototype.sql','platform/acceptance/rm-a4d2c3b2-history-prototype.sql','platform/acceptance/rm-a4d2c3b3-replay-prototype.sql','platform/acceptance/rm-a4d2c3c-identity-prototype.sql','platform/acceptance/rm-a4d2c3c-integrated-local.mjs']},
 {id:'writer-folder-cutover-review',label:'Review exact folders, caller closure, containment and original saved work',dependsOn:['protection-successor-review'],files:[base+'90_containment.sql','access/SHARED-WRITER-CUTOVER.md','access/acceptance/RM-A4D2E-PILOT-READINESS.md','access/acceptance/RM-A4D3-RECONCILIATION-READINESS.md','access/acceptance/RM-A5A-CLIENT-READINESS.md']},
]);
