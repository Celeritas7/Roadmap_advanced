// A study app finished a task: tick it and its same-title copies on the goal roads.
// Its own module because access/staging rewrites rmHub.ts; both builds call this one.
import { dayKey, isDaily } from './dailyReset.ts'
import { copiesOf } from './crossing.ts'
import type { TaskRow } from '../types.ts'

type TickStore = { getState: () => { tree: TaskRow[]; toggleTask: (id: string) => Promise<void> } }

/** What a finished session on `day` still has to tick. A daily task counts only for today:
 *  yesterday's report must not tick a box that has reset. */
export const leftToTick = (rows: TaskRow[], taskId: string, day: string): TaskRow[] =>
  copiesOf(rows, taskId).filter((t) => !t.done && (!isDaily(t) || day === dayKey()))

export async function tickFinished(store: TickStore, taskId: string, day: string): Promise<void> {
  for (const t of leftToTick(store.getState().tree, taskId, day)) await store.getState().toggleTask(t.id)
}
