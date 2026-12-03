import { describe, expect, it } from 'vitest';
import { getAttentionItems } from './needsAttention';

describe('needs attention', () => {
  it('lists the biggest problems first, with services waiting five minutes or more', () => {
    const asOf = '2026-12-03T12:00:00.000Z';
    const items = getAttentionItems(
      [
        {
          kind: 'retrying',
          service: 'Webhooks',
          handler: 'deliver',
          count: 833,
        },
        { kind: 'paused', service: 'DataSync', handler: 'run', count: 142 },
        {
          kind: 'paused',
          service: 'Imports',
          handler: 'run',
          count: 1695,
          error: {
            message: 'cannot parse export-45.csv',
            invocationId: 'inv_1',
          },
        },
      ],
      [
        {
          service: 'Account',
          due: 2518,
          oldestDueAt: '2026-12-03T09:29:00.000Z',
          blocked: [{ blockedOn: 'lock', queues: 1, invocations: 2518 }],
        },
        {
          service: 'Emails',
          due: 40,
          oldestDueAt: '2026-12-03T11:59:58.000Z',
          blocked: [],
        },
        { service: 'Orders', due: 3, blocked: [] },
      ],
      asOf,
    );

    expect(
      items.map(({ kind, service, count, reason }) => [
        kind,
        service,
        count,
        reason,
      ]),
    ).toEqual([
      ['waiting', 'Account', 2518, 'Held by object lock'],
      ['paused', 'Imports', 1695, undefined],
      ['retrying', 'Webhooks', 833, undefined],
      ['paused', 'DataSync', 142, undefined],
    ]);
  });

  it('keeps short waits out and needs the time the waiting was measured at', () => {
    const waiting = [
      {
        service: 'Account',
        due: 5,
        oldestDueAt: '2026-12-03T11:55:00.000Z',
        blocked: [],
      },
    ];

    expect(getAttentionItems([], waiting, undefined)).toEqual([]);
    expect(getAttentionItems([], waiting, '2026-12-03T11:59:59.000Z')).toEqual(
      [],
    );
    expect(
      getAttentionItems([], waiting, '2026-12-03T12:00:00.000Z'),
    ).toHaveLength(1);
  });
});
