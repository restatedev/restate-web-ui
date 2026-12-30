import { act, renderHook } from '@testing-library/react';
import {
  getHeadroomStepMs,
  getPresentationHeadroomMs,
  usePresentedNow,
} from './usePresentedNow';

describe('getHeadroomStepMs', () => {
  it('is half a pixel of the visible window', () => {
    expect(getHeadroomStepMs(60_000, 600)).toBe(50);
  });

  it('steps at most about 30 times a second', () => {
    expect(getHeadroomStepMs(6_000, 1_000)).toBe(33);
  });

  it('never steps while the timeline has no width', () => {
    expect(getHeadroomStepMs(60_000, 0)).toBe(Infinity);
    expect(getPresentationHeadroomMs(1_500, getHeadroomStepMs(60_000, 0))).toBe(
      0,
    );
  });
});

describe('getPresentationHeadroomMs', () => {
  it('follows the elapsed time without a step', () => {
    expect(getPresentationHeadroomMs(1_234, 0)).toBe(1_234);
  });

  it('stays within 0 and 2 s', () => {
    expect(getPresentationHeadroomMs(-50, 0)).toBe(0);
    expect(getPresentationHeadroomMs(5_000, 0)).toBe(2_000);
  });

  it('moves in whole steps', () => {
    expect(getPresentationHeadroomMs(0, 300)).toBe(0);
    expect(getPresentationHeadroomMs(300, 300)).toBe(300);
    expect(getPresentationHeadroomMs(1_999, 300)).toBe(1_800);
    expect(getPresentationHeadroomMs(9_000, 300)).toBe(1_800);
  });

  it('stays at 0 until the first step', () => {
    expect(getPresentationHeadroomMs(299, 300)).toBe(0);
    expect(getPresentationHeadroomMs(9_000, 4_000)).toBe(0);
  });
});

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
      ({ nowMs, rangeKey }: { nowMs: number; rangeKey?: string }) => {
        renders++;
        return usePresentedNow({
          authoritativeNowMs: nowMs,
          shouldAdvance: true,
          headroomStepMsRef,
          rangeKey,
        });
      },
      {
        initialProps: { nowMs: 10_000 } as { nowMs: number; rangeKey?: string },
      },
    );
    return { ...view, renders: () => renders };
  }

  it('moves now in steps and renders only when a step is reached', () => {
    const { result, renders } = renderPresentedNow(500);
    expect(result.current).toBe(10_000);

    act(() => vi.advanceTimersByTime(600));
    expect(result.current).toBe(10_500);

    const rendersAtFirstStep = renders();
    act(() => vi.advanceTimersByTime(300));
    expect(result.current).toBe(10_500);
    expect(renders()).toBe(rendersAtFirstStep);

    act(() => vi.advanceTimersByTime(5_000));
    expect(result.current).toBe(12_000);
  });

  it('counts on from each refresh without adding the time before it', () => {
    const { result, rerender } = renderPresentedNow(500);
    act(() => vi.advanceTimersByTime(1_200));
    expect(result.current).toBe(11_000);

    rerender({ nowMs: 14_000 });
    expect(result.current).toBe(14_000);

    act(() => vi.advanceTimersByTime(600));
    expect(result.current).toBe(14_500);
  });

  it('never moves now back at a refresh', () => {
    const { result, rerender } = renderPresentedNow(500);
    act(() => vi.advanceTimersByTime(1_200));
    rerender({ nowMs: 10_800 });
    expect(result.current).toBe(11_000);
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
