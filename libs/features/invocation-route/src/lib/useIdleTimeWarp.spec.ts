import type { JournalEntryV2 } from '@restate/data-access-admin-api-spec';
import { buildTimelineWarp, createWarp } from '@restate/features-invocation-ui';
import { describe, expect, it } from 'vitest';
import { classifyGaps, getActivityIntervals } from './useIdleTimeWarp';

const SECOND = 1_000;
const at = (seconds: number) => new Date(seconds * SECOND).toISOString();

function entry(fields: Partial<JournalEntryV2>) {
  return fields as JournalEntryV2;
}

const gapOf = (start: number, end: number) =>
  createWarp([
    {
      start: start * SECOND,
      end: end * SECOND,
      timelineStart: start * SECOND,
      timelineEnd: start * SECOND + 1,
      isOpen: false,
      isExpanded: false,
    },
  ]);

describe('getActivityIntervals', () => {
  it('ends a pending step when the invocation stopped running', () => {
    const intervals = getActivityIntervals(
      [
        [
          entry({
            category: 'event',
            type: 'Running',
            start: at(0),
            end: at(10),
          }),
          entry({
            category: 'command',
            type: 'Run',
            start: at(1),
            isPending: true,
          }),
        ],
      ],
      0,
      100 * SECOND,
    );
    expect(intervals).toContainEqual({ start: 1 * SECOND, end: 10 * SECOND });
  });

  it('ignores entries after now', () => {
    const intervals = getActivityIntervals(
      [
        [
          entry({
            category: 'event',
            type: 'Event: TransientError',
            start: at(5),
          }),
          entry({ category: 'event', type: 'Retrying', start: at(200) }),
        ],
      ],
      0,
      100 * SECOND,
    );
    expect(intervals.map((interval) => interval.start)).toEqual([5 * SECOND]);
  });

  it('marks retry errors', () => {
    const intervals = getActivityIntervals(
      [
        [
          entry({
            category: 'event',
            type: 'Event: TransientError',
            start: at(5),
          }),
          entry({ category: 'command', type: 'SetState', start: at(6) }),
        ],
      ],
      0,
      100 * SECOND,
    );
    expect(intervals.map((interval) => interval.isRetry)).toEqual([
      true,
      false,
    ]);
  });

  it('marks the ends of waits', () => {
    const intervals = getActivityIntervals(
      [
        [
          entry({
            category: 'command',
            type: 'Sleep',
            start: at(1),
            end: at(31),
          }),
          entry({ category: 'notification', type: 'Sleep', start: at(31) }),
          entry({ category: 'event', type: 'Suspended', start: at(2) }),
        ],
      ],
      0,
      100 * SECOND,
    );
    expect(intervals).toHaveLength(3);
    expect(intervals.every((interval) => interval.isWaitEdge)).toBe(true);
  });
});

describe('breaks of a live poll loop', () => {
  it('stay when a refresh lands right after a sleep ends', () => {
    const entries = [
      entry({ category: 'event', type: 'Running', start: at(0) }),
    ];
    let time = 0;
    for (let round = 0; round < 10; round++) {
      entries.push(
        entry({
          category: 'command',
          type: 'Run',
          start: at(time),
          end: at(time + 0.3),
        }),
        entry({
          category: 'command',
          type: 'Sleep',
          start: at(time + 0.3),
          end: at(time + 60.3),
        }),
        entry({
          category: 'notification',
          type: 'Sleep',
          start: at(time + 60.3),
        }),
      );
      time += 60.3;
    }
    const now = (time + 0.4) * SECOND;
    const warp = buildTimelineWarp({
      activity: getActivityIntervals([entries], 0, now),
      rangeStart: 0,
      openUntil: now,
      widthPx: 1400,
    });
    expect(warp.gaps.length).toBeGreaterThan(0);
  });
});

describe('classifyGaps', () => {
  it('names a pause by the wait that covers it', () => {
    const [gap] = classifyGaps(gapOf(1, 31), [
      [
        entry({
          category: 'command',
          type: 'Sleep',
          start: at(1),
          end: at(31),
        }),
      ],
    ]).gaps;
    expect(gap?.kind).toBe('sleep');
  });

  it('names a pause after a failed attempt a retry', () => {
    const [gap] = classifyGaps(gapOf(5, 20), [
      [
        entry({
          category: 'event',
          type: 'Event: TransientError',
          start: at(5),
        }),
      ],
    ]).gaps;
    expect(gap?.kind).toBe('retry');
  });

  it('leaves a pause without a wait unnamed', () => {
    const [gap] = classifyGaps(gapOf(5, 20), [
      [entry({ category: 'command', type: 'Run', start: at(1), end: at(5) })],
    ]).gaps;
    expect(gap?.kind).toBeUndefined();
  });
});
