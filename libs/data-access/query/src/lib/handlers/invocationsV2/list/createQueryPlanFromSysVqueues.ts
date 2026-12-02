import {
  type InvocationFilterV2,
  type InvocationSortV2,
  type InvocationStatusV2,
} from '../shared.js';
import { INVOCATION_STATUS_DEFINITIONS } from '../../../invocationStatuses.js';
import { VQUEUE_TARGET_COLUMNS_FEATURE } from '../../../uiFeatures.js';
import { isInvocationListFieldAvailableOnTable } from '../invocationListFields.js';
import { vqueueEntriesTable } from '../../vqueue.js';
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
  if (
    filters.some(
      (filter) =>
        !isInvocationListFieldAvailableOnTable(
          filter.field,
          table,
          tableFeatures,
        ),
    )
  ) {
    return { source: 'sys_vqueues', coverage: 'none' };
  }
  if (sort && !isInvocationListFieldAvailableOnTable(sort.field, table)) {
    return { source: 'sys_vqueues', coverage: 'none' };
  }

  return {
    source: 'sys_vqueues',
    coverage: 'full',
    filters,
    statuses,
    sort,
  };
}
