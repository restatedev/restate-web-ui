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

const asOf = '2026-01-01T00:10:00.000Z';
const hourAgo = '2025-12-31T23:10:00.000Z';
const target = { service_name: 'Invoices', handler: 'send' };
async function attention(context: QueryContext, details = true) {
  const response = await attentionInvocationsV2.call(
    context,
    details ? { asOf } : {},
  );
  return response.json();
}
describe('attentionInvocationsV2', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(asOf);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('uses only gauges and the registry by default, keeping overlapping live pins', async () => {
    const { context, query, adminApi } = contextWith(
      {
        'invocations-v2/attention-gauges': [
          { ...target, status: 'paused', count: 3 },
          { ...target, status: 'backing-off', count: '4' },
        ],
        'invocations-v2/attention-pinned-deployments': [
          { ...target, deployment_id: 'dp_live', status: 'paused', count: 1 },
          { ...target, deployment_id: 'dp_old', status: 'paused', count: 2 },
          { ...target, deployment_id: 'dp_old', status: 'suspended', count: 3 },
          { ...target, deployment_id: null, status: 'backing-off', count: 4 },
        ],
      },
      [{ id: 'dp_live' }],
    );
    expect((await attention(context, false)).groups).toEqual([
      { kind: 'paused', service: 'Invoices', handler: 'send', count: 3 },
      { kind: 'retrying', service: 'Invoices', handler: 'send', count: 4 },
      {
        kind: 'removed-deployment',
        service: 'Invoices',
        deployment: 'dp_old',
        count: 5,
        byStatus: { paused: 2, suspended: 3 },
      },
    ]);
    expect(adminApi).toHaveBeenCalledWith('/deployments');
    expect(statements(query)).toEqual([
      expect.stringContaining(
        "FROM sys_service_stats WHERE status IN ('paused', 'backing-off') AND kind = 'invocation'",
      ),
      expect.stringContaining(
        "FROM sys_deployment_stats WHERE stage IN ('inbox', 'running', 'suspended', 'paused')",
      ),
    ]);
  });

  it('uses current transitions for pause/backoff ages and selects one example per handler and status', async () => {
    const { context, query } = contextWith({
      'invocations-v2/attention-problems': [
        {
          ...target,
          status: 'paused',
          count: 12,
          oldest_at: hourAgo,
          recent: '2',
          sample_id: 'inv_paused',
        },
        {
          ...target,
          status: 'backing-off',
          count: 7,
          oldest_at: hourAgo,
          recent: '3',
          sample_id: 'inv_retry',
        },
      ],
      'invocations-v2/attention-pinned-deployments': [
        { ...target, deployment_id: 'dp_old', status: 'paused', count: 2 },
      ],
      'invocations-v2/attention-error-times': [
        { id: 'inv_paused', appended_at: hourAgo },
        { id: 'inv_retry', appended_at: asOf },
      ],
      'invocations-v2/attention-errors': [
        { id: 'inv_paused', appended_at: hourAgo, event_json: PAUSED_EVENT },
        {
          id: 'inv_retry',
          appended_at: hourAgo,
          event_json: OLDER_RETRY_EVENT,
        },
        { id: 'inv_retry', appended_at: asOf, event_json: LATEST_RETRY_EVENT },
      ],
    });
    const data = await attention(context);
    expect(data.groups).toMatchObject([
      {
        kind: 'paused',
        count: 12,
        recent: 2,
        oldestAt: hourAgo,
        error: {
          invocationId: 'inv_paused',
          message: 'cannot parse export-45.csv',
        },
      },
      {
        kind: 'retrying',
        count: 7,
        recent: 3,
        oldestAt: hourAgo,
        error: { invocationId: 'inv_retry', code: 503 },
      },
      { kind: 'removed-deployment', count: 2 },
    ]);
    const [sql] = statements(query);
    expect(sql).toContain(
      "transitioned_at >= '2025-12-31T23:10:00.000Z' AND transitioned_at < '2026-01-01T00:10:00.000Z'",
    );
    expect(sql).toContain(
      "WHERE status IN ('paused', 'backing-off') AND entry_kind = 'invocation'",
    );
    expect(sql).not.toContain('created_at');
  });

  it('keeps the previous and current denominators with failed separate from killed and cancelled', async () => {
    const { context, query } = contextWith({
      'invocations-v2/attention-recent-completions': [
        {
          ...target,
          status: 'failed',
          count: 5,
          recent: 2,
          last_at: hourAgo,
          sample_id: 'inv_failed',
        },
        { ...target, status: 'succeeded', count: 8, recent: 4 },
        { ...target, status: 'cancelled', count: 3, recent: 3 },
        { ...target, status: 'killed', count: 1, recent: 1 },
        {
          ...target,
          handler: 'other',
          status: 'cancelled',
          count: 3,
          recent: 3,
        },
        { ...target, handler: 'new', status: 'failed', count: 1, recent: 1 },
        { ...target, handler: 'old', status: 'failed', count: 1, recent: 0 },
      ],
      'invocations-v2/attention-failures': [
        {
          id: 'inv_failed',
          completion_failure: '[409] bad state',
          completion_failure_code: 409,
          completed_at: hourAgo,
        },
      ],
    });
    expect((await attention(context)).groups).toMatchObject([
      {
        kind: 'failed',
        handler: 'send',
        count: 2,
        completed: 10,
        failureRate: 0.2,
        previousCompleted: 7,
        previousFailed: 3,
        lastFailedAt: hourAgo,
        error: { invocationId: 'inv_failed', code: 409, message: 'bad state' },
      },
      {
        kind: 'failed',
        handler: 'new',
        count: 1,
        completed: 1,
        previousCompleted: 0,
        previousFailed: 0,
      },
    ]);
    expect(statements(query).join(' ')).toContain(
      "WHERE stage = 'finished' AND entry_kind = 'invocation' AND transitioned_at >= '2025-12-31T22:10:00.000Z' AND transitioned_at < '2026-01-01T00:10:00.000Z'",
    );
  });

  it('counts attempts with retries independently of their duration or prior suspensions', async () => {
    const { context, query } = contextWith({
      'invocations-v2/attention-running': [
        {
          ...target,
          retried: 4,
          running_long: 2,
          retried_since: hourAgo,
          running_since: hourAgo,
        },
      ],
    });
    expect((await attention(context)).groups).toMatchObject([
      { kind: 'retrying-running', count: 4, oldestAt: hourAgo },
      { kind: 'running-long', count: 2, oldestAt: hourAgo },
    ]);
    const sql = statements(query).find((x) => x.includes("stage = 'running'"));
    expect(sql).toContain("transitioned_at <= '2025-12-31T23:55:00.000Z'");
    expect(sql).toContain('num_errors > 0');
    expect(sql).not.toContain('num_suspensions');
  });

  it('bounds enrichment to ten samples while retaining every group', async () => {
    const { context, query } = contextWith({
      'invocations-v2/attention-problems': Array.from(
        { length: 15 },
        (_, i) => ({
          ...target,
          status: 'paused',
          count: i + 1,
          handler: 'h' + i,
          sample_id: 'inv_' + i,
        }),
      ),
    });
    expect((await attention(context)).groups).toHaveLength(15);
    const sql = statements(query).find((x) => x.includes('sys_journal_events'));
    expect(sql?.match(/inv_\d+/g)).toHaveLength(10);
    expect(sql).not.toContain("'inv_4'");
  });

  it('preserves independent groups when checks or examples fail', async () => {
    const failure = new Error('unavailable');
    const { context } = contextWith(
      {
        'invocations-v2/attention-problems': [
          { ...target, status: 'paused', count: 4, sample_id: 'inv_x' },
        ],
        'invocations-v2/attention-running': failure,
        'invocations-v2/attention-recent-completions': failure,
        'invocations-v2/attention-error-times': failure,
      },
      failure,
    );
    const data = await attention(context);
    expect(data.groups).toEqual([
      { service: 'Invoices', handler: 'send', kind: 'paused', count: 4 },
    ]);
    expect(data.unavailable).toEqual([
      'deployments',
      'running',
      'failures',
      'examples',
    ]);
  });

  it('retains the independent completion example if journal reads fail', async () => {
    const { context } = contextWith({
      'invocations-v2/attention-problems': [
        { ...target, status: 'paused', count: 3, sample_id: 'inv_paused' },
      ],
      'invocations-v2/attention-recent-completions': [
        {
          ...target,
          status: 'failed',
          count: 1,
          recent: 1,
          sample_id: 'inv_failed',
        },
      ],
      'invocations-v2/attention-error-times': new Error('unavailable'),
      'invocations-v2/attention-failures': [
        { id: 'inv_failed', completion_failure: 'bad state' },
      ],
    });
    const data = await attention(context);
    expect(data.groups[1]).toMatchObject({
      kind: 'failed',
      error: { message: 'bad state' },
    });
    expect(data.unavailable).toEqual(['examples']);
  });

  it('rejects invalid snapshots before querying', async () => {
    const { context, query } = contextWith({});
    expect(
      (await attentionInvocationsV2.call(context, { asOf: 'bad' })).status,
    ).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });
});
