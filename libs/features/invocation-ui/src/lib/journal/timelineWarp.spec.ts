import { describe, expect, it } from 'vitest';
import {
  buildTimelineWarp,
  LINEAR_WARP,
  type TimelineWarp,
} from './timelineWarp';

const SECOND = 1_000;
const MINUTE = 60 * SECOND;

const points = (...times: number[]) =>
  times.map((time) => ({ start: time, end: time }));

const retries = (...times: number[]) =>
  times.map((time) => ({ start: time, end: time, isRetry: true }));

const busy = (from: number, seconds: number) =>
  Array.from({ length: seconds }, (_, index) => ({
    start: from + index * SECOND,
    end: from + index * SECOND + 900,
  }));

const withPauses = (...pauses: number[]) => {
  const activity = [];
  let time = 0;
  for (const pause of pauses) {
    activity.push(...points(time, time + 400));
    time += 400 + pause;
  }
  activity.push(...points(time, time + 400));
  return { activity, end: time + 400 };
};

const breakWidthsPx = (warp: TimelineWarp, end: number, widthPx: number) => {
  const span = warp.toTimeline(end) - warp.toTimeline(0);
  return warp.gaps.map(
    (gap) => ((gap.timelineEnd - gap.timelineStart) / span) * widthPx,
  );
};

const foldIds = (warp: TimelineWarp) => warp.gaps.map((gap) => gap.id);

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
    expect(gap).toMatchObject({ id: 600, isOpen: false, isExpanded: false });
    expect(gap!.timelineEnd - gap!.timelineStart).toBeLessThan(SECOND);
    expect(warp.toTimeline(300)).toBe(300);
    expect(
      warp.toTimeline(20 * MINUTE + 400) - warp.toTimeline(20 * MINUTE),
    ).toBeCloseTo(400, 6);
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
    expect(warp.gaps[0]).toMatchObject({ id: 800, isOpen: true });
  });

  it.each([
    ['queued', { activity: points(0), openUntil: 3 * 24 * 60 * MINUTE }],
    [
      'sleeping between instant steps',
      { activity: points(0, 20 * MINUTE, 40 * MINUTE) },
    ],
  ])('keeps the timeline linear with nothing to show besides %s', (_, args) => {
    const warp = buildTimelineWarp({ ...args, rangeStart: 0, widthPx: 800 });
    expect(warp).toBe(LINEAR_WARP);
  });

  it('collapses a long queue before a short run', () => {
    const queued = 3 * 24 * 60 * MINUTE;
    const warp = buildTimelineWarp({
      activity: [...points(0), { start: queued, end: queued + 2 }],
      rangeStart: 0,
      widthPx: 800,
    });
    expect(warp.gaps).toHaveLength(1);
    expect(warp.toTimeline(queued + 2) - warp.toTimeline(queued)).toBe(2);
  });

  it('leaves a bit of the wait visible on both sides of its fold', () => {
    const wait = { start: 600, end: 20 * MINUTE };
    const warp = buildTimelineWarp({
      activity: points(0, 300, wait.start, wait.end, wait.end + 400),
      rangeStart: 0,
      widthPx: 800,
    });
    const [gap] = warp.gaps;
    const span = warp.toTimeline(wait.end + 400);
    const toPx = (time: number) => (warp.toTimeline(time) / span) * 800;
    expect(toPx(gap!.start) - toPx(wait.start)).toBeCloseTo(26, 0);
    expect(toPx(wait.end) - toPx(gap!.end)).toBeCloseTo(26, 0);
    expect(gap!.length).toBe(wait.end - wait.start);
  });

  it('folds the longest waits first and stops once the steps are readable', () => {
    const openUntil = 16_500 + 20 * MINUTE;
    const warp = buildTimelineWarp({
      activity: [0, 9_500, 16_000].map((start) => ({
        start,
        end: start + 500,
      })),
      rangeStart: 0,
      openUntil,
      widthPx: 800,
    });
    expect(foldIds(warp)).toEqual([16_500]);
  });

  it('folds a much shorter pause too while the steps are not readable', () => {
    const warp = buildTimelineWarp({
      activity: points(0, 500, 30 * SECOND, 30 * SECOND + 500),
      rangeStart: 0,
      openUntil: 3 * 24 * 60 * MINUTE,
      widthPx: 800,
    });
    expect(foldIds(warp)).toEqual([500, 30 * SECOND + 500]);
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
      expandedGapStarts: new Set(foldIds(collapsed)),
    });
    expect(expanded.gaps[0]).toMatchObject({ isExpanded: true });
    expect(expanded.toTimeline(20 * MINUTE)).toBe(20 * MINUTE);
  });

  it.each([
    ['one long pause', [...busy(0, 15), ...busy(35 * SECOND, 15)]],
    [
      'a loop of polls',
      Array.from({ length: 10 }, (_, index) =>
        busy(index * 6 * SECOND, 1),
      ).flat(),
    ],
  ])('keeps %s linear next to readable steps', (_, activity) => {
    const warp = buildTimelineWarp({ activity, rangeStart: 0, widthPx: 1200 });
    expect(warp).toBe(LINEAR_WARP);
  });

  it.each([
    [30, 600],
    [40, 800],
    [40, 350],
  ])('folds a loop of %i short polls at %i px', (polls, widthPx) => {
    const { activity } = withPauses(
      ...Array.from({ length: polls }, () => MINUTE),
    );
    const warp = buildTimelineWarp({ activity, rangeStart: 0, widthPx });
    expect(warp.gaps).toHaveLength(polls);
  });

  it('folds the current wait of a long loop of polls too', () => {
    const activity = Array.from({ length: 31 }, (_, index) => ({
      start: index * MINUTE,
      end: index * MINUTE + 100,
    }));
    const lastEnd = 30 * MINUTE + 100;
    const openUntil = lastEnd + 40 * SECOND;
    const warp = buildTimelineWarp({
      activity,
      rangeStart: 0,
      openUntil,
      widthPx: 800,
    });
    const stepPx = (warp.toTimeline(100) / warp.toTimeline(openUntil)) * 800;
    expect(foldIds(warp).at(-1)).toBe(lastEnd);
    expect(stepPx).toBeGreaterThan(8);
  });

  it.each([2, 4, 11])(
    'keeps the steps of a live loop about as wide during the wait after %i polls',
    (polls) => {
      const poll = 1.2 * SECOND;
      const loop = poll + MINUTE;
      const stepsPx = [15, 30, 45, 59].map((waited) => {
        const openUntil = (polls - 1) * loop + poll + waited * SECOND;
        const activity = Array.from({ length: polls }, (_, index) => ({
          start: index * loop,
          end: index * loop + poll,
        }));
        const warp = buildTimelineWarp({
          activity,
          rangeStart: 0,
          openUntil,
          widthPx: 600,
        });
        return (warp.toTimeline(poll) / warp.toTimeline(openUntil)) * 600;
      });
      expect(Math.max(...stepsPx) / Math.min(...stepsPx)).toBeLessThan(1.2);
    },
  );

  it('keeps short polls visible when the pause between them doubles', () => {
    const pauses = [1, 2, 4, 8, 16, 32, 64, 128, 256, 300];
    const activity: { start: number; end: number }[] = [];
    let time = 0;
    for (const pause of pauses) {
      activity.push({ start: time, end: time + 150 });
      time += 150 + pause * SECOND;
    }
    activity.push({ start: time, end: time + 1_500 });
    const warp = buildTimelineWarp({ activity, rangeStart: 0, widthPx: 600 });
    const pollPx = (warp.toTimeline(150) / warp.toTimeline(time + 1_500)) * 600;
    expect(pollPx).toBeGreaterThan(8);
  });

  it('counts the room that the folds take when it checks the steps', () => {
    const waits = [14 * 24 * 60, 0.67, 3 * 24 * 60, 6, 30 * 24 * 60, 120, 0.33];
    const activity: { start: number; end: number }[] = [];
    let time = 0;
    for (const wait of waits) {
      activity.push({ start: time, end: time + 600 });
      time += 600 + wait * MINUTE;
    }
    activity.push({ start: time, end: time + 600 });
    for (const widthPx of [500, 640, 800]) {
      const warp = buildTimelineWarp({ activity, rangeStart: 0, widthPx });
      const stepPx =
        (warp.toTimeline(600) / warp.toTimeline(time + 600)) * widthPx;
      expect(stepPx).toBeGreaterThan(16);
    }
  });

  it('folds a wait between a short step and a long one', () => {
    const end = 5 * MINUTE + 5_200;
    const warp = buildTimelineWarp({
      activity: [
        { start: 0, end: 200 },
        { start: 5 * MINUTE + 200, end },
      ],
      rangeStart: 0,
      widthPx: 1200,
    });
    expect(warp.gaps).toHaveLength(1);
    expect(
      (warp.toTimeline(200) / warp.toTimeline(end)) * 1200,
    ).toBeGreaterThan(16);
  });

  it('keeps a finished wait folded while an agent runs on', () => {
    const steps = [
      12, 1.5, 6, 0.4, 20, 3, 9, 0.8, 15, 2.2, 7, 0.3, 18, 3.6, 5, 1.1,
    ];
    const waitStart = 70 * SECOND;
    const waitEnd = waitStart + 3 * MINUTE;
    const activity: { start: number; end: number }[] = [];
    let time = 0;
    for (const seconds of steps) {
      if (time > waitStart && time < waitEnd) {
        time = waitEnd;
      }
      activity.push({ start: time, end: time + seconds * SECOND });
      time += seconds * SECOND + 10;
    }
    const foldCounts = [];
    for (let now = waitEnd + SECOND; now < time; now += SECOND) {
      const warp = buildTimelineWarp({
        activity: activity
          .filter(({ start }) => start < now)
          .map(({ start, end }) => ({ start, end: Math.min(end, now) })),
        rangeStart: 0,
        openUntil: now,
        widthPx: 1000,
      });
      foldCounts.push(warp.gaps.length);
    }
    expect(new Set(foldCounts)).toEqual(new Set([1]));
  });

  it('gives a longer wait a wider fold', () => {
    const { activity, end } = withPauses(2 * MINUTE, 20 * MINUTE, 120 * MINUTE);
    const warp = buildTimelineWarp({ activity, rangeStart: 0, widthPx: 1200 });
    const widths = breakWidthsPx(warp, end, 1200);
    expect(widths.map(Math.round)).toEqual([53, 64, 72]);
  });

  it('narrows the folds when there are many', () => {
    const { activity, end } = withPauses(
      ...[2, 4, 8, 16, 32, 64, 128, 256].map((minutes) => minutes * MINUTE),
    );
    const warp = buildTimelineWarp({ activity, rangeStart: 0, widthPx: 1000 });
    const widths = breakWidthsPx(warp, end, 1000);
    expect(widths).toHaveLength(8);
    expect(widths.reduce((sum, width) => sum + width, 0)).toBeCloseTo(350, 0);
    expect(widths).toEqual(widths.toSorted((a, b) => a - b));
    expect(widths[0]).toBeGreaterThan(18);
  });

  it('shows four similar pauses as one thin group', () => {
    const { activity } = withPauses(
      5 * MINUTE,
      6 * MINUTE,
      7 * MINUTE,
      7 * MINUTE,
    );
    const warp = buildTimelineWarp({ activity, rangeStart: 0, widthPx: 1200 });
    expect(warp.gaps).toHaveLength(4);
    expect(warp.gaps.every((gap) => gap.isThin)).toBe(true);
    expect(warp.gaps[0]!.group).toMatchObject({
      starts: foldIds(warp),
      shortest: 5 * MINUTE,
      longest: 7 * MINUTE,
    });
  });

  it('cuts a long loop of equal pauses', () => {
    const { activity } = withPauses(
      ...Array.from({ length: 20 }, () => 60 * SECOND),
    );
    const warp = buildTimelineWarp({ activity, rangeStart: 0, widthPx: 1400 });
    expect(warp.gaps).toHaveLength(20);
    expect(warp.gaps.every((gap) => gap.isThin)).toBe(true);
  });

  it('cuts a loop of polls while its thin breaks fit', () => {
    const forty = withPauses(...Array.from({ length: 40 }, () => MINUTE));
    const warp = buildTimelineWarp({
      activity: forty.activity,
      rangeStart: 0,
      widthPx: 1200,
    });
    expect(warp.gaps).toHaveLength(40);
    expect(breakWidthsPx(warp, forty.end, 1200).every((px) => px > 9.9)).toBe(
      true,
    );
    const sixty = withPauses(...Array.from({ length: 60 }, () => MINUTE));
    expect(
      buildTimelineWarp({
        activity: sixty.activity,
        rangeStart: 0,
        widthPx: 1200,
      }),
    ).toBe(LINEAR_WARP);
  });

  it('shows at most ten breaks', () => {
    const { activity } = withPauses(
      ...[1, 1.6, 2.6, 4.2, 7, 11, 18, 29, 47, 75, 120, 190].map(
        (minutes) => minutes * MINUTE,
      ),
    );
    const warp = buildTimelineWarp({ activity, rangeStart: 0, widthPx: 1200 });
    expect(warp.gaps).toHaveLength(10);
  });

  it('merges the pauses of a retry chain', () => {
    const activity = [
      ...busy(0, 2),
      ...retries(2 * SECOND, 60 * SECOND, 125 * SECOND, 190 * SECOND),
      ...busy(250 * SECOND, 2),
    ];
    const warp = buildTimelineWarp({ activity, rangeStart: 0, widthPx: 1200 });
    expect(foldIds(warp)).toEqual([2 * SECOND]);
    expect(warp.gaps[0]?.end).toBeGreaterThan(190 * SECOND);
  });

  it('keeps breaks apart at instant steps and before a retry chain', () => {
    const activity = [
      ...busy(0, 1),
      ...points(60 * SECOND, 125 * SECOND),
      ...retries(190 * SECOND, 255 * SECOND),
      ...busy(320 * SECOND, 1),
    ];
    const warp = buildTimelineWarp({ activity, rangeStart: 0, widthPx: 1200 });
    expect(foldIds(warp)).toEqual([
      900,
      60 * SECOND,
      125 * SECOND,
      190 * SECOND,
    ]);
  });

  it('keeps a sleep after a retry chain apart', () => {
    const activity = [
      ...busy(0, 2),
      ...retries(2 * SECOND, 75 * SECOND, 145 * SECOND),
      ...points(215 * SECOND, 815 * SECOND),
      ...busy(815 * SECOND, 2),
    ];
    const warp = buildTimelineWarp({ activity, rangeStart: 0, widthPx: 1200 });
    expect(foldIds(warp)).toEqual([2 * SECOND, 215 * SECOND]);
  });

  it.each([27, 28.5, 32])(
    'keeps a group of closed pauses while the open pause is %ss',
    (openSeconds) => {
      const { activity, end } = withPauses(
        31 * SECOND,
        30 * SECOND,
        29 * SECOND,
        28 * SECOND,
      );
      const warp = buildTimelineWarp({
        activity,
        rangeStart: 0,
        openUntil: end + openSeconds * SECOND,
        widthPx: 1200,
      });
      const closed = warp.gaps.filter((gap) => !gap.isOpen);
      expect(closed).toHaveLength(4);
      expect(closed.every((gap) => gap.isThin)).toBe(true);
    },
  );

  it('keeps the open pause apart from the pauses before it', () => {
    const activity = [
      ...busy(0, 2),
      ...retries(2 * SECOND, 60 * SECOND, 125 * SECOND),
    ];
    const warp = buildTimelineWarp({
      activity,
      rangeStart: 0,
      openUntil: 3600 * SECOND,
      widthPx: 1200,
    });
    expect(warp.gaps.map((gap) => gap.isOpen)).toEqual([false, true]);
    expect(foldIds(warp)).toEqual([2 * SECOND, 125 * SECOND]);
  });

  it.each([[[2, 20, 5, 3.5, 12, 8, 30]], [[1.6, 2.6, 4.2, 7, 11, 18, 29, 47]]])(
    'cuts every one of the different waits %j minutes',
    (minutes) => {
      const { activity } = withPauses(...minutes.map((m) => m * MINUTE));
      const warp = buildTimelineWarp({
        activity,
        rangeStart: 0,
        widthPx: 1200,
      });
      expect(warp.gaps).toHaveLength(minutes.length);
    },
  );

  it('cuts similar pauses next to a longer one', () => {
    const activity = [];
    let time = 0;
    for (const pause of [600, 300, 300, 300, 300, 300]) {
      activity.push({ start: time, end: time + 2 * SECOND });
      time += (2 + pause) * SECOND;
    }
    activity.push({ start: time, end: time + 2 * SECOND });
    const warp = buildTimelineWarp({ activity, rangeStart: 0, widthPx: 1200 });
    expect(warp.gaps).toHaveLength(6);
    expect(warp.gaps.filter((gap) => gap.isThin)).toHaveLength(5);
  });

  it('keeps steps visible between pauses split by a step', () => {
    const warp = buildTimelineWarp({
      activity: [
        ...points(0, 400),
        { start: 5 * MINUTE, end: 5 * MINUTE + 200 },
        ...points(10 * MINUTE),
      ],
      rangeStart: 0,
      widthPx: 1200,
    });
    expect(warp.gaps).toHaveLength(2);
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
