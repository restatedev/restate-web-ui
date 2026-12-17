import type {
  RawInvocation,
  Service,
} from '@restate/data-access-admin-api-spec';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { query as queryRouter } from '../query.js';
import { INVOCATION_ENTRY_INDEX_FEATURES } from '../uiFeatures.js';
import type { QueryContext } from './shared.js';
import {
  getWorkflowRun,
  getWorkflowRunStats,
  listWorkflowRuns,
} from './workflows.js';

const workflowService = {
  name: 'OrderWorkflow',
  ty: 'Workflow',
  handlers: [
    { name: 'run', ty: 'Workflow' },
    { name: 'approve', ty: 'Shared' },
    { name: 'status', ty: 'Shared' },
  ],
} as Service;

function invocation(
  id: string,
  handler: string,
  overrides: Partial<RawInvocation> = {},
): RawInvocation {
  return {
    id,
    target: `OrderWorkflow/order-1/${handler}`,
    target_service_name: 'OrderWorkflow',
    target_service_key: 'order-1',
    target_handler_name: handler,
    target_service_ty: 'workflow',
    status: 'ready',
    invoked_by: 'ingress',
    created_at: '2026-07-29T10:00:00.000Z',
    modified_at: '2026-07-29T10:00:00.000Z',
    scheduled_at: '2026-07-29T10:00:00.000Z',
    ...overrides,
  };
}

function createContext(responder: (sql: string) => Record<string, unknown>[]) {
  const query = vi.fn(async (sql: string) => ({ rows: responder(sql) }));
  const adminApiOwner: Pick<QueryContext, 'adminApi'> = {
    adminApi: async <T>() => workflowService as T,
  };
  const adminApi = vi.spyOn(adminApiOwner, 'adminApi');
  const context: QueryContext = {
    query,
    adminApi: adminApiOwner.adminApi,
    features: new Set(),
    baseUrl: '',
  };
  return { adminApi, context, query };
}

describe('Workflow query handlers', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('uses an exact Workflow id predicate', async () => {
    const { context, query } = createContext(() => []);

    const response = await listWorkflowRuns.call(context, 'OrderWorkflow', {
      filters: [
        {
          field: 'id',
          type: 'STRING',
          operation: 'EQUALS',
          value: "Order's",
        },
      ],
    });

    expect(response.status).toBe(200);
    expect(query.mock.calls.map(([sql]) => sql)).toEqual([
      `SELECT id, created_at
    FROM sys_invocation_status
    WHERE target_service_name = 'OrderWorkflow'
      AND target_service_ty = 'workflow'
      AND target_handler_name = 'run'
      AND target_service_key = 'Order''s'
    ORDER BY created_at DESC NULLS LAST
    LIMIT 251`,
    ]);
  });

  it('applies structured Workflow id and scope filters', async () => {
    const { context, query } = createContext(() => []);

    const response = await listWorkflowRuns.call(context, 'OrderWorkflow', {
      filters: [
        {
          field: 'id',
          type: 'STRING',
          operation: 'CONTAINS',
          value: "Order's",
        },
        {
          field: 'scope',
          type: 'STRING',
          operation: 'EQUALS',
          value: 'Tenant-A',
        },
      ],
    });

    expect(response.status).toBe(200);
    expect(query.mock.calls.map(([sql]) => sql)).toEqual([
      `SELECT id, created_at
    FROM sys_invocation_status
    WHERE target_service_name = 'OrderWorkflow'
      AND target_service_ty = 'workflow'
      AND target_handler_name = 'run'
      AND target_service_key ILIKE '%Order''s%'
      AND scope = 'Tenant-A'
    ORDER BY created_at DESC NULLS LAST
    LIMIT 251`,
    ]);
  });

  it('lists only Workflow handler runs and overlays VQueue status', async () => {
    const { adminApi, context, query } = createContext((sql) => {
      if (sql.includes('FROM sys_invocation_status')) {
        return [{ id: 'inv_run-1' }, { id: 'inv_run-2' }];
      }
      if (sql.includes('FROM sys_invocation\n')) {
        return [
          invocation('inv_run-1', 'run', {
            scope: 'tenant-a',
            status: 'pending',
            vqueue_id: 'vq_stored-run-1',
            limit_key: 'priority/customer',
          }),
          invocation('inv_run-2', 'run', {
            target_service_key: 'order-2',
            status: 'completed',
            completion_result: 'success',
            completed_at: '2026-07-29T10:05:00.000Z',
          }),
        ];
      }
      return [
        {
          entry_id: 'inv_run-1',
          vqueue_id: 'vq_run-1',
          stage: 'running',
          status: 'started',
          created_at: '2026-07-29T10:00:00.000Z',
          first_runnable_at: '2026-07-29T10:00:00.000Z',
        },
      ];
    });

    const response = await listWorkflowRuns.call(context, 'OrderWorkflow', {
      search: "order%_\\'",
    });

    expect(adminApi).toHaveBeenCalledWith('/services/OrderWorkflow');
    expect(query.mock.calls.map(([sql]) => sql)).toMatchInlineSnapshot(`
      [
        "SELECT id, created_at
          FROM sys_invocation_status
          WHERE target_service_name = 'OrderWorkflow'
            AND target_service_ty = 'workflow'
            AND target_handler_name = 'run'
            AND target_service_key IS NOT NULL
            AND (target_service_key LIKE '%order\\%\\_\\\\''%' OR scope LIKE '%order\\%\\_\\\\''%')
          ORDER BY created_at DESC NULLS LAST
          LIMIT 251",
        "SELECT id, target, target_service_name, target_service_key, target_handler_name, target_service_ty, idempotency_key, invoked_by, invoked_by_id, invoked_by_subscription_id, invoked_by_target, restarted_from, pinned_deployment_id, pinned_service_protocol_version, journal_size, journal_commands_size, created_at, modified_at, inboxed_at, scheduled_at, scheduled_start_at, running_at, completed_at, completion_retention, journal_retention, retry_count, last_start_at, next_retry_at, last_attempt_deployment_id, last_attempt_server, last_failure, last_failure_error_code, last_failure_related_command_type, last_failure_related_command_index, last_failure_related_entry_index, status, completion_result, completion_failure, last_awaiting_on_future_json, suspended_waiting_for_completions, suspended_waiting_for_signals, suspended_waiting_future_json, scope, vqueue_id, limit_key
          FROM sys_invocation
          WHERE id IN ('inv_run-1', 'inv_run-2')",
        "SELECT entry_id, vqueue_id, stage, status, next_at, created_at, transitioned_at, first_attempt_at, latest_attempt_at, first_runnable_at, retry_attempts, retry_count_since_last_stored_command, num_attempts, num_errors, deployment FROM sys_vqueue_entry_status WHERE entry_id IN ('inv_run-1', 'inv_run-2')",
      ]
    `);
    expect(await response.json()).toMatchObject({
      limit: 250,
      truncated: false,
      rows: [
        {
          id: 'order-1',
          scope: 'tenant-a',
          runInvocation: {
            id: 'inv_run-1',
            status: 'running',
            vqueue_id: 'vq_stored-run-1',
            limit_key: 'priority/customer',
            vqueue: {
              vqueue_id: 'vq_run-1',
              stage: 'running',
              status: 'started',
            },
          },
        },
        {
          id: 'order-2',
          runInvocation: { id: 'inv_run-2', status: 'succeeded' },
        },
      ],
    });
  });

  it.each(['ASC', 'DESC'] as const)(
    'advances across equal timestamps in %s order without a second sort key',
    async (order) => {
      const createdAt = '2026-07-29T10:00:00.000Z';
      const candidates = Array.from({ length: 501 }, (_, index) => ({
        id: `inv_${index}`,
        created_at: createdAt,
      }));
      const { context, query } = createContext((sql) =>
        sql.includes('FROM sys_invocation_status')
          ? candidates
              .filter(({ id }) => !sql.includes(`'${id}'`))
              .slice(0, 251)
          : [],
      );
      const compare = order === 'DESC' ? '<=' : '>=';
      const pages = [];
      let after: unknown;
      for (let page = 0; page < 3; page++) {
        query.mockClear();
        const response = await listWorkflowRuns.call(context, 'OrderWorkflow', {
          order,
          after,
        } as Parameters<typeof listWorkflowRuns>[1]);
        const sql = query.mock.calls[0]?.[0];
        expect(sql).toContain(
          `${
            after
              ? `AND created_at ${compare} '${createdAt}' AND id NOT IN (${candidates
                  .slice(0, page * 250)
                  .map(({ id }) => `'${id}'`)
                  .join(', ')})`
              : 'AND target_service_key IS NOT NULL'
          }
    ORDER BY created_at ${order} NULLS LAST
    LIMIT 251`,
        );
        const { next, truncated } = await response.json();
        pages.push(truncated);
        after = next;
      }
      expect(pages).toEqual([true, true, false]);
      expect(after).toBeUndefined();
    },
  );

  it('continues from the last shown time and escapes the shown IDs', async () => {
    const at = (second: number) =>
      new Date(Date.UTC(2026, 6, 29, 10, 0, second)).toISOString();
    const candidates = Array.from({ length: 251 }, (_, index) => ({
      id: `inv_${index}`,
      created_at: at(300 - index),
    }));
    const { context, query } = createContext((sql) =>
      sql.includes('FROM sys_invocation_status') ? candidates : [],
    );
    const page = await listWorkflowRuns.call(context, 'OrderWorkflow');
    expect((await page.json()).next).toEqual({
      value: at(51),
      ids: ['inv_249'],
    });
    query.mockClear();
    await listWorkflowRuns.call(context, 'OrderWorkflow', {
      after: { value: at(10), ids: ["inv_'42"] },
    });
    expect(query.mock.calls[0]?.[0]).toContain(
      `AND created_at <= '${at(10)}' AND id NOT IN ('inv_''42')`,
    );
  });

  it('reads smaller filtered pages when the server reads an index', async () => {
    const candidates = Array.from({ length: 251 }, (_, index) => ({
      id: `inv_${index}`,
      created_at: new Date(Date.UTC(2026, 6, 29) - index * 1000).toISOString(),
    }));
    const { context, query } = createContext((sql) => {
      const limit = Number(/LIMIT (\d+)$/.exec(sql)?.[1] ?? 0);
      return sql.includes('FROM sys_invocation_status')
        ? candidates.slice(0, limit)
        : [];
    });
    const indexed = {
      ...context,
      features: new Set(INVOCATION_ENTRY_INDEX_FEATURES),
    };
    const filters = [
      { field: 'id', type: 'STRING', operation: 'CONTAINS', value: 'order' },
    ] as const;
    const page = async (
      target: QueryContext,
      args: Parameters<typeof listWorkflowRuns>[1],
    ) => {
      query.mockClear();
      const response = await listWorkflowRuns.call(
        target,
        'OrderWorkflow',
        args,
      );
      const { limit, next } = await response.json();
      return [
        /LIMIT \d+$/.exec(query.mock.calls[0]?.[0] ?? '')?.[0],
        limit,
        next,
      ];
    };
    const first = { value: candidates[49]?.created_at, ids: ['inv_49'] };

    expect(await page(indexed, { filters: [...filters] })).toEqual([
      'LIMIT 51',
      50,
      first,
    ]);
    expect(await page(indexed, { search: 'order' })).toEqual([
      'LIMIT 51',
      50,
      first,
    ]);
    const last = { value: candidates[249]?.created_at, ids: ['inv_249'] };
    expect(await page(indexed, {})).toEqual(['LIMIT 251', 250, last]);
    expect(await page(context, { filters: [...filters] })).toEqual([
      'LIMIT 251',
      250,
      last,
    ]);
  });

  it('rejects malformed cursors and invalid sort orders before querying', async () => {
    const { context, query } = createContext(() => []);
    for (const body of [
      { after: { value: 'invalid', ids: [] } },
      { after: { value: '2026-07-29T10:00:00.000Z' } },
      { order: 'other' },
    ]) {
      const response = await listWorkflowRuns.call(
        context,
        'OrderWorkflow',
        body as Parameters<typeof listWorkflowRuns>[1],
      );
      expect(response.status).toBe(400);
    }
    expect(query).not.toHaveBeenCalled();
  });

  it('uses direct key equality for a scoped run', async () => {
    const { context, query } = createContext((sql) => {
      if (sql.includes('FROM sys_invocation_status')) {
        return sql.includes("target_handler_name = 'run'")
          ? [{ id: 'inv_run' }]
          : [];
      }
      if (sql.includes('FROM sys_invocation\n')) {
        return [
          invocation('inv_run', 'run', {
            scope: 'tenant-a',
            status: 'completed',
            completion_result: 'success',
            completed_at: '2026-07-29T10:05:00.000Z',
          }),
        ];
      }
      return [];
    });

    const response = await getWorkflowRun.call(
      context,
      'OrderWorkflow',
      'order-1',
      'tenant-a',
    );

    expect(response.status).toBe(200);
    expect(query.mock.calls.map(([sql]) => sql)).toMatchInlineSnapshot(`
      [
        "SELECT id
          FROM sys_invocation_status
          WHERE target_service_name = 'OrderWorkflow'
            AND target_service_ty = 'workflow'
            AND target_service_key = 'order-1'
            AND target_handler_name = 'run'
            AND scope = 'tenant-a'
          LIMIT 1",
        "SELECT id
          FROM sys_invocation_status
          WHERE target_service_name = 'OrderWorkflow'
            AND target_service_ty = 'workflow'
            AND target_service_key = 'order-1'
            AND target_handler_name <> 'run'
            AND scope = 'tenant-a'
          ORDER BY created_at DESC NULLS LAST
          LIMIT 51",
        "SELECT id, target, target_service_name, target_service_key, target_handler_name, target_service_ty, idempotency_key, invoked_by, invoked_by_id, invoked_by_subscription_id, invoked_by_target, restarted_from, pinned_deployment_id, pinned_service_protocol_version, journal_size, journal_commands_size, created_at, modified_at, inboxed_at, scheduled_at, scheduled_start_at, running_at, completed_at, completion_retention, journal_retention, retry_count, last_start_at, next_retry_at, last_attempt_deployment_id, last_attempt_server, last_failure, last_failure_error_code, last_failure_related_command_type, last_failure_related_command_index, last_failure_related_entry_index, status, completion_result, completion_failure, last_awaiting_on_future_json, suspended_waiting_for_completions, suspended_waiting_for_signals, suspended_waiting_future_json, scope, vqueue_id, limit_key
          FROM sys_invocation
          WHERE id IN ('inv_run')",
        "SELECT entry_id, vqueue_id, stage, status, next_at, created_at, transitioned_at, first_attempt_at, latest_attempt_at, first_runnable_at, retry_attempts, retry_count_since_last_stored_command, num_attempts, num_errors, deployment FROM sys_vqueue_entry_status WHERE entry_id IN ('inv_run')",
      ]
    `);
    expect(await response.json()).toMatchObject({
      runInvocation: {
        id: 'inv_run',
        status: 'succeeded',
        scope: 'tenant-a',
      },
    });
  });

  it('uses direct key equality and a null scope for an unscoped run', async () => {
    const { context, query } = createContext((sql) => {
      if (sql.includes('FROM sys_invocation_status')) {
        return sql.includes("target_handler_name = 'run'")
          ? [{ id: 'inv_run' }]
          : [];
      }
      if (sql.includes('FROM sys_invocation\n')) {
        return [invocation('inv_run', 'run')];
      }
      return [];
    });

    const response = await getWorkflowRun.call(
      context,
      'OrderWorkflow',
      'order-1',
    );

    expect(response.status).toBe(200);
    expect(query.mock.calls.map(([sql]) => sql)).toMatchInlineSnapshot(`
      [
        "SELECT id
          FROM sys_invocation_status
          WHERE target_service_name = 'OrderWorkflow'
            AND target_service_ty = 'workflow'
            AND target_service_key = 'order-1'
            AND target_handler_name = 'run'
            AND scope IS NULL
          LIMIT 1",
        "SELECT id
          FROM sys_invocation_status
          WHERE target_service_name = 'OrderWorkflow'
            AND target_service_ty = 'workflow'
            AND target_service_key = 'order-1'
            AND target_handler_name <> 'run'
            AND scope IS NULL
          ORDER BY created_at DESC NULLS LAST
          LIMIT 51",
        "SELECT id, target, target_service_name, target_service_key, target_handler_name, target_service_ty, idempotency_key, invoked_by, invoked_by_id, invoked_by_subscription_id, invoked_by_target, restarted_from, pinned_deployment_id, pinned_service_protocol_version, journal_size, journal_commands_size, created_at, modified_at, inboxed_at, scheduled_at, scheduled_start_at, running_at, completed_at, completion_retention, journal_retention, retry_count, last_start_at, next_retry_at, last_attempt_deployment_id, last_attempt_server, last_failure, last_failure_error_code, last_failure_related_command_type, last_failure_related_command_index, last_failure_related_entry_index, status, completion_result, completion_failure, last_awaiting_on_future_json, suspended_waiting_for_completions, suspended_waiting_for_signals, suspended_waiting_future_json, scope, vqueue_id, limit_key
          FROM sys_invocation
          WHERE id IN ('inv_run')",
        "SELECT entry_id, vqueue_id, stage, status, next_at, created_at, transitioned_at, first_attempt_at, latest_attempt_at, first_runnable_at, retry_attempts, retry_count_since_last_stored_command, num_attempts, num_errors, deployment FROM sys_vqueue_entry_status WHERE entry_id IN ('inv_run')",
      ]
    `);
  });

  it('loads retained interactions when the run invocation is unavailable', async () => {
    const { context } = createContext((sql) => {
      if (
        sql.includes('FROM sys_invocation_status') &&
        sql.includes("target_handler_name = 'run'")
      ) {
        return [];
      }
      if (sql.includes('FROM sys_invocation_status')) {
        return [{ id: 'inv_shared' }];
      }
      if (sql.includes('FROM sys_invocation\n')) {
        return [invocation('inv_shared', 'approve')];
      }
      return [];
    });

    const response = await getWorkflowRun.call(
      context,
      'OrderWorkflow',
      'order-1',
    );

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).not.toHaveProperty('runInvocation');
    expect(body).toMatchObject({
      recentInvocations: [{ id: 'inv_shared' }],
      recentInvocationsLimit: 50,
      recentInvocationsTruncated: false,
    });
  });

  it('returns not found when the Workflow has no retained invocations', async () => {
    const { context } = createContext(() => []);

    const response = await getWorkflowRun.call(
      context,
      'OrderWorkflow',
      'order-1',
    );

    expect(response.status).toBe(404);
  });

  it('returns statistics for a scoped run', async () => {
    const { context, query } = createContext((sql) => {
      if (sql.includes('FROM sys_vqueue_entry_status')) {
        return [
          {
            stage: 'finished',
            transitioned_at: '2026-07-31T16:00:00.000Z',
            first_attempt_at: '2026-07-31T14:00:00.000Z',
            first_runnable_at: '2026-07-31T13:59:56.500Z',
          },
        ];
      }
      if (sql.includes('FROM sys_promise')) {
        return [{ pending_promise_count: 2 }];
      }
      if (sql.includes('FROM state')) {
        return [{ num_keys: 4, total_size: 2048 }];
      }
      return [
        {
          last_interaction_at: '2026-07-31T14:00:00.000Z',
        },
      ];
    });

    const response = await getWorkflowRunStats.call(
      context,
      'OrderWorkflow',
      'order-1',
      'tenant-a',
      'inv_run',
    );

    expect(query.mock.calls.map(([sql]) => sql)).toMatchInlineSnapshot(`
      [
        "SELECT
            stage,
            transitioned_at,
            first_attempt_at,
            first_runnable_at
          FROM sys_vqueue_entry_status
          WHERE entry_id = 'inv_run'
          LIMIT 1",
        "SELECT COUNT(*) AS pending_promise_count
          FROM sys_promise
          WHERE service_name = 'OrderWorkflow'
            AND service_key = 'order-1'
            AND scope = 'tenant-a'
            AND completed = false",
        "SELECT MAX(si.created_at) AS last_interaction_at
          FROM sys_invocation_status si
          WHERE si.target_service_name = 'OrderWorkflow'
            AND si.target_service_ty = 'workflow'
            AND si.target_service_key = 'order-1'
            AND si.target_handler_name <> 'run'
            AND si.scope = 'tenant-a'",
        "SELECT
            COUNT(*) AS num_keys,
            COALESCE(SUM(value_length), 0) AS total_size
          FROM state
          WHERE service_name = 'OrderWorkflow'
            AND service_key = 'order-1'
            AND scope = 'tenant-a'",
      ]
    `);
    expect(await response.json()).toEqual({
      duration: 'PT7200S',
      queueDuration: 'PT3.5S',
      pendingPromiseCount: 2,
      lastInteractionAt: '2026-07-31T14:00:00.000Z',
      state: { numKeys: 4, totalSize: 2048 },
    });
  });

  it('returns statistics for an unscoped run without interactions', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-31T14:00:30.000Z'));
    const { context, query } = createContext((sql) => {
      if (
        sql.includes('SELECT id\n') &&
        sql.includes("target_handler_name = 'run'")
      ) {
        return [{ id: 'inv_run' }];
      }
      if (sql.includes('FROM sys_vqueue_entry_status')) {
        return [
          {
            stage: 'inbox',
            transitioned_at: '2026-07-31T13:59:55.000Z',
            first_attempt_at: null,
            first_runnable_at: '2026-07-31T14:00:00.000Z',
          },
        ];
      }
      if (sql.includes('FROM sys_promise')) {
        return [{ pending_promise_count: 0 }];
      }
      if (sql.includes('FROM state')) {
        return [{ num_keys: 0, total_size: 0 }];
      }
      return [{ last_interaction_at: null }];
    });

    const response = await getWorkflowRunStats.call(
      context,
      'OrderWorkflow',
      'order-1',
    );

    expect(query.mock.calls.map(([sql]) => sql)).toMatchInlineSnapshot(`
      [
        "SELECT id
          FROM sys_invocation_status
          WHERE target_service_name = 'OrderWorkflow'
            AND target_service_ty = 'workflow'
            AND target_service_key = 'order-1'
            AND target_handler_name = 'run'
            AND scope IS NULL
          LIMIT 1",
        "SELECT
            stage,
            transitioned_at,
            first_attempt_at,
            first_runnable_at
          FROM sys_vqueue_entry_status
          WHERE entry_id = 'inv_run'
          LIMIT 1",
        "SELECT COUNT(*) AS pending_promise_count
          FROM sys_promise
          WHERE service_name = 'OrderWorkflow'
            AND service_key = 'order-1'
            AND scope IS NULL
            AND completed = false",
        "SELECT MAX(si.created_at) AS last_interaction_at
          FROM sys_invocation_status si
          WHERE si.target_service_name = 'OrderWorkflow'
            AND si.target_service_ty = 'workflow'
            AND si.target_service_key = 'order-1'
            AND si.target_handler_name <> 'run'
            AND si.scope IS NULL",
        "SELECT
            COUNT(*) AS num_keys,
            COALESCE(SUM(value_length), 0) AS total_size
          FROM state
          WHERE service_name = 'OrderWorkflow'
            AND service_key = 'order-1'
            AND scope IS NULL",
      ]
    `);
    expect(await response.json()).toEqual({
      waitingToStartDuration: 'PT30S',
      pendingPromiseCount: 0,
      state: { numKeys: 0, totalSize: 0 },
    });
  });

  it('returns not found statistics when the run does not exist', async () => {
    const { context, query } = createContext(() => []);

    const response = await getWorkflowRunStats.call(
      context,
      'OrderWorkflow',
      'missing',
    );

    expect(response.status).toBe(404);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('routes the Workflow statistics endpoint', async () => {
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json({ ty: 'Service', handlers: [] }));

    const response = await queryRouter(
      new Request(
        'http://query.test/query/workflows/OrderWorkflow/runs/order-1/stats',
      ),
    );

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      message: 'OrderWorkflow is not a Workflow service.',
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
