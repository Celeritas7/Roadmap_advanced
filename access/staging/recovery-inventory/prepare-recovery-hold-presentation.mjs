import {cp,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'

function replace(source,before,after,count=1){
  if(source.split(before).length!==count+1)throw Error('Recovery hold presentation source drift: '+before.slice(0,100))
  return source.replaceAll(before,after)
}
const viewImport="import {useRecoveryHoldView,recoveryTaskAvailable,recoveryInventoryCurrent,recoveryReadOnlyMessage,recoveryEmptyMessage} from '../../store/recovery-hold-view.ts'\n"
// Generated staging files only. Never filter or mutate the canonical task store.
export async function prepareRecoveryHoldPresentation(stage){
  await cp(new URL('./recovery-hold-view.ts',import.meta.url),join(stage,'src/store/recovery-hold-view.ts'))
  const edit=async(path,fn)=>{const file=join(stage,'src',path);await writeFile(file,fn(await readFile(file,'utf8')))}
  await edit('features/home/HomeView.tsx',source=>{
    let s="import {useRecoveryHoldView,recoveryTaskAvailable,recoveryInventoryCurrent,recoveryEmptyMessage} from '../../store/recovery-hold-view.ts'\n"+source
    s=replace(s,'export function HomeView() {','export function HomeView() {\n  const holdView=useRecoveryHoldView()')
    s=replace(s,'const counts = useMemo(() => categoryCounts(tree, cat), [tree, cat])',
      'const counts = useMemo(() => categoryCounts(tree.filter(t=>recoveryTaskAvailable(t.id)), cat), [tree, cat, holdView])')
    s=replace(s,'(t) => projectOf(t) !== null && pass.has(t.id)', '(t) => recoveryTaskAvailable(t.id) && projectOf(t) !== null && pass.has(t.id)')
    s=replace(s,'<span className="hn-num">{open.length}</span>',
      '<span className="hn-num" aria-label="Ordinary actionable open count">{recoveryInventoryCurrent()?open.length:\'—\'}</span>')
    s=replace(s,'<span className="hn-num">{done}</span>', '<span className="hn-num">{recoveryInventoryCurrent()?done:\'—\'}</span>')
    // The original road geometry assumes at least one stop. A protected-only
    // or unavailable action pool is a valid empty view, not a render failure.
    s=replace(s,'const geo = roadGeometry(stops.length, clearedOnRoad + workCap(hour))',
      "const geo = stops.length ? roadGeometry(stops.length, clearedOnRoad + workCap(hour)) : {dOpen:'',dClosed:'',H:0,xs:[],cap:0,boundaryY:0}")
    s=replace(s,'✓ All clear on this road{roadView !== \'all\' ? \' — pick another chip to keep going\' : \'\'}.',
      "{recoveryEmptyMessage()??<>✓ All clear on this road{roadView !== 'all' ? ' — pick another chip to keep going' : ''}.</>}")
    return s
  })
  await edit('features/home/PlanCards.tsx',source=>{
    let s="import {useRecoveryHoldView,recoveryTaskAvailable,recoveryEmptyMessage} from '../../store/recovery-hold-view.ts'\n"+source
    s=replace(s,'export function PlanCards() {','export function PlanCards() {\n  useRecoveryHoldView()')
    s=replace(s,'const next = c.tasks.filter((t) => !t.done).slice(0, 3)',
      'const next = c.tasks.filter((t) => !t.done&&recoveryTaskAvailable(t.id)).slice(0, 3)')
    s=replace(s,'<span className="pc-cnt">','<span className="pc-cnt" title="Recorded completion history, including read-only records">')
    return replace(s,'<p className="pc-all">All clear ✓</p>', '<p className="pc-all">{recoveryEmptyMessage()??\'All clear ✓\'}</p>')
  })
  await edit('features/tree/TaskRow.tsx',source=>{
    let s="import {useRecoveryHoldView,recoveryTaskAvailable,recoveryReadOnlyMessage} from '../../store/recovery-hold-view.ts'\n"+source
    s=replace(s,'export function TaskRow({ task, dim }: Props) {',
      'export function TaskRow({ task, dim }: Props) {\n  useRecoveryHoldView()\n  const holdAvailable=recoveryTaskAvailable(task.id)')
    s=replace(s,'if(saving)return','if(saving||!recoveryTaskAvailable(task.id))return')
    s=replace(s,'if(editing||saving)return','if(editing||saving||!recoveryTaskAvailable(task.id))return')
    s=replace(s,'useSortable({ id: task.id })','useSortable({ id: task.id, disabled:!holdAvailable })')
    s=replace(s,'<div ref={setNodeRef} className={rowClass} style={style}>',
      '<div ref={setNodeRef} className={rowClass} style={style} data-recovery-read-only={!holdAvailable}>')
    s=replace(s,"className={'check station' + (task.done ? ' done' : '')}",
      "className={'check station' + (task.done ? ' done' : '')}\n          disabled={!holdAvailable}")
    s=replace(s,'disabled={saving}\n            value={draft}','disabled={saving||!holdAvailable}\n            value={draft}')
    s=replace(s,'disabled={saving} onClick={()=>void commitEdit()}', 'disabled={saving||!holdAvailable} onClick={()=>void commitEdit()}')
    s=replace(s,'<span className="tags">','{!holdAvailable&&<span role="note">{recoveryReadOnlyMessage()}</span>}\n        <span className="tags">')
    s=replace(s,'<button type="button" aria-label={`Reminder schedule and status for ${task.title}`}',
      '<button type="button" disabled={!holdAvailable} aria-label={`Reminder schedule and status for ${task.title}`}')
    s=replace(s,'className="rowedit"','className="rowedit"\n          disabled={!holdAvailable}')
    return replace(s,'className="rowdel"','className="rowdel"\n          disabled={!holdAvailable}')
  })
  // Full plan rows and completion history stay visible. Only the next marker
  // and live action controls use current ordinary eligibility.
  for(const [path,header,marker] of [
    ['features/plan/JourneyView.tsx','export function JourneyView({ projectId }: { projectId: string }) {',"r.k === 'stop' && !r.s.t.done"],
    ['features/plan/LanguageRoads.tsx','export function LanguageRoads() {',"r.k === 'stop' && !r.t.done"],
  ])await edit(path,source=>{
    let s="import {useRecoveryHoldView,recoveryTaskAvailable,recoveryReadOnlyMessage} from '../../store/recovery-hold-view.ts'\n"+source
    s=replace(s,header,header+'\n  useRecoveryHoldView()')
    s=replace(s,marker,marker+(path.includes('Journey')?' && recoveryTaskAvailable(r.s.t.id)':' && recoveryTaskAvailable(r.t.id)'))
    s=replace(s,'className="jck"','className="jck"\n              disabled={!recoveryTaskAvailable(t.id)}')
    s=replace(s,'<span className="jtitle">{t.title}</span>',
      '<span className="jtitle">{t.title}</span>{!recoveryTaskAvailable(t.id)&&<span role="note">{recoveryReadOnlyMessage()}</span>}')
    if(path.includes('Language'))s=replace(s,"taskPhase(t) === ph.id && !t.done", "taskPhase(t) === ph.id && !t.done && recoveryTaskAvailable(t.id)")
    return s
  })
  await edit('features/inbox/InboxView.tsx',source=>{
    let s=viewImport+source
    s=replace(s,'export function InboxView() {','export function InboxView() {\n  useRecoveryHoldView()')
    s=replace(s,'const visible = shown.filter((t) => !pending.has(t.id))',
      'const visible = shown.filter((t) => !pending.has(t.id))\n  const eligible=visible.filter(t=>recoveryTaskAvailable(t.id))\n  const eligibleShown=recoveryEmptyMessage()===null?shown:eligible\n  const readOnlyShown=shown.filter(t=>!recoveryTaskAvailable(t.id)).length')
    // Keep explicit existing selections intact: if a selected row becomes
    // protected, the original mixed batch is still refused by the action gate.
    s=replace(s,'const toggle = (t: TaskRow, range: boolean) => {',
      'const toggle = (t: TaskRow, range: boolean) => {\n    if(!recoveryTaskAvailable(t.id)){setLive(recoveryReadOnlyMessage());return}')
    s=replace(s,'visible.slice(Math.min(a, b), Math.max(a, b) + 1)',
      'visible.slice(Math.min(a, b), Math.max(a, b) + 1).filter(row=>recoveryTaskAvailable(row.id))')
    s=replace(s,'const allOn = visible.length > 0 && sel.length === visible.length',
      'const allOn = eligible.length > 0 && sel.length === eligible.length && sel.every(t=>recoveryTaskAvailable(t.id))')
    s=replace(s,'new Set(visible.map((t) => t.id))','new Set(eligible.map((t) => t.id))')
    s=replace(s,"const keepAll = () => pendBatch(shown, 'keep')", "const keepAll = () => pendBatch(eligibleShown, 'keep')")
    s=replace(s,'Keep all {shown.length}','Keep all {eligibleShown.length}')
    s=replace(s,'onClick={keepAll}', 'disabled={!eligibleShown.length} onClick={keepAll}')
    s=replace(s,'`Select all ${visible.length}`','`Select all ${eligible.length}`')
    s=replace(s,'checked={allOn} onChange={selectAll}', 'checked={allOn} disabled={!eligible.length} onChange={selectAll}')
    s=replace(s,"else if (!current) return", "else if (!current) return\n    else if(!recoveryTaskAvailable(current.id)&&!['s','arrowright','arrowleft'].includes(k))return")
    s=replace(s,'<section className={\'inbox\' + (phone ? \' phone\' : \'\')}>',
      `<section className={'inbox' + (phone ? ' phone' : '')}>
      {recoveryEmptyMessage()!==null&&<p role="status" aria-label="Inbox ordinary eligibility">{recoveryInventoryCurrent()?eligibleShown.length+' ordinary items available; '+readOnlyShown+' read-only records remain visible.':recoveryEmptyMessage()}</p>}`)
    s=replace(s,'const quick = (t: TaskRow) => (',
      'const quick = (t: TaskRow) => !recoveryTaskAvailable(t.id)?<p role="note">{recoveryReadOnlyMessage()}</p>:(')
    s=replace(s,'<Pill\n      key={f.key}', '<Pill\n      disabled={!recoveryTaskAvailable(t.id)}\n      key={f.key}')
    s=replace(s,'function Pill({ family, value, open, onOpen, onPick, labeled = false }: {',
      'function Pill({ family, value, open, onOpen, onPick, labeled = false, disabled = false }: {')
    s=replace(s,'  labeled?: boolean   // phone:', '  disabled?: boolean\n  labeled?: boolean   // phone:')
    s=replace(s,"className={'ib-pill' + (value ? ' set' : '')}","className={'ib-pill' + (value ? ' set' : '')}\n        disabled={disabled}")
    s=replace(s,'{open && (\n        <div ref={listRef}', '{open && !disabled && (\n        <div ref={listRef}')
    s=replace(s,'className="ib-check"\n                  checked={selected.has(t.id)}',
      'className="ib-check"\n                  disabled={!recoveryTaskAvailable(t.id)}\n                  checked={selected.has(t.id)}')
    s=replace(s,'checked={selected} onChange={onSelect}', 'checked={selected} disabled={!recoveryTaskAvailable(t.id)} onChange={onSelect}')
    s=replace(s,'className="ib-c-keep" onClick={onKeep}', 'className="ib-c-keep" disabled={!recoveryTaskAvailable(t.id)} onClick={onKeep}')
    s=replace(s,'<span className="ib-name">{t.title}</span>',
      '<span className="ib-name">{t.title}</span>{!recoveryTaskAvailable(t.id)&&<span role="note">{recoveryReadOnlyMessage()}</span>}',2)
    s=replace(s,"className=\"ns-chip on\" onClick={() => pend(t, 'keep')}",
      "className=\"ns-chip on\" disabled={!recoveryTaskAvailable(t.id)} onClick={() => pend(t, 'keep')}",2)
    s=replace(s,"className=\"ns-chip ib-del\" onClick={() => pend(t, 'delete')}",
      "className=\"ns-chip ib-del\" disabled={!recoveryTaskAvailable(t.id)} onClick={() => pend(t, 'delete')}",2)
    s=replace(s,'<select className="ns-sel ib-move" value=""', '<select disabled={!recoveryTaskAvailable(t.id)} className="ns-sel ib-move" value=""')
    s=replace(s,"className=\"ns-chip\" onClick={() => setSheet({ kind: 'move', target: t.id })}",
      "className=\"ns-chip\" disabled={!recoveryTaskAvailable(t.id)} onClick={() => setSheet({ kind: 'move', target: t.id })}")
    s=replace(s,'const swipe = useSwipe(onDelete, onKeep)',
      'const swipe = useSwipe(()=>{if(recoveryTaskAvailable(t.id))onDelete()},()=>{if(recoveryTaskAvailable(t.id))onKeep()})')
    s=replace(s,'style={phone ? swipe.style : undefined}', 'style={phone&&recoveryTaskAvailable(t.id) ? swipe.style : undefined}')
    s=replace(s,'{...(phone ? swipe.handlers : {})}', '{...(phone&&recoveryTaskAvailable(t.id) ? swipe.handlers : {})}')
    s=replace(s,'<h3 className="ib-rv-title">{t.title}</h3>',
      '<h3 className="ib-rv-title">{t.title}</h3>{!recoveryTaskAvailable(t.id)&&<p role="note">{recoveryReadOnlyMessage()}</p>}')
    s=replace(s,'className="ns-chip ib-del" onClick={onDelete}', 'className="ns-chip ib-del" disabled={!recoveryTaskAvailable(t.id)} onClick={onDelete}',2)
    s=replace(s,'className="ns-chip on" onClick={onKeep}', 'className="ns-chip on" disabled={!recoveryTaskAvailable(t.id)} onClick={onKeep}',2)
    return s
  })
}
