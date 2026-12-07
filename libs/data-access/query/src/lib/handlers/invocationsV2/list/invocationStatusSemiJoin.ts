import { usesVqueueTargetColumns } from '../../../uiFeatures.js';
import type { QueryContext } from '../../shared.js';
import { isInvocationListFieldAvailableOnTable } from '../invocationListFields.js';
import {
  INVOCATION_STATUS_SEMI_JOIN_LIMIT,
  type InvocationFilterV2,
  type ResolvedInvocationModeV2,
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

export function invocationStatusSemiJoin(
  filters: InvocationFilterV2[] | undefined,
  alias: string,
  indent: string,
) {
  const clauses = invocationStatusFilterClauses(filters ?? [], 'ss');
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

export function invocationStatusSemiJoinMode(
  context: QueryContext,
  mode: ResolvedInvocationModeV2,
  semiJoin: string | undefined,
): ResolvedInvocationModeV2 {
  return semiJoin && !usesVqueueTargetColumns(context)
    ? { type: 'exact' }
    : mode;
}

export async function invocationStatusSemiJoinPartial(
  context: QueryContext,
  filters: InvocationFilterV2[] | undefined,
): Promise<VqueueListPartialResult | undefined> {
  const clauses = invocationStatusFilterClauses(filters ?? [], 'ss');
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
