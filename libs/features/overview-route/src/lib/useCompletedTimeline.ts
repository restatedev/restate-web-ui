import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData } from '@tanstack/react-query';
import { useCompletedInvocationsTimelineV2 } from '@restate/data-access-admin-api-hooks';
import { getOverviewRefreshMeta } from '@restate/data-access-admin-api';
import {
  buildCompletedTimelineRows,
  coversCompletedTimelineWindow,
  getCompletedTimelineCurrentStart,
  getCompletedTimelineRefetchInterval,
  getCompletedTimelineServices,
  getCompletedTimelineWindow,
  sumCompletedTimeline,
  type CompletedTimelineRange,
} from './completedTimeline';

const OVERVIEW_REFRESH_META = getOverviewRefreshMeta();
const CLOCK_INTERVAL = 30_000;

export function useCompletedTimeline() {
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

  return {
    range,
    setRange,
    window,
    rows,
    totals,
    services: getCompletedTimelineServices(window, data),
    isLoading: !data && !query.isError,
    isError: query.isError,
    error: query.error,
  };
}
