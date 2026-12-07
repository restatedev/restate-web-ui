import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createInvocationV2QueryTestHarness } from './testUtils.js';

const headers = (features: string[]) => ({
  'content-type': 'application/json',
  'x-restate-features': features.join(','),
});
const V2 = headers(['sys_vqueues.target_columns', 'query_engine_v2_default']);

const lock = (name: string) => `{"resource":"lock","lock_name":"${name}"}`;
const RULE_EXAMPLE =
  '{"resource":"limit-key-concurrency","scope":"northwind","limit_key":"eu/payouts","blocked_level":"level2","blocked_rule":"northwind/eu/*"}';

describe('POST /query/v2/invocations/waiting', () => {
  const { sql, post, setResponder } = createInvocationV2QueryTestHarness();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime('2026-01-01T00:10:00.000Z');
  });

  it('groups due entries by the service they name and adds who has held their locks for five minutes or more', async () => {
    setResponder((statement) => {
      if (statement.includes('FROM sys_scheduler')) {
        return [
          {
            id: 'vq_l1',
            blocked_on: 'lock',
            num_inbox: 4,
            blocked_on_json: lock('Ledger/acct-1'),
          },
          {
            id: 'vq_l2',
            blocked_on: 'lock',
            num_inbox: 5,
            blocked_on_json: lock('Ledger/acct-2'),
          },
          {
            id: 'vq_l3',
            blocked_on: 'lock',
            num_inbox: 3,
            blocked_on_json: lock('Ledger/acct-3'),
          },
          {
            id: 'vq_l4',
            blocked_on: 'lock',
            num_inbox: 2,
            blocked_on_json: lock('Ledger/acct-4'),
          },
          {
            id: 'vq_p1',
            blocked_on: 'invoker-concurrency',
            num_inbox: 2,
            blocked_on_json: null,
          },
          {
            id: 'vq_p2',
            blocked_on: 'limit-key-concurrency',
            num_inbox: '40',
            blocked_on_json: RULE_EXAMPLE,
          },
          {
            id: 'vq_gone',
            blocked_on: 'lock',
            num_inbox: 7,
            blocked_on_json: lock('Ledger/acct-9'),
          },
        ];
      }
      if (statement.includes('FROM sys_locks')) {
        return [
          {
            scope: null,
            lock_name: 'Ledger/acct-1',
            acquired_at: '2025-12-30T00:00:00Z',
            acquired_by: 'inv_reconcile_1',
          },
          {
            scope: null,
            lock_name: 'Ledger/acct-2',
            acquired_at: '2025-12-31T00:00:00Z',
            acquired_by: 'inv_reconcile_2',
          },
          {
            scope: null,
            lock_name: 'Ledger/acct-3',
            acquired_at: '2026-01-01T00:05:00Z',
            acquired_by: 'inv_close',
          },
          {
            scope: 'other',
            lock_name: 'Ledger/acct-3',
            acquired_at: '2026-01-01T00:06:00Z',
            acquired_by: 'inv_other_scope',
          },
          {
            scope: null,
            lock_name: 'Ledger/acct-4',
            acquired_at: '2026-01-01T00:08:00Z',
            acquired_by: 'inv_fresh',
          },
        ];
      }
      if (statement.includes('WHERE entry_id IN')) {
        return [
          {
            entry_id: 'inv_reconcile_1',
            target_service_name: 'Ledger',
            target_handler_name: 'reconcile',
            status: 'suspended',
          },
          {
            entry_id: 'inv_reconcile_2',
            target_service_name: 'Ledger',
            target_handler_name: 'reconcile',
            status: 'suspended',
          },
          {
            entry_id: 'inv_close',
            target_service_name: 'Ledger',
            target_handler_name: 'close',
            status: 'paused',
          },
        ];
      }
      if (statement.includes('FROM sys_vqueue_meta')) {
        return [
          { id: 'vq_l1', service_name: 'Ledger' },
          { id: 'vq_l2', service_name: 'Ledger' },
          { id: 'vq_l3', service_name: 'Ledger' },
          { id: 'vq_l4', service_name: 'Ledger' },
          { id: 'vq_p1', service_name: 'Payments' },
          { id: 'vq_p2', service_name: 'Payments' },
        ];
      }
      return [
        {
          service_name: 'Ledger',
          due: 14,
          recently_due: 5,
          oldest_due_at: '2026-01-01T00:00:00Z',
        },
        {
          service_name: 'Payments',
          due: '40',
          recently_due: '40',
          oldest_due_at: '2026-01-01T00:09:00Z',
        },
        { service_name: 'Emails', due: 0, oldest_due_at: null },
      ];
    });

    const response = await post('/v2/invocations/waiting', {}, V2);

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              target_service_name AS service_name,
              COUNT(1) AS due,
              SUM(CASE WHEN (CASE WHEN next_at > transitioned_at THEN next_at ELSE transitioned_at END) >= '2025-12-31T23:10:00.000Z' THEN 1 ELSE 0 END) AS recently_due,
              MIN(CASE WHEN next_at > transitioned_at THEN next_at ELSE transitioned_at END) AS oldest_due_at
            FROM sys_vqueue_entry_status
            WHERE stage = 'inbox'
              AND next_at <= '2026-01-01T00:10:00.000Z'
            GROUP BY target_service_name",
        "SELECT id, blocked_on, num_inbox, blocked_on_json
            FROM sys_scheduler
            WHERE status = 'blocked'
            LIMIT 10000",
        "SELECT id, service_name FROM sys_vqueue_meta WHERE id IN ('vq_l1', 'vq_l2', 'vq_l3', 'vq_l4', 'vq_p1', 'vq_p2', 'vq_gone')",
        "SELECT scope, lock_name, acquired_at, acquired_by FROM sys_locks WHERE lock_name IN ('Ledger/acct-1', 'Ledger/acct-2', 'Ledger/acct-3', 'Ledger/acct-4')",
        "SELECT entry_id, target_service_name, target_handler_name, status FROM sys_vqueue_entry_status WHERE entry_id IN ('inv_reconcile_1', 'inv_reconcile_2', 'inv_close')",
      ]
    `);
    expect(await response.json()).toEqual({
      asOf: '2026-01-01T00:10:00.000Z',
      queryDurationMs: 0,
      services: [
        {
          service: 'Payments',
          due: 40,
          recentlyDue: 40,
          oldestDueAt: '2026-01-01T00:09:00.000Z',
          blocked: [
            {
              blockedOn: 'limit-key-concurrency',
              queues: 1,
              invocations: 40,
              example: {
                resource: 'limit-key-concurrency',
                scope: 'northwind',
                limitKey: 'eu/payouts',
                blockedLevel: 'level2',
                blockedRule: 'northwind/eu/*',
              },
            },
            { blockedOn: 'invoker-concurrency', queues: 1, invocations: 2 },
          ],
        },
        {
          service: 'Ledger',
          due: 14,
          recentlyDue: 5,
          oldestDueAt: '2026-01-01T00:00:00.000Z',
          blocked: [
            {
              blockedOn: 'lock',
              queues: 4,
              invocations: 14,
              example: { resource: 'lock', lockName: 'Ledger/acct-1' },
            },
          ],
          holders: [
            {
              service: 'Ledger',
              handler: 'reconcile',
              status: 'suspended',
              keys: 2,
              invocations: 9,
              oldestAcquiredAt: '2025-12-30T00:00:00.000Z',
            },
            {
              service: 'Ledger',
              handler: 'close',
              status: 'paused',
              keys: 1,
              invocations: 3,
              oldestAcquiredAt: '2026-01-01T00:05:00.000Z',
            },
          ],
        },
      ],
    });
  });

  it('still answers with due counts when the scheduler cannot be read', async () => {
    setResponder((statement) => {
      if (statement.includes('sys_scheduler')) {
        throw new Error('sys_scheduler not found');
      }
      return [{ service_name: 'Ledger', due: 2 }];
    });

    const response = await post('/v2/invocations/waiting', {}, V2);

    expect(await response.json()).toEqual({
      asOf: '2026-01-01T00:10:00.000Z',
      queryDurationMs: 0,
      services: [{ service: 'Ledger', due: 2, recentlyDue: 0, blocked: [] }],
      blockedIsUnavailable: true,
    });
  });

  it('keeps what holds the queues when their lock holders cannot be read', async () => {
    setResponder((statement) => {
      if (statement.includes('FROM sys_scheduler')) {
        return [
          {
            id: 'vq_l1',
            blocked_on: 'lock',
            num_inbox: 4,
            blocked_on_json: lock('Ledger/acct-1'),
          },
        ];
      }
      if (statement.includes('FROM sys_vqueue_meta')) {
        return [{ id: 'vq_l1', service_name: 'Ledger' }];
      }
      if (statement.includes('FROM sys_locks')) {
        throw new Error('sys_locks not found');
      }
      return [{ service_name: 'Ledger', due: 4, recently_due: 0 }];
    });

    const response = await post('/v2/invocations/waiting', {}, V2);

    expect(await response.json()).toEqual({
      asOf: '2026-01-01T00:10:00.000Z',
      queryDurationMs: 0,
      services: [
        {
          service: 'Ledger',
          due: 4,
          recentlyDue: 0,
          blocked: [
            {
              blockedOn: 'lock',
              queues: 1,
              invocations: 4,
              example: { resource: 'lock', lockName: 'Ledger/acct-1' },
            },
          ],
        },
      ],
      holdersIsUnavailable: true,
    });
  });
});
