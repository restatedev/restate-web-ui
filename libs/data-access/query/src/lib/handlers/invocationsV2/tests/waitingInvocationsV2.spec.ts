import { beforeEach, describe, expect, it, vi } from 'vitest';
import { INVOCATION_ENTRY_INDEX_FEATURES } from '../../../uiFeatures.js';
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
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(asOf);
  });
  const waiting = async () =>
    (
      await post(
        '/v2/invocations/waiting',
        {},
        {
          'x-restate-features': INVOCATION_ENTRY_INDEX_FEATURES.join(','),
        },
      )
    ).json();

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
        oldestDueAt: oldest,
        blocked: [
          {
            blockedOn: 'lock',
            queueId: 'vq_l1',
            scope: 'eu',
            invocations: 3,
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
    expect(sql.map((statement) => statement.replace(/\s+/g, ' '))).toEqual([
      "SELECT id, blocked_on, blocked_on_json FROM sys_scheduler WHERE status = 'blocked' LIMIT 10001",
      "SELECT target_service_name AS service_name, CASE WHEN vqueue_id IN ('vq_l1') THEN vqueue_id END AS queue_id, MIN(scope) AS queue_scope, COUNT(1) AS due, MIN(CASE WHEN next_at > transitioned_at THEN next_at ELSE transitioned_at END) AS oldest_due_at FROM sys_vqueue_entry_status WHERE stage = 'inbox' AND status IN ('new', 'scheduled', 'ready', 'yielded') AND entry_kind = 'invocation' AND next_at <= '2026-01-01T00:10:00.000Z' GROUP BY target_service_name, queue_id",
      "SELECT scope, lock_name, acquired_at, acquired_by FROM sys_locks WHERE lock_name IN ('Ledger/acct') LIMIT 10001",
      "SELECT entry_id, target_service_name, target_handler_name, status FROM sys_vqueue_entry_status WHERE entry_id IN ('inv_eu') AND has_lock = TRUE AND entry_kind = 'invocation'",
    ]);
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
    expect(data.holdersIsUnavailable).toBeUndefined();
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

  it('leaves the holder out when the invocation no longer holds the lock', async () => {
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
    expect(data.holdersIsUnavailable).toBeUndefined();
    expect(data.services[0].blocked[0].holder).toBeUndefined();
  });

  it('says when the holders could not be read', async () => {
    setResponder((statement) => {
      if (statement.includes('FROM sys_locks'))
        throw new Error('lookup failed');
      return statement.includes('FROM sys_scheduler') ? [queue] : [due];
    });
    const data = await waiting();
    expect(data.holdersIsUnavailable).toBe(true);
    expect(data.services[0].blocked[0]).toMatchObject({
      blockedOn: 'lock',
      invocations: 3,
    });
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
});
