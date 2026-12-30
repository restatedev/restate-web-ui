import { act, renderHook } from '@testing-library/react';
import { useTimelineZoom } from './useTimelineZoom';

const START = 1_000_000;
const HOUR_MS = 3_600_000;

type ZoomProps = { rangeEndMs: number; rangeKey?: string };

function renderZoom(isComplete: boolean) {
  return renderHook(
    ({ rangeEndMs, rangeKey }: ZoomProps) =>
      useTimelineZoom({
        rangeStartMs: START,
        rangeEndMs,
        nowMs: rangeEndMs,
        isComplete,
        isStreaming: !isComplete,
        containerWidthPx: 1_000,
        rangeKey,
      }),
    { initialProps: { rangeEndMs: START + 1_400 } as ZoomProps },
  );
}

describe('useTimelineZoom', () => {
  it('shrinks a finished timeline back when its range gets shorter', () => {
    const { rerender, result } = renderZoom(true);

    rerender({ rangeEndMs: START + HOUR_MS });
    expect(result.current.observedRangeDurationMs).toBe(HOUR_MS);

    rerender({ rangeEndMs: START + 1_400 });
    expect(result.current.observedRangeDurationMs).toBe(1_400);
    expect(result.current.visibleWindowEndMs).toBe(START + 1_400);
  });

  it('drops a zoom window that ends past the shorter range', () => {
    const { rerender, result } = renderZoom(true);

    rerender({ rangeEndMs: START + HOUR_MS });
    act(() => {
      result.current.setVisibleWindow(START + 30 * 60_000, START + 40 * 60_000);
    });
    expect(result.current.visibleWindowStartMs).toBe(START + 30 * 60_000);

    rerender({ rangeEndMs: START + 1_400 });
    expect(result.current.visibleWindowStartMs).toBe(START);
    expect(result.current.visibleWindowEndMs).toBe(START + 1_400);
  });

  it('keeps a zoom window that still fits the shorter range', () => {
    const { rerender, result } = renderZoom(true);

    rerender({ rangeEndMs: START + HOUR_MS });
    act(() => {
      result.current.setVisibleWindow(START + 200, START + 1_000);
    });

    rerender({ rangeEndMs: START + 1_400 });
    expect(result.current.visibleWindowStartMs).toBe(START + 200);
    expect(result.current.visibleWindowEndMs).toBe(START + 1_000);
  });

  it('never shrinks a live timeline', () => {
    const { rerender, result } = renderZoom(false);

    rerender({ rangeEndMs: START + HOUR_MS });
    rerender({ rangeEndMs: START + 1_400 });
    expect(result.current.observedRangeDurationMs).toBe(HOUR_MS);
  });

  it('shrinks a live timeline once when its range key changes', () => {
    const { rerender, result } = renderZoom(false);

    rerender({ rangeEndMs: START + HOUR_MS, rangeKey: 'a' });
    rerender({ rangeEndMs: START + 1_400, rangeKey: 'b' });
    expect(result.current.observedRangeDurationMs).toBe(1_400);

    rerender({ rangeEndMs: START + 1_200, rangeKey: 'b' });
    expect(result.current.observedRangeDurationMs).toBe(1_400);
  });

  it('fits a short timeline once a wait in it is folded', () => {
    const { result } = renderHook(() =>
      useTimelineZoom({
        rangeStartMs: START,
        rangeEndMs: START + 1_400,
        nowMs: START + 1_400,
        isComplete: false,
        isStreaming: true,
        containerWidthPx: 1_000,
        isFolded: true,
      }),
    );
    expect(result.current.visibleWindowEndMs).toBe(START + 1_400);
    expect(renderZoom(false).result.current.visibleWindowEndMs).toBe(
      START + 3_000,
    );
  });

  it('moves a zoom window without pinning it to the live edge', () => {
    const { rerender, result } = renderZoom(false);

    rerender({ rangeEndMs: START + HOUR_MS });
    act(() => {
      result.current.setVisibleWindow(START + 50 * 60_000, START + HOUR_MS);
    });
    expect(result.current.isStickyToLatestEdge).toBe(false);

    act(() => {
      result.current.moveVisibleWindow(
        START + 50 * 60_000 + 1_000,
        START + HOUR_MS + 1_000,
      );
    });
    expect(result.current.isStickyToLatestEdge).toBe(false);
    expect(result.current.visibleWindowStartMs).toBe(
      START + 50 * 60_000 + 1_000,
    );
  });
});
