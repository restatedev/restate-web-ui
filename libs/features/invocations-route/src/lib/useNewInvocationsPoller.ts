import { useEffect, useRef, useState } from 'react';
import type { components } from '@restate/data-access-admin-api-spec';
import {
  getNewCountPollDelay,
  NEW_COUNT_BASE_POLL_DELAY_MS,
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
  firstDelayMs,
  onPoll,
}: {
  resetKey: string;
  enabled: boolean;
  firstDelayMs?: number;
  onPoll: (attempt: number) => void;
}) {
  const onPollRef = useRef(onPoll);
  const firstDelayRef = useRef(firstDelayMs);
  useEffect(() => {
    onPollRef.current = onPoll;
    firstDelayRef.current = firstDelayMs;
  });

  useEffect(() => {
    if (!enabled) return;
    let attempt = 0;
    let isDue = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const firstDelay = firstDelayRef.current;
    const getDelay = () => {
      if (firstDelay === undefined) return getNewCountPollDelay(attempt);
      return attempt === 0 ? firstDelay : getNewCountPollDelay(attempt - 1);
    };
    const schedule = () => {
      if (attempt >= NEW_COUNT_POLL_MAX_ATTEMPTS) return;
      timer = setTimeout(poll, getDelay());
    };
    const poll = () => {
      if (document.visibilityState === 'hidden') {
        isDue = true;
        return;
      }
      attempt += 1;
      onPollRef.current(attempt);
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
  shownIsRefreshing,
  shownFailed,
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
  shownIsRefreshing: boolean;
  shownFailed: boolean;
  rowsFetchStartedAt: number;
  rowsUpdatedAt: number;
  resetKey: string;
  enabled: boolean;
  slowQueryMs: number;
}) {
  const isPolling = enabled && !shownFailed;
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
    enabled: isPolling && startedFor === filtersKey,
    scope: 'new-count-poll',
    fetchOnlyOnRefresh: true,
  });
  const latestIsNewer = latest.dataUpdatedAt > (shown?.updatedAt ?? 0);
  const lastQueryDurationMs = latestIsNewer
    ? latest.queryDurationMs
    : shownQueryDurationMs;

  const pollKey = `${filtersKey}#${resetKey}#${rowsUpdatedAt}`;
  const latestFailed =
    latest.isError ||
    latest.byStage.some(({ name }) => latest.isBreakdownError(name));
  const latestIsSettled =
    startedFor === filtersKey &&
    latest.data !== undefined &&
    !latest.isFetching &&
    !latestFailed &&
    !latest.isPlaceholderData &&
    !latest.byStage.some(({ name }) => latest.isBreakdownLoading(name));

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
      stageCountsArePartial: Boolean(latest.data?.stageCountsArePartial),
    };
    next = { ...next, base: next.base ?? snapshot, last: snapshot };
  }
  if (next !== polls) setPolls(next);

  const failedPolls = useRef({ key: pollKey, count: 0 });
  useBackoffPoll({
    resetKey: pollKey,
    enabled: isPolling,
    firstDelayMs:
      next.base || shownIsRefreshing ? undefined : NEW_COUNT_BASE_POLL_DELAY_MS,
    onPoll: (attempt) => {
      if (latest.isFetching) return;
      const failures =
        failedPolls.current.key === pollKey ? failedPolls.current.count : 0;
      const lastPollFailed = attempt > 1 && latestFailed;
      if (lastPollFailed && failures > 0) return;
      failedPolls.current = {
        key: pollKey,
        count: lastPollFailed ? failures + 1 : 0,
      };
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

  if (!isPolling) return NO_NEW_INVOCATIONS;
  return getNewInvocationCounts(
    next.base,
    next.last,
    rowsUpdatedAt,
    latest.statusFilter,
  );
}
