import type { JournalEntryV2 } from '@restate/data-access-admin-api-spec';
import { buildTimelineWarp, createWarp } from '@restate/features-invocation-ui';
import { describe, expect, it } from 'vitest';
import {
  classifyGaps,
  endsWithFailedAttempt,
  getActivityIntervals,
} from './useIdleTimeWarp';

const SECOND = 1_000;
const at = (seconds: number) => new Date(seconds * SECOND).toISOString();

function entry(fields: Partial<JournalEntryV2>) {
  return fields as JournalEntryV2;
}

const gapOf = (start: number, end: number) =>
  createWarp([
    {
      id: start * SECOND,
      start: start * SECOND,
      end: end * SECOND,
      length: (end - start) * SECOND,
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

  it('ignores a planned retry that is due but has not started yet', () => {
    const intervals = getActivityIntervals(
      [
        [
          entry({
            category: 'event',
            type: 'Event: TransientError',
            start: at(5),
          }),
          entry({ category: 'event', type: 'Retrying', start: at(9) }),
        ],
      ],
      0,
      10 * SECOND,
    );
    expect(endsWithFailedAttempt(intervals)).toBe(true);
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
});

describe('endsWithFailedAttempt', () => {
  const failed = entry({
    category: 'event',
    type: 'Event: TransientError',
    start: at(10),
  });
  const endsWithFailure = (...lists: JournalEntryV2[][]) =>
    endsWithFailedAttempt(getActivityIntervals(lists, 0, 11 * SECOND));

  it('is on right after a failed attempt, also of a called invocation', () => {
    expect(endsWithFailure([failed])).toBe(true);
    const call = entry({
      category: 'command',
      type: 'Call',
      start: at(1),
      isPending: true,
    });
    expect(endsWithFailure([call], [failed])).toBe(true);
  });

  it('is off once a new entry follows or while a step runs', () => {
    const next = entry({ category: 'command', type: 'Call', start: at(10.5) });
    expect(endsWithFailure([failed, next])).toBe(false);
    const step = entry({
      category: 'command',
      type: 'Run',
      start: at(1),
      isPending: true,
    });
    expect(endsWithFailure([step], [failed])).toBe(false);
    expect(endsWithFailure([])).toBe(false);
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

  it('names the rest of a pause that a timer has split', () => {
    const entries = [
      entry({ category: 'command', type: 'Sleep', start: at(0), end: at(50) }),
      entry({
        category: 'event',
        type: 'Paused',
        start: at(8),
        isPending: true,
      }),
    ];
    expect(classifyGaps(gapOf(50, 5_000), [entries]).gaps[0]?.kind).toBe(
      'paused',
    );
  });

  it('names a wait of the parent by its call, not by the paused child', () => {
    const parent = [
      entry({
        category: 'command',
        type: 'Call',
        start: at(20),
        end: at(5_000),
      }),
    ];
    const child = [
      entry({
        category: 'event',
        type: 'Paused',
        start: at(8),
        isPending: true,
      }),
    ];
    expect(classifyGaps(gapOf(20, 5_000), [parent, child]).gaps[0]?.kind).toBe(
      'call',
    );
  });

  it('leaves a pause without a wait unnamed', () => {
    const [gap] = classifyGaps(gapOf(5, 20), [
      [entry({ category: 'command', type: 'Run', start: at(1), end: at(5) })],
    ]).gaps;
    expect(gap?.kind).toBeUndefined();
  });
});
