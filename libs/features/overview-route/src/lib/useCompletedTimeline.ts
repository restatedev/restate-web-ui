import { useMemo, useState } from 'react';
import { keepPreviousData } from '@tanstack/react-query';
import { getOverviewRefreshMeta } from '@restate/data-access-admin-api';
import { useCompletedInvocationsTimelineV2 } from '@restate/data-access-admin-api-hooks';
import {
  buildCompletedTimelineRows,
  coversCompletedTimelineWindow,
  getCompletedTimelineEnd,
  getCompletedTimelineWindow,
  sumCompletedTimeline,
  type CompletedTimelineRange,
} from './completedTimeline';
import { getProblemsRefetchInterval } from './overviewPolling';

const FAILED_TIMELINE_REFETCH_INTERVAL = 300_000;

export function useCompletedTimeline(asOf: string, enabled: boolean) {
  const [range, setRange] = useState<CompletedTimelineRange>('PT1H');
  const end = getCompletedTimelineEnd(range, Date.parse(asOf));
  const window = useMemo(
    () => getCompletedTimelineWindow(range, end),
    [range, end],
  );
  const query = useCompletedInvocationsTimelineV2(
    {
      startTime: window.startTime,
      endTime: new Date(window.end).toISOString(),
      bucket: window.bucket,
    },
    {
      enabled,
      placeholderData: keepPreviousData,
      refetchInterval: ({ state }) =>
        state.error
          ? FAILED_TIMELINE_REFETCH_INTERVAL
          : getProblemsRefetchInterval(state.data?.queryDurationMs, false),
      refetchOnWindowFocus: false,
      retry: false,
      meta: getOverviewRefreshMeta(),
    },
  );
  const data = coversCompletedTimelineWindow(window, query.data)
    ? query.data
    : undefined;
  const rows = useMemo(
    () => buildCompletedTimelineRows(window, data),
    [data, window],
  );
  const totals = useMemo(() => sumCompletedTimeline(rows), [rows]);

  return {
    range,
    setRange,
    window,
    rows,
    totals,
    services: data?.services,
    isLoading: !data && !query.isError,
    isError: query.isError && !data,
    error: query.error,
  };
}
