import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData } from '@tanstack/react-query';
import { useCompletedInvocationsTimelineV2 } from '@restate/data-access-admin-api-hooks';
import { getOverviewRefreshMeta } from '@restate/data-access-admin-api';
import {
  buildCompletedTimelineRows,
  coversCompletedTimelineWindow,
  getCompletedTimelineCurrentStart,
  getCompletedTimelineRefetchInterval,
  getCompletedTimelineWindow,
  getCompletionsByService,
  sumCompletedTimeline,
  type CompletedTimelineRange,
} from './completedTimeline';

const OVERVIEW_REFRESH_META = getOverviewRefreshMeta();
const CLOCK_INTERVAL = 30_000;

export function useCompletedTimeline({ enabled }: { enabled: boolean }) {
  const [range, setRange] = useState<CompletedTimelineRange>('P1D');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), CLOCK_INTERVAL);
    return () => clearInterval(interval);
  }, []);
  const currentStart = getCompletedTimelineCurrentStart(range, now);
  const window = useMemo(
    () => getCompletedTimelineWindow(range, currentStart),
    [range, currentStart],
  );

  const query = useCompletedInvocationsTimelineV2(
    { startTime: window.startTime, bucket: window.bucket },
    {
      enabled,
      placeholderData: keepPreviousData,
      refetchInterval: (query) =>
        getCompletedTimelineRefetchInterval(query.state.data?.queryDurationMs),
      refetchOnWindowFocus: false,
      meta: OVERVIEW_REFRESH_META,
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
  const byService = useMemo(
    () => getCompletionsByService(data?.services),
    [data?.services],
  );

  const isLoading = !data && !query.isError;
  const { isError, error } = query;
  return useMemo(
    () => ({
      range,
      setRange,
      window,
      rows,
      totals,
      byService,
      isLoading,
      isError,
      error,
    }),
    [range, window, rows, totals, byService, isLoading, isError, error],
  );
}
