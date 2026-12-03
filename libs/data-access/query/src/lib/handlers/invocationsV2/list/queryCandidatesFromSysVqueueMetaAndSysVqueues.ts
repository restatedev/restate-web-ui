import type { QueryContext } from '../../shared.js';
import { vqueueEntriesTable } from '../../vqueue.js';
import {
  INVOCATIONS_V2_LIMIT,
  sortBoundClauses,
  type ResolvedInvocationModeV2,
  VQUEUE_SERVICE_QUEUE_LIMIT,
} from '../shared.js';
import type {
  InvocationCandidateRow,
  SysVqueueMetaAndVqueuesQueryPlan,
  VqueueListPartialResult,
} from './types.js';
import {
  vqueueColumnForSort,
  vqueueFilterClauses,
  vqueueMetadataPredicates,
  vqueueSampleColumns,
  vqueueSampleStagePin,
  vqueueStatusPredicates,
} from './vqueueFilters.js';

/**
 * Runs when queue-level filters need sys_vqueue_meta for either the whole plan
 * or its live-status portion, while stages and statuses come from sys_vqueues.
 * It bounds matching queues before selecting their candidate entry IDs.
 */
export async function queryCandidatesFromSysVqueueMetaAndSysVqueues(
  context: QueryContext,
  query: SysVqueueMetaAndVqueuesQueryPlan,
  mode: ResolvedInvocationModeV2,
  includeInvocationDetails = false,
  limit = INVOCATIONS_V2_LIMIT,
): Promise<{
  rows: InvocationCandidateRow[];
  partial?: VqueueListPartialResult;
}> {
  const queuePredicates = vqueueMetadataPredicates(
    query.filters,
    query.statuses,
    'vm',
  );
  const entries = vqueueEntriesTable(context.features);
  const statusPredicates = vqueueStatusPredicates(query.statuses, 'v');
  const sortColumn = query.sort
    ? vqueueColumnForSort(query.sort.field, 'v', entries.table)
    : undefined;
  const entryPredicates = [
    ...statusPredicates,
    ...vqueueFilterClauses(query.filters, entries.table, 'v'),
    ...sortBoundClauses(query, sortColumn),
  ];
  const orderBy =
    query.sort && sortColumn
      ? `\n      ORDER BY ${sortColumn} ${query.sort.order} NULLS LAST`
      : '';
  const source =
    mode.type === 'sampled'
      ? `(\n          SELECT\n            ${[entries.queueId, ...vqueueSampleColumns(query.filters, query.statuses, query.sort?.field, { table: entries.table })].join(',\n            ')}\n          FROM ${entries.table}${vqueueSampleStagePin(query.statuses, '          ')}\n          LIMIT ${mode.sampleSize}\n        ) v`
      : `${entries.table} v`;

  const candidatesPromise = context.query(
    `
      SELECT
        v.entry_id AS id${
          includeInvocationDetails && query.sort?.field === 'created_at'
            ? ',\n        v.created_at AS created_at'
            : ''
        }
      FROM ${source}
      WHERE v.${entries.queueId} IN (
        SELECT vm.id
        FROM sys_vqueue_meta vm
        WHERE ${queuePredicates.join('\n          AND ')}
        LIMIT ${VQUEUE_SERVICE_QUEUE_LIMIT}
      )${entryPredicates.map((predicate) => `\n        AND ${predicate}`).join('')}${orderBy}
      LIMIT ${limit}
    `.trim(),
    'invocations-v2/candidates-from-vqueue-meta',
  ) as Promise<{ rows: InvocationCandidateRow[] }>;

  if (mode.type === 'sampled') return candidatesPromise;

  const queueCountPromise = context.query(
    `
      SELECT
        COUNT(1) AS queue_count
      FROM (
        SELECT vm.id
        FROM sys_vqueue_meta vm
        WHERE ${queuePredicates.join('\n          AND ')}
        LIMIT ${VQUEUE_SERVICE_QUEUE_LIMIT + 1}
      ) limited_service_queues
    `.trim(),
    'invocations-v2/candidate-queue-count',
  ) as Promise<{ rows: Array<{ queue_count: number | string }> }>;

  const [candidates, queueCount] = await Promise.all([
    candidatesPromise,
    queueCountPromise,
  ]);
  const isPartial =
    Number(queueCount.rows[0]?.queue_count ?? 0) > VQUEUE_SERVICE_QUEUE_LIMIT;

  return {
    rows: candidates.rows,
    ...(isPartial && {
      partial: {
        reason: 'vqueue-limit' as const,
        queueLimit: VQUEUE_SERVICE_QUEUE_LIMIT,
      },
    }),
  };
}
