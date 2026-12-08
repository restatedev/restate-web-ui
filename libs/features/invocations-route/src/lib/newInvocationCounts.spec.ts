import { describe, expect, it } from 'vitest';
import {
  getNewCountPollDelay,
  getNewInvocationCounts,
  NO_NEW_INVOCATIONS,
  type InvocationCountsSnapshot,
} from './newInvocationCounts';

function snapshot(
  updatedAt: number,
  counts: { inbox: [number, number]; finished: [number, number] },
  {
    isPartial = false,
    finishedBreakdownIsPartial = false,
    fullyCountedStages = [],
    stageCountsArePartial = false,
  }: {
    isPartial?: boolean;
    finishedBreakdownIsPartial?: boolean;
    fullyCountedStages?: string[];
    stageCountsArePartial?: boolean;
  } = {},
): InvocationCountsSnapshot {
  const [backingOff, ready] = counts.inbox;
  const [succeeded, failed] = counts.finished;
  return {
    updatedAt,
    matchingCount: {
      count: backingOff + ready + succeeded + failed,
      isPartial,
    },
    byStage: [
      {
        name: 'inbox',
        count: backingOff + ready,
        statuses: ['ready', 'backing-off'],
        breakdownIsPartial: false,
      },
      {
        name: 'finished',
        count: succeeded + failed,
        statuses: ['succeeded', 'failed'],
        breakdownIsPartial: finishedBreakdownIsPartial,
      },
    ],
    byStatus: [
      { name: 'backing-off', count: backingOff, statuses: ['backing-off'] },
      { name: 'ready', count: ready, statuses: ['ready'] },
      { name: 'succeeded', count: succeeded, statuses: ['succeeded'] },
      { name: 'failed', count: failed, statuses: ['failed'] },
    ],
    fullyCountedStages: new Set(fullyCountedStages),
    stageCountsArePartial,
  };
}

const shown = snapshot(1_000, { inbox: [2, 1], finished: [10, 1] });

describe('getNewCountPollDelay', () => {
  it('starts at a minute, grows by 1.2 and stops growing at 5 minutes', () => {
    expect(getNewCountPollDelay(0)).toBe(60_000);
    expect(getNewCountPollDelay(1)).toBe(72_000);
    expect(getNewCountPollDelay(2)).toBeCloseTo(86_400);
    expect(getNewCountPollDelay(8)).toBeCloseTo(257_989.5, 0);
    expect(getNewCountPollDelay(9)).toBe(300_000);
    expect(getNewCountPollDelay(19)).toBe(300_000);
  });
});

describe('getNewInvocationCounts', () => {
  it('reports growth of the matching count and of each status', () => {
    const latest = snapshot(2_000, { inbox: [5, 1], finished: [12, 1] });
    const result = getNewInvocationCounts(shown, latest, 1_500);
    expect(result.total).toBe(5);
    expect(Object.fromEntries(result.byStatus)).toEqual({
      'backing-off': 3,
      succeeded: 2,
    });
  });

  it('shows nothing until a poll is newer than both the counts and the rows', () => {
    const latest = snapshot(2_000, { inbox: [5, 1], finished: [12, 1] });
    expect(getNewInvocationCounts(shown, latest, 2_500)).toBe(
      NO_NEW_INVOCATIONS,
    );
    expect(
      getNewInvocationCounts(snapshot(3_000, shownCounts()), latest, 0),
    ).toBe(NO_NEW_INVOCATIONS);
    expect(getNewInvocationCounts(undefined, latest, 0)).toBe(
      NO_NEW_INVOCATIONS,
    );
  });

  it('ignores counts that went down', () => {
    const latest = snapshot(2_000, { inbox: [0, 1], finished: [12, 1] });
    const result = getNewInvocationCounts(shown, latest, 0);
    expect(result.total).toBeUndefined();
    expect(Object.fromEntries(result.byStatus)).toEqual({ succeeded: 2 });
  });

  it('skips the total when either count is an estimate', () => {
    const latest = snapshot(
      2_000,
      { inbox: [5, 1], finished: [12, 1] },
      { isPartial: true },
    );
    expect(getNewInvocationCounts(shown, latest, 0).total).toBeUndefined();
  });

  it('skips statuses whose stage breakdown is sampled', () => {
    const latest = snapshot(
      2_000,
      { inbox: [5, 1], finished: [12, 1] },
      { finishedBreakdownIsPartial: true },
    );
    expect(
      Object.fromEntries(getNewInvocationCounts(shown, latest, 0).byStatus),
    ).toEqual({ 'backing-off': 3 });
  });

  it('trusts a sampled breakdown once the sample saw the whole stage', () => {
    const sampled = { finishedBreakdownIsPartial: true };
    const covered = { ...sampled, fullyCountedStages: ['finished'] };
    const shownSample = snapshot(1_000, shownCounts(), covered);
    expect(
      Object.fromEntries(
        getNewInvocationCounts(
          shownSample,
          snapshot(2_000, { inbox: [2, 1], finished: [10, 4] }, covered),
          0,
        ).byStatus,
      ),
    ).toEqual({ failed: 3 });
    expect(
      getNewInvocationCounts(
        shownSample,
        snapshot(2_000, { inbox: [2, 1], finished: [10, 4] }, sampled),
        0,
      ).byStatus.size,
    ).toBe(0);
  });

  it('counts only the statuses the list shows', () => {
    const latest = snapshot(2_000, { inbox: [5, 1], finished: [12, 3] });
    const byStatus = (
      operation: 'IN' | 'NOT_IN',
      value: string[],
    ): Record<string, number> =>
      Object.fromEntries(
        getNewInvocationCounts(shown, latest, 0, {
          field: 'status',
          type: 'STRING_LIST',
          operation,
          value,
        }).byStatus,
      );
    expect(byStatus('IN', ['succeeded'])).toEqual({ succeeded: 2 });
    expect(byStatus('NOT_IN', ['failed'])).toEqual({
      'backing-off': 3,
      succeeded: 2,
    });
  });

  it('skips every status when the stage counts themselves are sampled', () => {
    const latest = snapshot(
      2_000,
      { inbox: [5, 1], finished: [12, 1] },
      {
        fullyCountedStages: ['inbox', 'finished'],
        stageCountsArePartial: true,
      },
    );
    expect(getNewInvocationCounts(shown, latest, 0).byStatus.size).toBe(0);
  });
});

function shownCounts() {
  return {
    inbox: [2, 1] as [number, number],
    finished: [10, 1] as [number, number],
  };
}
