import { useState, type CSSProperties } from 'react'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useStore } from '../../store/useStore.ts'
import type { TaskRow as TaskRowType } from '../../types.ts'
import { PROJECT_BY_ID, CONTEXT_BY_ID } from '../../seed.ts'
import { openTaskReminder } from '../../lib/taskReminders.ts'
import { MIRROR_TAG } from '../../lib/rmHub.ts'
import { hasWindow, isWindowTag, readWindow, windowLabel } from '../../lib/focus.ts'

type Props = {
  task: TaskRowType
  dim?: boolean
}

export function TaskRow({ task, dim }: Props) {
  const toggleTask = useStore((s) => s.toggleTask)
  const updateTask = useStore((s) => s.updateTask)
  const deleteTask = useStore((s) => s.deleteTask)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [reminderError,setReminderError]=useState('')

  // Same draft/commit shape as AddTaskRow. Never write a blank title to an
  // existing row: empty/whitespace-only Enter (and Escape/blur) revert to the
  // original. Only a non-empty, changed, trimmed title is committed.
  const commitEdit = () => {
    const title = draft.trim()
    if (title && title !== task.title) void updateTask(task.id, { title })
    setEditing(false)
  }
  const cancelEdit = () => setEditing(false)
  const startEdit = () => {
    setDraft(task.title)
    setEditing(true)
  }

  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: task.id })

  // V2-D: a mirror whose Weekly Focus task was deleted or parked keeps its
  // link row and gains the wf-orphan tag. Mute the row rather than hide it —
  // the task may still be worth doing; it just no longer has a WF owner.
  // V2-V: WF titles are long real titles (STEP6) — clamped to 2 lines (CSS),
  // the full title on hover and in the rename input.
  const isWf = task.tags.includes(MIRROR_TAG)
  const rowClass = 'row' + (task.done ? ' done' : '') + (isDragging ? ' dragging' : '') + (task.tags.includes('wf-orphan') ? ' wf-orphan' : '') + (isWf ? ' wf' : '')
  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    ...(dim ? { opacity: 0.3 } : null),
    ...(isDragging ? { opacity: 0.5, zIndex: 1 } : null),
  }

  return (
    <div ref={setNodeRef} className={rowClass} style={style}>
      {/* Rail: the route spine column. The drag handle and the station node
          (the restyled done checkbox) live here, sitting on the spine line. */}
      <div className="rail">
        {/* Drag handle: listeners/attributes live on the grip ONLY, so row taps
            and edit/delete affordances aren't hijacked by the sensor. */}
        <span
          ref={setActivatorNodeRef}
          className="grip"
          style={{ touchAction: 'none', cursor: 'grab' }}
          {...attributes}
          {...listeners}
        >
          ⋮⋮
        </span>
        {/* Station node = the done checkbox. Hollow ring = todo, filled +
            check = done. Reads task.done ONLY (no next/progress — that's V2-A). */}
        <button
          type="button"
          className={'check station' + (task.done ? ' done' : '')}
          style={{ cursor: 'pointer' }}
          aria-label={task.done ? 'Mark as not done' : 'Mark as done'}
          aria-pressed={task.done}
          onClick={() => void toggleTask(task.id)}
        />
      </div>
      {/* Body: title + tags + row actions (the existing stop content). */}
      <div className="body">
        {editing ? (
          <input
            className="addinput"
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                commitEdit()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                cancelEdit()
              }
            }}
            onBlur={cancelEdit}
          />
        ) : (
          <span className="title-c" onDoubleClick={startEdit} title={isWf ? task.title : 'Double-click to rename'}>
            {task.title}
          </span>
        )}
        <span className="tags">
          {task.tags.filter((tagId) => !isWindowTag(tagId)).map((tagId) => <Tag key={tagId} tagId={tagId} />)}
          {hasWindow(readWindow(task)) && <span className="tag ctx" title="When this stop is open on the focus road">{windowLabel(readWindow(task))}</span>}
        </span>
        <button type="button" aria-label={`Reminder schedule and status for ${task.title}`} style={{padding:'6px 10px',minHeight:36,border:'1px solid currentColor',borderRadius:8,background:'transparent',color:'inherit',cursor:'pointer'}} onClick={(e)=>{e.stopPropagation();setReminderError('');void openTaskReminder(task).catch((error:Error)=>setReminderError(error.message))}}>Reminder</button>
        {reminderError && <span role="status">{reminderError}</span>}
        {/* Touch rename trigger — visible only on mobile (CSS); desktop renames
            via double-click on the title. Same startEdit path either way. */}
        <button
          type="button"
          className="rowedit"
          aria-label={`Rename ${task.title}`}
          onClick={(e) => {
            e.stopPropagation()
            startEdit()
          }}
        >
          ✎
        </button>
        <button
          type="button"
          className="rowdel"
          aria-label={`Delete ${task.title}`}
          onClick={(e) => {
            e.stopPropagation()
            if (window.confirm(`Delete "${task.title}"? This can't be undone.`)) {
              // Failure is surfaced via the error banner; swallow the rejection.
              deleteTask(task.id).catch(() => {})
            }
          }}
        >
          ×
        </button>
      </div>
    </div>
  )
}

function Tag({ tagId }: { tagId: string }) {
  const proj = PROJECT_BY_ID[tagId]
  if (proj) {
    const style = { '--h': proj.hue } as CSSProperties
    return (
      <span className="tag proj" style={style}>
        <span className="pdot" />
        {proj.short}
      </span>
    )
  }
  const ctx = CONTEXT_BY_ID[tagId]
  if (!ctx) return <span className="tag ctx">{tagId}</span>
  const bare = ctx.label.replace(/^@/, '')
  return (
    <span className="tag ctx">
      <span className="at">@</span>
      {bare}
    </span>
  )
}
