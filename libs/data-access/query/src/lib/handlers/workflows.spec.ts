import type {
  RawInvocation,
  Service,
} from '@restate/data-access-admin-api-spec';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { query as queryRouter } from '../query.js';
import { createTestContext } from './invocationsV2/tests/testUtils.js';
import {
  VQUEUE_TARGET_COLUMNS_FEATURE,
  VQUEUES_DISABLED_FEATURE,
} from '../uiFeatures.js';
import type { QueryContext } from './shared.js';
import { testContext } from './testContext.js';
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

function createContext(
  responder: (sql: string) => Record<string, unknown>[],
  services: Record<string, unknown> = {},
) {
  const query = vi.fn(async (sql: string) => ({ rows: responder(sql) }));
  const adminApiOwner: Pick<QueryContext, 'adminApi'> = {
    adminApi: async <T>(path: string) => {
      if (path === '/services') {
        return { services: [workflowService, ...Object.values(services)] } as T;
      }
      return (services[path.replace('/services/', '')] ?? workflowService) as T;
    },
  };
  const adminApi = vi.spyOn(adminApiOwner, 'adminApi');
  const context = testContext({
    query,
    adminApi: adminApiOwner.adminApi,
    features: new Set(),
    baseUrl: '',
  });
  return { adminApi, context, query };
}

describe('Workflow query handlers', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function listedSql(query: ReturnType<typeof createContext>['query']) {
    return query.mock.calls
      .map(([sql]) => sql)
      .filter((sql) => sql.includes('sys_invocation_status'));
  }

  it('lists the runs of every requested service, newest first', async () => {
    const { adminApi, context, query } = createContext(() => [], {
      'acme.Signup': { ...workflowService, name: 'acme.Signup' },
      Other: { ...workflowService, name: 'Other' },
    });

    const response = await listWorkflowRuns.call(context, {
      services: ['OrderWorkflow', 'acme.Signup', 'Removed'],
    });

    expect(await response.json()).toEqual({ rows: [], limit: 250 });
    expect(adminApi.mock.calls).toEqual([['/services']]);
    expect(listedSql(query)).toMatchInlineSnapshot(`
      [
        "SELECT
              ss.id AS id,
              ss.created_at AS created_at
            FROM sys_invocation_status ss
            WHERE ss.target_service_name IN ('OrderWorkflow', 'acme.Signup')
              AND ss.target_handler_name IN ('run')
            ORDER BY ss.created_at DESC NULLS LAST
            LIMIT 250",
      ]
    `);
  });

  const readLimit = (sql: string) => Number(/LIMIT (\d+)$/.exec(sql)?.[1]);

  it('lists the oldest runs first and continues towards newer ones', async () => {
    const { context, query } = createContext(() => []);

    await listWorkflowRuns.call(context, {
      services: ['OrderWorkflow'],
      order: 'ASC',
      after: { value: '2026-07-29T10:00:00.000Z', ids: ['inv_1'] },
    });

    expect(listedSql(query)).toMatchInlineSnapshot(`
      [
        "SELECT
              ss.id AS id,
              ss.created_at AS created_at
            FROM sys_invocation_status ss
            WHERE ss.target_service_name IN ('OrderWorkflow')
              AND ss.target_handler_name IN ('run')
              AND ss.created_at >= '2026-07-29T10:00:00.000Z'
            ORDER BY ss.created_at ASC NULLS LAST
            LIMIT 251",
      ]
    `);
  });

  it('narrows the runs to the requested statuses', async () => {
    const { context, query } = createContext(() => []);

    await listWorkflowRuns.call(context, {
      services: ['OrderWorkflow'],
      statuses: ['failed'],
    });

    expect(listedSql(query)).toMatchInlineSnapshot(`
      [
        "SELECT
              ss.id AS id,
              ss.created_at AS created_at
            FROM sys_invocation_status ss
            WHERE (ss.status = 'completed' AND ss.completion_result = 'failure' AND COALESCE(LOWER(ss.completion_failure), '') NOT IN ('[409] killed', '[409] canceled', '[409] cancelled'))
              AND ss.target_service_name IN ('OrderWorkflow')
              AND ss.target_handler_name IN ('run')
            ORDER BY ss.created_at DESC NULLS LAST
            LIMIT 250",
      ]
    `);
  });

  it('reads a live status from the queue entries, which know it exactly', async () => {
    const { context, query } = createContext(() => []);
    context.features = new Set([VQUEUE_TARGET_COLUMNS_FEATURE]);

    await listWorkflowRuns.call(context, {
      services: ['OrderWorkflow'],
      statuses: ['running'],
    });

    expect(query.mock.calls.map(([sql]) => sql)).toMatchInlineSnapshot(`
      [
        "SELECT
              v.entry_id AS id,
              v.created_at AS created_at
            FROM sys_vqueues v
            WHERE v.stage = 'running'
              AND v.target_service_name IN ('OrderWorkflow')
            ORDER BY v.created_at DESC NULLS LAST
            LIMIT 250",
      ]
    `);
  });

  it('filters live runs by invocation status when the server disabled VQueues', async () => {
    const rows = [
      invocation('inv_retry', 'run', { status: 'backing-off' }),
      invocation('inv_running', 'run', { status: 'running' }),
    ];
    const { context, query } = createContext((sql) => {
      if (sql.includes('FROM sys_invocation_status')) return rows;
      if (sql.includes('FROM sys_invocation i')) return rows;
      return [];
    });
    context.features.add(VQUEUES_DISABLED_FEATURE);

    for (const status of ['running', 'backing-off'] as const) {
      const response = await listWorkflowRuns.call(context, {
        services: ['OrderWorkflow'],
        statuses: [status],
      });
      expect((await response.json()).rows).toEqual([
        expect.objectContaining({ status }),
      ]);
    }

    expect(query.mock.calls.every(([sql]) => !sql.includes('sys_vqueue'))).toBe(
      true,
    );
    expect(listedSql(query)[0]).toMatchInlineSnapshot(`
      "SELECT
              ss.id AS id,
              ss.created_at AS created_at
            FROM sys_invocation_status ss
            WHERE ss.status IN ('invoked')
              AND ss.target_service_name IN ('OrderWorkflow')
              AND ss.target_handler_name IN ('run')
            ORDER BY ss.created_at DESC NULLS LAST
            LIMIT 500"
    `);
  });

  it('retries the same page from invocation status when the queue search was truncated', async () => {
    const run = invocation('inv_missed', 'run');
    const { context, query } = createContext((sql) => {
      if (sql.includes('AS queue_count')) return [{ queue_count: 100001 }];
      if (sql.includes('FROM sys_invocation_status')) return [run];
      if (sql.includes('FROM sys_invocation i')) return [run];
      if (sql.includes('FROM sys_vqueue_entry_status')) {
        return [{ entry_id: run.id, stage: 'inbox', status: 'backing-off' }];
      }
      return [];
    });

    const response = await listWorkflowRuns.call(context, {
      services: ['OrderWorkflow'],
      statuses: ['backing-off'],
      after: { value: '2026-07-30T00:00:00.000Z', ids: ['inv_previous'] },
    });

    expect((await response.json()).rows).toEqual([
      expect.objectContaining({ id: run.id, status: 'backing-off' }),
    ]);
    expect(listedSql(query)[0]).toContain(
      "ss.created_at <= '2026-07-30T00:00:00.000Z'",
    );
  });

  it('excludes a run that finishes while loading the Running list', async () => {
    const run = invocation('inv_done', 'run', {
      status: 'completed',
      completion_result: 'success',
    });
    const { context } = createContext((sql) => {
      if (sql.includes('FROM sys_vqueues')) return [run];
      if (sql.includes('FROM sys_invocation i')) return [run];
      if (sql.includes('FROM sys_vqueue_entry_status')) {
        return [{ entry_id: run.id, stage: 'finished', status: 'succeeded' }];
      }
      return [];
    });
    context.features.add(VQUEUE_TARGET_COLUMNS_FEATURE);

    const response = await listWorkflowRuns.call(context, {
      services: ['OrderWorkflow'],
      statuses: ['running'],
    });
    expect(await response.json()).toEqual({ rows: [], limit: 250 });
  });

  it('looks further when the first runs turn out to have another status', async () => {
    const runs = Array.from({ length: 1001 }, (_, index) => ({
      id: `inv_${index}`,
      created_at: new Date(Date.UTC(2026, 6, 29) - index * 1000).toISOString(),
    }));
    const read = (sql: string) => {
      const bound = /created_at <= '([^']+)'/.exec(sql)?.[1];
      return runs
        .filter(({ created_at }) => !bound || created_at <= bound)
        .slice(0, readLimit(sql));
    };
    const { context, query } = createContext((sql) => {
      if (sql.includes('FROM sys_invocation_status')) {
        return read(sql);
      }
      const listed = runs.filter(({ id }) => sql.includes(`'${id}'`));
      if (/FROM sys_invocation\s/.test(sql)) {
        return listed.map(({ id, created_at }) =>
          invocation(id, 'run', { created_at }),
        );
      }
      return sql.includes('FROM sys_vqueue_entry_status')
        ? listed.map(({ id, created_at }) => ({
            entry_id: id,
            vqueue_id: 'vq_1',
            created_at,
            ...(id === 'inv_1000'
              ? { stage: 'running', status: 'started' }
              : { stage: 'inbox', status: 'backing-off' }),
          }))
        : [];
    });

    const response = await listWorkflowRuns.call(context, {
      services: ['OrderWorkflow'],
      statuses: ['running'],
      filters: [
        { field: 'id', type: 'STRING', operation: 'CONTAINS', value: 'order' },
      ],
    });

    const { rows, next } = await response.json();
    expect(rows.map(({ id }: { id: string }) => id)).toEqual(['inv_1000']);
    expect(next).toBeUndefined();
    expect(listedSql(query)).toHaveLength(3);
  });

  it('stops after a few batches without a match and says where to continue', async () => {
    let batch = 0;
    const { context, query } = createContext((sql) => {
      if (!sql.includes('FROM sys_invocation_status')) return [];
      batch += 1;
      return Array.from({ length: readLimit(sql) }, (_, index) => ({
        id: `inv_${batch}_${index}`,
        created_at: new Date(Date.UTC(2026, 6, 29 - batch)).toISOString(),
      }));
    });

    const response = await listWorkflowRuns.call(context, {
      services: ['OrderWorkflow'],
      statuses: ['running'],
      filters: [
        { field: 'id', type: 'STRING', operation: 'CONTAINS', value: 'order' },
      ],
    });

    expect(await response.json()).toMatchObject({
      rows: [],
      next: { value: '2026-07-24T00:00:00.000Z' },
    });
    expect(listedSql(query)).toHaveLength(5);
  });

  it('applies structured Workflow id and scope filters', async () => {
    const { context, query } = createContext(() => []);

    const response = await listWorkflowRuns.call(context, {
      services: ['OrderWorkflow'],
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
    expect(listedSql(query)).toMatchInlineSnapshot(`
      [
        "SELECT
              ss.id AS id,
              ss.created_at AS created_at
            FROM sys_invocation_status ss
            WHERE ss.target_service_name IN ('OrderWorkflow')
              AND ss.target_handler_name IN ('run')
              AND LOWER(ss.target_service_key) LIKE '%order''s%'
              AND ss.scope = 'Tenant-A'
            ORDER BY ss.created_at DESC NULLS LAST
            LIMIT 250",
      ]
    `);
  });

  it('starts from the matching state when there is one state filter', async () => {
    const { context, query } = createContext(() => []);

    const response = await listWorkflowRuns.call(context, {
      services: ['OrderWorkflow'],
      statuses: ['suspended'],
      stateFilters: [
        {
          field: 'step',
          type: 'STRING',
          operation: 'CONTAINS',
          value: 'done',
        },
      ],
    });

    expect(response.status).toBe(200);
    expect(listedSql(query)).toMatchInlineSnapshot(`
      [
        "SELECT
              ss.id AS id,
              ss.created_at AS created_at
            FROM (
              SELECT service_name, service_key, scope
              FROM state
              WHERE service_name IN ('OrderWorkflow')
                AND ((key = 'step' AND LOWER(value_utf8) LIKE '%done%'))
            ) st
            JOIN sys_invocation_status ss
              ON ss.target_service_name = st.service_name
              AND ss.target_service_key = st.service_key
              AND ss.scope IS NOT DISTINCT FROM st.scope
            WHERE ss.status = 'suspended'
              AND ss.target_service_name IN ('OrderWorkflow')
              AND ss.target_handler_name IN ('run')
            ORDER BY ss.created_at DESC NULLS LAST
            LIMIT 250",
      ]
    `);
  });

  it('keeps only the runs whose state matches every filter', async () => {
    const { context, query } = createContext(() => []);

    await listWorkflowRuns.call(context, {
      services: ['OrderWorkflow'],
      stateFilters: [
        { field: 'step', type: 'STRING', operation: 'EQUALS', value: 'done' },
        { field: 'tier', type: 'STRING', operation: 'EQUALS', value: 'gold' },
      ],
    });

    expect(listedSql(query)).toMatchInlineSnapshot(`
      [
        "SELECT
              ss.id AS id,
              ss.created_at AS created_at
            FROM (
              SELECT service_name, service_key, scope
              FROM state
              WHERE service_name IN ('OrderWorkflow')
                AND ((key = 'step' AND value_utf8 IN ('done', '"done"')) OR (key = 'tier' AND value_utf8 IN ('gold', '"gold"')))
              GROUP BY service_name, service_key, scope
              HAVING BOOL_OR(key = 'step' AND value_utf8 IN ('done', '"done"')) AND BOOL_OR(key = 'tier' AND value_utf8 IN ('gold', '"gold"'))
            ) st
            JOIN sys_invocation_status ss
              ON ss.target_service_name = st.service_name
              AND ss.target_service_key = st.service_key
              AND ss.scope IS NOT DISTINCT FROM st.scope
            WHERE ss.target_service_name IN ('OrderWorkflow')
              AND ss.target_handler_name IN ('run')
            ORDER BY ss.created_at DESC NULLS LAST
            LIMIT 250",
      ]
    `);
  });

  it('rejects an unsupported filter before reading anything', async () => {
    const { adminApi, context, query } = createContext(() => []);

    const badState = await listWorkflowRuns.call(context, {
      services: ['OrderWorkflow'],
      stateFilters: [
        { field: 'step', type: 'NUMBER', operation: 'GREATER_THAN', value: 1 },
      ],
    });

    expect(badState.status).toBe(400);
    expect(adminApi).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it('reads nothing when none of the services is a Workflow', async () => {
    const { context, query } = createContext(() => [], {
      Cart: { name: 'Cart', ty: 'VirtualObject', handlers: [] },
    });

    const response = await listWorkflowRuns.call(context, {
      services: ['Cart'],
    });

    expect(await response.json()).toEqual({ rows: [], limit: 250 });
    expect(query).not.toHaveBeenCalled();
  });

  it('shows the live status and leaves out a handler that is not the run handler', async () => {
    const run = { id: 'inv_run-1', created_at: '2026-07-29T10:00:02.000Z' };
    const shared = { id: 'inv_shared', created_at: '2026-07-29T10:00:01.000Z' };
    const { context } = createContext(
      (sql) => {
        if (sql.includes('FROM sys_invocation_status')) {
          return [run, shared, { id: 'inv_old' }, { id: 'inv_no_key' }];
        }
        if (/FROM sys_invocation\s/.test(sql)) {
          return [
            invocation(run.id, 'run', {
              ...run,
              scope: 'tenant-a',
              status: 'pending',
              vqueue_id: 'vq_stored-run-1',
              limit_key: 'priority/customer',
            }),
            invocation(shared.id, 'run', {
              ...shared,
              target_service_name: 'acme.Signup',
            }),
            invocation('inv_old', 'run', {
              target_service_ty: 'virtual_object',
            }),
            invocation('inv_no_key', 'run', { target_service_key: undefined }),
          ];
        }
        return sql.includes('FROM sys_vqueue_entry_status')
          ? [
              {
                entry_id: run.id,
                vqueue_id: 'vq_run-1',
                stage: 'running',
                status: 'started',
                created_at: run.created_at,
                first_runnable_at: run.created_at,
              },
            ]
          : [];
      },
      {
        'acme.Signup': {
          name: 'acme.Signup',
          ty: 'Workflow',
          handlers: [
            { name: 'start', ty: 'Workflow' },
            { name: 'run', ty: 'Shared' },
          ],
        },
      },
    );

    const response = await listWorkflowRuns.call(context, {
      services: ['OrderWorkflow', 'acme.Signup'],
    });

    const { rows } = await response.json();
    expect(rows).toHaveLength(1);
    expect(rows).toMatchObject([
      {
        id: run.id,
        target_service_name: 'OrderWorkflow',
        target_service_key: 'order-1',
        scope: 'tenant-a',
        status: 'running',
        limit_key: 'priority/customer',
        vqueue: { vqueue_id: 'vq_run-1', stage: 'running', status: 'started' },
      },
    ]);
  });

  it('continues after the last run of a full page', async () => {
    const page = Array.from({ length: 250 }, (_, index) => ({
      id: `inv_${String(index).padStart(3, '0')}`,
      created_at: '2026-07-29T10:00:00.000Z',
    }));
    const { context, query } = createContext((sql) =>
      sql.includes('FROM sys_invocation_status')
        ? page
        : /FROM sys_invocation\s/.test(sql)
          ? page.map(({ id, created_at }) =>
              invocation(id, 'run', { created_at }),
            )
          : [],
    );

    const first = await (
      await listWorkflowRuns.call(context, { services: ['OrderWorkflow'] })
    ).json();
    expect(first.rows).toHaveLength(250);
    expect(first.next).toMatchObject({ value: '2026-07-29T10:00:00.000Z' });

    query.mockClear();
    await listWorkflowRuns.call(context, {
      services: ['OrderWorkflow'],
      after: first.next,
    });
    expect(listedSql(query).at(0)).toContain(
      "ss.created_at <= '2026-07-29T10:00:00.000Z'",
    );
  });

  it('routes the list of runs', async () => {
    const response = await queryRouter(
      new Request('http://localhost/query/workflows', {
        method: 'POST',
        body: JSON.stringify({ services: [] }),
      }),
      createTestContext(),
    );

    expect(await response.json()).toEqual({ rows: [], limit: 250 });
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
      createTestContext(),
    );

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      message: 'OrderWorkflow is not a Workflow service.',
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
