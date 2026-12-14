import type {
  RawInvocation,
  Service,
} from '@restate/data-access-admin-api-spec';
import { describe, expect, it, vi } from 'vitest';
import { getVirtualObjectInvocations } from './getVirtualObjectInvocations.js';
import type { QueryContext } from './shared.js';

const serviceMetadata = {
  handlers: [
    { name: 'add', ty: 'Exclusive' },
    { name: 'read', ty: 'Shared' },
  ],
} as Service;

function createAdminApiMock(): QueryContext['adminApi'] {
  const owner: { adminApi: QueryContext['adminApi'] } = {
    adminApi: async <T>() => serviceMetadata as T,
  };
  vi.spyOn(owner, 'adminApi');
  return owner.adminApi;
}

function rawInvocation(
  id: string,
  handler: string,
  overrides: Partial<RawInvocation> = {},
): RawInvocation {
  return {
    id,
    created_at: '2026-07-23T08:00:00.000Z',
    modified_at: '2026-07-23T08:05:00.000Z',
    scheduled_at: '2026-07-23T08:00:00.000Z',
    invoked_by: 'ingress',
    status: 'completed',
    completion_result: 'success',
    target: `Counter/customer-1/${handler}`,
    target_service_name: 'Counter',
    target_service_key: 'customer-1',
    target_handler_name: handler,
    target_service_ty: 'virtual_object',
    ...overrides,
  };
}

function contextWith(
  query: QueryContext['query'],
  adminApi: QueryContext['adminApi'] = createAdminApiMock(),
) {
  return {
    query,
    adminApi,
    baseUrl: '',
    features: new Set<string>(),
  } satisfies QueryContext;
}

function queryStatements(query: ReturnType<typeof vi.fn>) {
  return query.mock.calls.map(([statement]) => String(statement));
}

describe('GET /query/virtual-objects/:service/instances/:key/invocations', () => {
  it('returns recent invocations for a scoped identity', async () => {
    const query = vi.fn(async (statement: string) => {
      if (statement.includes('FROM sys_invocation_status')) {
        return { rows: [{ id: 'inv_1shared' }] };
      }
      if (statement.includes('FROM sys_invocation\n')) {
        return { rows: [rawInvocation('inv_1shared', 'read')] };
      }
      return { rows: [] };
    });
    const context = contextWith(query);

    const response = await getVirtualObjectInvocations.call(
      context,
      'Counter',
      'customer-1',
      'tenant-a',
    );

    expect(queryStatements(query)).toMatchInlineSnapshot(`
      [
        "SELECT si.id
          FROM sys_invocation_status si
          WHERE si.target_service_ty = 'virtual_object'
            AND si.target_service_name = 'Counter'
            AND si.target_service_key = 'customer-1'
            AND si.scope = 'tenant-a'
          ORDER BY si.created_at DESC NULLS LAST
          LIMIT 51",
        "SELECT id, target, target_service_name, target_service_key, target_handler_name, target_service_ty, idempotency_key, invoked_by, invoked_by_id, invoked_by_subscription_id, invoked_by_target, restarted_from, pinned_deployment_id, pinned_service_protocol_version, journal_size, journal_commands_size, created_at, modified_at, inboxed_at, scheduled_at, scheduled_start_at, running_at, completed_at, completion_retention, journal_retention, retry_count, last_start_at, next_retry_at, last_attempt_deployment_id, last_attempt_server, last_failure, last_failure_error_code, last_failure_related_command_type, last_failure_related_command_index, last_failure_related_entry_index, status, completion_result, completion_failure, last_awaiting_on_future_json, suspended_waiting_for_completions, suspended_waiting_for_signals, suspended_waiting_future_json, scope, vqueue_id, limit_key
          FROM sys_invocation
          WHERE id IN ('inv_1shared')",
        "SELECT entry_id, vqueue_id, stage, status, next_at, created_at, transitioned_at, first_attempt_at, latest_attempt_at, first_runnable_at, retry_attempts, retry_count_since_last_stored_command, num_attempts, num_errors, deployment FROM sys_vqueue_entry_status WHERE entry_id IN ('inv_1shared')",
      ]
    `);
    expect(await response.json()).toEqual({
      rows: [
        expect.objectContaining({
          id: 'inv_1shared',
          status: 'succeeded',
          target_handler_name: 'read',
        }),
      ],
      limit: 50,
      truncated: false,
    });
  });

  it('leaves out the given handlers in the query', async () => {
    const query = vi.fn(async (statement: string) =>
      statement.includes('FROM sys_invocation_status')
        ? { rows: [{ id: 'inv_1exclusive' }] }
        : { rows: [] },
    );
    const context = contextWith(query);

    await getVirtualObjectInvocations.call(
      context,
      'Counter',
      'customer-1',
      undefined,
      ['read', 'sql'],
    );

    expect(queryStatements(query)[0]).toMatchInlineSnapshot(`
      "SELECT si.id
          FROM sys_invocation_status si
          WHERE si.target_service_ty = 'virtual_object'
            AND si.target_service_name = 'Counter'
            AND si.target_service_key = 'customer-1'
            AND si.scope IS NULL
            AND si.target_handler_name NOT IN ('read', 'sql')
          ORDER BY si.created_at DESC NULLS LAST
          LIMIT 51"
    `);
  });

  it('reads the invocation table instead of the index when it leaves out handlers', async () => {
    const query = vi.fn(async () => ({ rows: [] }));
    const context = {
      ...contextWith(query),
      features: new Set(['indexes_v1', 'ui:indexes_v1']),
    };

    await getVirtualObjectInvocations.call(
      context,
      'Counter',
      'customer-1',
      undefined,
      ['read'],
    );

    const statements = queryStatements(query);
    expect(statements[0]).toContain('FROM sys_invocation_status si');
    expect(statements[0]).toContain(
      "AND si.target_handler_name NOT IN ('read')",
    );
    expect(statements.join('\n')).not.toContain('_idx_entry_by_virtual_object');
  });

  it('returns lock holders without loading lock or inbox data', async () => {
    const query = vi.fn(async (statement: string) => {
      if (statement.includes('FROM sys_invocation_status')) {
        return {
          rows: [{ id: 'inv_1exclusive' }, { id: 'inv_1waiting' }],
        };
      }
      if (statement.includes('FROM sys_vqueue_entry_status')) {
        return {
          rows: [
            {
              entry_id: 'inv_1exclusive',
              vqueue_id: 'vq_1exclusive',
              stage: 'inbox',
              status: 'backing-off',
            },
            {
              entry_id: 'inv_1waiting',
              vqueue_id: 'vq_1waiting',
              stage: 'inbox',
              status: 'pending',
            },
          ],
        };
      }
      if (statement.includes('FROM sys_invocation\n')) {
        return {
          rows: [
            rawInvocation('inv_1exclusive', 'add', {
              status: 'backing-off',
              running_at: '2026-07-23T08:10:00.000Z',
              completion_result: undefined,
            }),
            rawInvocation('inv_1waiting', 'add', {
              status: 'pending',
              completion_result: undefined,
            }),
          ],
        };
      }
      return { rows: [] };
    });
    const context = contextWith(query);

    const response = await getVirtualObjectInvocations.call(
      context,
      'Counter',
      'customer-1',
    );

    expect(queryStatements(query)).toMatchInlineSnapshot(`
      [
        "SELECT si.id
          FROM sys_invocation_status si
          WHERE si.target_service_ty = 'virtual_object'
            AND si.target_service_name = 'Counter'
            AND si.target_service_key = 'customer-1'
            AND si.scope IS NULL
          ORDER BY si.created_at DESC NULLS LAST
          LIMIT 51",
        "SELECT id, target, target_service_name, target_service_key, target_handler_name, target_service_ty, idempotency_key, invoked_by, invoked_by_id, invoked_by_subscription_id, invoked_by_target, restarted_from, pinned_deployment_id, pinned_service_protocol_version, journal_size, journal_commands_size, created_at, modified_at, inboxed_at, scheduled_at, scheduled_start_at, running_at, completed_at, completion_retention, journal_retention, retry_count, last_start_at, next_retry_at, last_attempt_deployment_id, last_attempt_server, last_failure, last_failure_error_code, last_failure_related_command_type, last_failure_related_command_index, last_failure_related_entry_index, status, completion_result, completion_failure, last_awaiting_on_future_json, suspended_waiting_for_completions, suspended_waiting_for_signals, suspended_waiting_future_json, scope, vqueue_id, limit_key
          FROM sys_invocation
          WHERE id IN ('inv_1exclusive', 'inv_1waiting')",
        "SELECT entry_id, vqueue_id, stage, status, next_at, created_at, transitioned_at, first_attempt_at, latest_attempt_at, first_runnable_at, retry_attempts, retry_count_since_last_stored_command, num_attempts, num_errors, deployment FROM sys_vqueue_entry_status WHERE entry_id IN ('inv_1exclusive', 'inv_1waiting')",
      ]
    `);
    expect(await response.json()).toEqual({
      rows: [
        expect.objectContaining({
          id: 'inv_1exclusive',
          status: 'backing-off',
        }),
        expect.objectContaining({
          id: 'inv_1waiting',
          status: 'new',
        }),
      ],
      limit: 50,
      truncated: false,
    });
  });
});
