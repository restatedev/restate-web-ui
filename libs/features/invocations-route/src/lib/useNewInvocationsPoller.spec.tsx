import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useBackoffPoll } from './useNewInvocationsPoller';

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
