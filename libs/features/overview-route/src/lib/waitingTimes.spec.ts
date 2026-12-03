import { describe, expect, it } from 'vitest';
import {
  formatOldestWait,
  getOldestDueAt,
  getWaitingReason,
  sortWaitingServices,
} from './waitingTimes';

describe('waiting to run', () => {
  it('names what holds the most invocations, with the pattern of a concurrency rule', () => {
    expect(getWaitingReason([])).toBeUndefined();
    expect(
      getWaitingReason([
        {
          blockedOn: 'lock',
          queues: 3,
          invocations: 12,
          example: { resource: 'lock', lockName: 'Ledger/acct-1' },
        },
      ]),
    ).toBe('Held by object lock');
    expect(
      getWaitingReason([
        {
          blockedOn: 'limit-key-concurrency',
          queues: 1,
          invocations: 40,
          example: {
            resource: 'limit-key-concurrency',
            blockedRule: 'northwind/eu/*',
          },
        },
        { blockedOn: 'invoker-concurrency', queues: 1, invocations: 2 },
      ]),
    ).toBe('Held by concurrency rule northwind/eu/* and 1 more');
  });

  it('measures the oldest wait in whole seconds from when it became due', () => {
    const asOf = '2026-12-03T12:02:10.400Z';

    expect(formatOldestWait('2026-12-03T12:02:10.000Z', asOf)).toBe('<1s');
    expect(formatOldestWait('2026-12-03T12:02:06.000Z', asOf)).toBe('4s');
    expect(formatOldestWait('2026-12-03T10:00:00.000Z', asOf)).toBe('2h 2m');
    expect(formatOldestWait(undefined, asOf)).toBeUndefined();
  });

  it('lists the longest wait first, then the most due', () => {
    expect(
      sortWaitingServices([
        {
          service: 'Ledger',
          due: 5,
          oldestDueAt: '2026-12-03T12:00:00.000Z',
          blocked: [],
        },
        { service: 'Emails', due: 50, blocked: [] },
        { service: 'Account', due: 9, blocked: [] },
        {
          service: 'Payments',
          due: 1,
          oldestDueAt: '2026-12-03T11:00:00.000Z',
          blocked: [],
        },
      ]).map(({ service }) => service),
    ).toEqual(['Payments', 'Ledger', 'Emails', 'Account']);
  });

  it('takes the earliest due time of a group of services', () => {
    expect(
      getOldestDueAt([
        undefined,
        '2026-12-03T12:00:00.000Z',
        '2026-12-03T11:00:00.000Z',
      ]),
    ).toBe('2026-12-03T11:00:00.000Z');
    expect(getOldestDueAt([undefined])).toBeUndefined();
  });
});
