import type { QueryContext } from '../../shared.js';
import {
  INVOCATIONS_V2_LIMIT,
  sortBoundClauses,
  type ResolvedInvocationModeV2,
} from '../shared.js';
import {
  invocationStatusSemiJoin,
  invocationStatusSemiJoinPartial,
} from './invocationStatusSemiJoin.js';
import { queryEntryFilterClauses } from './queryEntryFilterClauses.js';
import {
  invocationStatusSampleSize,
  invocationStatusSemiJoinMode,
  semiJoinReadMode,
} from './semiJoinReadMode.js';
import type {
  InvocationCandidateRow,
  SysVqueuesQueryPlan,
  VqueueListPartialResult,
} from './types.js';
import {
  vqueueColumnForSort,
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
  requestedMode: ResolvedInvocationModeV2,
  limit = INVOCATIONS_V2_LIMIT,
): Promise<{
  rows: InvocationCandidateRow[];
  partial?: VqueueListPartialResult;
  mode: ResolvedInvocationModeV2;
}> {
  const mode = invocationStatusSemiJoinMode(
    context,
    requestedMode,
    query.invocationStatusFilters,
  );
  const { entries, clauses: filterClauses } = await queryEntryFilterClauses(
    context,
    mode,
    query.filters,
    query.statuses,
    context.features,
  );
  const statusPredicates = vqueueStatusPredicates(query.statuses, 'v');
  const sortColumn = query.sort
    ? vqueueColumnForSort(query.sort.field, 'v', entries.table)
    : undefined;
  const semiJoin = invocationStatusSemiJoin(
    query.invocationStatusFilters,
    query.statuses,
    'v',
    '        ',
    invocationStatusSampleSize(context, mode),
  );
  const readMode = semiJoinReadMode(context, mode, semiJoin);
  const clauses = [
    ...statusPredicates,
    ...filterClauses,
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

  if (mode.type === 'sampled') {
    const { rows } = await candidatesPromise;
    return { rows, mode };
  }

  const [candidates, partial] = await Promise.all([
    candidatesPromise,
    invocationStatusSemiJoinPartial(
      context,
      query.invocationStatusFilters,
      query.statuses,
    ),
  ]);
  return { rows: candidates.rows, mode, ...(partial && { partial }) };
}
