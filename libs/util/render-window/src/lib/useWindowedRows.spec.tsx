import { act, renderHook } from '@testing-library/react';
import { useWindowedRows } from './useWindowedRows';

const options = {
  overscan: 5,
  scrollAhead: 12,
  idleRowsAbove: 20,
  idleRowsBelow: 20,
  step: 3,
  maxGrowth: 8,
  idleStep: 10,
};
const estimateSize = () => 36;
const persistedIndexes = [2];
function setup(maxNewRows?: number) {
  return renderHook(() =>
    useWindowedRows({
      count: 100000,
      estimateSize,
      options,
      lead: 8,
      maxNewRows,
      persistedIndexes,
    }),
  );
}

describe('useWindowedRows', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('scrollY', 0);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  function jump(index: number) {
    act(() => {
      vi.stubGlobal('scrollY', index * 36);
      window.dispatchEvent(new Event('scroll'));
    });
  }
  it('covers distant jumps immediately and keeps persisted rows without duplication', () => {
    const { result } = setup();
    jump(70000);
    const indices = result.current.getVirtualItems().map((item) => item.index);
    expect(indices).toContain(70000);
    expect(indices[0]).toBe(2);
    expect(indices.at(-1)).toBeGreaterThanOrEqual(
      70000 + Math.floor(window.innerHeight / 36),
    );
    jump(0);
    expect(
      result.current.getVirtualItems().filter((item) => item.index === 2),
    ).toHaveLength(1);
  });
  it.each([false, true])(
    'applies a batch of size changes in one pass with isScrolling=%s',
    (scrolling) => {
      let calls = 0;
      const getItemKey = (index: number) => {
        calls++;
        return index;
      };
      const { result } = renderHook(() =>
        useWindowedRows({
          count: 100000,
          getItemKey,
          estimateSize,
          options,
          lead: 8,
          recycle: true,
        }),
      );
      if (scrolling) jump(100);
      const first = scrolling ? 102 : 2;
      expect(result.current.isScrolling).toBe(scrolling);
      calls = 0;
      act(() => {
        for (let i = first; i < first + 20; i++)
          result.current.resizeItem(i, 39);
      });
      const items = result.current.getVirtualItems();
      expect(items.find((item) => item.index === first + 1)?.start).toBe(
        first * 36 + 39,
      );
      expect(result.current.getTotalSize()).toBe(100000 * 36 + 20 * 3);
      expect(calls).toBeLessThan(110000);
    },
  );

  it('restores a full batch after a distant jump in a recycled journal', () => {
    const { result } = renderHook(() =>
      useWindowedRows({
        count: 100000,
        estimateSize,
        options,
        lead: 8,
        batch: 4,
        recycle: true,
      }),
    );
    jump(70000);
    jump(70001);
    const first = result.current.getVirtualItems();
    expect(first.some((item) => item.index === 70000)).toBe(true);
    jump(70002);
    expect(result.current.getVirtualItems()).toBe(first);
  });

  it('catches up to the latest jump after a budgeted fast scroll stops', () => {
    const { result } = setup(2);
    jump(50000);
    act(() => vi.advanceTimersByTime(20));
    jump(51000);
    const visible = () =>
      result.current.getVirtualItems().some((row) => row.index === 51000);
    act(() => vi.advanceTimersByTime(25));
    expect(visible()).toBe(false);
    act(() => vi.advanceTimersByTime(20));
    expect(visible()).toBe(true);
  });
});
