import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attentionInvocationsV2 } from '../attentionInvocationsV2.js';
import type { QueryId } from '../../../queryDefinitions.js';
import type { QueryContext } from '../../shared.js';

type Rows = Record<string, unknown>[];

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
const ABORT_EVENT = JSON.stringify({
  ty: 'TransientError',
  error_code: 500,
  error_message: 'abort timeout fired',
});

function contextWith(
  rows: Partial<Record<QueryId, Rows | Error>>,
  deployments: { id: string }[] | Error = [],
) {
  const query = vi.fn(async (_sql: string, id: QueryId) => {
    const result = rows[id] ?? [];
    if (result instanceof Error) throw result;
    return { rows: result };
  });
  const adminApi = vi.fn(async () => {
    if (deployments instanceof Error) throw deployments;
    return { deployments };
  });
  const context = {
    query,
    adminApi: adminApi as QueryContext['adminApi'],
    baseUrl: '',
    features: new Set<string>(),
  } satisfies QueryContext;
  return { context, query, adminApi };
}

function statements(query: ReturnType<typeof contextWith>['query']) {
  return query.mock.calls.map(([sql]) =>
    sql.replace(/\s+/g, ' ').replace(/\( /g, '(').replace(/ \)/g, ')'),
  );
}

async function attention(context: QueryContext) {
  const response = await attentionInvocationsV2.call(context);
  return response.json();
}

describe('attentionInvocationsV2', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime('2026-01-01T00:10:00.000Z');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('groups every kind of problem with what is new, the oldest and an error of each, counting each pinned invocation once', async () => {
    const { context, query, adminApi } = contextWith(
      {
        'invocations-v2/attention-problems': [
          {
            service_name: 'Imports',
            handler: 'run',
            status: 'paused',
            count: '1695',
            sample_id: 'inv_oldest_import',
            oldest_at: '2025-12-28T00:00:00Z',
            created_recently: 0,
          },
          {
            service_name: 'Webhooks',
            handler: 'deliver',
            status: 'backing-off',
            count: 833,
            sample_id: 'inv_oldest_webhook',
            oldest_at: '2025-12-30T00:00:00Z',
            created_recently: 12,
          },
          {
            service_name: 'Ledger',
            handler: 'close',
            status: 'paused',
            count: 3,
            sample_id: 'inv_any',
            oldest_at: '2025-12-31T00:00:00Z',
            created_recently: 0,
          },
          {
            service_name: 'Archive',
            handler: 'run',
            status: 'paused',
            count: 4,
            oldest_at: '2025-12-29T00:00:00Z',
            created_recently: 0,
          },
          {
            service_name: 'Archive',
            handler: 'restore',
            status: 'paused',
            count: 2,
            sample_id: 'inv_any',
            oldest_at: '2025-12-29T00:00:00Z',
            created_recently: 0,
          },
          {
            service_name: 'Empty',
            handler: 'run',
            status: 'paused',
            count: 0,
          },
        ],
        'invocations-v2/attention-paused-since': [
          {
            service_name: 'Imports',
            handler: 'run',
            paused_at: '2025-12-30T06:00:00Z',
          },
          {
            service_name: 'Ledger',
            handler: 'close',
            paused_at: '2025-12-31T08:00:00Z',
          },
          {
            service_name: 'Archive',
            handler: 'restore',
            paused_at: '2025-12-29T12:00:00Z',
          },
        ],
        'invocations-v2/attention-recent-samples': [
          {
            service_name: 'Imports',
            handler: 'run',
            status: 'paused',
            count: 55,
            sample_id: 'inv_paused',
          },
          {
            service_name: 'Webhooks',
            handler: 'deliver',
            status: 'backing-off',
            count: 300,
            sample_id: 'inv_retry',
          },
        ],
        'invocations-v2/attention-running': [
          {
            service_name: 'Reports',
            handler: 'build',
            retrying: 6,
            retrying_recently: 2,
            retrying_oldest_at: '2025-12-31T22:00:00Z',
            retrying_sample_id: 'inv_running',
            running_long: 0,
            running_long_recently: 0,
            running_long_since: '2026-01-01T00:05:00Z',
          },
          {
            service_name: 'Search',
            handler: 'reindex',
            retrying: 0,
            retrying_recently: 0,
            running_long: 2,
            running_long_recently: 1,
            running_long_since: '2025-12-31T23:23:00Z',
          },
        ],
        'invocations-v2/attention-recent-completions': [
          {
            service_name: 'Notifications',
            handler: 'push',
            status: 'failed',
            count: 88,
            sample_id: 'inv_failed',
          },
          {
            service_name: 'Notifications',
            handler: 'push',
            status: 'succeeded',
            count: 890,
            sample_id: 'inv_ok',
          },
          {
            service_name: 'Orders',
            handler: 'place',
            status: 'failed',
            count: 4,
            sample_id: 'inv_order',
          },
          {
            service_name: 'Orders',
            handler: 'place',
            status: 'succeeded',
            count: 20,
            sample_id: 'inv_order_ok',
          },
          {
            service_name: 'Payments',
            handler: 'charge',
            status: 'failed',
            count: 30,
            sample_id: 'inv_declined',
          },
          {
            service_name: 'Payments',
            handler: 'charge',
            status: 'succeeded',
            count: 970,
            sample_id: 'inv_paid',
          },
        ],
        'invocations-v2/attention-kept-completions': [
          {
            service_name: 'Notifications',
            handler: 'push',
            status: 'failed',
            count: 128,
          },
          {
            service_name: 'Notifications',
            handler: 'push',
            status: 'succeeded',
            count: 10890,
          },
          {
            service_name: 'Payments',
            handler: 'charge',
            status: 'failed',
            count: 330,
          },
          {
            service_name: 'Payments',
            handler: 'charge',
            status: 'succeeded',
            count: 10670,
          },
        ],
        'invocations-v2/attention-pinned-deployments': [
          {
            deployment_id: 'dp_live',
            service_name: 'Account',
            status: 'suspended',
            count: 20,
          },
          {
            deployment_id: 'dp_old',
            service_name: 'Orders',
            status: 'suspended',
            count: 30,
          },
          {
            deployment_id: 'dp_older',
            service_name: 'Orders',
            status: 'suspended',
            count: 20,
          },
          {
            deployment_id: 'dp_gone',
            service_name: 'Archive',
            status: 'paused',
            count: 5,
          },
        ],
        'invocations-v2/attention-pinned-problems': [
          {
            service_name: 'Archive',
            handler: 'run',
            status: 'paused',
            count: 4,
          },
          {
            service_name: 'Archive',
            handler: 'restore',
            status: 'paused',
            count: 1,
          },
        ],
        'invocations-v2/attention-error-times': [
          { id: 'inv_paused', appended_at: '2026-01-01T00:01:00.000Z' },
          { id: 'inv_retry', appended_at: '2026-01-01T00:09:00.000Z' },
          { id: 'inv_running', appended_at: '2026-01-01T00:08:00.000Z' },
        ],
        'invocations-v2/attention-errors': [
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
          {
            id: 'inv_running',
            event_type: 'TransientError',
            appended_at: '2026-01-01T00:08:00Z',
            event_json: ABORT_EVENT,
          },
        ],
        'invocations-v2/attention-failures': [
          {
            id: 'inv_failed',
            completion_failure: '[400] invalid device token',
            completion_failure_code: 400,
            completed_at: '2026-01-01T00:07:00Z',
          },
        ],
      },
      [{ id: 'dp_live' }],
    );

    const body = await attention(context);

    expect(adminApi).toHaveBeenCalledWith('/deployments');
    expect(statements(query)).toMatchInlineSnapshot(`
      [
        "SELECT target_service_name AS service_name, target_handler_name AS handler, status, COUNT(1) AS count, MIN(created_at) AS oldest_at, MIN(entry_id) AS sample_id, SUM(CASE WHEN created_at >= '2025-12-31T23:10:00.000Z' THEN 1 ELSE 0 END) AS created_recently FROM sys_vqueue_entry_status WHERE status IN ('paused', 'backing-off') GROUP BY target_service_name, target_handler_name, status",
        "SELECT target_service_name AS service_name, target_handler_name AS handler, status, COUNT(1) AS count, first_value(entry_id ORDER BY transitioned_at DESC) AS sample_id FROM sys_vqueue_entry_status WHERE status IN ('paused', 'backing-off') AND transitioned_at >= '2025-12-31T23:10:00.000Z' GROUP BY target_service_name, target_handler_name, status",
        "SELECT target_service_name AS service_name, target_handler_name AS handler, MIN(transitioned_at) AS paused_at FROM sys_vqueue_entry_status WHERE status = 'paused' GROUP BY target_service_name, target_handler_name",
        "SELECT target_service_name AS service_name, target_handler_name AS handler, SUM(CASE WHEN num_errors > 0 AND num_suspensions = 0 AND num_pauses = 0 THEN 1 ELSE 0 END) AS retrying, SUM(CASE WHEN num_errors > 0 AND num_suspensions = 0 AND num_pauses = 0 AND created_at >= '2025-12-31T23:10:00.000Z' THEN 1 ELSE 0 END) AS retrying_recently, MIN(CASE WHEN num_errors > 0 AND num_suspensions = 0 AND num_pauses = 0 THEN created_at END) AS retrying_oldest_at, MAX(CASE WHEN num_errors > 0 AND num_suspensions = 0 AND num_pauses = 0 THEN entry_id END) AS retrying_sample_id, SUM(CASE WHEN NOT (num_errors > 0 AND num_suspensions = 0 AND num_pauses = 0) AND transitioned_at <= '2025-12-31T23:55:00.000Z' THEN 1 ELSE 0 END) AS running_long, SUM(CASE WHEN NOT (num_errors > 0 AND num_suspensions = 0 AND num_pauses = 0) AND transitioned_at <= '2025-12-31T23:55:00.000Z' AND transitioned_at >= '2025-12-31T22:55:00.000Z' THEN 1 ELSE 0 END) AS running_long_recently, MIN(CASE WHEN NOT (num_errors > 0 AND num_suspensions = 0 AND num_pauses = 0) THEN transitioned_at END) AS running_long_since FROM sys_vqueue_entry_status WHERE stage = 'running' GROUP BY target_service_name, target_handler_name",
        "SELECT target_service_name AS service_name, target_handler_name AS handler, status, COUNT(1) AS count, first_value(entry_id ORDER BY transitioned_at DESC) AS sample_id FROM sys_vqueue_entry_status WHERE stage = 'finished' AND transitioned_at >= '2025-12-31T23:10:00.000Z' GROUP BY target_service_name, target_handler_name, status",
        "SELECT service_name, handler, status, SUM(num_entries) AS count FROM sys_service_stats WHERE stage = 'finished' GROUP BY service_name, handler, status",
        "SELECT deployment_id, service_name, status, SUM(num_entries) AS count FROM sys_deployment_stats WHERE stage IN ('inbox', 'running', 'suspended', 'paused') GROUP BY deployment_id, service_name, status",
        "SELECT target_service_name AS service_name, target_handler_name AS handler, status, COUNT(1) AS count FROM sys_vqueue_entry_status WHERE status IN ('paused', 'backing-off') AND deployment IN ('dp_gone') GROUP BY target_service_name, target_handler_name, status",
        "SELECT id, MAX(appended_at) AS appended_at FROM sys_journal_events WHERE id IN ('inv_paused', 'inv_running', 'inv_retry', 'inv_any') AND event_type IN ('Paused', 'TransientError') GROUP BY id",
        "SELECT id, completion_failure, completion_failure_code, completed_at FROM sys_invocation_status WHERE id IN ('inv_failed')",
        "SELECT id, event_type, appended_at, event_json FROM sys_journal_events WHERE id IN ('inv_paused', 'inv_running', 'inv_retry', 'inv_any') AND event_type IN ('Paused', 'TransientError') AND appended_at IN ('2026-01-01T00:01:00.000Z', '2026-01-01T00:09:00.000Z', '2026-01-01T00:08:00.000Z')",
      ]
    `);
    expect(body).toMatchInlineSnapshot(`
      {
        "asOf": "2026-01-01T00:10:00.000Z",
        "groups": [
          {
            "count": 1695,
            "error": {
              "at": "2026-01-01T00:01:00.000Z",
              "code": 500,
              "invocationId": "inv_paused",
              "message": "cannot parse export-45.csv",
            },
            "handler": "run",
            "kind": "paused",
            "oldestAt": "2025-12-30T06:00:00.000Z",
            "recent": 55,
            "service": "Imports",
          },
          {
            "count": 3,
            "handler": "close",
            "kind": "paused",
            "oldestAt": "2025-12-31T08:00:00.000Z",
            "recent": 0,
            "service": "Ledger",
          },
          {
            "count": 1,
            "handler": "restore",
            "kind": "paused",
            "oldestAt": "2025-12-29T12:00:00.000Z",
            "recent": 0,
            "service": "Archive",
          },
          {
            "count": 30,
            "deployment": "dp_old",
            "kind": "removed-deployment",
            "service": "Orders",
          },
          {
            "count": 20,
            "deployment": "dp_older",
            "kind": "removed-deployment",
            "service": "Orders",
          },
          {
            "count": 5,
            "deployment": "dp_gone",
            "kind": "removed-deployment",
            "service": "Archive",
          },
          {
            "count": 88,
            "error": {
              "at": "2026-01-01T00:07:00.000Z",
              "code": 400,
              "invocationId": "inv_failed",
              "message": "invalid device token",
            },
            "failureRate": 0.08997955010224949,
            "handler": "push",
            "kind": "failed",
            "service": "Notifications",
            "usualFailureRate": 0.00398406374501992,
          },
          {
            "count": 6,
            "error": {
              "at": "2026-01-01T00:08:00.000Z",
              "code": 500,
              "invocationId": "inv_running",
              "message": "abort timeout fired",
            },
            "handler": "build",
            "kind": "retrying-running",
            "oldestAt": "2025-12-31T22:00:00.000Z",
            "recent": 2,
            "service": "Reports",
          },
          {
            "count": 833,
            "error": {
              "at": "2026-01-01T00:09:00.000Z",
              "code": 503,
              "invocationId": "inv_retry",
              "message": "503 Service Unavailable",
            },
            "handler": "deliver",
            "kind": "retrying",
            "oldestAt": "2025-12-30T00:00:00.000Z",
            "recent": 12,
            "service": "Webhooks",
          },
          {
            "count": 2,
            "handler": "reindex",
            "kind": "running-long",
            "oldestAt": "2025-12-31T23:23:00.000Z",
            "recent": 1,
            "service": "Search",
          },
        ],
        "queryDurationMs": 0,
      }
    `);
  });

  it('keeps what it could read when a check fails, leaves out what it could not count, and reads no errors when nothing needs attention', async () => {
    const failing = contextWith(
      {
        'invocations-v2/attention-problems': [
          {
            service_name: 'Imports',
            handler: 'run',
            status: 'paused',
            count: 2,
            sample_id: 'inv_any',
            oldest_at: '2025-12-31T00:00:00Z',
            created_recently: 0,
          },
        ],
        'invocations-v2/attention-recent-samples': new Error('rate limited'),
        'invocations-v2/attention-paused-since': new Error('rate limited'),
        'invocations-v2/attention-running': new Error('rate limited'),
        'invocations-v2/attention-error-times': new Error('rate limited'),
      },
      new Error('admin API down'),
    );

    expect(await attention(failing.context)).toEqual({
      asOf: '2026-01-01T00:10:00.000Z',
      groups: [
        {
          kind: 'paused',
          service: 'Imports',
          handler: 'run',
          count: 2,
          oldestAt: '2025-12-31T00:00:00.000Z',
        },
      ],
      unavailable: ['running', 'deployments'],
      queryDurationMs: 0,
    });

    const empty = contextWith({});
    expect(await attention(empty.context)).toEqual({
      asOf: '2026-01-01T00:10:00.000Z',
      groups: [],
      queryDurationMs: 0,
    });
    expect(empty.query.mock.calls.map(([, id]) => id)).toEqual([
      'invocations-v2/attention-problems',
      'invocations-v2/attention-recent-samples',
      'invocations-v2/attention-paused-since',
      'invocations-v2/attention-running',
      'invocations-v2/attention-recent-completions',
      'invocations-v2/attention-kept-completions',
      'invocations-v2/attention-pinned-deployments',
    ]);
  });

  it('leaves pinned invocations in their groups and names the deployment check when the pinned read fails', async () => {
    const { context } = contextWith({
      'invocations-v2/attention-problems': [
        {
          service_name: 'Archive',
          handler: 'run',
          status: 'paused',
          count: 4,
          oldest_at: '2025-12-29T00:00:00Z',
          created_recently: 0,
        },
      ],
      'invocations-v2/attention-pinned-deployments': [
        {
          deployment_id: 'dp_gone',
          service_name: 'Archive',
          status: 'paused',
          count: 4,
        },
      ],
      'invocations-v2/attention-pinned-problems': new Error('rate limited'),
    });

    expect(await attention(context)).toEqual({
      asOf: '2026-01-01T00:10:00.000Z',
      groups: [
        {
          kind: 'paused',
          service: 'Archive',
          handler: 'run',
          count: 4,
          recent: 0,
          oldestAt: '2025-12-29T00:00:00.000Z',
        },
      ],
      unavailable: ['deployments'],
      queryDurationMs: 0,
    });
  });

  it('shows failures only when a handler fails clearly more often than before', async () => {
    const recent = (failed: number, succeeded: number) => [
      {
        service_name: 'Orders',
        handler: 'place',
        status: 'failed',
        count: failed,
        sample_id: 'inv_failed',
      },
      {
        service_name: 'Orders',
        handler: 'place',
        status: 'succeeded',
        count: succeeded,
      },
    ];
    const kept = (failed: number, succeeded: number) => [
      {
        service_name: 'Orders',
        handler: 'place',
        status: 'failed',
        count: failed,
      },
      {
        service_name: 'Orders',
        handler: 'place',
        status: 'succeeded',
        count: succeeded,
      },
    ];
    const kinds = async (recentRows: Rows, keptRows: Rows) => {
      const { context } = contextWith({
        'invocations-v2/attention-recent-completions': recentRows,
        'invocations-v2/attention-kept-completions': keptRows,
      });
      const body = (await attention(context)) as {
        groups: { kind: string; usualFailureRate?: number }[];
      };
      return body.groups.map(({ kind, usualFailureRate }) => ({
        kind,
        usualFailureRate,
      }));
    };

    expect(await kinds(recent(45, 2220), kept(419, 20970))).toEqual([]);
    expect(await kinds(recent(4, 0), kept(4, 0))).toEqual([]);
    expect(await kinds(recent(6, 10), kept(6, 10))).toEqual([
      { kind: 'failed', usualFailureRate: undefined },
    ]);
    expect(await kinds(recent(60, 940), kept(100, 9900))).toEqual([
      { kind: 'failed', usualFailureRate: 40 / 9000 },
    ]);
  });
});
