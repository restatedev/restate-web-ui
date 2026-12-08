import { describe, expect, it } from 'vitest';
import { buildTimelineWarp, LINEAR_WARP } from './timelineWarp';

const SECOND = 1_000;
const MINUTE = 60 * SECOND;

const points = (...times: number[]) =>
  times.map((time) => ({ start: time, end: time }));

describe('buildTimelineWarp', () => {
  it('keeps a busy journal linear', () => {
    const warp = buildTimelineWarp({
      activity: points(0, 500, 1_000, 1_500, 2_000),
      rangeStart: 0,
      widthPx: 800,
    });
    expect(warp).toBe(LINEAR_WARP);
  });

  it('collapses a long sleep between two bursts', () => {
    const warp = buildTimelineWarp({
      activity: points(0, 300, 600, 20 * MINUTE, 20 * MINUTE + 400),
      rangeStart: 0,
      widthPx: 800,
    });
    expect(warp.gaps).toHaveLength(1);
    const [gap] = warp.gaps;
    expect(gap).toMatchObject({
      start: 600,
      end: 20 * MINUTE,
      isOpen: false,
      isExpanded: false,
    });
    expect(gap!.timelineEnd - gap!.timelineStart).toBeLessThan(SECOND);
    expect(warp.toTimeline(300)).toBe(300);
    expect(
      warp.toTimeline(20 * MINUTE + 400) - warp.toTimeline(20 * MINUTE),
    ).toBe(400);
  });

  it('maps real time and timeline time both ways', () => {
    const warp = buildTimelineWarp({
      activity: points(0, 600, 5 * MINUTE, 5 * MINUTE + 600, 30 * MINUTE),
      rangeStart: 0,
      widthPx: 800,
    });
    expect(warp.gaps.length).toBeGreaterThan(0);
    for (const time of [0, 300, 2 * MINUTE, 5 * MINUTE + 300, 29 * MINUTE]) {
      expect(warp.toTime(warp.toTimeline(time))).toBeCloseTo(time, 3);
    }
  });

  it('keeps a long run wide', () => {
    const warp = buildTimelineWarp({
      activity: [{ start: 0, end: 10 * MINUTE }, ...points(10 * MINUTE + 200)],
      rangeStart: 0,
      widthPx: 800,
    });
    expect(warp).toBe(LINEAR_WARP);
  });

  it('collapses a wait that is still going on', () => {
    const warp = buildTimelineWarp({
      activity: points(0, 400, 800),
      rangeStart: 0,
      openUntil: 2 * 60 * MINUTE,
      widthPx: 800,
    });
    expect(warp.gaps).toHaveLength(1);
    expect(warp.gaps[0]).toMatchObject({ start: 800, isOpen: true });
  });

  it('shows an expanded gap at its real length', () => {
    const activity = points(0, 600, 20 * MINUTE, 20 * MINUTE + 400);
    const collapsed = buildTimelineWarp({
      activity,
      rangeStart: 0,
      widthPx: 800,
    });
    const expanded = buildTimelineWarp({
      activity,
      rangeStart: 0,
      widthPx: 800,
      expandedGapStarts: new Set([collapsed.gaps[0]!.start]),
    });
    expect(expanded.gaps[0]).toMatchObject({ isExpanded: true });
    expect(expanded.toTimeline(20 * MINUTE)).toBe(20 * MINUTE);
  });

  it('gives longer waits wider breaks with the log width', () => {
    const warp = buildTimelineWarp({
      activity: points(0, 500, 30 * SECOND, 30 * SECOND + 500, 60 * MINUTE),
      rangeStart: 0,
      widthPx: 800,
    });
    expect(warp.gaps).toHaveLength(2);
    const [short, long] = warp.gaps.map(
      (gap) => gap.timelineEnd - gap.timelineStart,
    );
    expect(long!).toBeGreaterThan(short!);
  });

  it('handles many points without recursion limits', () => {
    const activity = Array.from({ length: 200_000 }, (_, index) => ({
      start: index * 10,
      end: index * 10,
    }));
    expect(() =>
      buildTimelineWarp({
        activity,
        rangeStart: 0,
        widthPx: 800,
      }),
    ).not.toThrow();
  });
});
