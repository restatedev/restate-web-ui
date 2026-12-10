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
    stageCountsArePartial = false,
  }: {
    isPartial?: boolean;
    finishedBreakdownIsPartial?: boolean;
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
        breakdownCoverage: 'full',
      },
      {
        name: 'finished',
        count: succeeded + failed,
        statuses: ['succeeded', 'failed'],
        breakdownIsPartial: finishedBreakdownIsPartial,
        breakdownCoverage: 'full',
      },
    ],
    byStatus: [
      { name: 'backing-off', count: backingOff, statuses: ['backing-off'] },
      { name: 'ready', count: ready, statuses: ['ready'] },
      { name: 'succeeded', count: succeeded, statuses: ['succeeded'] },
      { name: 'failed', count: failed, statuses: ['failed'] },
    ],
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

  it('counts a status the earlier counts left out as growing from zero', () => {
    const counted = snapshot(1_000, { inbox: [0, 3], finished: [10, 1] });
    const before = {
      ...counted,
      byStatus: counted.byStatus.filter(({ name }) => name !== 'backing-off'),
    };
    const latest = snapshot(2_000, { inbox: [1, 2], finished: [10, 1] });
    expect(getNewInvocationCounts(before, latest, 0)).toEqual({
      total: undefined,
      byStatus: new Map([['backing-off', 1]]),
    });

    const withoutBreakdown = {
      ...before,
      byStage: before.byStage.map((stage) => ({
        ...stage,
        breakdownCoverage: 'missing' as const,
      })),
    };
    expect(getNewInvocationCounts(withoutBreakdown, latest, 0)).toBe(
      NO_NEW_INVOCATIONS,
    );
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
      { stageCountsArePartial: true },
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
