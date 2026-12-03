import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createInvocationV2QueryTestHarness } from './testUtils.js';

const headers = (features: string[]) => ({
  'content-type': 'application/json',
  'x-restate-features': features.join(','),
});
const V2 = headers(['sys_vqueues.target_columns', 'query_engine_v2_default']);

const LOCK_EXAMPLE = '{"resource":"lock","lock_name":"Ledger/acct-1"}';
const RULE_EXAMPLE =
  '{"resource":"limit-key-concurrency","scope":"northwind","limit_key":"eu/payouts","blocked_level":"level2","blocked_rule":"northwind/eu/*"}';

describe('POST /query/v2/invocations/waiting', () => {
  const { sql, post, setResponder } = createInvocationV2QueryTestHarness();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime('2026-01-01T00:10:00.000Z');
  });

  it('groups due entries by the service they name and adds what holds their queues', async () => {
    setResponder((statement) => {
      if (statement.includes('FROM sys_scheduler')) {
        return [
          {
            id: 'vq_l1',
            blocked_on: 'lock',
            num_inbox: 4,
            blocked_on_json: LOCK_EXAMPLE,
          },
          {
            id: 'vq_l2',
            blocked_on: 'lock',
            num_inbox: 5,
            blocked_on_json: LOCK_EXAMPLE,
          },
          {
            id: 'vq_l3',
            blocked_on: 'lock',
            num_inbox: 3,
            blocked_on_json: LOCK_EXAMPLE,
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
            blocked_on_json: LOCK_EXAMPLE,
          },
        ];
      }
      if (statement.includes('FROM sys_vqueue_meta')) {
        return [
          { id: 'vq_l1', service_name: 'Ledger' },
          { id: 'vq_l2', service_name: 'Ledger' },
          { id: 'vq_l3', service_name: 'Ledger' },
          { id: 'vq_p1', service_name: 'Payments' },
          { id: 'vq_p2', service_name: 'Payments' },
        ];
      }
      return [
        {
          service_name: 'Ledger',
          due: 12,
          oldest_due_at: '2026-01-01T00:00:00Z',
        },
        {
          service_name: 'Payments',
          due: '40',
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
              MIN(CASE WHEN next_at > transitioned_at THEN next_at ELSE transitioned_at END) AS oldest_due_at
            FROM sys_vqueue_entry_status
            WHERE stage = 'inbox'
              AND next_at <= '2026-01-01T00:10:00.000Z'
            GROUP BY target_service_name",
        "SELECT id, blocked_on, num_inbox, blocked_on_json
            FROM sys_scheduler
            WHERE status = 'blocked'
            LIMIT 10000",
        "SELECT id, service_name FROM sys_vqueue_meta WHERE id IN ('vq_l1', 'vq_l2', 'vq_l3', 'vq_p1', 'vq_p2', 'vq_gone')",
      ]
    `);
    expect(await response.json()).toEqual({
      asOf: '2026-01-01T00:10:00.000Z',
      queryDurationMs: 0,
      services: [
        {
          service: 'Payments',
          due: 40,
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
          due: 12,
          oldestDueAt: '2026-01-01T00:00:00.000Z',
          blocked: [
            {
              blockedOn: 'lock',
              queues: 3,
              invocations: 12,
              example: { resource: 'lock', lockName: 'Ledger/acct-1' },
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
      services: [{ service: 'Ledger', due: 2, blocked: [] }],
      blockedIsUnavailable: true,
    });
  });
});
