import {
  STATUSES_RESOLVED_FROM_VQUEUE,
  type InvocationFilterV2,
  type InvocationSortV2,
  type InvocationStatusV2,
} from '../shared.js';
import { isInvocationListFieldAvailableOnTable } from '../invocationListFields.js';
import type { SysInvocationStatusSourcePlan } from './types.js';
import {
  readsInvocationEntryIndexes,
  usesInvocationStageColumns,
} from '../../../uiFeatures.js';

function resolvesEveryStatus(features: ReadonlySet<string> = new Set()) {
  return (
    usesInvocationStageColumns({ features }) &&
    readsInvocationEntryIndexes({ features })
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

  const selectedStatuses = statuses ? new Set(statuses) : undefined;
  const requiresVqueueStatusResolution =
    !resolvesEveryStatus(features) &&
    selectedStatuses !== undefined &&
    [...STATUSES_RESOLVED_FROM_VQUEUE].some((status) =>
      selectedStatuses.has(status),
    ) &&
    ![...STATUSES_RESOLVED_FROM_VQUEUE].every((status) =>
      selectedStatuses.has(status),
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
