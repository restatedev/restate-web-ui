import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { components } from '@restate/data-access-admin-api-spec';
import {
  useBackoffPoll,
  useNewInvocationsPoller,
} from './useNewInvocationsPoller';

type Filter = components['schemas']['InvocationV2FilterItem'];

type StatusCount = { name: string; count: number; statuses: string[] };

const summary = vi.hoisted(() => ({
  enabled: [] as (boolean | undefined)[],
  refresh: vi.fn(),
  result: {} as Record<string, unknown>,
}));

vi.mock('./useInvocationSummary', () => ({
  useInvocationSummary: ({ enabled }: { enabled?: boolean }) => {
    summary.enabled.push(enabled);
    return {
      data: undefined,
      dataUpdatedAt: 0,
      isFetching: false,
      isError: false,
      isPlaceholderData: false,
      matchingCount: undefined,
      byStage: [],
      byStatus: [],
      queryDurationMs: 0,
      isBreakdownLoading: () => false,
      isBreakdownError: () => false,
      refresh: summary.refresh,
      ...summary.result,
    };
  },
}));

function counts(updatedAt: number, failed: number, ready: number) {
  const byStatus: StatusCount[] = [
    { name: 'failed', count: failed, statuses: ['failed'] },
    { name: 'ready', count: ready, statuses: ['ready'] },
  ];
  return {
    updatedAt,
    matchingCount: { count: failed + ready, isPartial: false },
    byStage: [
      {
        name: 'finished',
        count: failed,
        statuses: ['failed'],
        breakdownIsPartial: false,
        breakdownCoverage: 'full' as const,
      },
      {
        name: 'inbox',
        count: ready,
        statuses: ['ready'],
        breakdownIsPartial: false,
        breakdownCoverage: 'full' as const,
      },
    ],
    byStatus,
  };
}

function settledPoll(updatedAt: number, failed: number, ready: number) {
  const { matchingCount, byStage, byStatus } = counts(updatedAt, failed, ready);
  return {
    data: {},
    dataUpdatedAt: updatedAt,
    queryDurationMs: 10,
    matchingCount,
    byStage,
    byStatus,
  };
}

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => state,
  });
  document.dispatchEvent(new Event('visibilitychange'));
}

function renderPoll(resetKey = 'a', enabled = true) {
  const onPoll = vi.fn();
  const hook = renderHook(
    ({ resetKey, enabled }) => useBackoffPoll({ resetKey, enabled, onPoll }),
    { initialProps: { resetKey, enabled } },
  );
  return { onPoll, ...hook };
}

describe('useBackoffPoll', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setVisibility('visible');
  });
  afterEach(() => {
    vi.useRealTimers();
    setVisibility('visible');
  });

  it('polls after a minute and backs off by 1.2', () => {
    const { onPoll } = renderPoll();
    act(() => vi.advanceTimersByTime(59_999));
    expect(onPoll).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onPoll).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(71_999));
    expect(onPoll).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(1));
    expect(onPoll).toHaveBeenCalledTimes(2);
  });

  it('polls first after the given delay, then on the usual schedule', () => {
    const onPoll = vi.fn();
    renderHook(() =>
      useBackoffPoll({
        resetKey: 'a',
        enabled: true,
        firstDelayMs: 5_000,
        onPoll,
      }),
    );
    act(() => vi.advanceTimersByTime(5_000));
    expect(onPoll).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(59_999));
    expect(onPoll).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(1));
    expect(onPoll).toHaveBeenCalledTimes(2);
  });

  it('stops after 20 polls', () => {
    const { onPoll } = renderPoll();
    act(() => vi.advanceTimersByTime(24 * 60 * 60_000));
    expect(onPoll).toHaveBeenCalledTimes(20);
  });

  it('waits while the tab is hidden and polls once it is visible again', () => {
    const { onPoll } = renderPoll();
    setVisibility('hidden');
    act(() => vi.advanceTimersByTime(10 * 60_000));
    expect(onPoll).not.toHaveBeenCalled();
    act(() => setVisibility('visible'));
    expect(onPoll).toHaveBeenCalledTimes(1);
  });

  it('starts over from a minute when the reset key changes', () => {
    const { onPoll, rerender } = renderPoll();
    act(() => vi.advanceTimersByTime(60_000 + 72_000));
    expect(onPoll).toHaveBeenCalledTimes(2);
    rerender({ resetKey: 'b', enabled: true });
    act(() => vi.advanceTimersByTime(60_000));
    expect(onPoll).toHaveBeenCalledTimes(3);
  });

  it('does not poll while disabled', () => {
    const { onPoll } = renderPoll('a', false);
    act(() => vi.advanceTimersByTime(10 * 60_000));
    expect(onPoll).not.toHaveBeenCalled();
  });
});

describe('useNewInvocationsPoller', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    summary.enabled = [];
    summary.refresh = vi.fn();
    summary.result = {};
  });
  afterEach(() => vi.useRealTimers());

  function service(name: string): Filter[] {
    return [
      {
        field: 'target_service_name',
        type: 'STRING_LIST',
        operation: 'IN',
        value: [name],
      },
    ];
  }

  function renderPoller(
    props: Partial<Parameters<typeof useNewInvocationsPoller>[0]> = {},
  ) {
    return renderHook(
      (overrides: Partial<Parameters<typeof useNewInvocationsPoller>[0]>) =>
        useNewInvocationsPoller({
          filters: service('Payments'),
          breakdownSampleSize: 1000,
          shown: undefined,
          shownQueryDurationMs: undefined,
          shownIsRefreshing: false,
          shownFailed: false,
          rowsFetchStartedAt: 0,
          rowsUpdatedAt: 0,
          resetKey: 'complete',
          enabled: true,
          slowQueryMs: 5000,
          ...props,
          ...overrides,
        }),
      { initialProps: {} },
    );
  }

  it('waits for the first poll again when the filters return to ones it polled', () => {
    const { rerender } = renderPoller();
    const isPolling = () => summary.enabled.at(-1);
    expect(isPolling()).toBe(false);
    act(() => vi.advanceTimersByTime(60_000));
    expect(isPolling()).toBe(true);
    rerender({ filters: service('Thumbnail') });
    expect(isPolling()).toBe(false);
    rerender({ filters: service('Payments') });
    expect(isPolling()).toBe(false);
    summary.refresh.mockClear();
    act(() => vi.advanceTimersByTime(60_000));
    expect(isPolling()).toBe(true);
    expect(summary.refresh).toHaveBeenCalledTimes(1);
  });

  it('skips polls while the last count query was slow', () => {
    const { rerender } = renderPoller({ shownQueryDurationMs: 6_000 });
    act(() => vi.advanceTimersByTime(60_000));
    expect(summary.refresh).not.toHaveBeenCalled();
    expect(summary.enabled.at(-1)).toBe(false);

    rerender({ shownQueryDurationMs: 100 });
    act(() => vi.advanceTimersByTime(72_000));
    expect(summary.refresh).toHaveBeenCalledTimes(1);

    summary.result = { ...settledPoll(200_000, 1, 2), queryDurationMs: 6_000 };
    rerender({ shownQueryDurationMs: 100 });
    act(() => vi.advanceTimersByTime(86_400));
    expect(summary.refresh).toHaveBeenCalledTimes(1);
  });

  it('does not poll while the shown counts failed', () => {
    renderPoller({ shownFailed: true });
    act(() => vi.advanceTimersByTime(10 * 60_000));
    expect(summary.refresh).not.toHaveBeenCalled();
    expect(summary.enabled.at(-1)).toBe(false);
  });

  it('retries a failed poll once, then stops until the rows reload', () => {
    const { rerender } = renderPoller();
    act(() => vi.advanceTimersByTime(5_000));
    expect(summary.refresh).toHaveBeenCalledTimes(1);
    summary.result = { isError: true };
    rerender({});
    act(() => vi.advanceTimersByTime(60_000));
    expect(summary.refresh).toHaveBeenCalledTimes(2);
    act(() => vi.advanceTimersByTime(60 * 60_000));
    expect(summary.refresh).toHaveBeenCalledTimes(2);

    rerender({ rowsUpdatedAt: 2_000 });
    act(() => vi.advanceTimersByTime(5_000));
    expect(summary.refresh).toHaveBeenCalledTimes(3);
  });

  it('keeps polling when a failed poll succeeds on retry', () => {
    const { rerender } = renderPoller();
    act(() => vi.advanceTimersByTime(5_000));
    summary.result = { isError: true };
    rerender({});
    act(() => vi.advanceTimersByTime(60_000));
    expect(summary.refresh).toHaveBeenCalledTimes(2);
    summary.result = settledPoll(70_000, 1, 2);
    rerender({});
    act(() => vi.advanceTimersByTime(72_000));
    expect(summary.refresh).toHaveBeenCalledTimes(3);
    summary.result = { ...settledPoll(70_000, 1, 2), isError: true };
    rerender({});
    act(() => vi.advanceTimersByTime(86_400));
    expect(summary.refresh).toHaveBeenCalledTimes(4);
  });

  it('keeps showing the last poll while the next one runs', () => {
    const { result, rerender } = renderPoller({
      shown: counts(1_000, 1, 2),
      rowsFetchStartedAt: 900,
      rowsUpdatedAt: 1_100,
    });
    act(() => vi.advanceTimersByTime(60_000));
    summary.result = settledPoll(2_000, 3, 2);
    rerender({});
    expect(result.current.byStatus.get('failed')).toBe(2);
    summary.result = { ...settledPoll(2_000, 3, 2), isFetching: true };
    rerender({});
    expect(result.current.byStatus.get('failed')).toBe(2);
    expect(result.current.total).toBe(2);
  });

  it('takes its baseline soon after the rows load when the shown counts are older', () => {
    renderPoller({
      shown: counts(1_000, 1, 2),
      rowsFetchStartedAt: 1_500,
      rowsUpdatedAt: 1_600,
    });
    act(() => vi.advanceTimersByTime(5_000));
    expect(summary.refresh).toHaveBeenCalledTimes(1);
    expect(summary.enabled.at(-1)).toBe(true);
  });

  it('waits the usual minute while the shown counts are refreshing', () => {
    renderPoller({
      shown: undefined,
      shownIsRefreshing: true,
      rowsFetchStartedAt: 1_500,
      rowsUpdatedAt: 1_600,
    });
    act(() => vi.advanceTimersByTime(59_999));
    expect(summary.refresh).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(summary.refresh).toHaveBeenCalledTimes(1);
  });

  it('counts from the first poll when the shown counts are older than the rows', () => {
    const { result, rerender } = renderPoller({
      shown: counts(1_000, 1, 2),
      rowsFetchStartedAt: 1_500,
      rowsUpdatedAt: 1_600,
    });
    act(() => vi.advanceTimersByTime(60_000));
    summary.result = settledPoll(2_000, 4, 2);
    rerender({});
    expect(result.current.total).toBeUndefined();
    expect(result.current.byStatus.size).toBe(0);
    summary.result = settledPoll(3_000, 5, 2);
    rerender({});
    expect(result.current.total).toBe(1);
    expect(Object.fromEntries(result.current.byStatus)).toEqual({ failed: 1 });
  });
});
