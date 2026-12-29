import type {
  RawInvocation,
  Service,
} from '@restate/data-access-admin-api-spec';
import { describe, expect, it, vi } from 'vitest';
import { getVirtualObjectInbox } from './getVirtualObjectInbox.js';
import type { QueryContext } from './shared.js';
import { testContext } from './testContext.js';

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
  return testContext({
    query,
    adminApi,
    baseUrl: '',
    features: new Set<string>(),
  });
}

function withoutInboxCountQuery(query: ReturnType<typeof vi.fn>) {
  return query.mock.calls
    .map(([statement]) => String(statement))
    .filter((statement) => !statement.startsWith('SELECT id, limit_key'));
}

describe('Virtual Object inbox query handler', () => {
  it('returns the VQueues with inbox entries and their exact total', async () => {
    const query = vi.fn(async (statement: string) => {
      if (statement.startsWith('SELECT id, limit_key, num_inbox')) {
        return {
          rows: [
            { id: 'vq_team_a', limit_key: 'team-a', num_inbox: 35_000 },
            { id: 'vq_no_limit', num_inbox: 548 },
          ],
        };
      }
      return { rows: [] };
    });
    const context = contextWith(query);

    const response = await getVirtualObjectInbox.call(
      context,
      'acme.Counter',
      'customer.1',
      'tenant-a',
    );

    expect(await response.json()).toMatchObject({
      vqueues: [
        { id: 'vq_team_a', limitKey: 'team-a', numInbox: 35_000 },
        { id: 'vq_no_limit', numInbox: 548 },
      ],
      inboxCount: 35_548,
    });
    expect(query).toHaveBeenCalledWith(
      `SELECT id, limit_key, num_inbox
    FROM sys_vqueue_meta
    WHERE service_name = 'acme.Counter'
      AND lock_name = 'acme.Counter/customer.1'
      AND scope = 'tenant-a'
      AND num_inbox > 0`,
      'virtual-objects/inbox-count',
    );
  });

  it('reconciles a holder acquired after the initial flat hydration', async () => {
    let lockReadCount = 0;
    let entryStatusReadCount = 0;
    const query = vi.fn(async (statement: string) => {
      if (statement.includes('FROM sys_locks')) {
        lockReadCount += 1;
        return {
          rows: [
            lockReadCount === 1
              ? {
                  acquired_by: 'mut_previous',
                  acquired_at: '2026-07-23T08:59:00.000Z',
                }
              : {
                  acquired_by: 'mut_next',
                  acquired_at: '2026-07-23T09:00:00.000Z',
                },
          ],
        };
      }
      if (statement.includes('FROM sys_vqueue_meta')) {
        return { rows: [{ id: 'vq_counter_customer_1', num_inbox: 1 }] };
      }
      if (statement.includes('FROM sys_vqueues')) {
        return {
          rows: [
            {
              vqueue_id: 'vq_counter_customer_1',
              id: 'mut_next',
              kind: 'state-mutation',
              stage: 'inbox',
              status: 'pending',
              has_lock: false,
              run_at: '2026-07-23T09:00:00.000Z',
              sequence_number: 7,
              created_at: '2026-07-23T08:00:00.000Z',
              transitioned_at: '2026-07-23T08:05:00.000Z',
            },
          ],
        };
      }
      if (statement.includes('FROM sys_vqueue_entry_status')) {
        entryStatusReadCount += 1;
        return {
          rows: [
            {
              id: 'mut_next',
              kind: 'state-mutation',
              vqueue_id: 'vq_counter_customer_1',
              stage: entryStatusReadCount === 1 ? 'inbox' : 'running',
              status: entryStatusReadCount === 1 ? 'pending' : 'running',
              has_lock: entryStatusReadCount !== 1,
              run_at: '2026-07-23T09:00:00.000Z',
              sequence_number: 7,
              created_at: '2026-07-23T08:00:00.000Z',
              transitioned_at: '2026-07-23T08:05:00.000Z',
            },
          ],
        };
      }
      return { rows: [] };
    });
    const adminApi = createAdminApiMock();
    const context = contextWith(query, adminApi);

    const response = await getVirtualObjectInbox.call(
      context,
      'Counter',
      'customer-1',
    );

    expect(adminApi).not.toHaveBeenCalled();
    expect(withoutInboxCountQuery(query)).toMatchInlineSnapshot(`
        [
          "SELECT acquired_by, acquired_at
            FROM sys_locks
            WHERE lock_name = 'Counter/customer-1'
              AND scope IS NULL
              AND acquired_by IS NOT NULL
            LIMIT 1",
          "SELECT id
            FROM sys_vqueue_meta
            WHERE service_name = 'Counter'
              AND lock_name = 'Counter/customer-1'
              AND scope IS NULL
            LIMIT 1",
          "SELECT
              id AS vqueue_id,
              entry_id AS id,
              entry_kind AS kind,
              stage,
              status,
              has_lock,
              run_at,
              sequence_number,
              created_at,
              transitioned_at
            FROM sys_vqueues
            WHERE id = 'vq_counter_customer_1'
              AND stage = 'inbox'
            LIMIT 26",
          "SELECT
              entry_id AS id,
              entry_kind AS kind,
              vqueue_id,
              stage,
              status,
              has_lock,
              next_at AS run_at,
              sequence_number,
              created_at,
              transitioned_at,
              first_attempt_at,
              latest_attempt_at,
              first_runnable_at,
              retry_attempts,
              retry_count_since_last_stored_command,
              num_attempts,
              num_errors,
              deployment
            FROM sys_vqueue_entry_status
            WHERE entry_id IN ('mut_next', 'mut_previous')
              AND stage <> 'finished'",
          "SELECT acquired_by, acquired_at
            FROM sys_locks
            WHERE lock_name = 'Counter/customer-1'
              AND scope IS NULL
              AND acquired_by IS NOT NULL
            LIMIT 1",
          "SELECT
              entry_id AS id,
              entry_kind AS kind,
              vqueue_id,
              stage,
              status,
              has_lock,
              next_at AS run_at,
              sequence_number,
              created_at,
              transitioned_at,
              first_attempt_at,
              latest_attempt_at,
              first_runnable_at,
              retry_attempts,
              retry_count_since_last_stored_command,
              num_attempts,
              num_errors,
              deployment
            FROM sys_vqueue_entry_status
            WHERE entry_id IN ('mut_next')
              AND stage <> 'finished'",
        ]
      `);
    expect(await response.json()).toEqual({
      rows: [],
      vqueues: [{ id: 'vq_counter_customer_1', numInbox: 1 }],
      inboxCount: 1,
      limit: 25,
      truncated: false,
    });
  });

  it('returns scoped inbox entries in queue order and hydrates the lock independently', async () => {
    const inboxEntries = [
      {
        vqueue_id: 'vq_early',
        id: 'inv_early',
        kind: 'invocation',
        stage: 'inbox',
        status: 'new',
        has_lock: false,
        run_at: '2026-07-23T09:00:00.000Z',
        sequence_number: 1,
        created_at: '2026-07-23T08:00:00.000Z',
        transitioned_at: '2026-07-23T08:00:00.000Z',
      },
      {
        vqueue_id: 'vq_late',
        id: 'mut_late',
        kind: 'state-mutation',
        stage: 'inbox',
        status: 'new',
        has_lock: false,
        run_at: '2026-07-23T09:01:00.000Z',
        sequence_number: 2,
        created_at: '2026-07-23T08:01:00.000Z',
        transitioned_at: '2026-07-23T08:01:00.000Z',
      },
    ];
    const query = vi.fn(async (statement: string) => {
      if (statement.includes('FROM sys_locks')) {
        return {
          rows: [
            {
              acquired_by: 'inv_lock',
              acquired_at: '2026-07-23T09:00:00.000Z',
            },
          ],
        };
      }
      if (statement.includes('FROM sys_vqueues v')) {
        return { rows: inboxEntries };
      }
      if (statement.includes('FROM sys_vqueue_entry_status')) {
        return {
          rows: [
            ...inboxEntries,
            {
              id: 'inv_lock',
              kind: 'invocation',
              vqueue_id: 'vq_lock',
              stage: 'running',
              status: 'started',
              has_lock: true,
            },
          ],
        };
      }
      if (statement.includes('FROM sys_invocation\n')) {
        return {
          rows: [
            rawInvocation('inv_early', 'add', {
              status: 'pending',
              completion_result: undefined,
              scope: 'tenant-a',
              limit_key: 'tenant/early',
            }),
            rawInvocation('inv_lock', 'add', {
              status: 'running',
              completion_result: undefined,
            }),
          ],
        };
      }
      return { rows: [] };
    });
    const adminApi = createAdminApiMock();
    const context = contextWith(query, adminApi);

    const response = await getVirtualObjectInbox.call(
      context,
      'Counter',
      'customer-1',
      'tenant-a',
    );

    expect(adminApi).not.toHaveBeenCalled();
    expect(withoutInboxCountQuery(query)).toMatchInlineSnapshot(`
        [
          "SELECT acquired_by, acquired_at
            FROM sys_locks
            WHERE lock_name = 'Counter/customer-1'
              AND scope = 'tenant-a'
              AND acquired_by IS NOT NULL
            LIMIT 1",
          "SELECT
              v.id AS vqueue_id,
              v.entry_id AS id,
              v.entry_kind AS kind,
              v.stage,
              v.status,
              v.has_lock,
              v.run_at,
              v.sequence_number,
              v.created_at,
              v.transitioned_at
            FROM sys_vqueues v
            WHERE v.id IN (
              SELECT vm.id
              FROM sys_vqueue_meta vm
              WHERE vm.service_name = 'Counter'
                AND vm.lock_name = 'Counter/customer-1'
                AND vm.scope = 'tenant-a'
                AND vm.num_inbox > 0
              LIMIT 250
            )
              AND v.stage = 'inbox'
            ORDER BY v.has_lock DESC, v.run_at ASC NULLS LAST, v.sequence_number ASC
            LIMIT 26",
          "SELECT
              entry_id AS id,
              entry_kind AS kind,
              vqueue_id,
              stage,
              status,
              has_lock,
              next_at AS run_at,
              sequence_number,
              created_at,
              transitioned_at,
              first_attempt_at,
              latest_attempt_at,
              first_runnable_at,
              retry_attempts,
              retry_count_since_last_stored_command,
              num_attempts,
              num_errors,
              deployment
            FROM sys_vqueue_entry_status
            WHERE entry_id IN ('inv_early', 'mut_late', 'inv_lock')
              AND stage <> 'finished'",
          "SELECT id, target, target_service_name, target_service_key, target_handler_name, target_service_ty, idempotency_key, invoked_by, invoked_by_id, invoked_by_subscription_id, invoked_by_target, restarted_from, pinned_deployment_id, pinned_service_protocol_version, journal_size, journal_commands_size, created_at, modified_at, inboxed_at, scheduled_at, scheduled_start_at, running_at, completed_at, completion_retention, journal_retention, retry_count, last_start_at, next_retry_at, last_attempt_deployment_id, last_attempt_server, last_failure, last_failure_error_code, last_failure_related_command_type, last_failure_related_command_index, last_failure_related_entry_index, status, completion_result, completion_failure, last_awaiting_on_future_json, suspended_waiting_for_completions, suspended_waiting_for_signals, suspended_waiting_future_json, scope, vqueue_id, limit_key
            FROM sys_invocation
            WHERE id IN ('inv_early', 'inv_lock')
              AND status <> 'completed'",
          "SELECT acquired_by, acquired_at
            FROM sys_locks
            WHERE lock_name = 'Counter/customer-1'
              AND scope = 'tenant-a'
              AND acquired_by IS NOT NULL
            LIMIT 1",
        ]
      `);
    expect(await response.json()).toEqual({
      rows: [
        expect.objectContaining({
          id: 'inv_early',
          kind: 'invocation',
          vqueueId: 'vq_early',
          runAt: '2026-07-23T09:00:00.000Z',
          invocation: expect.objectContaining({
            id: 'inv_early',
            limit_key: 'tenant/early',
          }),
        }),
        expect.objectContaining({
          id: 'mut_late',
          kind: 'state-mutation',
          vqueueId: 'vq_late',
          runAt: '2026-07-23T09:01:00.000Z',
        }),
      ],
      vqueues: [],
      inboxCount: 0,
      limit: 25,
      truncated: false,
    });
  });

  it('reconciles a changed holder independently of inbox candidates', async () => {
    const nextLockVqueue = {
      id: 'vq_next_lock',
      limit_key: 'tenant/next',
      num_inbox: 0,
    };
    let lockReadCount = 0;
    const query = vi.fn(async (statement: string) => {
      if (statement.includes('FROM sys_locks')) {
        lockReadCount += 1;
        return lockReadCount === 1
          ? {
              rows: [
                {
                  acquired_by: 'inv_previous_lock',
                  acquired_at: '2026-07-23T09:00:00.000Z',
                },
              ],
            }
          : {
              rows: [
                {
                  acquired_by: 'mut_next_lock',
                  acquired_at: '2026-07-23T09:01:00.000Z',
                },
              ],
            };
      }
      if (statement.includes('FROM sys_vqueues v')) {
        return { rows: [] };
      }
      if (statement.includes("entry_id IN ('inv_previous_lock')")) {
        return {
          rows: [
            {
              id: 'inv_previous_lock',
              kind: 'invocation',
              vqueue_id: 'vq_previous_lock',
              stage: 'finished',
              status: 'succeeded',
              has_lock: false,
            },
          ],
        };
      }
      if (statement.includes("entry_id IN ('mut_next_lock')")) {
        return {
          rows: [
            {
              id: 'mut_next_lock',
              kind: 'state-mutation',
              vqueue_id: nextLockVqueue.id,
              stage: 'running',
              status: 'started',
              has_lock: true,
            },
          ],
        };
      }
      if (statement.includes('FROM sys_invocation\n')) {
        return {
          rows: [
            rawInvocation('inv_previous_lock', 'add', {
              status: 'running',
              completion_result: undefined,
            }),
          ],
        };
      }
      return { rows: [] };
    });
    const context = contextWith(query);

    const response = await getVirtualObjectInbox.call(
      context,
      'Counter',
      'customer-1',
      'tenant-a',
    );

    expect(withoutInboxCountQuery(query)).toMatchInlineSnapshot(`
        [
          "SELECT acquired_by, acquired_at
            FROM sys_locks
            WHERE lock_name = 'Counter/customer-1'
              AND scope = 'tenant-a'
              AND acquired_by IS NOT NULL
            LIMIT 1",
          "SELECT
              v.id AS vqueue_id,
              v.entry_id AS id,
              v.entry_kind AS kind,
              v.stage,
              v.status,
              v.has_lock,
              v.run_at,
              v.sequence_number,
              v.created_at,
              v.transitioned_at
            FROM sys_vqueues v
            WHERE v.id IN (
              SELECT vm.id
              FROM sys_vqueue_meta vm
              WHERE vm.service_name = 'Counter'
                AND vm.lock_name = 'Counter/customer-1'
                AND vm.scope = 'tenant-a'
                AND vm.num_inbox > 0
              LIMIT 250
            )
              AND v.stage = 'inbox'
            ORDER BY v.has_lock DESC, v.run_at ASC NULLS LAST, v.sequence_number ASC
            LIMIT 26",
          "SELECT
              entry_id AS id,
              entry_kind AS kind,
              vqueue_id,
              stage,
              status,
              has_lock,
              next_at AS run_at,
              sequence_number,
              created_at,
              transitioned_at,
              first_attempt_at,
              latest_attempt_at,
              first_runnable_at,
              retry_attempts,
              retry_count_since_last_stored_command,
              num_attempts,
              num_errors,
              deployment
            FROM sys_vqueue_entry_status
            WHERE entry_id IN ('inv_previous_lock')
              AND stage <> 'finished'",
          "SELECT id, target, target_service_name, target_service_key, target_handler_name, target_service_ty, idempotency_key, invoked_by, invoked_by_id, invoked_by_subscription_id, invoked_by_target, restarted_from, pinned_deployment_id, pinned_service_protocol_version, journal_size, journal_commands_size, created_at, modified_at, inboxed_at, scheduled_at, scheduled_start_at, running_at, completed_at, completion_retention, journal_retention, retry_count, last_start_at, next_retry_at, last_attempt_deployment_id, last_attempt_server, last_failure, last_failure_error_code, last_failure_related_command_type, last_failure_related_command_index, last_failure_related_entry_index, status, completion_result, completion_failure, last_awaiting_on_future_json, suspended_waiting_for_completions, suspended_waiting_for_signals, suspended_waiting_future_json, scope, vqueue_id, limit_key
            FROM sys_invocation
            WHERE id IN ('inv_previous_lock')
              AND status <> 'completed'",
          "SELECT acquired_by, acquired_at
            FROM sys_locks
            WHERE lock_name = 'Counter/customer-1'
              AND scope = 'tenant-a'
              AND acquired_by IS NOT NULL
            LIMIT 1",
          "SELECT
              entry_id AS id,
              entry_kind AS kind,
              vqueue_id,
              stage,
              status,
              has_lock,
              next_at AS run_at,
              sequence_number,
              created_at,
              transitioned_at,
              first_attempt_at,
              latest_attempt_at,
              first_runnable_at,
              retry_attempts,
              retry_count_since_last_stored_command,
              num_attempts,
              num_errors,
              deployment
            FROM sys_vqueue_entry_status
            WHERE entry_id IN ('mut_next_lock')
              AND stage <> 'finished'",
        ]
      `);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      rows: [],
      vqueues: [],
      inboxCount: 0,
      limit: 25,
      truncated: false,
    });
  });

  it('hydrates a holder acquired after the initial lock read', async () => {
    const nextLockVqueue = {
      id: 'vq_next_lock',
      limit_key: 'tenant/next',
      num_inbox: 0,
    };
    let lockReadCount = 0;
    const query = vi.fn(async (statement: string) => {
      if (statement.includes('FROM sys_locks')) {
        lockReadCount += 1;
        return lockReadCount === 1
          ? { rows: [] }
          : {
              rows: [
                {
                  acquired_by: 'mut_next_lock',
                  acquired_at: '2026-07-23T09:01:00.000Z',
                },
              ],
            };
      }
      if (statement.includes('FROM sys_vqueues v')) {
        return { rows: [] };
      }
      if (statement.includes('FROM sys_vqueue_entry_status')) {
        return {
          rows: [
            {
              id: 'mut_next_lock',
              kind: 'state-mutation',
              vqueue_id: nextLockVqueue.id,
              stage: 'running',
              status: 'started',
              has_lock: true,
            },
          ],
        };
      }
      return { rows: [] };
    });
    const context = contextWith(query);

    const response = await getVirtualObjectInbox.call(
      context,
      'Counter',
      'customer-1',
      'tenant-a',
    );

    expect(withoutInboxCountQuery(query)).toMatchInlineSnapshot(`
        [
          "SELECT acquired_by, acquired_at
            FROM sys_locks
            WHERE lock_name = 'Counter/customer-1'
              AND scope = 'tenant-a'
              AND acquired_by IS NOT NULL
            LIMIT 1",
          "SELECT
              v.id AS vqueue_id,
              v.entry_id AS id,
              v.entry_kind AS kind,
              v.stage,
              v.status,
              v.has_lock,
              v.run_at,
              v.sequence_number,
              v.created_at,
              v.transitioned_at
            FROM sys_vqueues v
            WHERE v.id IN (
              SELECT vm.id
              FROM sys_vqueue_meta vm
              WHERE vm.service_name = 'Counter'
                AND vm.lock_name = 'Counter/customer-1'
                AND vm.scope = 'tenant-a'
                AND vm.num_inbox > 0
              LIMIT 250
            )
              AND v.stage = 'inbox'
            ORDER BY v.has_lock DESC, v.run_at ASC NULLS LAST, v.sequence_number ASC
            LIMIT 26",
          "SELECT acquired_by, acquired_at
            FROM sys_locks
            WHERE lock_name = 'Counter/customer-1'
              AND scope = 'tenant-a'
              AND acquired_by IS NOT NULL
            LIMIT 1",
          "SELECT
              entry_id AS id,
              entry_kind AS kind,
              vqueue_id,
              stage,
              status,
              has_lock,
              next_at AS run_at,
              sequence_number,
              created_at,
              transitioned_at,
              first_attempt_at,
              latest_attempt_at,
              first_runnable_at,
              retry_attempts,
              retry_count_since_last_stored_command,
              num_attempts,
              num_errors,
              deployment
            FROM sys_vqueue_entry_status
            WHERE entry_id IN ('mut_next_lock')
              AND stage <> 'finished'",
        ]
      `);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      rows: [],
      vqueues: [],
      inboxCount: 0,
      limit: 25,
      truncated: false,
    });
  });

  it('returns snapshot_changed when the refreshed holder is inconsistent', async () => {
    let lockReadCount = 0;
    const query = vi.fn(async (statement: string) => {
      if (statement.includes('FROM sys_locks')) {
        lockReadCount += 1;
        return {
          rows: [
            lockReadCount === 1
              ? {
                  acquired_by: 'inv_previous_lock',
                  acquired_at: '2026-07-23T09:00:00.000Z',
                }
              : {
                  acquired_by: 'mut_next_lock',
                  acquired_at: '2026-07-23T09:01:00.000Z',
                },
          ],
        };
      }
      if (statement.includes('FROM sys_vqueues v')) {
        return { rows: [] };
      }
      if (statement.includes("entry_id IN ('inv_previous_lock')")) {
        return { rows: [] };
      }
      if (statement.includes("entry_id IN ('mut_next_lock')")) {
        return {
          rows: [
            {
              id: 'mut_next_lock',
              kind: 'state-mutation',
              vqueue_id: 'vq_missing',
              stage: 'finished',
              status: 'succeeded',
              has_lock: false,
            },
          ],
        };
      }
      if (statement.includes('FROM sys_invocation\n')) {
        return { rows: [] };
      }
      return { rows: [] };
    });
    const context = contextWith(query);

    const response = await getVirtualObjectInbox.call(
      context,
      'Counter',
      'customer-1',
      'tenant-a',
    );

    expect(withoutInboxCountQuery(query)).toMatchInlineSnapshot(`
        [
          "SELECT acquired_by, acquired_at
            FROM sys_locks
            WHERE lock_name = 'Counter/customer-1'
              AND scope = 'tenant-a'
              AND acquired_by IS NOT NULL
            LIMIT 1",
          "SELECT
              v.id AS vqueue_id,
              v.entry_id AS id,
              v.entry_kind AS kind,
              v.stage,
              v.status,
              v.has_lock,
              v.run_at,
              v.sequence_number,
              v.created_at,
              v.transitioned_at
            FROM sys_vqueues v
            WHERE v.id IN (
              SELECT vm.id
              FROM sys_vqueue_meta vm
              WHERE vm.service_name = 'Counter'
                AND vm.lock_name = 'Counter/customer-1'
                AND vm.scope = 'tenant-a'
                AND vm.num_inbox > 0
              LIMIT 250
            )
              AND v.stage = 'inbox'
            ORDER BY v.has_lock DESC, v.run_at ASC NULLS LAST, v.sequence_number ASC
            LIMIT 26",
          "SELECT
              entry_id AS id,
              entry_kind AS kind,
              vqueue_id,
              stage,
              status,
              has_lock,
              next_at AS run_at,
              sequence_number,
              created_at,
              transitioned_at,
              first_attempt_at,
              latest_attempt_at,
              first_runnable_at,
              retry_attempts,
              retry_count_since_last_stored_command,
              num_attempts,
              num_errors,
              deployment
            FROM sys_vqueue_entry_status
            WHERE entry_id IN ('inv_previous_lock')
              AND stage <> 'finished'",
          "SELECT id, target, target_service_name, target_service_key, target_handler_name, target_service_ty, idempotency_key, invoked_by, invoked_by_id, invoked_by_subscription_id, invoked_by_target, restarted_from, pinned_deployment_id, pinned_service_protocol_version, journal_size, journal_commands_size, created_at, modified_at, inboxed_at, scheduled_at, scheduled_start_at, running_at, completed_at, completion_retention, journal_retention, retry_count, last_start_at, next_retry_at, last_attempt_deployment_id, last_attempt_server, last_failure, last_failure_error_code, last_failure_related_command_type, last_failure_related_command_index, last_failure_related_entry_index, status, completion_result, completion_failure, last_awaiting_on_future_json, suspended_waiting_for_completions, suspended_waiting_for_signals, suspended_waiting_future_json, scope, vqueue_id, limit_key
            FROM sys_invocation
            WHERE id IN ('inv_previous_lock')
              AND status <> 'completed'",
          "SELECT acquired_by, acquired_at
            FROM sys_locks
            WHERE lock_name = 'Counter/customer-1'
              AND scope = 'tenant-a'
              AND acquired_by IS NOT NULL
            LIMIT 1",
          "SELECT
              entry_id AS id,
              entry_kind AS kind,
              vqueue_id,
              stage,
              status,
              has_lock,
              next_at AS run_at,
              sequence_number,
              created_at,
              transitioned_at,
              first_attempt_at,
              latest_attempt_at,
              first_runnable_at,
              retry_attempts,
              retry_count_since_last_stored_command,
              num_attempts,
              num_errors,
              deployment
            FROM sys_vqueue_entry_status
            WHERE entry_id IN ('mut_next_lock')
              AND stage <> 'finished'",
        ]
      `);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      message: 'Object activity changed while loading—try again.',
      restate_code: 'snapshot_changed',
    });
  });
});
