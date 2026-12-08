import { useEffect, useRef, useState } from 'react';
import type { components } from '@restate/data-access-admin-api-spec';
import {
  getNewCountPollDelay,
  getNewInvocationCounts,
  NEW_COUNT_POLL_MAX_ATTEMPTS,
  NO_NEW_INVOCATIONS,
  type InvocationCountsSnapshot,
} from './newInvocationCounts';
import { useInvocationSummary } from './useInvocationSummary';

type InvocationFilter = components['schemas']['InvocationV2FilterItem'];

export function useBackoffPoll({
  resetKey,
  enabled,
  onPoll,
}: {
  resetKey: string;
  enabled: boolean;
  onPoll: () => void;
}) {
  const onPollRef = useRef(onPoll);
  useEffect(() => {
    onPollRef.current = onPoll;
  });

  useEffect(() => {
    if (!enabled) return;
    let attempt = 0;
    let isDue = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      if (attempt >= NEW_COUNT_POLL_MAX_ATTEMPTS) return;
      timer = setTimeout(poll, getNewCountPollDelay(attempt));
    };
    const poll = () => {
      if (document.visibilityState === 'hidden') {
        isDue = true;
        return;
      }
      attempt += 1;
      onPollRef.current();
      schedule();
    };
    const onVisibilityChange = () => {
      if (isDue && document.visibilityState === 'visible') {
        isDue = false;
        poll();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    schedule();
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [enabled, resetKey]);
}

export function useNewInvocationsPoller({
  filters,
  breakdownSampleSize,
  shown,
  shownQueryDurationMs,
  rowsUpdatedAt,
  resetKey,
  enabled,
  slowQueryMs,
}: {
  filters: InvocationFilter[] | undefined;
  breakdownSampleSize: number;
  shown: InvocationCountsSnapshot | undefined;
  shownQueryDurationMs: number | undefined;
  rowsUpdatedAt: number;
  resetKey: string;
  enabled: boolean;
  slowQueryMs: number;
}) {
  const filtersKey = JSON.stringify(filters ?? []);
  const [startedFor, setStartedFor] = useState<string>();
  const [polledFilters, setPolledFilters] = useState(filtersKey);
  if (polledFilters !== filtersKey) {
    setPolledFilters(filtersKey);
    setStartedFor(undefined);
  }
  const latest = useInvocationSummary({
    filters,
    countMode: 'estimate',
    breakdownSampleSize,
    enabled: enabled && startedFor === filtersKey,
    scope: 'new-count-poll',
  });
  const latestIsNewer = latest.dataUpdatedAt > (shown?.updatedAt ?? 0);
  const lastQueryDurationMs = latestIsNewer
    ? latest.data?.queryDurationMs
    : shownQueryDurationMs;

  useBackoffPoll({
    resetKey: `${filtersKey}#${resetKey}#${rowsUpdatedAt}`,
    enabled,
    onPoll: () => {
      if (latest.isFetching) return;
      if (
        lastQueryDurationMs !== undefined &&
        lastQueryDurationMs > slowQueryMs
      ) {
        return;
      }
      if (startedFor === filtersKey) {
        latest.refresh();
      } else {
        setStartedFor(filtersKey);
      }
    },
  });

  const latestIsSettled =
    startedFor === filtersKey &&
    latest.data !== undefined &&
    !latest.isFetching &&
    !latest.isError &&
    !latest.isPlaceholderData &&
    !latest.byStage.some(
      ({ name }) =>
        latest.isBreakdownLoading(name) || latest.isBreakdownError(name),
    );
  if (!enabled || !latestIsSettled) return NO_NEW_INVOCATIONS;
  return getNewInvocationCounts(
    shown,
    {
      updatedAt: latest.dataUpdatedAt,
      matchingCount: latest.matchingCount,
      byStage: latest.byStage,
      byStatus: latest.byStatus,
      fullyCountedStages: latest.fullyCountedStages,
    },
    rowsUpdatedAt,
  );
}
