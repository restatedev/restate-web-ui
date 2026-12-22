import {
  STATUSES_RESOLVED_FROM_VQUEUE,
  type InvocationFilterV2,
  type InvocationSortV2,
  type InvocationStatusV2,
} from '../shared.js';
import { INVOCATION_STATUS_DEFINITIONS } from '../../../invocationStatuses.js';
import {
  INVOCATION_STAGE_COLUMNS_FEATURE,
  VQUEUES_DISABLED_FEATURE,
  VQUEUE_TARGET_COLUMNS_FEATURE,
} from '../../../uiFeatures.js';
import { isInvocationListFieldAvailableOnTable } from '../invocationListFields.js';
import { vqueueEntriesTable } from '../../vqueue.js';
import { requiresVqueueStatuses } from './createQueryPlanFromSysInvocationStatus.js';
import {
  invocationStatusSemiJoinFilters,
  selectsOnlyLiveStatuses,
} from './invocationStatusSemiJoin.js';
import type { SysVqueuesSourcePlan } from './types.js';

function featuresForSelectedStages(
  statuses: InvocationStatusV2[] | undefined,
  features: ReadonlySet<string> | undefined,
) {
  const readsFinishedEntries =
    !statuses ||
    statuses.some(
      (status) =>
        INVOCATION_STATUS_DEFINITIONS[status].vqueue.stage === 'finished',
    );
  if (!readsFinishedEntries || !features?.has(VQUEUE_TARGET_COLUMNS_FEATURE)) {
    return features;
  }
  return new Set(
    [...features].filter(
      (feature) => feature !== VQUEUE_TARGET_COLUMNS_FEATURE,
    ),
  );
}

/** Reports whether VQueue entries can satisfy the complete candidate query. */
export function createQueryPlanFromSysVqueues(
  filters: InvocationFilterV2[],
  statuses: InvocationStatusV2[] | undefined,
  sort: InvocationSortV2 | undefined,
  features?: ReadonlySet<string>,
): SysVqueuesSourcePlan {
  const tableFeatures = featuresForSelectedStages(statuses, features);
  const { table } = vqueueEntriesTable(features);
  const entryFilters = filters.filter((filter) =>
    isInvocationListFieldAvailableOnTable(filter.field, table, tableFeatures),
  );
  const filtersEntriesLack = filters.filter(
    (filter) => !entryFilters.includes(filter),
  );
  const onlyEntriesHaveFilters = entryFilters.some(
    (filter) =>
      !isInvocationListFieldAvailableOnTable(
        filter.field,
        'sys_invocation_status',
      ),
  );
  const needsEntryStatuses =
    !features?.has(INVOCATION_STAGE_COLUMNS_FEATURE) &&
    !features?.has(VQUEUES_DISABLED_FEATURE) &&
    requiresVqueueStatuses(statuses, features);
  const readsInvocationStatus =
    filtersEntriesLack.length > 0 &&
    (onlyEntriesHaveFilters || needsEntryStatuses) &&
    filtersEntriesLack.every((filter) =>
      isInvocationListFieldAvailableOnTable(
        filter.field,
        'sys_invocation_status',
      ),
    );
  if (filtersEntriesLack.length > 0 && !readsInvocationStatus) {
    return { source: 'sys_vqueues', coverage: 'none' };
  }
  if (sort && !isInvocationListFieldAvailableOnTable(sort.field, table)) {
    return { source: 'sys_vqueues', coverage: 'none' };
  }

  const plan = {
    source: 'sys_vqueues' as const,
    filters: entryFilters,
    ...(readsInvocationStatus && {
      invocationStatusFilters: invocationStatusSemiJoinFilters(
        filters,
        filtersEntriesLack,
      ),
    }),
    sort,
  };
  if (
    statuses &&
    readsInvocationStatus &&
    !onlyEntriesHaveFilters &&
    !selectsOnlyLiveStatuses(statuses)
  ) {
    return {
      ...plan,
      coverage: 'partial',
      statuses: statuses.filter((status) =>
        STATUSES_RESOLVED_FROM_VQUEUE.has(status),
      ),
    };
  }
  return { ...plan, coverage: 'full', statuses };
}
