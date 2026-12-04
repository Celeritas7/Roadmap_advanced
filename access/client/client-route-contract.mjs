// Review inventory, not an authorization API. Every operation still needs its
// current-owner, current-view, recovery and independently enforced server checks.
export const CLIENT_ROUTE_CONTRACT = Object.freeze({
  phase: 'RM-A5A',
  sourcePins: Object.freeze({
    roadmap: 'ce4694c86f44b05a97a96c1acbeb66b3b00e4696',
    commonplace: '335f347f43e8e9760ef5bd9bd6528b612a9bbb14',
  }),
  prepared: Object.freeze([
    {id: 'task-metadata', rpcs: ['ga_roadmap_edit_tasks']},
    {id: 'explicit-parent-task-creation', rpcs: ['ga_roadmap_create_tasks']},
    {id: 'explicit-folder-move-reorder-delete', rpcs: ['ga_roadmap_structure']},
    {id: 'daily-task-and-session', rpcs: ['ga_roadmap_set_daily_task', 'roadmap_start_session']},
    {id: 'daily-reset', rpcs: ['ga_roadmap_reset_daily_tasks']},
    {id: 'add-daily-log', rpcs: ['ga_roadmap_add_log']},
    {id: 'comparison-edit', rpcs: ['ga_roadmap_edit_comparison']},
    {id: 'comparison-import', rpcs: ['ga_roadmap_preview_import', 'ga_roadmap_import_comparison']},
    {id: 'recovery-inventory', rpcs: ['ga_roadmap_recovery_hold_projection']},
  ].map(row => Object.freeze({...row, rpcs: Object.freeze(row.rpcs)}))),
  unavailable: Object.freeze([
    {id: 'non-daily-completion', reason: 'The reviewed daily RPC requires daily-routine; metadata edits cannot change done.'},
    {id: 'resource-add-delete', reason: 'No reviewed resource mutation RPC is available.'},
    {id: 'log-delete', reason: 'The reviewed log RPC adds entries; it does not delete them.'},
    {id: 'account-settings-and-role-writes', reason: 'No reviewed replacement for the legacy settings upsert is available.'},
    {id: 'quick-capture-folder-inference', reason: 'Capture cannot select or create a canonical recovery folder by name.'},
    {id: 'automatic-hub-and-mirror-delivery', reason: 'Real D2E/D3 evidence, admission, writer closure and coordinated cutover remain pending.'},
    {id: 'shared-publication-and-reminder-writes', reason: 'Their coordinated writer and installation gates remain pending.'},
  ].map(Object.freeze)),
  authority: Object.freeze({
    productionQualified: false,
    hostedExecutionAllowed: false,
    deploymentAllowed: false,
    activationAllowed: false,
    pairAdoptionAllowed: false,
    receiptSynthesisAllowed: false,
    admissionEnabled: false,
  }),
});
