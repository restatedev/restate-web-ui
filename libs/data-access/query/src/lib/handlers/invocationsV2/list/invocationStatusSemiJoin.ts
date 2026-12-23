import {
  INVOCATION_STATUS_DEFINITIONS,
  TERMINAL_INVOCATION_STATUSES,
} from '../../../invocationStatuses.js';
import type { QueryContext } from '../../shared.js';
import { isInvocationListFieldAvailableOnTable } from '../invocationListFields.js';
import {
  INVOCATION_STATUS_SEMI_JOIN_LIMIT,
  sqlStringList,
  type InvocationFilterV2,
  type InvocationStatusV2,
} from '../shared.js';
import { invocationStatusFilterClauses } from './invocationStatusFilters.js';
import { invocationStatusSampleColumns } from './invocationStatusPlan.js';
import type { VqueueListPartialResult } from './types.js';

export function invocationStatusSemiJoinFilters(
  filters: InvocationFilterV2[],
  filtersEntriesLack: InvocationFilterV2[],
) {
  if (filtersEntriesLack.length === 0) return [];
  return filters.filter(
    (filter) =>
      filtersEntriesLack.includes(filter) ||
      (isInvocationListFieldAvailableOnTable(filter.field, 'sys_vqueue_meta') &&
        isInvocationListFieldAvailableOnTable(
          filter.field,
          'sys_invocation_status',
        )),
  );
}

export function selectsOnlyLiveStatuses(
  statuses: readonly InvocationStatusV2[] | undefined,
) {
  return (
    statuses !== undefined &&
    statuses.length > 0 &&
    statuses.every(
      (status) =>
        !TERMINAL_INVOCATION_STATUSES.includes(
          status as (typeof TERMINAL_INVOCATION_STATUSES)[number],
        ),
    )
  );
}

function storedLiveStatusClause(statuses: readonly InvocationStatusV2[]) {
  const storedStatuses = new Set<string>();
  for (const status of statuses) {
    const { sysInvocationStatus } = INVOCATION_STATUS_DEFINITIONS[status];
    if (!sysInvocationStatus) return "ss.status <> 'completed'";
    storedStatuses.add(sysInvocationStatus);
  }
  return `ss.status IN (${sqlStringList([...storedStatuses])})`;
}

function invocationStatusSemiJoinClauses(
  filters: InvocationFilterV2[] | undefined,
  statuses: readonly InvocationStatusV2[] | undefined,
) {
  const clauses = invocationStatusFilterClauses(filters ?? [], 'ss');
  return clauses.length > 0 && statuses && selectsOnlyLiveStatuses(statuses)
    ? [...clauses, storedLiveStatusClause(statuses)]
    : clauses;
}

export function invocationStatusSemiJoin(
  filters: InvocationFilterV2[] | undefined,
  statuses: readonly InvocationStatusV2[] | undefined,
  alias: string,
  indent: string,
  sampleSize?: number,
) {
  const clauses = invocationStatusSemiJoinClauses(filters, statuses);
  if (clauses.length === 0) return undefined;
  const source =
    sampleSize === undefined
      ? 'sys_invocation_status ss'
      : `(SELECT ${invocationStatusSampleColumns(filters ?? [], undefined, ['id', 'status'])} FROM sys_invocation_status LIMIT ${sampleSize}) ss`;
  return [
    `${alias}.entry_id IN (`,
    `${indent}  SELECT ss.id`,
    `${indent}  FROM ${source}`,
    `${indent}  WHERE ${clauses.join(`\n${indent}    AND `)}`,
    `${indent}  LIMIT ${INVOCATION_STATUS_SEMI_JOIN_LIMIT}`,
    `${indent})`,
  ].join('\n');
}

export async function invocationStatusSemiJoinPartial(
  context: QueryContext,
  filters: InvocationFilterV2[] | undefined,
  statuses: readonly InvocationStatusV2[] | undefined,
): Promise<VqueueListPartialResult | undefined> {
  const clauses = invocationStatusSemiJoinClauses(filters, statuses);
  if (clauses.length === 0) return undefined;
  const { rows } = (await context.query(
    `
      SELECT
        COUNT(1) AS invocation_count
      FROM (
        SELECT ss.id
        FROM sys_invocation_status ss
        WHERE ${clauses.join('\n          AND ')}
        LIMIT ${INVOCATION_STATUS_SEMI_JOIN_LIMIT + 1}
      ) limited_invocations
    `.trim(),
    'invocations-v2/candidate-invocation-count',
  )) as { rows: Array<{ invocation_count?: number | string }> };
  return Number(rows[0]?.invocation_count ?? 0) >
    INVOCATION_STATUS_SEMI_JOIN_LIMIT
    ? {
        reason: 'candidate-limit',
        candidateLimit: INVOCATION_STATUS_SEMI_JOIN_LIMIT,
      }
    : undefined;
}
