import { INVOCATION_STATUS_DEFINITIONS } from '../../../invocationStatuses.js';
import { usesInvocationStageColumns } from '../../../uiFeatures.js';
import {
  BEST_EFFORT_INVOCATION_CANDIDATE_LIMIT,
  type QueryContext,
} from '../../shared.js';
import { INVOCATION_LIST_FIELDS } from '../invocationListFields.js';
import {
  STATUSES_RESOLVED_FROM_VQUEUE,
  sortBoundClauses,
  sqlStringList,
  type InvocationStatusV2,
  type ResolvedInvocationModeV2,
} from '../shared.js';
import {
  invocationStatusColumnForField,
  invocationStatusColumnName,
  invocationStatusFilterClauses,
} from './invocationStatusFilters.js';
import type {
  BestEffortSysInvocationStatusQueryPlan,
  InvocationCandidateRow,
} from './types.js';

function storedInvocationStatus(
  status: InvocationStatusV2,
  features: ReadonlySet<string>,
) {
  if (status === 'yielded' && usesInvocationStageColumns({ features })) {
    return 'invoked';
  }
  return INVOCATION_STATUS_DEFINITIONS[status].sysInvocationStatus;
}

function storedStatusPredicate(
  query: BestEffortSysInvocationStatusQueryPlan,
  features: ReadonlySet<string>,
) {
  const storedStatuses = query.statuses.map((status) =>
    storedInvocationStatus(status, features),
  );
  if (storedStatuses.some((status) => status === undefined)) return undefined;
  return `ss.status IN (${sqlStringList([
    ...new Set(storedStatuses as string[]),
  ])})`;
}

function storedStatusFallbackColumns(
  query: BestEffortSysInvocationStatusQueryPlan,
  includeInvocationDetails: boolean,
) {
  if (!includeInvocationDetails) return [];
  const statuses = query.statuses.filter(
    (status) => !STATUSES_RESOLVED_FROM_VQUEUE.has(status),
  );
  if (statuses.length === 0) return [];

  const columns = ['status AS raw_status'];
  if (
    statuses.some((status) =>
      ['succeeded', 'failed', 'cancelled', 'killed'].includes(status),
    )
  ) {
    columns.push('completion_result');
  }
  if (
    statuses.some((status) =>
      ['failed', 'cancelled', 'killed'].includes(status),
    )
  ) {
    columns.push('completion_failure');
  }
  return columns;
}

function columnsNeededFromSample(
  query: BestEffortSysInvocationStatusQueryPlan,
  includeInvocationDetails: boolean,
) {
  const statusField =
    INVOCATION_LIST_FIELDS.status.tables.sys_invocation_status;
  const columns = new Set(['id', statusField.column]);
  const fallbackColumns = storedStatusFallbackColumns(
    query,
    includeInvocationDetails,
  );
  if (fallbackColumns.includes('completion_result')) {
    columns.add(statusField.supportingColumns.completionResult);
  }
  if (fallbackColumns.includes('completion_failure')) {
    columns.add(statusField.supportingColumns.completionFailure);
  }
  for (const filter of query.filters) {
    columns.add(invocationStatusColumnName(filter.field));
  }
  if (query.sort) {
    columns.add(invocationStatusColumnName(query.sort.field));
  }
  return [...columns];
}

/**
 * Runs when VQueues own a requested live status, but invocation-status-owned
 * filters or sorting prevent a complete VQueue source plan. It selects bounded
 * coarse candidates; common hydration then resolves and rechecks their exact
 * statuses through sys_vqueue_entry_status point lookups.
 */
export function queryBestEffortCandidatesFromSysInvocationStatus(
  context: QueryContext,
  query: BestEffortSysInvocationStatusQueryPlan,
  mode: ResolvedInvocationModeV2,
  includeInvocationDetails = false,
  limit = BEST_EFFORT_INVOCATION_CANDIDATE_LIMIT,
) {
  const fallbackColumns = storedStatusFallbackColumns(
    query,
    includeInvocationDetails,
  );
  const sortColumn = query.sort
    ? invocationStatusColumnForField(query.sort.field, 'ss')
    : undefined;
  const clauses = [
    storedStatusPredicate(query, context.features),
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
      ? `(\n          SELECT\n            ${columnsNeededFromSample(query, includeInvocationDetails).join(',\n            ')}\n          FROM sys_invocation_status\n          LIMIT ${mode.sampleSize}\n        ) ss`
      : (query.invocationStatusSource?.from ?? 'sys_invocation_status ss');

  return context.query(
    `
      SELECT
        ss.id AS id${
          query.sort && sortColumn
            ? `,\n        ${sortColumn} AS ${query.sort.field}`
            : ''
        }${
          fallbackColumns.length > 0
            ? `,\n        ${fallbackColumns.map((column) => `ss.${column}`).join(',\n        ')}`
            : ''
        }
      FROM ${source}${where}${orderBy}
      LIMIT ${limit}
    `.trim(),
    'invocations-v2/best-effort-candidates',
  ) as Promise<{ rows: InvocationCandidateRow[] }>;
}
