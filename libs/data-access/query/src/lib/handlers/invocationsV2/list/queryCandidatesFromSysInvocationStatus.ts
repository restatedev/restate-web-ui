import type { QueryContext } from '../../shared.js';
import {
  INVOCATIONS_V2_LIMIT,
  sortBoundClauses,
  type ResolvedInvocationModeV2,
} from '../shared.js';
import {
  invocationStatusColumnForField,
  invocationStatusColumnName,
  invocationStatusFilterClauses,
  invocationStatusPredicate,
  invocationStatusPredicateColumns,
} from './invocationStatusFilters.js';
import type {
  InvocationCandidateRow,
  SysInvocationStatusQueryPlan,
} from './types.js';

function columnsNeededFromSample(
  query: SysInvocationStatusQueryPlan,
  features: ReadonlySet<string>,
) {
  const columns = new Set(['id']);
  for (const filter of query.filters) {
    columns.add(invocationStatusColumnName(filter.field));
  }
  for (const column of invocationStatusPredicateColumns(
    query.statuses ?? [],
    features,
  )) {
    columns.add(column);
  }
  if (query.sort) {
    columns.add(invocationStatusColumnName(query.sort.field));
  }
  return [...columns];
}

/**
 * Runs when the VQueue planner selects sys_invocation_status as either the
 * complete candidate source or the terminal-status half of a merged plan. It
 * handles only statuses this table can resolve exactly.
 */
export function queryCandidatesFromSysInvocationStatus(
  context: QueryContext,
  query: SysInvocationStatusQueryPlan,
  mode: ResolvedInvocationModeV2,
  limit = INVOCATIONS_V2_LIMIT,
) {
  const statusPredicate =
    query.statuses === undefined
      ? undefined
      : query.statuses.length === 0
        ? 'FALSE'
        : invocationStatusPredicate(query.statuses, 'ss', context.features);
  const sortColumn = query.sort
    ? invocationStatusColumnForField(query.sort.field, 'ss')
    : undefined;
  const clauses = [
    statusPredicate,
    ...invocationStatusFilterClauses(query.filters, 'ss'),
    ...(query.invocationStatusSource?.conditions ?? []),
    ...sortBoundClauses(query, sortColumn),
  ].filter((clause): clause is string => Boolean(clause));
  const where = clauses.length
    ? `\n      WHERE ${clauses.join('\n        AND ')}`
    : '';
  const orderBy = query.sort
    ? `\n      ORDER BY ${sortColumn} ${query.sort.order} NULLS LAST`
    : '';
  const source =
    mode.type === 'sampled'
      ? `(\n          SELECT\n            ${columnsNeededFromSample(query, context.features).join(',\n            ')}\n          FROM sys_invocation_status\n          LIMIT ${mode.sampleSize}\n        ) ss`
      : (query.invocationStatusSource?.from ?? 'sys_invocation_status ss');

  return context.query(
    `
      SELECT
        ss.id AS id${
          query.sort && sortColumn
            ? `,\n        ${sortColumn} AS ${query.sort.field}`
            : ''
        }
      FROM ${source}${where}${orderBy}
      LIMIT ${limit}
    `.trim(),
    'invocations-v2/candidates-from-status-planned',
  ) as Promise<{ rows: InvocationCandidateRow[] }>;
}
