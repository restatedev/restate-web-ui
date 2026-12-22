import { usesVqueueTargetColumns } from '../../../uiFeatures.js';
import type { QueryContext } from '../../shared.js';
import type { ResolvedInvocationModeV2 } from '../shared.js';

export function semiJoinReadMode(
  context: QueryContext,
  mode: ResolvedInvocationModeV2,
  semiJoin: string | undefined,
): ResolvedInvocationModeV2 {
  return semiJoin && !usesVqueueTargetColumns(context)
    ? { type: 'exact' }
    : mode;
}

/**
 * Where entries can't be sampled next to a semi-join, the sample moves into the
 * subquery, so a partial read still stops after `sampleSize` invocations.
 */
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
