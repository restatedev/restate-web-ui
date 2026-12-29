import { usesVqueueTargetColumns } from '../../../uiFeatures.js';
import type { QueryContext } from '../../shared.js';
import {
  namesObject,
  namesScope,
  type InvocationFilterV2,
  type ResolvedInvocationModeV2,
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

export function invocationStatusSemiJoinMode(
  context: QueryContext,
  mode: ResolvedInvocationModeV2,
  filters: InvocationFilterV2[] = [],
): ResolvedInvocationModeV2 {
  return !usesVqueueTargetColumns(context) &&
    (namesScope(filters) || namesObject(filters))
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
