import { usesInvocationStageColumns } from '../../../uiFeatures.js';
import { isInvocationListFieldAvailableOnTable } from '../invocationListFields.js';
import {
  STATUSES_RESOLVED_FROM_VQUEUE,
  type InvocationFilterV2,
  type InvocationSortV2,
  type InvocationStatusV2,
} from '../shared.js';
import type { FallbackSourcePlan } from './types.js';

/**
 * Reports whether invocation status can answer what no other plan covers. With
 * stage columns it matches every status exactly. Older servers get one bounded
 * candidate set whose statuses are resolved through entry-status point lookups.
 */
export function createFallbackQueryPlanFromSysInvocationStatus(
  filters: InvocationFilterV2[],
  statuses: InvocationStatusV2[] | undefined,
  sort: InvocationSortV2 | undefined,
  features?: ReadonlySet<string>,
): FallbackSourcePlan {
  if (
    !statuses?.some((status) => STATUSES_RESOLVED_FROM_VQUEUE.has(status)) ||
    filters.some(
      (filter) =>
        !isInvocationListFieldAvailableOnTable(
          filter.field,
          'sys_invocation_status',
        ),
    ) ||
    (sort &&
      !isInvocationListFieldAvailableOnTable(
        sort.field,
        'sys_invocation_status',
        features,
      ))
  ) {
    return {
      source: 'best_effort_sys_invocation_status',
      coverage: 'none',
    };
  }

  return {
    source: usesInvocationStageColumns({ features: features ?? new Set() })
      ? 'sys_invocation_status'
      : 'best_effort_sys_invocation_status',
    coverage: 'full',
    filters,
    statuses,
    sort,
  };
}
