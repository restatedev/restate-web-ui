import { useMemo, useState } from 'react';
import { useFinishedInvocationsBreakdownV2 } from '@restate/data-access-admin-api-hooks';
import { useRestateContext } from '@restate/features-restate-context';
import { OVERVIEW_QUERY_OPTIONS } from './overviewPolling';
import type { BreakdownCountMode } from '@restate/features-user-preference';
import {
  createCompletionBucket,
  getCompletionRangeStartTime,
  type CompletionTimeRange,
} from './completionBuckets';

type UseCompletionRangeArgs = {
  breakdownMode: BreakdownCountMode;
  refetchInterval: () => number;
  summaryBreakdownIsLoading?: boolean;
  summaryIsPartial?: boolean;
  readsExactOnly?: boolean;
};

export function useCompletionRange({
  breakdownMode,
  refetchInterval,
  summaryBreakdownIsLoading = false,
  summaryIsPartial = false,
  readsExactOnly = false,
}: UseCompletionRangeArgs) {
  const { scope } = useRestateContext();
  const countMode = readsExactOnly ? 'exact' : breakdownMode;
  const [selectedTimeRange, setTimeRange] = useState<CompletionTimeRange>();
  const timeRange = selectedTimeRange ?? 'ALL';
  const usesSummary = timeRange === 'ALL';
  const usesBreakdown = !usesSummary;
  const rangeStartTime = usesBreakdown
    ? getCompletionRangeStartTime(timeRange)
    : undefined;

  const breakdown = useFinishedInvocationsBreakdownV2(
    {
      mode:
        countMode === 'estimate'
          ? { type: 'sampled', sampleSize: 1_000_000 }
          : { type: 'exact' },
      ...(rangeStartTime && { startTime: rangeStartTime }),
      ...(scope && { scope }),
    },
    {
      ...OVERVIEW_QUERY_OPTIONS,
      refetchInterval,
      enabled: usesBreakdown,
    },
  );

  const queriedBucket = useMemo(
    () =>
      breakdown.data
        ? createCompletionBucket(breakdown.data.outcomes, rangeStartTime)
        : undefined,
    [breakdown.data, rangeStartTime],
  );
  const rangeBucket = usesBreakdown ? queriedBucket : undefined;
  const isSampled = countMode === 'estimate';
  const isPartial = usesSummary
    ? summaryIsPartial
    : usesBreakdown && Boolean(breakdown.data?.isPartial);

  return {
    usesSummary,
    usesBreakdown,
    timeRange,
    setTimeRange,
    rangeBucket,
    isSampled,
    isPartial,
    isLoading: usesSummary ? summaryBreakdownIsLoading : breakdown.isPending,
    isError: usesBreakdown ? breakdown.isError : false,
  };
}
