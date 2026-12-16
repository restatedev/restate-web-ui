import { describe, expect, it } from 'vitest';
import { createInvocationV2QueryTestHarness } from './testUtils.js';

const asOf = '2026-01-01T00:10:00.000Z';
const oldest = '2025-12-31T22:00:00.000Z';
const queue = {
  id: 'vq_l1',
  blocked_on: 'lock',
  blocked_on_json: JSON.stringify({
    resource: 'lock',
    lock_name: 'Ledger/acct',
    scope: 'eu',
  }),
};
const due = {
  service_name: 'Ledger',
  queue_id: 'vq_l1',
  queue_scope: 'eu',
  due: '3',
  recently_due: '1',
  oldest_due_at: oldest,
};
const lock = {
  lock_name: 'Ledger/acct',
  scope: 'eu',
  acquired_by: 'inv_eu',
  acquired_at: oldest,
};

describe('POST /query/v2/invocations/waiting', () => {
  const { sql, post, setResponder } = createInvocationV2QueryTestHarness();
  const waiting = async () =>
    (await post('/v2/invocations/waiting', { asOf })).json();
  it('counts only due invocation entries and follows the exact lock in its scope', async () => {
    setResponder((statement) => {
      if (statement.includes('FROM sys_scheduler'))
        return [{ ...queue, num_inbox: 10 }];
      if (statement.includes('FROM sys_locks'))
        return [lock, { ...lock, scope: 'us', acquired_by: 'inv_us' }];
      if (statement.includes('WHERE entry_id IN'))
        return [
          {
            entry_id: 'inv_eu',
            target_service_name: 'Ledger',
            target_handler_name: 'settle',
            status: 'paused',
          },
        ];
      return [due];
    });
    const data = await waiting();
    expect(data.services).toMatchObject([
      {
        service: 'Ledger',
        due: 3,
        recentlyDue: 1,
        oldestDueAt: oldest,
        blocked: [
          {
            blockedOn: 'lock',
            queueId: 'vq_l1',
            scope: 'eu',
            invocations: 3,
            recentlyDue: 1,
            oldestDueAt: oldest,
            holder: {
              id: 'inv_eu',
              handler: 'settle',
              status: 'paused',
              acquiredAt: oldest,
            },
          },
        ],
      },
    ]);
    expect(sql[0]).toContain("WHERE status = 'blocked' LIMIT 10001");
    expect(sql[1]).toContain(
      "WHERE stage = 'inbox' AND entry_kind = 'invocation' AND next_at <= '2026-01-01T00:10:00.000Z'",
    );
    expect(sql[1]).toContain(
      "CASE WHEN vqueue_id IN ('vq_l1') THEN vqueue_id END",
    );
    expect(sql[1]).toContain(
      'CASE WHEN next_at > transitioned_at THEN next_at ELSE transitioned_at END',
    );
    expect(sql[3]).toContain(
      "WHERE entry_id IN ('inv_eu') AND has_lock = TRUE AND entry_kind = 'invocation'",
    );
    expect(sql.join(' ')).not.toContain('num_inbox');
  });

  it('separates rules, queues and unattributed entries without reusing the service age', async () => {
    setResponder((statement) =>
      statement.includes('FROM sys_scheduler')
        ? [queue, { id: 'vq_l2', blocked_on: 'invoker-concurrency' }]
        : statement.includes('FROM sys_locks')
          ? []
          : [
              due,
              { ...due, queue_id: 'vq_l2', due: 5, oldest_due_at: asOf },
              { ...due, queue_id: null, due: 2 },
            ],
    );
    const data = await waiting();
    expect(data.holdersIsUnavailable).toBe(true);
    expect(data.services).toMatchObject([
      {
        due: 10,
        oldestDueAt: oldest,
        blocked: [
          { blockedOn: 'lock', invocations: 3, oldestDueAt: oldest },
          {
            blockedOn: 'invoker-concurrency',
            invocations: 5,
            oldestDueAt: asOf,
          },
          { blockedOn: 'unknown', invocations: 2 },
        ],
      },
    ]);
  });

  it('reports an incomplete holder lookup when the invocation no longer holds the lock', async () => {
    setResponder((statement) =>
      statement.includes('FROM sys_scheduler')
        ? [queue]
        : statement.includes('FROM sys_locks')
          ? [lock]
          : statement.includes('WHERE entry_id IN')
            ? []
            : [due],
    );
    const data = await waiting();
    expect(data.holdersIsUnavailable).toBe(true);
    expect(data.services[0].blocked[0].holder).toBeUndefined();
  });

  it('shows due entries even when the scheduler is unavailable', async () => {
    setResponder((statement) => {
      if (statement.includes('FROM sys_scheduler'))
        throw new Error('lookup failed');
      return [{ ...due, queue_id: null }];
    });
    const data = await waiting();
    expect(data.blockedIsUnavailable).toBe(true);
    expect(data.services[0].blocked).toMatchObject([
      { blockedOn: 'unknown', invocations: 3 },
    ]);
    expect(sql[1]).toContain('CAST(NULL AS VARCHAR)');
  });

  it.each([10000, 10001])(
    'distinguishes a complete result from a truncated one at %i queues',
    async (length) => {
      setResponder((statement) =>
        statement.includes('FROM sys_scheduler')
          ? Array.from({ length }, (_, i) => ({ id: 'vq_' + i }))
          : [],
      );
      const data = await waiting();
      expect(Boolean(data.blockedIsPartial)).toBe(length > 10000);
      expect(sql[1]).not.toContain("'vq_10000'");
    },
  );

  it('rejects invalid snapshots before querying', async () => {
    expect(
      (await post('/v2/invocations/waiting', { asOf: 'bad' })).status,
    ).toBe(400);
    expect(sql).toEqual([]);
  });
});
