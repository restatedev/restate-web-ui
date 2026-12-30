import { renderHook } from '@testing-library/react';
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
    expect(renderNow({ isNowPaused: true })).toBe(12_000);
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
        isNowPaused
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
