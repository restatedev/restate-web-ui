import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { components } from '@restate/data-access-admin-api-spec';
import {
  useBackoffPoll,
  useNewInvocationsPoller,
} from './useNewInvocationsPoller';

type Filter = components['schemas']['InvocationV2FilterItem'];

const summary = vi.hoisted(() => ({
  enabled: [] as (boolean | undefined)[],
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
      fullyCountedStages: new Set(),
      isBreakdownLoading: () => false,
      isBreakdownError: () => false,
      refresh: () => undefined,
    };
  },
}));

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

  it('waits for the first poll again when the filters return to ones it polled', () => {
    const { rerender } = renderHook(
      ({ filters }) =>
        useNewInvocationsPoller({
          filters,
          breakdownSampleSize: 1000,
          shown: undefined,
          shownQueryDurationMs: undefined,
          rowsUpdatedAt: 0,
          resetKey: 'complete',
          enabled: true,
          slowQueryMs: 5000,
        }),
      { initialProps: { filters: service('Payments') } },
    );
    const isPolling = () => summary.enabled.at(-1);
    expect(isPolling()).toBe(false);
    act(() => vi.advanceTimersByTime(60_000));
    expect(isPolling()).toBe(true);
    rerender({ filters: service('Thumbnail') });
    expect(isPolling()).toBe(false);
    rerender({ filters: service('Payments') });
    expect(isPolling()).toBe(false);
    act(() => vi.advanceTimersByTime(60_000));
    expect(isPolling()).toBe(true);
  });
});
