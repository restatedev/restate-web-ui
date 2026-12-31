import { act, renderHook } from '@testing-library/react';
import type { ComponentProps } from 'react';
import {
  TimelineEngineProvider,
  useTimelineEngineContext,
} from './TimelineEngineContext';

function renderNow(
  props: Partial<ComponentProps<typeof TimelineEngineProvider>>,
) {
  return renderHook(() => useTimelineEngineContext(), {
    wrapper: ({ children }) => (
      <TimelineEngineProvider
        actualStart={0}
        actualEnd={20_000}
        authoritativeNowMs={12_000}
        areAllCompleted={false}
        isLiveEnabled
        containerWidthPx={600}
        {...props}
      >
        {children}
      </TimelineEngineProvider>
    ),
  }).result.current.nowMs;
}

describe('now on a timeline that ends in the future', () => {
  it('is the time of the last refresh while live', () => {
    expect(renderNow({})).toBe(12_000);
  });

  it('stays there while an idle time is folded or live is off', () => {
    expect(renderNow({ isFolded: true })).toBe(12_000);
    expect(renderNow({ isLiveEnabled: false })).toBe(12_000);
  });

  it('is the end once everything has completed', () => {
    expect(renderNow({ areAllCompleted: true })).toBe(20_000);
  });
});

it('keeps the whole folded timeline in view when an entry is ahead of now', () => {
  let actualEnd = 12_000;
  const { result, rerender } = renderHook(() => useTimelineEngineContext(), {
    wrapper: ({ children }) => (
      <TimelineEngineProvider
        actualStart={0}
        actualEnd={actualEnd}
        authoritativeNowMs={12_000}
        areAllCompleted={false}
        isLiveEnabled
        isFolded
        containerWidthPx={600}
      >
        {children}
      </TimelineEngineProvider>
    ),
  });
  expect(result.current.viewportStart).toBe(0);
  actualEnd = 15_000;
  rerender();
  expect(result.current.viewportStart).toBe(0);
  expect(result.current.viewportEnd).toBe(15_000);
});

describe('the live edge between two refreshes', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['Date', 'requestAnimationFrame', 'cancelAnimationFrame'],
      now: 0,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function renderEngine(actualEnd: number, isFolded = false) {
    return renderHook(() => useTimelineEngineContext(), {
      wrapper: ({ children }) => (
        <TimelineEngineProvider
          actualStart={0}
          actualEnd={actualEnd}
          authoritativeNowMs={40_000}
          areAllCompleted={false}
          isLiveEnabled
          isFolded={isFolded}
          containerWidthPx={600}
        >
          {children}
        </TimelineEngineProvider>
      ),
    }).result;
  }

  it('moves now and the end of the timeline together', () => {
    const result = renderEngine(40_000);
    act(() => vi.advanceTimersByTime(1_500));
    expect(result.current.nowMs).toBeGreaterThan(41_000);
    expect(result.current.viewportEnd).toBe(result.current.nowMs);
    expect(result.current.coordinateEnd).toBe(result.current.nowMs);
  });

  it('keeps now at the same place when a planned time is far ahead', () => {
    const result = renderEngine(100_000);
    const getOffset = () => result.current.nowMs - result.current.viewportStart;
    const offset = getOffset();
    act(() => vi.advanceTimersByTime(1_500));
    expect(result.current.isNowAdvancing).toBe(true);
    expect(result.current.nowMs).toBeGreaterThan(41_000);
    expect(getOffset()).toBe(offset);
  });

  it('moves only at a refresh while a wait is folded', () => {
    const result = renderEngine(40_000, true);
    act(() => vi.advanceTimersByTime(1_500));
    expect(result.current.isNowAdvancing).toBe(false);
    expect(result.current.nowMs).toBe(40_000);
    expect(result.current.viewportEnd).toBe(40_000);
  });

  it('moves now towards a planned time without moving that time', () => {
    const result = renderEngine(50_000);
    act(() => vi.advanceTimersByTime(1_500));
    expect(result.current.nowMs).toBeGreaterThan(41_000);
    expect(result.current.viewportEnd).toBe(50_000);
  });
});
