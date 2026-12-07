import type { QueryContext } from '../../shared.js';
import { vqueueEntriesTable } from '../../vqueue.js';
import {
  INVOCATIONS_V2_LIMIT,
  sortBoundClauses,
  type ResolvedInvocationModeV2,
} from '../shared.js';
import {
  invocationStatusSemiJoin,
  invocationStatusSemiJoinMode,
  invocationStatusSemiJoinPartial,
} from './invocationStatusSemiJoin.js';
import type {
  InvocationCandidateRow,
  SysVqueuesQueryPlan,
  VqueueListPartialResult,
} from './types.js';
import {
  vqueueColumnForSort,
  vqueueFilterClauses,
  vqueueSampleColumns,
  vqueueSampleStagePin,
  vqueueStatusPredicates,
} from './vqueueFilters.js';

/**
 * Runs when sys_vqueues can apply the requested criteria for either the whole
 * plan or its live-status portion. It is the executor's preferred complete
 * candidate source.
 */
export async function queryCandidatesFromSysVqueues(
  context: QueryContext,
  query: SysVqueuesQueryPlan,
  mode: ResolvedInvocationModeV2,
  limit = INVOCATIONS_V2_LIMIT,
): Promise<{
  rows: InvocationCandidateRow[];
  partial?: VqueueListPartialResult;
}> {
  const entries = vqueueEntriesTable(context.features);
  const statusPredicates = vqueueStatusPredicates(query.statuses, 'v');
  const sortColumn = query.sort
    ? vqueueColumnForSort(query.sort.field, 'v', entries.table)
    : undefined;
  const semiJoin = invocationStatusSemiJoin(
    query.invocationStatusFilters,
    'v',
    '        ',
  );
  const readMode = invocationStatusSemiJoinMode(context, mode, semiJoin);
  const clauses = [
    ...statusPredicates,
    ...vqueueFilterClauses(query.filters, entries.table, 'v', context.features),
    ...(semiJoin ? [semiJoin] : []),
    ...sortBoundClauses(query, sortColumn),
  ];
  const orderBy =
    query.sort && sortColumn
      ? `\n      ORDER BY ${sortColumn} ${query.sort.order} NULLS LAST`
      : '';
  const source =
    readMode.type === 'sampled'
      ? `(\n          SELECT\n            ${vqueueSampleColumns(query.filters, query.statuses, query.sort?.field, { features: context.features, table: entries.table }).join(',\n            ')}\n          FROM ${entries.table}${vqueueSampleStagePin(query.statuses, '          ')}\n          LIMIT ${readMode.sampleSize}\n        ) v`
      : `${entries.table} v`;

  const candidatesPromise = context.query(
    `
      SELECT
        v.entry_id AS id${
          query.sort && sortColumn
            ? `,\n        ${sortColumn} AS ${query.sort.field}`
            : ''
        }
      FROM ${source}${clauses.length ? `\n      WHERE ${clauses.join('\n        AND ')}` : ''}${orderBy}
      LIMIT ${limit}
    `.trim(),
    'invocations-v2/candidates-from-vqueues',
  ) as Promise<{ rows: InvocationCandidateRow[] }>;

  if (readMode.type === 'sampled' || !semiJoin) return candidatesPromise;

  const [candidates, partial] = await Promise.all([
    candidatesPromise,
    invocationStatusSemiJoinPartial(context, query.invocationStatusFilters),
  ]);
  return { rows: candidates.rows, ...(partial && { partial }) };
}
