import type { QueryContext } from '../../shared.js';
import { vqueueEntriesTable } from '../../vqueue.js';
import {
  INVOCATIONS_V2_LIMIT,
  sortBoundClauses,
  type ResolvedInvocationModeV2,
} from '../shared.js';
import type { InvocationCandidateRow, SysVqueuesQueryPlan } from './types.js';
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
export function queryCandidatesFromSysVqueues(
  context: QueryContext,
  query: SysVqueuesQueryPlan,
  mode: ResolvedInvocationModeV2,
  includeInvocationDetails = false,
  limit = INVOCATIONS_V2_LIMIT,
) {
  const entries = vqueueEntriesTable(context.features);
  const statusPredicates = vqueueStatusPredicates(query.statuses, 'v');
  const sortColumn = query.sort
    ? vqueueColumnForSort(query.sort.field, 'v', entries.table)
    : undefined;
  const clauses = [
    ...statusPredicates,
    ...vqueueFilterClauses(query.filters, entries.table, 'v', context.features),
    ...sortBoundClauses(query, sortColumn),
  ];
  const orderBy =
    query.sort && sortColumn
      ? `\n      ORDER BY ${sortColumn} ${query.sort.order} NULLS LAST`
      : '';
  const source =
    mode.type === 'sampled'
      ? `(\n          SELECT\n            ${vqueueSampleColumns(query.filters, query.statuses, query.sort?.field, { features: context.features, table: entries.table }).join(',\n            ')}\n          FROM ${entries.table}${vqueueSampleStagePin(query.statuses, '          ')}\n          LIMIT ${mode.sampleSize}\n        ) v`
      : `${entries.table} v`;

  return context.query(
    `
      SELECT
        v.entry_id AS id${
          includeInvocationDetails && query.sort?.field === 'created_at'
            ? ',\n        v.created_at AS created_at'
            : ''
        }
      FROM ${source}${clauses.length ? `\n      WHERE ${clauses.join('\n        AND ')}` : ''}${orderBy}
      LIMIT ${limit}
    `.trim(),
    'invocations-v2/candidates-from-vqueues',
  ) as Promise<{ rows: InvocationCandidateRow[] }>;
}
