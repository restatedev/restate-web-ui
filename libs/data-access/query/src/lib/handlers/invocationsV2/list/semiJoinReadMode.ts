import { usesVqueueTargetColumns } from '../../../uiFeatures.js';
import type { QueryContext } from '../../shared.js';
import type {
  InvocationFilterV2,
  ResolvedInvocationModeV2,
} from '../shared.js';

export function semiJoinReadMode(
  context: QueryContext,
  mode: ResolvedInvocationModeV2,
  semiJoin: string | boolean | undefined,
): ResolvedInvocationModeV2 {
  return semiJoin && !usesVqueueTargetColumns(context)
    ? { type: 'exact' }
    : mode;
}

function pinPartition(filters: InvocationFilterV2[]) {
  const has = (field: string, ...operations: string[]) =>
    filters.some(
      (filter) =>
        filter.field === field && operations.includes(filter.operation),
    );
  return (
    has('scope', 'EQUALS', 'IN') ||
    (has('scope', 'IS', 'IS NULL') && has('target_service_key', 'EQUALS', 'IN'))
  );
}

export function invocationStatusSemiJoinMode(
  context: QueryContext,
  mode: ResolvedInvocationModeV2,
  filters: InvocationFilterV2[] = [],
): ResolvedInvocationModeV2 {
  return !usesVqueueTargetColumns(context) && pinPartition(filters)
    ? { type: 'exact' }
    : mode;
}

export function invocationStatusSampleSize(
  context: QueryContext,
  mode: ResolvedInvocationModeV2,
) {
  return mode.type === 'sampled' && !usesVqueueTargetColumns(context)
    ? mode.sampleSize
    : undefined;
}

export function readModeOfSources(
  mode: ResolvedInvocationModeV2,
  readModes: Array<ResolvedInvocationModeV2 | undefined>,
): ResolvedInvocationModeV2 {
  return readModes.length > 0 &&
    readModes.every((readMode) => readMode?.type === 'exact')
    ? { type: 'exact' }
    : mode;
}
