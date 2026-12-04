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

  it('counts problems from the service stats and reads the latest error of a recent or any invocation of each', async () => {
    setResponder((statement) => {
      if (statement.includes('sys_service_stats')) {
        return [
          {
            service_name: 'Imports',
            handler: 'run',
            status: 'paused',
            count: '1695',
          },
          {
            service_name: 'Webhooks',
            handler: 'deliver',
            status: 'backing-off',
            count: 833,
          },
          {
            service_name: 'Archive',
            handler: 'run',
            status: 'paused',
            count: 4,
          },
          { service_name: 'Empty', handler: 'run', status: 'paused', count: 0 },
        ];
      }
      if (statement.includes('first_value')) {
        return [
          {
            service_name: 'Imports',
            handler: 'run',
            status: 'paused',
            sample_id: 'inv_paused',
          },
          {
            service_name: 'Webhooks',
            handler: 'deliver',
            status: 'backing-off',
            sample_id: 'inv_retry',
          },
        ];
      }
      if (statement.includes('LIMIT 1')) {
        return [{ sample_id: 'inv_archive' }];
      }
      if (statement.includes('MAX(appended_at)')) {
        return [
          { id: 'inv_paused', appended_at: '2026-01-01T00:01:00.000Z' },
          { id: 'inv_retry', appended_at: '2026-01-01T00:09:00.000Z' },
        ];
      }
      return [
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
      ];
    });

    const response = await post('/v2/invocations/attention', {}, V2);

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT service_name, handler, status, SUM(num_entries) AS count
            FROM sys_service_stats
            WHERE status IN ('paused', 'backing-off')
            GROUP BY service_name, handler, status",
        "SELECT
              target_service_name AS service_name,
              target_handler_name AS handler,
              status,
              first_value(entry_id ORDER BY transitioned_at DESC) AS sample_id
            FROM sys_vqueue_entry_status
            WHERE status IN ('paused', 'backing-off')
              AND transitioned_at >= '2025-12-31T23:10:00.000Z'
            GROUP BY target_service_name, target_handler_name, status",
        "SELECT entry_id AS sample_id
            FROM sys_vqueue_entry_status
            WHERE status = 'paused'
              AND target_service_name = 'Archive'
              AND target_handler_name = 'run'
            LIMIT 1",
        "SELECT id, MAX(appended_at) AS appended_at
            FROM sys_journal_events
            WHERE id IN ('inv_paused', 'inv_retry', 'inv_archive')
              AND event_type IN ('Paused', 'TransientError')
            GROUP BY id",
        "SELECT id, event_type, appended_at, event_json
            FROM sys_journal_events
            WHERE id IN ('inv_paused', 'inv_retry', 'inv_archive')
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
        { kind: 'paused', service: 'Archive', handler: 'run', count: 4 },
      ],
      queryDurationMs: 0,
    });
  });

  it('keeps the counts when the samples cannot be read, and reads nothing else when nothing needs attention', async () => {
    setResponder((statement) => {
      if (statement.includes('first_value')) {
        throw new Error('rate limited');
      }
      return [
        { service_name: 'Imports', handler: 'run', status: 'paused', count: 2 },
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
