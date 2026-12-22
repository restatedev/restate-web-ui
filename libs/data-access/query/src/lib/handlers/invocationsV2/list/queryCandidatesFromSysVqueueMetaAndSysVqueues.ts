import type { QueryContext } from '../../shared.js';
import { vqueueEntriesTable } from '../../vqueue.js';
import {
  INVOCATIONS_V2_LIMIT,
  sortBoundClauses,
  type ResolvedInvocationModeV2,
  VQUEUE_SERVICE_QUEUE_LIMIT,
} from '../shared.js';
import { queryEntryFilterClauses } from './queryEntryFilterClauses.js';
import { semiJoinReadMode } from './semiJoinReadMode.js';
import type {
  InvocationCandidateRow,
  SysVqueueMetaAndVqueuesQueryPlan,
  VqueueListPartialResult,
} from './types.js';
import {
  vqueueColumnForSort,
  vqueueMetadataPredicates,
  vqueueSampleColumns,
  vqueueSampleStagePin,
  vqueueStatusPredicates,
} from './vqueueFilters.js';
import {
  vqueueMetaSemiJoin,
  vqueueMetaSemiJoinPartial,
} from './vqueueMetaSemiJoin.js';

/**
 * Runs when queue-level filters need sys_vqueue_meta for either the whole plan
 * or its live-status portion, while stages and statuses come from sys_vqueues.
 * It bounds matching queues before selecting their candidate entry IDs.
 */
export async function queryCandidatesFromSysVqueueMetaAndSysVqueues(
  context: QueryContext,
  query: SysVqueueMetaAndVqueuesQueryPlan,
  mode: ResolvedInvocationModeV2,
  limit = INVOCATIONS_V2_LIMIT,
): Promise<{
  rows: InvocationCandidateRow[];
  partial?: VqueueListPartialResult;
  mode: ResolvedInvocationModeV2;
}> {
  const queuePredicates = vqueueMetadataPredicates(
    query.filters,
    query.statuses,
    'vm',
  );
  const entries = vqueueEntriesTable(context.features);
  const semiJoin = vqueueMetaSemiJoin(
    `v.${entries.queueId}`,
    queuePredicates,
    VQUEUE_SERVICE_QUEUE_LIMIT,
  );
  const readMode = semiJoinReadMode(context, mode, semiJoin);
  const statusPredicates = vqueueStatusPredicates(query.statuses, 'v');
  const sortColumn = query.sort
    ? vqueueColumnForSort(query.sort.field, 'v', entries.table)
    : undefined;
  const entryFilters = await queryEntryFilterClauses(
    context,
    query.filters,
    query.statuses,
    entries.table,
    'v',
  );
  const entryPredicates = [
    ...statusPredicates,
    ...entryFilters.clauses,
    ...sortBoundClauses(query, sortColumn),
  ];
  const orderBy =
    query.sort && sortColumn
      ? `\n      ORDER BY ${sortColumn} ${query.sort.order} NULLS LAST`
      : '';
  const source =
    readMode.type === 'sampled'
      ? `(\n          SELECT\n            ${[entries.queueId, ...vqueueSampleColumns(query.filters, query.statuses, query.sort?.field, { table: entries.table })].join(',\n            ')}\n          FROM ${entries.table}${vqueueSampleStagePin(query.statuses, '          ')}\n          LIMIT ${readMode.sampleSize}\n        ) v`
      : `${entries.table} v`;

  const candidatesPromise = context.query(
    `
      SELECT
        v.entry_id AS id${
          query.sort && sortColumn
            ? `,\n        ${sortColumn} AS ${query.sort.field}`
            : ''
        }
      FROM ${source}
      WHERE ${semiJoin}${entryPredicates.map((predicate) => `\n        AND ${predicate}`).join('')}${orderBy}
      LIMIT ${limit}
    `.trim(),
    'invocations-v2/candidates-from-vqueue-meta',
  ) as Promise<{ rows: InvocationCandidateRow[] }>;

  if (readMode.type === 'sampled') {
    const { rows } = await candidatesPromise;
    return { rows, mode: readMode };
  }

  const [candidates, queuesPartial] = await Promise.all([
    candidatesPromise,
    vqueueMetaSemiJoinPartial(context, queuePredicates),
  ]);
  const partial = queuesPartial ?? entryFilters.partial;

  return {
    rows: candidates.rows,
    mode: readMode,
    ...(partial && { partial }),
  };
}
