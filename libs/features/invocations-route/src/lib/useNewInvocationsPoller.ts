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

type PollSnapshots = {
  key: string;
  base?: InvocationCountsSnapshot;
  last?: InvocationCountsSnapshot;
};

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
  rowsFetchStartedAt,
  rowsUpdatedAt,
  resetKey,
  enabled,
  slowQueryMs,
}: {
  filters: InvocationFilter[] | undefined;
  breakdownSampleSize: number;
  shown: InvocationCountsSnapshot | undefined;
  shownQueryDurationMs: number | undefined;
  rowsFetchStartedAt: number;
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

  const pollKey = `${filtersKey}#${resetKey}#${rowsUpdatedAt}`;
  useBackoffPoll({
    resetKey: pollKey,
    enabled,
    onPoll: () => {
      if (latest.isFetching) return;
      if (
        lastQueryDurationMs !== undefined &&
        lastQueryDurationMs > slowQueryMs
      ) {
        return;
      }
      if (startedFor !== filtersKey) setStartedFor(filtersKey);
      latest.refresh();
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

  const [polls, setPolls] = useState<PollSnapshots>({ key: pollKey });
  let next = polls.key === pollKey ? polls : { key: pollKey };
  if (!next.base && shown && shown.updatedAt >= rowsFetchStartedAt) {
    next = { ...next, base: shown };
  }
  if (
    latestIsSettled &&
    latest.dataUpdatedAt > rowsUpdatedAt &&
    latest.dataUpdatedAt > (next.last?.updatedAt ?? 0)
  ) {
    const snapshot: InvocationCountsSnapshot = {
      updatedAt: latest.dataUpdatedAt,
      matchingCount: latest.matchingCount,
      byStage: latest.byStage,
      byStatus: latest.byStatus,
      fullyCountedStages: latest.fullyCountedStages,
      stageCountsArePartial: Boolean(latest.data?.stageCountsArePartial),
    };
    next = { ...next, base: next.base ?? snapshot, last: snapshot };
  }
  if (next !== polls) setPolls(next);

  if (!enabled) return NO_NEW_INVOCATIONS;
  return getNewInvocationCounts(
    next.base,
    next.last,
    rowsUpdatedAt,
    latest.statusFilter,
  );
}
