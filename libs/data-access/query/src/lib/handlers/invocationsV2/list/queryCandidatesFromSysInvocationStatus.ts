import type { FilterItem } from '@restate/data-access-admin-api-spec';
import { TERMINAL_INVOCATION_STATUSES } from '../../../invocationStatuses.js';
import { usesQueryEngineV2 } from '../../../uiFeatures.js';
import type { QueryContext } from '../../shared.js';
import { getInvocationListFilterColumns } from '../invocationListFields.js';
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
    for (const column of getInvocationListFilterColumns(
      filter.field,
      'sys_invocation_status',
      features,
    )) {
      columns.add(column);
    }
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

const ID_FIELDS_WITH_FEW_MATCHES = new Set([
  'idempotency_key',
  'invoked_by_id',
]);

function sortExpression(
  { filters, statuses }: SysInvocationStatusQueryPlan,
  column: string,
  features: ReadonlySet<string>,
) {
  const matchesFewRows = (filters as FilterItem[]).some(
    ({ field, operation }) =>
      ID_FIELDS_WITH_FEW_MATCHES.has(field) && operation === 'EQUALS',
  );
  const readsFinished =
    !statuses ||
    TERMINAL_INVOCATION_STATUSES.some((status) => statuses.includes(status));
  return matchesFewRows && readsFinished && usesQueryEngineV2({ features })
    ? `CAST(${column} AS BIGINT)`
    : column;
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
    ...invocationStatusFilterClauses(query.filters, 'ss', context.features),
    ...(query.invocationStatusSource?.conditions ?? []),
    ...sortBoundClauses(query, sortColumn),
  ].filter((clause): clause is string => Boolean(clause));
  const where = clauses.length
    ? `\n      WHERE ${clauses.join('\n        AND ')}`
    : '';
  const orderBy =
    query.sort && sortColumn
      ? `\n      ORDER BY ${sortExpression(query, sortColumn, context.features)} ${query.sort.order} NULLS LAST`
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
