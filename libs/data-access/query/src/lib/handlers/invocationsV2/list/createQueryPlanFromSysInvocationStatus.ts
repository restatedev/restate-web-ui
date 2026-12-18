import {
  STATUSES_RESOLVED_FROM_VQUEUE,
  type InvocationFilterV2,
  type InvocationSortV2,
  type InvocationStatusV2,
} from '../shared.js';
import { isInvocationListFieldAvailableOnTable } from '../invocationListFields.js';
import type { SysInvocationStatusSourcePlan } from './types.js';
import { readsInvocationStageIndexes } from '../../../uiFeatures.js';

/**
 * Says whether the selected statuses split the stored `invoked` status, so only
 * VQueue entries can tell them apart.
 */
export function requiresVqueueStatuses(
  statuses: InvocationStatusV2[] | undefined,
  features: ReadonlySet<string> = new Set(),
) {
  if (!statuses || readsInvocationStageIndexes({ features })) return false;
  const selected = Array.from(STATUSES_RESOLVED_FROM_VQUEUE).filter((status) =>
    statuses.includes(status),
  );
  return (
    selected.length > 0 && selected.length < STATUSES_RESOLVED_FROM_VQUEUE.size
  );
}

/** Reports the statuses that invocation status can resolve without VQueue data. */
export function createQueryPlanFromSysInvocationStatus(
  filters: InvocationFilterV2[],
  statuses: InvocationStatusV2[] | undefined,
  sort: InvocationSortV2 | undefined,
  features?: ReadonlySet<string>,
): SysInvocationStatusSourcePlan {
  if (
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
    return { source: 'sys_invocation_status', coverage: 'none' };
  }

  const requiresVqueueStatusResolution = requiresVqueueStatuses(
    statuses,
    features,
  );
  const statusesResolvedByInvocationStatus = requiresVqueueStatusResolution
    ? statuses?.filter((status) => !STATUSES_RESOLVED_FROM_VQUEUE.has(status))
    : statuses;
  if (
    requiresVqueueStatusResolution &&
    statusesResolvedByInvocationStatus?.length === 0
  ) {
    return { source: 'sys_invocation_status', coverage: 'none' };
  }

  if (requiresVqueueStatusResolution) {
    return {
      source: 'sys_invocation_status',
      coverage: 'partial',
      filters,
      statuses: statusesResolvedByInvocationStatus ?? [],
      sort,
    };
  }

  return {
    source: 'sys_invocation_status',
    coverage: 'full',
    filters,
    statuses: statusesResolvedByInvocationStatus,
    sort,
  };
}
