import type { JournalEntryV2 } from '@restate/data-access-admin-api-spec';
import {
  createWarp,
  type IdleGap,
  LINEAR_WARP,
} from '@restate/features-invocation-ui';
import { getLastEntryTime, showsPlannedTime } from './lastEntryTime';

const at = (seconds: number) => new Date(seconds * 1000).toISOString();
const row = (type: string, start: number, end?: number) => ({
  entry: {
    category: 'event',
    type,
    start: at(start),
    end: end === undefined ? undefined : at(end),
  } as JournalEntryV2,
});

describe('getLastEntryTime', () => {
  const rows = [row('Created', 0), row('Running', 1, 11), row('Retrying', 20)];

  it('includes the next retry', () => {
    expect(getLastEntryTime(rows, { withPlanned: true })).toBe(20_000);
  });

  it('leaves out the next retry and a scheduled start', () => {
    expect(getLastEntryTime(rows, { withPlanned: false })).toBe(11_000);
    expect(
      getLastEntryTime([row('Created', 0), row('Scheduled', 0, 3600)], {
        withPlanned: false,
      }),
    ).toBe(0);
  });
});

describe('showsPlannedTime', () => {
  const gap = (props: Partial<IdleGap>) =>
    createWarp([
      {
        id: 0,
        start: 0,
        end: 5_000,
        length: 5_000,
        timelineStart: 0,
        timelineEnd: 100,
        isOpen: false,
        isExpanded: false,
        ...props,
      },
    ]);

  it('is off while a wait is folded, also right after a new attempt failed', () => {
    expect(showsPlannedTime(gap({ isOpen: true }), true)).toBe(false);
    expect(showsPlannedTime(gap({ isOpen: false }), true)).toBe(false);
  });

  it('is on without folds or once the current wait is unfolded', () => {
    expect(showsPlannedTime(LINEAR_WARP, true)).toBe(true);
    expect(showsPlannedTime(gap({ isOpen: true }), false)).toBe(true);
    expect(
      showsPlannedTime(gap({ isOpen: true, isExpanded: true }), true),
    ).toBe(true);
  });
});
