import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { components } from '@restate/data-access-admin-api-spec';
import { attentionInvocationsV2 } from '../attentionInvocationsV2.js';
import type { QueryId } from '../../../queryDefinitions.js';
import { INVOCATION_ENTRY_INDEX_FEATURES } from '../../../uiFeatures.js';
import type { QueryContext } from '../../shared.js';
import { testContext } from '../../testContext.js';

type Rows = Record<string, unknown>[];
type AttentionQueryId = Extract<QueryId, `invocations-v2/attention-${string}`>;

const ID = 'invocations-v2/attention-';
const asOf = '2026-01-01T02:00:00.000Z';
const hourAgo = '2026-01-01T01:00:00.000Z';
const recently = '2026-01-01T01:55:00.000Z';
const longAgo = '2025-12-20T08:00:00.000Z';
const billing = { service_name: 'acme.Billing', handler: 'charge' };
const emails = { service_name: 'Emails', handler: 'send' };

function contextWith(
  rows: Partial<Record<AttentionQueryId, Rows | Error>>,
  deployments: { id: string; created_at?: string }[] | Error = [],
) {
  const query = vi.fn(async (_sql: string, id: QueryId) => {
    const result = rows[id as AttentionQueryId] ?? [];
    if (result instanceof Error) throw result;
    return { rows: result };
  });
  const adminApi = vi.fn(async () => {
    if (deployments instanceof Error) throw deployments;
    return { deployments };
  });
  const context = testContext({
    query,
    adminApi: adminApi as QueryContext['adminApi'],
    baseUrl: '',
    features: new Set(INVOCATION_ENTRY_INDEX_FEATURES),
  });
  const sql = (name: string) =>
    query.mock.calls
      .filter(([, id]) => id === ID + name)
      .map(([statement]) =>
        statement
          .replace(/\s+/g, ' ')
          .replace(/\( /g, '(')
          .replace(/ \)/g, ')'),
      );
  return { context, query, sql };
}

async function attention(context: QueryContext) {
  const response = await attentionInvocationsV2.call(context);
  return (await response.json()) as components['schemas']['AttentionInvocationsV2Response'];
}

describe('attentionInvocationsV2', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(asOf);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('reads only bounded tables when nothing needs attention', async () => {
    const { context, query, sql } = contextWith({
      'invocations-v2/attention-handler-stats': [
        { ...emails, status: 'succeeded', count: 90 },
        { ...emails, status: 'scheduled', count: 5 },
      ],
    });

    expect(await attention(context)).toEqual({
      asOf,
      completedSince: hourAgo,
      retainedCompletions: 90,
      groups: [],
      retryingWithoutBackoff: 0,
      handlers: [],
      deployments: [],
      queryDurationMs: 0,
    });
    expect(query.mock.calls.map(([, id]) => id).sort()).toEqual([
      'invocations-v2/attention-completions',
      'invocations-v2/attention-deployment-stats',
      'invocations-v2/attention-fast-retries',
      'invocations-v2/attention-handler-stats',
      'invocations-v2/attention-problems',
      'invocations-v2/attention-running',
    ]);
    expect(sql('problems')).toEqual([
      "SELECT target_service_name AS service_name, target_handler_name AS handler, status, ascii(right(entry_id, 1)) % 16 AS bucket, COUNT(1) AS count, SUM(CASE WHEN transitioned_at >= '2026-01-01T01:00:00.000Z' THEN 1 ELSE 0 END) AS recent, MIN(transitioned_at) AS oldest_at, first_value(entry_id ORDER BY transitioned_at DESC, entry_id) AS sample_id FROM sys_vqueue_entry_status WHERE status IN ('paused', 'backing-off') AND entry_kind = 'invocation' GROUP BY target_service_name, target_handler_name, status, bucket",
    ]);
    expect(sql('fast-retries')).toEqual([
      'SELECT id, last_failure_error_code, substr(last_failure, 1, 1000) AS last_failure FROM sys_invocation_state WHERE retry_count >= 5 AND last_failure IS NOT NULL LIMIT 1000',
    ]);
    expect(sql('running')).toEqual([
      "SELECT target_service_name AS service_name, target_handler_name AS handler, COUNT(1) AS running, SUM(CASE WHEN transitioned_at <= '2026-01-01T01:55:00.000Z' THEN 1 ELSE 0 END) AS running_0, SUM(CASE WHEN transitioned_at <= '2026-01-01T01:45:00.000Z' THEN 1 ELSE 0 END) AS running_1, SUM(CASE WHEN transitioned_at <= '2026-01-01T01:30:00.000Z' THEN 1 ELSE 0 END) AS running_2, SUM(CASE WHEN transitioned_at <= '2026-01-01T01:00:00.000Z' THEN 1 ELSE 0 END) AS running_3, SUM(CASE WHEN transitioned_at <= '2025-12-31T23:00:00.000Z' THEN 1 ELSE 0 END) AS running_4, SUM(CASE WHEN transitioned_at <= '2025-12-31T20:00:00.000Z' THEN 1 ELSE 0 END) AS running_5, SUM(CASE WHEN transitioned_at <= '2025-12-31T14:00:00.000Z' THEN 1 ELSE 0 END) AS running_6, SUM(CASE WHEN transitioned_at <= '2025-12-31T02:00:00.000Z' THEN 1 ELSE 0 END) AS running_7, MIN(transitioned_at) AS running_since FROM sys_vqueue_entry_status WHERE stage = 'running' AND entry_kind = 'invocation' GROUP BY target_service_name, target_handler_name",
    ]);
    expect(sql('handler-stats')).toEqual([
      "SELECT service_name, handler, status, SUM(num_entries) AS count FROM sys_service_stats WHERE kind = 'invocation' GROUP BY service_name, handler, status",
    ]);
    expect(sql('deployment-stats')).toEqual([
      'SELECT deployment_id, service_name, status, SUM(num_entries) AS count FROM sys_deployment_stats GROUP BY deployment_id, service_name, status',
    ]);
    expect(sql('completions')).toEqual([
      "SELECT target_service_name AS service_name, target_handler_name AS handler, status, CASE WHEN status = 'failed' THEN ascii(right(entry_id, 1)) % 16 END AS bucket, COUNT(1) AS count, MIN(transitioned_at) AS first_at, MAX(transitioned_at) AS last_at, first_value(entry_id ORDER BY transitioned_at DESC, entry_id) AS sample_id FROM sys_vqueue_entry_status WHERE stage = 'finished' AND entry_kind = 'invocation' AND transitioned_at >= '2026-01-01T01:00:00.000Z' AND transitioned_at < '2026-01-01T02:00:00.000Z' GROUP BY target_service_name, target_handler_name, status, bucket",
    ]);
  });

  it('adds up the sampled buckets and groups the errors behind them', async () => {
    const paused = (id: string, count: number, oldest_at: string) => ({
      ...billing,
      status: 'paused',
      count,
      recent: 1,
      oldest_at,
      sample_id: id,
    });
    const event = (id: string, error_message: string) => ({
      id,
      appended_at: recently,
      event_json: JSON.stringify({
        ty: 'Paused',
        last_failure: { error_code: 500, error_message },
      }),
    });
    const { context, sql } = contextWith({
      'invocations-v2/attention-problems': [
        paused('inv_b', 3, recently),
        paused('inv_a', '2' as unknown as number, longAgo),
        paused('inv_c', 1, recently),
      ],
      'invocations-v2/attention-error-times': [
        { id: 'inv_a', first_at: longAgo, last_at: recently },
        { id: 'inv_b', first_at: hourAgo, last_at: recently },
        { id: 'inv_c', first_at: hourAgo, last_at: recently },
      ],
      'invocations-v2/attention-errors': [
        event('inv_a', 'cannot parse export-1.csv\n    at parse'),
        event('inv_b', 'cannot parse export-22.csv'),
        event('inv_c', 'access denied'),
        {
          ...event('inv_c', 'older error in the same journal'),
          appended_at: hourAgo,
        },
      ],
    });

    expect((await attention(context)).groups).toEqual([
      {
        kind: 'paused',
        service: 'acme.Billing',
        handler: 'charge',
        count: 6,
        recent: 3,
        oldestAt: longAgo,
        causes: [
          {
            key: '500 cannot parse export-#.csv',
            message: 'cannot parse export-1.csv',
            code: 500,
            count: 2,
            firstAt: longAgo,
            invocationId: 'inv_a',
          },
          {
            key: '500 access denied',
            message: 'access denied',
            code: 500,
            count: 1,
            firstAt: hourAgo,
            invocationId: 'inv_c',
          },
        ],
      },
    ]);
    expect(sql('error-times')).toEqual([
      "SELECT id, COALESCE(event_json->>'related_command_index', event_json->'last_failure'->>'related_command_index', CONCAT('after ', after_journal_entry_index)) AS step, MIN(appended_at) AS first_at, MAX(appended_at) AS last_at FROM sys_journal_events WHERE id IN ('inv_a', 'inv_b', 'inv_c') AND event_type IN ('Paused', 'TransientError') GROUP BY id, step",
    ]);
    expect(sql('errors')).toEqual([
      "SELECT id, appended_at, event_json FROM sys_journal_events WHERE id IN ('inv_a', 'inv_b', 'inv_c') AND event_type IN ('Paused', 'TransientError') AND appended_at IN ('2026-01-01T01:55:00.000Z')",
    ]);
  });

  it('reads the error of each kind of journal event', async () => {
    const row = (id: string, event: object | string) => ({
      id,
      appended_at: recently,
      event_json: typeof event === 'string' ? event : JSON.stringify(event),
    });
    const ids = ['inv_empty', 'inv_retry', 'inv_broken'];
    const { context } = contextWith({
      'invocations-v2/attention-problems': ids.map((sample_id, index) => ({
        service_name: `Service${index}`,
        handler: null,
        status: index === 1 ? 'backing-off' : 'paused',
        count: 1,
        sample_id,
      })),
      'invocations-v2/attention-error-times': ids.map((id) => ({
        id,
        first_at: recently,
        last_at: recently,
      })),
      'invocations-v2/attention-errors': [
        row('inv_empty', { ty: 'Paused', last_failure: null }),
        row('inv_retry', {
          ty: 'TransientError',
          error_code: 570,
          error_message: 'journal mismatch',
          restate_doc_error_code: 'RT0016',
        }),
        row('inv_broken', '{'),
      ],
    });

    expect(
      (await attention(context)).groups.map(({ service, kind, causes }) => [
        service,
        kind,
        causes.map(({ key, message }) => [key, message]),
      ]),
    ).toEqual([
      ['Service0', 'paused', [['', '']]],
      ['Service1', 'backing-off', [['RT0016', 'journal mismatch']]],
      ['Service2', 'paused', []],
    ]);
  });

  it('starts the problem at the current journal position, not at an error it recovered from', async () => {
    const { context } = contextWith({
      'invocations-v2/attention-problems': [
        {
          ...billing,
          status: 'backing-off',
          count: 1,
          sample_id: 'inv_1',
        },
      ],
      'invocations-v2/attention-error-times': [
        {
          id: 'inv_1',
          step: '4',
          first_at: hourAgo,
          last_at: recently,
        },
        {
          id: 'inv_1',
          step: '1',
          first_at: longAgo,
          last_at: longAgo,
        },
      ],
      'invocations-v2/attention-errors': [
        {
          id: 'inv_1',
          appended_at: recently,
          event_json: JSON.stringify({
            ty: 'TransientError',
            error_message: 'still failing',
          }),
        },
      ],
    });

    expect((await attention(context)).groups[0]?.causes).toMatchObject([
      { message: 'still failing', firstAt: hourAgo },
    ]);
  });

  it('finds retries that never leave the running stage', async () => {
    const { context, sql } = contextWith({
      'invocations-v2/attention-fast-retries': [
        {
          id: 'inv_1',
          last_failure: '[500 Internal] HTTP 429 from api\n    at call',
        },
        {
          id: 'inv_2',
          last_failure: '[500 Internal] HTTP 429 from api',
        },
        { id: 'inv_finished', last_failure: '[500] late' },
      ],
      'invocations-v2/attention-fast-retry-entries': [
        { ...billing, entry_id: 'inv_1', transitioned_at: recently },
        { ...billing, entry_id: 'inv_2', transitioned_at: hourAgo },
      ],
    });

    expect((await attention(context)).groups).toEqual([
      {
        kind: 'retrying',
        service: 'acme.Billing',
        handler: 'charge',
        count: 2,
        oldestAt: hourAgo,
        causes: [
          {
            key: '500 http 429 from api',
            message: 'HTTP 429 from api',
            code: 500,
            count: 2,
            firstAt: hourAgo,
            invocationId: 'inv_1',
          },
        ],
      },
    ]);
    expect(sql('fast-retry-entries')).toEqual([
      "SELECT entry_id, target_service_name AS service_name, target_handler_name AS handler, transitioned_at FROM sys_vqueue_entry_status WHERE entry_id IN ('inv_1', 'inv_2', 'inv_finished') AND stage = 'running'",
    ]);
  });

  it('counts all fast retries when it reads only some of them', async () => {
    const { context, sql } = contextWith({
      'invocations-v2/attention-fast-retry-count': [{ count: '24000' }],
      'invocations-v2/attention-fast-retries': Array.from(
        { length: 1_000 },
        (_, index) => ({ id: `inv_${index}`, last_failure: 'x' }),
      ),
      'invocations-v2/attention-fast-retry-entries': [
        { ...billing, entry_id: 'inv_7', transitioned_at: recently },
      ],
    });

    const data = await attention(context);
    expect(data.groups[0]).toMatchObject({ count: 1, countIsPartial: true });
    expect(data.retryingWithoutBackoff).toBe(24_000);
    expect(sql('fast-retry-count')).toEqual([
      'SELECT COUNT(1) AS count FROM sys_invocation_state WHERE retry_count >= 5 AND last_failure IS NOT NULL',
    ]);
  });

  it('compares recent completions with what each handler has due, running and retained', async () => {
    const { context, sql } = contextWith({
      'invocations-v2/attention-handler-stats': [
        { ...emails, status: 'new', count: 4 },
        { ...emails, status: 'backing-off', count: 1 },
        { ...emails, status: 'scheduled', count: 50 },
        { ...emails, status: 'succeeded', count: 900 },
        { ...emails, status: 'failed', count: 100 },
        { ...emails, status: 'killed', count: 7 },
      ],
      'invocations-v2/attention-running': [
        {
          ...emails,
          running: 3,
          running_0: 2,
          running_1: 1,
          running_since: hourAgo,
        },
      ],
      'invocations-v2/attention-completions': [
        {
          ...emails,
          status: 'succeeded',
          count: 40,
          first_at: hourAgo,
          last_at: asOf,
        },
        {
          ...emails,
          status: 'failed',
          count: 2,
          first_at: hourAgo,
          last_at: recently,
          sample_id: 'inv_f',
        },
        { ...emails, status: 'killed', count: 9, last_at: asOf },
      ],
      'invocations-v2/attention-failures': [
        {
          id: 'inv_f',
          completion_failure: '[500 Internal] Boom\n    at send',
          completion_failure_code: 500,
          pinned_deployment_id: 'dp_2',
        },
      ],
    });

    expect((await attention(context)).handlers).toEqual([
      {
        service: 'Emails',
        handler: 'send',
        due: 5,
        running: 3,
        runningByAge: [
          { olderThanMs: 300_000, count: 2 },
          { olderThanMs: 900_000, count: 1 },
          { olderThanMs: 1_800_000, count: 0 },
          { olderThanMs: 3_600_000, count: 0 },
          { olderThanMs: 10_800_000, count: 0 },
          { olderThanMs: 21_600_000, count: 0 },
          { olderThanMs: 43_200_000, count: 0 },
          { olderThanMs: 86_400_000, count: 0 },
        ],
        runningSince: hourAgo,
        completed: 42,
        failed: 2,
        retainedCompleted: 1_000,
        retainedFailed: 100,
        firstCompletedAt: hourAgo,
        lastCompletedAt: asOf,
        lastFailedAt: recently,
        causes: [
          {
            key: '500 boom',
            message: 'Boom',
            code: 500,
            count: 1,
            invocationId: 'inv_f',
          },
        ],
        failedDeployments: [{ id: 'dp_2', count: 1 }],
      },
    ]);
    expect(sql('completion-window')).toEqual([]);
    expect(sql('usual-run')).toHaveLength(2);
    expect(sql('failures')).toEqual([
      "SELECT id, completion_failure, completion_failure_code, pinned_deployment_id FROM sys_invocation_status WHERE id IN ('inv_f')",
    ]);
  });

  it.each([
    [250_000, hourAgo, hourAgo],
    [250_001, '2026-01-01T01:20:00.000Z', '2026-01-01T01:30:00.000Z'],
    [250_001, '2026-01-01T01:40:00.000Z', '2026-01-01T01:45:00.000Z'],
    [250_001, '2026-01-01T01:50:00.000Z', '2026-01-01T01:55:00.000Z'],
    [250_001, '2026-01-01T01:58:00.000Z', '2026-01-01T01:58:00.001Z'],
  ])(
    'when the newest %i completions go back to %s, reads them since %s',
    async (count, oldest_at, completedSince) => {
      const { context, sql } = contextWith({
        'invocations-v2/attention-handler-stats': [
          { ...emails, status: 'succeeded', count: 250_000 },
          { ...emails, status: 'cancelled', count: 1 },
        ],
        'invocations-v2/attention-completion-window': [{ count, oldest_at }],
      });

      expect(await attention(context)).toMatchObject({
        completedSince,
        retainedCompletions: 250_001,
      });
      expect(sql('completion-window')).toEqual([
        "SELECT COUNT(1) AS count, MIN(transitioned_at) AS oldest_at FROM (SELECT transitioned_at FROM sys_vqueue_entry_status WHERE stage = 'finished' AND entry_kind = 'invocation' AND transitioned_at >= '2026-01-01T01:00:00.000Z' ORDER BY transitioned_at DESC LIMIT 250001)",
      ]);
      expect(sql('completions')[0]).toContain(
        `transitioned_at >= '${completedSince}'`,
      );
    },
  );

  const usualRunSql = (before: string, since: string) =>
    `SELECT COUNT(run_ms) AS count, approx_percentile_cont(run_ms, 0.99) AS usual_run_ms, MAX(run_ms) AS longest_run_ms FROM (SELECT CAST(transitioned_at AS BIGINT) - CAST(first_attempt_at AS BIGINT) AS run_ms FROM sys_vqueue_entry_status WHERE entry_id IN (SELECT entry_id FROM (SELECT entry_id, transitioned_at, status, target_service_name, target_handler_name FROM sys_vqueue_entry_status WHERE stage = 'finished' AND entry_kind = 'invocation' AND transitioned_at >= '${since}' AND transitioned_at <= '${before}' ORDER BY transitioned_at DESC LIMIT 250000) WHERE status IN ('succeeded', 'failed') AND target_service_name = 'Emails' AND target_handler_name = 'send' ORDER BY transitioned_at DESC LIMIT 1000))`;
  const beforeOldestRun = usualRunSql(longAgo, '2025-12-19T08:00:00.000Z');
  const beforeNow = usualRunSql(asOf, '2025-12-31T02:00:00.000Z');

  it.each([
    ['the oldest attempt', 0, [beforeOldestRun, beforeNow]],
    ['now when it still completes', 40, [beforeNow, beforeOldestRun]],
  ])(
    'reads how long a handler usually runs before %s, then tries the other',
    async (_, completed, queries) => {
      const usualRuns = async (count: number) => {
        const { context, sql } = contextWith({
          'invocations-v2/attention-handler-stats': [
            { ...emails, status: 'succeeded', count: 900 },
          ],
          'invocations-v2/attention-running': [
            { ...emails, running: 3, running_1: 3, running_since: longAgo },
          ],
          'invocations-v2/attention-completions': [
            {
              ...emails,
              status: 'succeeded',
              count: completed,
              first_at: hourAgo,
              last_at: asOf,
            },
          ],
          'invocations-v2/attention-usual-run': [
            { count, usual_run_ms: 1_999.6, longest_run_ms: 9_000 },
          ],
        });
        const { handlers } = await attention(context);
        return [
          sql('usual-run'),
          handlers[0]?.usualRunMs,
          handlers[0]?.longestRunMs,
        ];
      };

      expect(await usualRuns(20)).toEqual([[queries[0]], 2_000, 9_000]);
      expect(await usualRuns(19)).toEqual([queries, undefined, undefined]);
    },
  );

  it('reads the usual run only when it can change what is shown', async () => {
    const readsUsualRun = async (
      running: Record<string, unknown>,
      completions: Record<string, unknown> = {},
      retained = 500,
    ) => {
      const { context, sql } = contextWith({
        'invocations-v2/attention-handler-stats': [
          { ...emails, status: 'succeeded', count: retained },
        ],
        'invocations-v2/attention-running': [
          { ...emails, running: 3, running_since: recently, ...running },
        ],
        'invocations-v2/attention-completions': [
          {
            ...emails,
            status: 'succeeded',
            count: 200,
            first_at: hourAgo,
            last_at: asOf,
            ...completions,
          },
        ],
        'invocations-v2/attention-usual-run': [
          { count: 100, usual_run_ms: 2_000, longest_run_ms: 2_000 },
        ],
      });
      await attention(context);
      return sql('usual-run').length > 0;
    };

    expect(await readsUsualRun({})).toBe(false);
    expect(await readsUsualRun({ running_0: 3 })).toBe(false);
    expect(await readsUsualRun({ running_0: 3 }, { last_at: hourAgo })).toBe(
      true,
    );
    expect(await readsUsualRun({ running_0: 3 }, { count: 2 })).toBe(true);
    expect(await readsUsualRun({ running_1: 1 })).toBe(true);
    expect(await readsUsualRun({ running_1: 1 }, { count: 5 }, 5)).toBe(false);
    expect(await readsUsualRun({ running_1: 1 }, {}, 0)).toBe(true);
  });

  it('compares the handlers that lost most first, and keeps what it could read', async () => {
    const handlers = Array.from({ length: 24 }, (_, index) => ({
      service_name: `S${index + 10}`,
      handler: 'run',
    }));
    const { context, query } = contextWith({
      'invocations-v2/attention-handler-stats': handlers.map((row, index) => ({
        ...row,
        status: 'succeeded',
        count: index === 22 ? 5_000 : 100 + index,
      })),
      'invocations-v2/attention-running': handlers.map((row) => ({
        ...row,
        running: 30,
        running_1: 30,
        running_since: longAgo,
      })),
      'invocations-v2/attention-completions': [
        {
          ...handlers[23],
          status: 'succeeded',
          count: 200,
          first_at: hourAgo,
          last_at: asOf,
        },
      ],
      'invocations-v2/attention-usual-run': [
        { count: 100, usual_run_ms: 2_000, longest_run_ms: 2_000 },
      ],
    });
    const answer = query.getMockImplementation();
    query.mockImplementation(async (sql, id) => {
      if (sql.includes("= 'S31'")) throw new Error('timeout');
      return answer?.(sql, id) ?? { rows: [] };
    });

    const response = await attention(context);

    expect(
      response.handlers
        .filter(({ usualRunMs }) => usualRunMs !== undefined)
        .map(({ service }) => service),
    ).toEqual(['S23', 'S24', 'S25', 'S26', 'S27', 'S28', 'S29', 'S30', 'S32']);
    expect(response.unavailable).toEqual(['running']);
  });

  it('returns unregistered deployments and the versions of failing services', async () => {
    const { context } = contextWith(
      {
        'invocations-v2/attention-problems': [
          { ...emails, status: 'paused', count: 1 },
        ],
        'invocations-v2/attention-deployment-stats': [
          {
            deployment_id: 'dp_2',
            service_name: 'Emails',
            status: 'paused',
            count: 1,
          },
          {
            deployment_id: 'dp_2',
            service_name: 'Orders',
            status: 'succeeded',
            count: 1,
          },
          {
            deployment_id: 'dp_gone',
            service_name: 'Exports',
            status: 'suspended',
            count: 4,
          },
          {
            deployment_id: null,
            service_name: 'Emails',
            status: 'new',
            count: 4,
          },
        ],
      },
      [{ id: 'dp_2', created_at: hourAgo }],
    );

    expect((await attention(context)).deployments).toEqual([
      {
        id: 'dp_2',
        service: 'Emails',
        isRegistered: true,
        createdAt: hourAgo,
        byStatus: { paused: 1 },
      },
      {
        id: 'dp_gone',
        service: 'Exports',
        isRegistered: false,
        byStatus: { suspended: 4 },
      },
    ]);
  });

  it('keeps the other checks when some fail', async () => {
    const { context } = contextWith(
      {
        'invocations-v2/attention-problems': [
          { ...emails, status: 'paused', count: 2, sample_id: 'inv_p' },
        ],
        'invocations-v2/attention-error-times': new Error('events'),
        'invocations-v2/attention-completions': new Error('memory limit'),
        'invocations-v2/attention-running': new Error('running'),
      },
      new Error('deployments'),
    );

    const data = await attention(context);
    expect(data.groups).toEqual([
      {
        kind: 'paused',
        service: 'Emails',
        handler: 'send',
        count: 2,
        recent: 0,
        causes: [],
      },
    ]);
    expect(data.completedSince).toBeUndefined();
    expect(data.unavailable?.toSorted()).toEqual([
      'completions',
      'deployments',
      'errors',
      'running',
    ]);
  });

  it('caps the error lookup and spreads it over the groups', async () => {
    const { context, sql } = contextWith({
      'invocations-v2/attention-problems': Array.from(
        { length: 60 },
        (_, service) =>
          Array.from({ length: 16 }, (_unused, bucket) => ({
            service_name: `Service${service}`,
            status: 'paused',
            count: 1,
            sample_id: `inv_${service}_${bucket}`,
          })),
      ).flat(),
    });

    await attention(context);
    const ids = sql('error-times')[0]?.match(/inv_\d+_\d+/g) ?? [];
    expect(ids).toHaveLength(400);
    expect(new Set(ids.map((id) => id.split('_')[1])).size).toBe(60);
  });
});
