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
const MAX_WIDENED_COMPLETIONS = 1_000_000;

export function useCompletedTimeline({
  asOf,
  enabled,
  retained = Infinity,
}: {
  asOf: string;
  enabled: boolean;
  retained?: number;
}) {
  const [selectedRange, setRange] = useState<CompletedTimelineRange>();
  const [isWidened, setIsWidened] = useState(false);
  const canWiden = retained <= MAX_WIDENED_COMPLETIONS;
  const range = selectedRange ?? (isWidened && canWiden ? 'P1D' : 'PT1H');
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
  if (
    data &&
    !query.isPlaceholderData &&
    totals.total === 0 &&
    !selectedRange &&
    !isWidened &&
    canWiden
  )
    setIsWidened(true);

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
