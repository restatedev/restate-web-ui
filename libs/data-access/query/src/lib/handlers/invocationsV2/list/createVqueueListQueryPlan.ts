import type { FilterItem } from '@restate/data-access-admin-api-spec';
import {
  INVOCATION_STATUSES,
  type InvocationFilterV2,
  type InvocationSortV2,
  type InvocationStatusV2,
} from '../shared.js';
import { createQueryPlanFromSysInvocationStatus } from './createQueryPlanFromSysInvocationStatus.js';
import { createFallbackQueryPlanFromSysInvocationStatus } from './createFallbackQueryPlanFromSysInvocationStatus.js';
import { createQueryPlanFromSysVqueueMetaAndSysVqueues } from './createQueryPlanFromSysVqueueMetaAndSysVqueues.js';
import { createQueryPlanFromSysVqueues } from './createQueryPlanFromSysVqueues.js';
import type {
  InvocationCandidateSourcePlan,
  InvocationStatusSelection,
  InvocationStatusSource,
  VqueueListQueryPlan,
} from './types.js';

export function resolveInvocationStatusSelection(
  filters: InvocationFilterV2[],
): InvocationStatusSelection {
  const statusFilters = (filters as FilterItem[]).filter(
    (filter) => filter.field === 'status',
  );
  if (statusFilters.length === 0) return { type: 'all' };

  const statuses = new Set<InvocationStatusV2>(INVOCATION_STATUSES);
  for (const filter of statusFilters) {
    const values = new Set(
      (filter.type === 'STRING_LIST'
        ? filter.value
        : filter.type === 'STRING'
          ? [filter.value]
          : []) as InvocationStatusV2[],
    );
    if (filter.operation === 'NOT_IN' || filter.operation === 'NOT_EQUALS') {
      for (const status of values) statuses.delete(status);
    } else {
      for (const status of statuses) {
        if (!values.has(status)) statuses.delete(status);
      }
    }
  }
  return { type: 'selected', statuses };
}

/**
 * Collects independent coverage reports in executor preference order:
 * direct VQueues, bounded metadata plus VQueues, and invocation status. The
 * fallback runs when they don't cover every requested status.
 */

export function createVqueueListQueryPlan(
  filters: InvocationFilterV2[],
  sort: InvocationSortV2 | undefined,
  features?: ReadonlySet<string>,
  invocationStatusSource?: InvocationStatusSource,
): VqueueListQueryPlan {
  const statusSelection = resolveInvocationStatusSelection(filters);
  const candidateFilters = filters.filter(
    (filter) => filter.field !== 'id' && filter.field !== 'status',
  );
  const statuses =
    statusSelection.type === 'selected'
      ? [...statusSelection.statuses]
      : undefined;

  const invocationStatusPlan = createQueryPlanFromSysInvocationStatus(
    candidateFilters,
    statuses,
    sort,
    features,
  );
  const fallbackPlan = createFallbackQueryPlanFromSysInvocationStatus(
    candidateFilters,
    statuses,
    sort,
    features,
  );
  if (invocationStatusSource) {
    const withSource = <Plan extends InvocationCandidateSourcePlan>(
      plan: Plan,
    ) => ({ ...plan, invocationStatusSource });
    return {
      statusSelection,
      sourcePlans: [withSource(invocationStatusPlan)],
      fallbackPlan: withSource(fallbackPlan),
    };
  }

  const sourcePlans = [
    createQueryPlanFromSysVqueues(candidateFilters, statuses, sort, features),
    createQueryPlanFromSysVqueueMetaAndSysVqueues(
      candidateFilters,
      statuses,
      sort,
    ),
    invocationStatusPlan,
  ];

  return { statusSelection, sourcePlans, fallbackPlan };
}
