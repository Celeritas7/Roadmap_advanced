export type HoldState = 'held' | 'unresolved' | 'conflict' | 'paired-review-required';
export type HoldRecord = Readonly<{task_id: string; state: HoldState; row_digest: string}>;
export type HoldProjection = Readonly<{owner_id: string; qualified: false; revision: string; records: readonly HoldRecord[]}>;
export type HoldContext = Readonly<{owner: string | null; epoch: number}>;
export type HoldProof = HoldContext & Readonly<{viewGeneration: number; refreshGeneration: number; revision: string | null; mode: 'native' | 'projection-read' | 'recovery-review'}>;
export type HoldTask = {id: string; parent_id: string | null; title: string; kind: 'task' | 'group'; tags: readonly string[]; user_id?: string; [key: string]: unknown};
export type HoldReference = {id: string; task_id: string | null; user_id?: string; [key: string]: unknown};
export type HoldComparisonItem = {id: string; comparison_id: string; user_id?: string; [key: string]: unknown};
export type HoldView = {
  tasks: readonly HoldTask[];
  resources?: readonly HoldReference[];
  log?: readonly HoldReference[];
  sessions?: readonly HoldReference[];
  comparisons?: readonly HoldReference[];
  comparisonItems?: readonly HoldComparisonItem[];
};
export type HoldIntent = {
  taskIds: readonly string[];
  descendants?: boolean;
  destinationId?: string | null;
  indirect?: readonly {kind: 'resource' | 'log' | 'session' | 'comparison' | 'comparison-item'; id: string}[];
};
export type HoldSnapshot = Readonly<{
  status: 'signed-out' | 'unavailable' | 'loading' | 'ready';
  owner: string | null;
  epoch: number;
  viewGeneration: number;
  refreshGeneration: number;
  projection: HoldProjection | null;
  counts: Readonly<Record<HoldState | 'protected' | 'ordinary' | 'total', number>>;
  reason: string;
  qualified: false;
}>;
export type RecoveryHolds = Readonly<{
  bind(owner: string | null): HoldContext;
  context(): HoldContext;
  assertContext(context: HoldContext): void;
  setView(context: HoldContext, view: HoldView): HoldSnapshot;
  refresh(): Promise<HoldSnapshot>;
  invalidate(reason?: string): HoldSnapshot;
  snapshot(): HoldSnapshot;
  subscribe(listener: () => void): () => void;
  label(taskId: string): string | null;
  exportInventory(): HoldProjection;
  assertIntent(intent: HoldIntent): HoldProof;
  assertRpc(name: string, args: Record<string, unknown>): HoldProof;
  assertRecoveryRead(name: string, args: Record<string, unknown>, savedIntent?: {version: 1; owner: string; requestId: string; taskId: string; suggestionId: string | null}): HoldProof;
  assertProof(proof: HoldProof): void;
}>;
export const holdStates: readonly HoldState[];
export function parseHoldProjection(value: unknown, owner: string): HoldProjection;
export function createRecoveryHolds(options: {
  client: {rpc(name: string, args: Record<string, unknown>): PromiseLike<{data: unknown; error: unknown}>};
  online?: () => boolean;
}): RecoveryHolds;
