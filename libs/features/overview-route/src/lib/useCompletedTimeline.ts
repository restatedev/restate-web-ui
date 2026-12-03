import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData } from '@tanstack/react-query';
import {
  useCompletedInvocationsTimelineV2,
  useReadsCompletedTimelineFromIndexes,
} from '@restate/data-access-admin-api-hooks';
import { getOverviewRefreshMeta } from '@restate/data-access-admin-api';
import { useOverviewContext } from './OverviewContext';
import {
  buildCompletedTimelineRows,
  COMPLETED_TIMELINE_AUTO_LOAD_LIMIT,
  coversCompletedTimelineWindow,
  getCompletedTimelineCurrentStart,
  getCompletedTimelineRefetchInterval,
  getCompletedTimelineWindow,
  sumCompletedTimeline,
  type CompletedTimelineRange,
} from './completedTimeline';

const OVERVIEW_REFRESH_META = getOverviewRefreshMeta();
const CLOCK_INTERVAL = 30_000;

export function useCompletedTimeline() {
  const { byStage, isServiceSummaryLoading, isSummaryError } =
    useOverviewContext();
  const readsFromIndexes = useReadsCompletedTimelineFromIndexes();
  const [range, setRange] = useState<CompletedTimelineRange>('P1D');
  const [isLoadRequested, setLoadRequested] = useState(false);
  const keptCompleted =
    byStage.find(({ name }) => name === 'finished')?.count ?? 0;
  const knowsKeptCompleted = !isServiceSummaryLoading && !isSummaryError;
  const loadsByItself =
    readsFromIndexes ||
    (knowsKeptCompleted && keptCompleted <= COMPLETED_TIMELINE_AUTO_LOAD_LIMIT);
  const isEnabled = loadsByItself || isLoadRequested;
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
      enabled: isEnabled,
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
    keptCompleted: knowsKeptCompleted ? keptCompleted : undefined,
    needsLoad: !data && !isEnabled && (knowsKeptCompleted || isSummaryError),
    load: () => setLoadRequested(true),
    isLoading:
      !data &&
      (isEnabled ? !query.isError : !knowsKeptCompleted && !isSummaryError),
    isError: query.isError,
    error: query.error,
  };
}
