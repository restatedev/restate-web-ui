import { TERMINAL_INVOCATION_STATUSES } from '../../../invocationStatuses.js';
import type { QueryContext } from '../../shared.js';
import { isInvocationListFieldAvailableOnTable } from '../invocationListFields.js';
import {
  INVOCATION_STATUS_SEMI_JOIN_LIMIT,
  type InvocationFilterV2,
  type InvocationStatusV2,
} from '../shared.js';
import { invocationStatusFilterClauses } from './invocationStatusFilters.js';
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

function invocationStatusSemiJoinClauses(
  filters: InvocationFilterV2[] | undefined,
  onlyLive: boolean,
  features: ReadonlySet<string>,
) {
  const clauses = invocationStatusFilterClauses(filters ?? [], 'ss', features);
  return clauses.length > 0 && onlyLive
    ? [...clauses, "ss.status <> 'completed'"]
    : clauses;
}

export function invocationStatusSemiJoin(
  filters: InvocationFilterV2[] | undefined,
  onlyLive: boolean,
  alias: string,
  indent: string,
  features: ReadonlySet<string> = new Set(),
) {
  const clauses = invocationStatusSemiJoinClauses(filters, onlyLive, features);
  if (clauses.length === 0) return undefined;
  return [
    `${alias}.entry_id IN (`,
    `${indent}  SELECT ss.id`,
    `${indent}  FROM sys_invocation_status ss`,
    `${indent}  WHERE ${clauses.join(`\n${indent}    AND `)}`,
    `${indent}  LIMIT ${INVOCATION_STATUS_SEMI_JOIN_LIMIT}`,
    `${indent})`,
  ].join('\n');
}

export async function invocationStatusSemiJoinPartial(
  context: QueryContext,
  filters: InvocationFilterV2[] | undefined,
  onlyLive: boolean,
): Promise<VqueueListPartialResult | undefined> {
  const clauses = invocationStatusSemiJoinClauses(
    filters,
    onlyLive,
    context.features,
  );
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
