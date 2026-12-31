import { act, renderHook } from '@testing-library/react';
import { getHeadroomStepMs, usePresentedNow } from './usePresentedNow';

describe('getHeadroomStepMs', () => {
  it('is half a pixel of the visible window', () => {
    expect(getHeadroomStepMs(60_000, 600)).toBe(50);
  });

  it('steps at most about 30 times a second', () => {
    expect(getHeadroomStepMs(6_000, 1_000)).toBe(33);
  });

  it('never steps while the timeline has no width', () => {
    expect(getHeadroomStepMs(60_000, 0)).toBe(Infinity);
  });
});

type PresentedNowProps = {
  nowMs: number;
  rangeKey?: string;
  isLive?: boolean;
};

describe('usePresentedNow', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['Date', 'requestAnimationFrame', 'cancelAnimationFrame'],
      now: 0,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function renderPresentedNow(stepMs: number) {
    let renders = 0;
    const headroomStepMsRef = { current: stepMs };
    const view = renderHook(
      ({ nowMs, rangeKey, isLive = true }: PresentedNowProps) => {
        renders++;
        return usePresentedNow({
          authoritativeNowMs: nowMs,
          shouldAdvance: isLive,
          headroomStepMsRef,
          rangeKey,
        });
      },
      {
        initialProps: { nowMs: 10_000 } as PresentedNowProps,
      },
    );
    return { ...view, renders: () => renders };
  }

  it('moves now in steps and renders only when a step is reached', () => {
    const { result, renders } = renderPresentedNow(500);
    expect(result.current).toBe(10_000);

    act(() => vi.advanceTimersByTime(400));
    expect(result.current).toBe(10_000);

    act(() => vi.advanceTimersByTime(200));
    const firstStep = result.current;
    expect(firstStep).toBeGreaterThanOrEqual(10_500);
    expect(firstStep).toBeLessThan(10_600);

    const rendersAtFirstStep = renders();
    act(() => vi.advanceTimersByTime(300));
    expect(result.current).toBe(firstStep);
    expect(renders()).toBe(rendersAtFirstStep);
  });

  it('stops 2 s after a refresh', () => {
    const { result } = renderPresentedNow(33);
    act(() => vi.advanceTimersByTime(9_000));
    expect(result.current).toBeGreaterThan(11_960);
    expect(result.current).toBeLessThanOrEqual(12_000);
  });

  it('shows whole milliseconds with a fractional step', () => {
    const { result } = renderPresentedNow(37.5);
    act(() => vi.advanceTimersByTime(700));
    expect(result.current).toBeGreaterThan(10_600);
    expect(Number.isInteger(result.current)).toBe(true);
  });

  it('counts on from each refresh without adding the time before it', () => {
    const { result, rerender } = renderPresentedNow(500);
    act(() => vi.advanceTimersByTime(1_200));
    expect(result.current).toBeGreaterThanOrEqual(11_000);

    rerender({ nowMs: 14_000 });
    expect(result.current).toBe(14_000);

    act(() => vi.advanceTimersByTime(600));
    expect(result.current).toBeGreaterThanOrEqual(14_500);
    expect(result.current).toBeLessThan(14_600);
  });

  it('never moves now back at a refresh or when live is switched off', () => {
    const { result, rerender } = renderPresentedNow(500);
    act(() => vi.advanceTimersByTime(1_200));
    const shown = result.current;
    expect(shown).toBeGreaterThanOrEqual(11_000);

    rerender({ nowMs: 10_800 });
    expect(result.current).toBe(shown);

    rerender({ nowMs: 10_800, isLive: false });
    act(() => vi.advanceTimersByTime(3_000));
    expect(result.current).toBe(shown);
  });

  it('is never more than 2 s after the last refresh', () => {
    const { result, rerender } = renderPresentedNow(500);
    rerender({ nowMs: 40_000, isLive: false });
    expect(result.current).toBe(40_000);

    rerender({ nowMs: 10_000, isLive: false });
    expect(result.current).toBe(12_000);
  });

  it('moves now back once when the range key changes', () => {
    const { result, rerender } = renderPresentedNow(500);
    rerender({ nowMs: 60_000 });
    expect(result.current).toBe(60_000);

    rerender({ nowMs: 12_000, rangeKey: 'collapsed' });
    expect(result.current).toBe(12_000);

    rerender({ nowMs: 11_000, rangeKey: 'collapsed' });
    expect(result.current).toBe(12_000);
  });
});
