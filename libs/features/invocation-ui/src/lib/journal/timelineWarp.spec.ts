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

  it('leaves a pause under the cutoff even when it is similar to a longer one', () => {
    const openUntil = 23_500 + 20 * MINUTE;
    const warp = buildTimelineWarp({
      activity: points(0, 500, 13_500, 14_000, 23_000, 23_500),
      rangeStart: 0,
      openUntil,
      widthPx: 800,
    });
    expect(warp.gaps.map((gap) => [gap.start, gap.end])).toEqual([
      [500, 13_500],
      [23_500, openUntil],
    ]);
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
      activity: points(0, 500, 2 * MINUTE, 2 * MINUTE + 500, 60 * MINUTE),
      rangeStart: 0,
      widthPx: 800,
    });
    expect(warp.gaps).toHaveLength(2);
    const [short, long] = warp.gaps.map(
      (gap) => gap.timelineEnd - gap.timelineStart,
    );
    expect(long!).toBeGreaterThan(short!);
  });

  it('leaves a pause a hundred times shorter than the longest one', () => {
    const warp = buildTimelineWarp({
      activity: points(0, 500, 30 * SECOND, 30 * SECOND + 500),
      rangeStart: 0,
      openUntil: 3 * 24 * 60 * MINUTE,
      widthPx: 800,
    });
    expect(warp.gaps).toHaveLength(1);
    expect(warp.gaps[0]).toMatchObject({
      start: 30 * SECOND + 500,
      isOpen: true,
    });
  });

  it('keeps a pause that frees little width', () => {
    const warp = buildTimelineWarp({
      activity: [...busy(0, 30), ...busy(42 * SECOND, 30)],
      rangeStart: 0,
      widthPx: 1200,
    });
    expect(warp).toBe(LINEAR_WARP);
  });

  it.each([
    [560, [147 * SECOND]],
    [1300, [1_500, 2_000, 2_200, 147 * SECOND]],
  ])(
    'cuts short pauses next to a long one only when they free real width at %i px',
    (widthPx, lengths) => {
      const activity = [
        ...busy(0, 11),
        ...busy(12_400, 1),
        ...busy(15_300, 1),
        ...busy(18_400, 4),
        ...busy(22_300 + 147 * SECOND, 3),
      ];
      const warp = buildTimelineWarp({ activity, rangeStart: 0, widthPx });
      expect(warp.gaps.map((gap) => gap.end - gap.start)).toEqual(lengths);
    },
  );

  it('cuts a pause that frees a quarter of the width', () => {
    const warp = buildTimelineWarp({
      activity: [...busy(0, 30), ...busy(70 * SECOND, 30)],
      rangeStart: 0,
      widthPx: 1200,
    });
    expect(warp.gaps).toHaveLength(1);
  });

  it('makes a 2-minute break clearly wider than a 20-second one', () => {
    const { activity, end } = withPauses(20 * SECOND, 2 * MINUTE);
    const warp = buildTimelineWarp({ activity, rangeStart: 0, widthPx: 1200 });
    const [short, long] = breakWidthsPx(warp, end, 1200);
    expect(long! / short!).toBeGreaterThan(1.4);
  });

  it('narrows breaks when there are many', () => {
    const alone = withPauses(5 * MINUTE);
    const many = withPauses(5 * MINUTE, 1 * MINUTE, 15 * SECOND);
    const [aloneWidth] = breakWidthsPx(
      buildTimelineWarp({
        activity: alone.activity,
        rangeStart: 0,
        widthPx: 1200,
      }),
      alone.end,
      1200,
    );
    const [manyWidth] = breakWidthsPx(
      buildTimelineWarp({
        activity: many.activity,
        rangeStart: 0,
        widthPx: 1200,
      }),
      many.end,
      1200,
    );
    expect(manyWidth!).toBeLessThan(aloneWidth! * 0.8);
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
      starts: warp.gaps.map((gap) => gap.start),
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

  it.each([350, 550, 800])(
    'cuts a loop of polls with real work at %i px',
    (widthPx) => {
      const activity = Array.from({ length: 41 }, (_, index) =>
        busy(index * 6 * SECOND, 1),
      ).flat();
      const warp = buildTimelineWarp({ activity, rangeStart: 0, widthPx });
      expect(warp.gaps).toHaveLength(40);
      expect(warp.gaps.every((gap) => gap.isThin)).toBe(true);
    },
  );

  it('cuts a loop of polls after a pause that stays linear', () => {
    const activity = [
      ...busy(0, 2),
      ...busy(152 * SECOND, 1),
      ...Array.from({ length: 21 }, (_, index) =>
        busy(158 * SECOND + index * 4 * SECOND, 1),
      ).flat(),
    ];
    const warp = buildTimelineWarp({ activity, rangeStart: 0, widthPx: 550 });
    expect(
      warp.gaps.filter((gap) => !gap.isThin).map((gap) => gap.end - gap.start),
    ).toEqual([150_100]);
    expect(warp.gaps.filter((gap) => gap.isThin)).toHaveLength(20);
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
      ...busy(0, 5),
      ...retries(5 * SECOND, 60 * SECOND, 125 * SECOND, 190 * SECOND),
      ...busy(250 * SECOND, 5),
    ];
    const warp = buildTimelineWarp({ activity, rangeStart: 0, widthPx: 1200 });
    expect(warp.gaps).toHaveLength(1);
    expect(warp.gaps[0]?.start).toBe(5 * SECOND);
    expect(warp.gaps[0]?.end).toBe(250 * SECOND);
  });

  it('keeps breaks apart at instant steps and before a retry chain', () => {
    const activity = [
      ...busy(0, 5),
      ...points(60 * SECOND, 125 * SECOND),
      ...retries(190 * SECOND, 255 * SECOND),
      ...busy(320 * SECOND, 5),
    ];
    const warp = buildTimelineWarp({ activity, rangeStart: 0, widthPx: 1200 });
    expect(warp.gaps.map((gap) => [gap.start, gap.end])).toEqual([
      [4900, 60 * SECOND],
      [60 * SECOND, 125 * SECOND],
      [125 * SECOND, 190 * SECOND],
      [190 * SECOND, 320 * SECOND],
    ]);
  });

  it('keeps a sleep after a retry chain apart', () => {
    const activity = [
      ...busy(0, 5),
      ...retries(5 * SECOND, 75 * SECOND, 145 * SECOND),
      { start: 215 * SECOND, end: 215 * SECOND, isWaitEdge: true },
      { start: 815 * SECOND, end: 815 * SECOND, isWaitEdge: true },
      ...busy(815 * SECOND, 5),
    ];
    const warp = buildTimelineWarp({ activity, rangeStart: 0, widthPx: 1200 });
    expect(warp.gaps.map((gap) => [gap.start, gap.end])).toEqual([
      [5 * SECOND, 215 * SECOND],
      [215 * SECOND, 815 * SECOND],
    ]);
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
      ...busy(0, 5),
      ...retries(5 * SECOND, 60 * SECOND, 125 * SECOND),
    ];
    const warp = buildTimelineWarp({
      activity,
      rangeStart: 0,
      openUntil: 3600 * SECOND,
      widthPx: 1200,
    });
    expect(warp.gaps.map((gap) => gap.isOpen)).toEqual([false, true]);
    expect(warp.gaps[0]?.start).toBe(5 * SECOND);
    expect(warp.gaps[0]?.end).toBe(125 * SECOND);
  });

  it.each([
    [[2, 20, 5, 3.5, 12, 8, 30]],
    [[1, 1.6, 2.6, 4.2, 7, 11, 18, 29, 47]],
  ])('cuts every one of the different waits %j minutes', (minutes) => {
    const { activity } = withPauses(...minutes.map((m) => m * MINUTE));
    const warp = buildTimelineWarp({ activity, rangeStart: 0, widthPx: 1200 });
    expect(warp.gaps).toHaveLength(minutes.length);
  });

  it('cuts similar pauses next to a longer one', () => {
    const activity = [];
    let time = 0;
    for (const pause of [600, 300, 300, 300, 300, 300]) {
      activity.push({ start: time, end: time + 215 * SECOND });
      time += (215 + pause) * SECOND;
    }
    activity.push({ start: time, end: time + 215 * SECOND });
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

  it('joins pauses split only by a wait that ended', () => {
    const warp = buildTimelineWarp({
      activity: [
        ...points(0, 400),
        { start: 5 * MINUTE, end: 5 * MINUTE, isWaitEdge: true },
        ...points(10 * MINUTE),
      ],
      rangeStart: 0,
      widthPx: 1200,
    });
    expect(warp.gaps).toHaveLength(1);
    expect(warp.gaps[0]).toMatchObject({ start: 400, end: 10 * MINUTE });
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
