import type { VqueueStatus } from '../convertInvocation.js';
import { usesQueryEngineV2, usesVqueueTargetColumns } from '../uiFeatures.js';
import {
  chunkIds,
  type QueryContext,
  quoteSqlString,
  targetServiceKeyClause,
} from './shared.js';

const VQUEUES = {
  table: 'sys_vqueues',
  queueId: 'id',
  runAt: 'run_at',
} as const;

const VQUEUE_ENTRY_STATUS = {
  table: 'sys_vqueue_entry_status',
  queueId: 'vqueue_id',
  runAt: 'next_at',
} as const;

export type VqueueEntriesTable = typeof VQUEUES | typeof VQUEUE_ENTRY_STATUS;

export function vqueueEntriesTable(
  features: ReadonlySet<string> = new Set(),
  filters: readonly { field: string }[] = [],
): VqueueEntriesTable {
  return usesQueryEngineV2({ features }) ||
    filters.some(({ field }) => field === 'deployment')
    ? VQUEUE_ENTRY_STATUS
    : VQUEUES;
}

export function vqueueEntryPartitionClause(
  context: QueryContext,
  key: string,
  scope?: string,
) {
  if (!usesQueryEngineV2(context) || !usesVqueueTargetColumns(context)) {
    return '';
  }
  return scope === undefined
    ? `\n      AND v.scope IS NULL
      AND ${targetServiceKeyClause(key, 'v.target_service_key')}`
    : `\n      AND v.scope = ${quoteSqlString(scope)}`;
}

export function columnAs(column: string, name: string, alias?: string) {
  const reference = alias ? `${alias}.${column}` : column;
  return column === name ? reference : `${reference} AS ${name}`;
}

// Point lookup keyed by entry_id (unique per invocation). On V1, list
// population scans use sys_vqueues so positive stage predicates can prune
// keyspaces.
export async function fetchVqueueStatuses(
  ctx: QueryContext,
  invocationIds: string[],
): Promise<Map<string, VqueueStatus>> {
  const statuses = new Map<string, VqueueStatus>();
  const ids = [...new Set(invocationIds.filter(Boolean))];
  if (ids.length === 0) {
    return statuses;
  }

  const results = await Promise.all(
    chunkIds(ids).map((chunk) =>
      ctx.query(
        `SELECT entry_id, vqueue_id, stage, status, next_at, created_at, transitioned_at, first_attempt_at, latest_attempt_at, first_runnable_at, retry_attempts, retry_count_since_last_stored_command, num_attempts, num_errors, deployment FROM sys_vqueue_entry_status WHERE entry_id IN (${chunk
          .map(quoteSqlString)
          .join(', ')})`,
        'vqueues/entry-statuses',
      ),
    ),
  );
  for (const row of results.flatMap(({ rows }) => rows)) {
    if (row.entry_id) {
      statuses.set(row.entry_id as string, toVqueueStatus(row));
    }
  }
  return statuses;
}

export function toVqueueStatus(row: Record<string, unknown>): VqueueStatus {
  return {
    vqueue_id: row.vqueue_id as string,
    stage: row.stage as VqueueStatus['stage'],
    status: row.status as string,
    next_at: row.next_at as string,
    created_at: row.created_at as string,
    transitioned_at: row.transitioned_at as string,
    first_attempt_at: row.first_attempt_at as string,
    latest_attempt_at: row.latest_attempt_at as string,
    first_runnable_at: row.first_runnable_at as string,
    retry_attempts: row.retry_attempts as number,
    retry_count_since_last_stored_command:
      row.retry_count_since_last_stored_command as number,
    num_attempts: row.num_attempts as number,
    num_errors: row.num_errors as number,
    deployment: row.deployment as string,
  };
}
