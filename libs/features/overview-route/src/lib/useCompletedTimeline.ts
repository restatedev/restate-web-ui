import { useMemo, useState } from 'react';
import { useCompletedInvocationsTimelineV2 } from '@restate/data-access-admin-api-hooks';
import {
  buildCompletedTimelineRows,
  coversCompletedTimelineWindow,
  getCompletedTimelineWindow,
  sumCompletedTimeline,
  type CompletedTimelineRange,
} from './completedTimeline';

export function useCompletedTimeline(asOf: string) {
  const [range, setRange] = useState<CompletedTimelineRange>('PT1H');
  const window = useMemo(
    () => getCompletedTimelineWindow(range, Date.parse(asOf)),
    [range, asOf],
  );
  const query = useCompletedInvocationsTimelineV2(
    { startTime: window.startTime, endTime: asOf, bucket: window.bucket },
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      refetchOnMount: false,
      staleTime: 'static',
      retry: false,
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
    isError: query.isError,
    error: query.error,
  };
}
