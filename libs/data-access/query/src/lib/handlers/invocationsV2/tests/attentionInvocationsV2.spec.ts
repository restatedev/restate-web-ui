import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createInvocationV2QueryTestHarness } from './testUtils.js';

const V2 = {
  'content-type': 'application/json',
  'x-restate-features': 'sys_vqueues.target_columns,query_engine_v2_default',
};

const PAUSED_EVENT = JSON.stringify({
  ty: 'Paused',
  last_failure: {
    error_code: 500,
    error_message: 'cannot parse export-45.csv',
  },
});
const OLDER_RETRY_EVENT = JSON.stringify({
  ty: 'TransientError',
  error_code: 500,
  error_message: 'connection reset',
});
const LATEST_RETRY_EVENT = JSON.stringify({
  ty: 'TransientError',
  error_code: 503,
  error_message: '503 Service Unavailable',
});

describe('POST /query/v2/invocations/attention', () => {
  const { sql, post, setResponder } = createInvocationV2QueryTestHarness();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime('2026-01-01T00:10:00.000Z');
  });

  it('counts paused and retrying entries per handler with the latest error of one of each', async () => {
    setResponder((statement) => {
      if (statement.includes('MAX(appended_at)')) {
        return [
          { id: 'inv_paused', appended_at: '2026-01-01T00:01:00.000Z' },
          { id: 'inv_retry', appended_at: '2026-01-01T00:09:00.000Z' },
        ];
      }
      return statement.includes('sys_journal_events')
        ? [
            {
              id: 'inv_paused',
              event_type: 'Paused',
              appended_at: '2026-01-01T00:01:00Z',
              event_json: PAUSED_EVENT,
            },
            {
              id: 'inv_retry',
              event_type: 'TransientError',
              appended_at: '2026-01-01T00:01:00Z',
              event_json: OLDER_RETRY_EVENT,
            },
            {
              id: 'inv_retry',
              event_type: 'TransientError',
              appended_at: '2026-01-01T00:09:00Z',
              event_json: LATEST_RETRY_EVENT,
            },
          ]
        : [
            {
              service_name: 'Imports',
              handler_name: 'run',
              stage: 'paused',
              count: '1695',
              sample_id: 'inv_paused',
            },
            {
              service_name: 'Webhooks',
              handler_name: 'deliver',
              stage: 'inbox',
              count: 833,
              sample_id: 'inv_retry',
            },
            {
              service_name: 'Empty',
              handler_name: 'run',
              stage: 'inbox',
              count: 0,
              sample_id: 'inv_none',
            },
          ];
    });

    const response = await post('/v2/invocations/attention', {}, V2);

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              target_service_name AS service_name,
              target_handler_name AS handler_name,
              stage,
              COUNT(1) AS count,
              MIN(entry_id) AS sample_id
            FROM sys_vqueue_entry_status
            WHERE stage IN ('inbox', 'paused') AND (stage = 'paused' OR status = 'backing-off')
            GROUP BY target_service_name, target_handler_name, stage",
        "SELECT id, MAX(appended_at) AS appended_at
            FROM sys_journal_events
            WHERE id IN ('inv_paused', 'inv_retry')
              AND event_type IN ('Paused', 'TransientError')
            GROUP BY id",
        "SELECT id, event_type, appended_at, event_json
            FROM sys_journal_events
            WHERE id IN ('inv_paused', 'inv_retry')
              AND event_type IN ('Paused', 'TransientError')
              AND appended_at IN ('2026-01-01T00:01:00.000Z', '2026-01-01T00:09:00.000Z')",
      ]
    `);
    expect(await response.json()).toEqual({
      groups: [
        {
          kind: 'paused',
          service: 'Imports',
          handler: 'run',
          count: 1695,
          error: {
            message: 'cannot parse export-45.csv',
            code: 500,
            at: '2026-01-01T00:01:00.000Z',
            invocationId: 'inv_paused',
          },
        },
        {
          kind: 'retrying',
          service: 'Webhooks',
          handler: 'deliver',
          count: 833,
          error: {
            message: '503 Service Unavailable',
            code: 503,
            at: '2026-01-01T00:09:00.000Z',
            invocationId: 'inv_retry',
          },
        },
      ],
      queryDurationMs: 0,
    });
  });

  it('counts per queue and joins the queue metadata when entries do not name their service', async () => {
    setResponder((statement) =>
      statement.includes('sys_journal_events')
        ? []
        : [
            {
              service_name: 'Ledger',
              stage: 'paused',
              count: 4,
              sample_id: 'inv_a',
            },
            {
              service_name: 'Ledger',
              stage: 'inbox',
              count: 9,
              sample_id: 'inv_b',
            },
          ],
    );

    const response = await post('/v2/invocations/attention', {});

    expect(sql[0]).toMatchInlineSnapshot(`
      "SELECT
              m.service_name,
              p.stage,
              SUM(p.count) AS count,
              MIN(p.sample_id) AS sample_id
            FROM (
              SELECT
                id,
                stage,
                COUNT(1) AS count,
                MIN(entry_id) AS sample_id
              FROM sys_vqueues
              WHERE stage IN ('inbox', 'paused') AND (stage = 'paused' OR status = 'backing-off')
              GROUP BY id, stage
            ) p
            JOIN sys_vqueue_meta m ON m.id = p.id
            GROUP BY m.service_name, p.stage"
    `);
    expect(await response.json()).toEqual({
      groups: [
        { kind: 'retrying', service: 'Ledger', count: 9 },
        { kind: 'paused', service: 'Ledger', count: 4 },
      ],
      queryDurationMs: 0,
    });
  });

  it('keeps the counts when the errors cannot be read, and skips the read when nothing needs attention', async () => {
    setResponder((statement) => {
      if (statement.includes('sys_journal_events')) {
        throw new Error('rate limited');
      }
      return [
        {
          service_name: 'Imports',
          handler_name: 'run',
          stage: 'paused',
          count: 2,
          sample_id: 'inv_paused',
        },
      ];
    });

    const withGroups = await post('/v2/invocations/attention', {}, V2);
    expect(await withGroups.json()).toEqual({
      groups: [
        { kind: 'paused', service: 'Imports', handler: 'run', count: 2 },
      ],
      queryDurationMs: 0,
    });

    setResponder(() => []);
    sql.length = 0;
    const empty = await post('/v2/invocations/attention', {}, V2);
    expect(await empty.json()).toEqual({ groups: [], queryDurationMs: 0 });
    expect(sql).toHaveLength(1);
  });
});
