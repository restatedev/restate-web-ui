import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createInvocationV2QueryTestHarness } from './testUtils.js';

const headers = (features: string[]) => ({
  'content-type': 'application/json',
  'x-restate-features': features.join(','),
});
const TARGET_COLUMNS = headers(['sys_vqueues.target_columns']);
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

  it('groups due entries by the service they name and adds what holds them', async () => {
    setResponder((statement) =>
      statement.includes('sys_scheduler')
        ? [
            {
              service_name: 'Ledger',
              blocked_on: 'lock',
              queues: 3,
              invocations: 12,
              example: LOCK_EXAMPLE,
            },
            {
              service_name: 'Payments',
              blocked_on: 'invoker-concurrency',
              queues: 1,
              invocations: 2,
              example: null,
            },
            {
              service_name: 'Payments',
              blocked_on: 'limit-key-concurrency',
              queues: 1,
              invocations: '40',
              example: RULE_EXAMPLE,
            },
          ]
        : [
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
          ],
    );

    const response = await post('/v2/invocations/waiting', {}, TARGET_COLUMNS);

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              target_service_name AS service_name,
              COUNT(1) AS due,
              MIN(CASE WHEN run_at > transitioned_at THEN run_at ELSE transitioned_at END) AS oldest_due_at
            FROM sys_vqueues
            WHERE stage = 'inbox'
              AND run_at <= '2026-01-01T00:10:00.000Z'
            GROUP BY target_service_name",
        "SELECT
              m.service_name,
              s.blocked_on,
              COUNT(1) AS queues,
              SUM(s.num_inbox) AS invocations,
              MIN(s.blocked_on_json) AS example
            FROM sys_scheduler s
            JOIN sys_vqueue_meta m ON m.id = s.id
            WHERE s.status = 'blocked'
            GROUP BY m.service_name, s.blocked_on",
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

  it('reads entry statuses by next_at on query engine V2', async () => {
    await post('/v2/invocations/waiting', {}, V2);

    expect(sql.find((statement) => !statement.includes('sys_scheduler')))
      .toMatchInlineSnapshot(`
        "SELECT
                target_service_name AS service_name,
                COUNT(1) AS due,
                MIN(CASE WHEN next_at > transitioned_at THEN next_at ELSE transitioned_at END) AS oldest_due_at
              FROM sys_vqueue_entry_status
              WHERE stage = 'inbox'
                AND next_at <= '2026-01-01T00:10:00.000Z'
              GROUP BY target_service_name"
      `);
  });

  it('groups per queue and joins the queue metadata when entries do not name their service', async () => {
    await post('/v2/invocations/waiting', {});

    expect(sql.find((statement) => !statement.includes('sys_scheduler')))
      .toMatchInlineSnapshot(`
        "SELECT
                m.service_name,
                SUM(d.due) AS due,
                MIN(d.oldest_due_at) AS oldest_due_at
              FROM (
                SELECT
                  id,
                  COUNT(1) AS due,
                  MIN(CASE WHEN run_at > transitioned_at THEN run_at ELSE transitioned_at END) AS oldest_due_at
                FROM sys_vqueues
                WHERE stage = 'inbox'
                  AND run_at <= '2026-01-01T00:10:00.000Z'
                GROUP BY id
              ) d
              JOIN sys_vqueue_meta m ON m.id = d.id
              GROUP BY m.service_name"
      `);
  });

  it('still answers with due counts when the scheduler cannot be read', async () => {
    setResponder((statement) => {
      if (statement.includes('sys_scheduler')) {
        throw new Error('sys_scheduler not found');
      }
      return [{ service_name: 'Ledger', due: 2 }];
    });

    const response = await post('/v2/invocations/waiting', {}, TARGET_COLUMNS);

    expect(await response.json()).toEqual({
      asOf: '2026-01-01T00:10:00.000Z',
      queryDurationMs: 0,
      services: [{ service: 'Ledger', due: 2, blocked: [] }],
      blockedIsUnavailable: true,
    });
  });
});
