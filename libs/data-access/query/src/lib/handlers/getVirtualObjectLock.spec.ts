import type { RawInvocation } from '@restate/data-access-admin-api-spec';
import { describe, expect, it } from 'vitest';
import { createInvocationV2QueryTestHarness } from './invocationsV2/tests/testUtils.js';

function invocation(
  id: string,
  overrides: Partial<RawInvocation> = {},
): RawInvocation {
  return {
    id,
    created_at: '2026-07-23T08:00:00.000Z',
    modified_at: '2026-07-23T08:05:00.000Z',
    scheduled_at: '2026-07-23T08:00:00.000Z',
    invoked_by: 'ingress',
    status: 'running',
    target: 'Counter/customer-1/add',
    target_service_name: 'Counter',
    target_service_key: 'customer-1',
    target_handler_name: 'add',
    target_service_ty: 'virtual_object',
    ...overrides,
  };
}

describe('GET /query/virtual-objects/:service/instances/:key/lock', () => {
  const { get, setResponder, sql } = createInvocationV2QueryTestHarness();

  it('returns the invocation currently holding the scoped lock', async () => {
    setResponder((statement) => {
      if (statement.includes('FROM sys_locks')) {
        return [
          {
            acquired_by: 'inv_1lock',
            acquired_at: '2026-07-23T09:00:00.000Z',
          },
        ];
      }
      if (statement.includes('FROM sys_vqueue_entry_status')) {
        return [
          {
            id: 'inv_1lock',
            kind: 'invocation',
            vqueue_id: 'vq_1lock',
            stage: 'running',
            status: 'started',
            has_lock: true,
          },
        ];
      }
      if (statement.includes('FROM sys_invocation WHERE')) {
        return [invocation('inv_1lock')];
      }
      return [];
    });

    const response = await get(
      '/virtual-objects/Counter/instances/customer-1/lock?scope=tenant-a',
    );

    expect(sql).toMatchInlineSnapshot(`
      [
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
          WHERE entry_id IN ('inv_1lock')
            AND stage <> 'finished'",
        "SELECT id, target, target_service_name, target_service_key, target_handler_name, target_service_ty, idempotency_key, invoked_by, invoked_by_id, invoked_by_subscription_id, invoked_by_target, restarted_from, pinned_deployment_id, pinned_service_protocol_version, journal_size, journal_commands_size, created_at, modified_at, inboxed_at, scheduled_at, scheduled_start_at, running_at, completed_at, completion_retention, journal_retention, retry_count, last_start_at, next_retry_at, last_attempt_deployment_id, last_attempt_server, last_failure, last_failure_error_code, last_failure_related_command_type, last_failure_related_command_index, last_failure_related_entry_index, status, completion_result, completion_failure, last_awaiting_on_future_json, suspended_waiting_for_completions, suspended_waiting_for_signals, suspended_waiting_future_json, scope, vqueue_id, limit_key
          FROM sys_invocation
          WHERE id IN ('inv_1lock')",
      ]
    `);
    expect(await response.json()).toMatchObject({
      lockHolder: {
        id: 'inv_1lock',
        kind: 'invocation',
        acquiredAt: '2026-07-23T09:00:00.000Z',
        vqueueId: 'vq_1lock',
        stage: 'running',
        status: 'started',
        hasLock: true,
        invocation: expect.objectContaining({
          id: 'inv_1lock',
          target_handler_name: 'add',
        }),
      },
    });
  });

  it('returns a hydrated state mutation lock holder', async () => {
    setResponder((statement) => {
      if (statement.includes('FROM sys_locks')) {
        return [
          {
            acquired_by: 'mut_1sm',
            acquired_at: '2026-07-23T09:05:00.000Z',
          },
        ];
      }
      if (statement.includes('FROM sys_vqueue_entry_status')) {
        return [
          {
            id: 'mut_1sm',
            kind: 'state-mutation',
            vqueue_id: 'vq_1sm',
            stage: 'running',
            status: 'started',
            has_lock: true,
          },
        ];
      }
      return [];
    });

    const response = await get(
      '/virtual-objects/Counter/instances/customer-1/lock',
    );

    expect(sql).toMatchInlineSnapshot(`
      [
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
          WHERE entry_id IN ('mut_1sm')
            AND stage <> 'finished'",
      ]
    `);
    expect(await response.json()).toEqual({
      lockHolder: {
        id: 'mut_1sm',
        kind: 'state-mutation',
        acquiredAt: '2026-07-23T09:05:00.000Z',
        vqueueId: 'vq_1sm',
        stage: 'running',
        status: 'started',
        hasLock: true,
      },
    });
  });

  it('refreshes a lock that changes while its details are loading', async () => {
    let lockQueryCount = 0;
    setResponder((statement) => {
      if (statement.includes('FROM sys_locks')) {
        lockQueryCount += 1;
        return [
          {
            acquired_by: lockQueryCount === 1 ? 'inv_1stale' : 'inv_1current',
            acquired_at: '2026-07-23T09:00:00.000Z',
          },
        ];
      }
      if (statement.includes('FROM sys_vqueue_entry_status')) {
        if (statement.includes("'inv_1stale'")) return [];
        return [
          {
            id: 'inv_1current',
            kind: 'invocation',
            vqueue_id: 'vq_1current',
            stage: 'running',
            status: 'started',
            has_lock: true,
          },
        ];
      }
      if (statement.includes('FROM sys_invocation WHERE')) {
        return statement.includes("'inv_1current'")
          ? [invocation('inv_1current')]
          : [];
      }
      return [];
    });

    const response = await get(
      '/virtual-objects/Counter/instances/customer-1/lock',
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      lockHolder: {
        id: 'inv_1current',
        invocation: expect.objectContaining({ id: 'inv_1current' }),
      },
    });
    expect(lockQueryCount).toBe(2);
  });

  it('returns a snapshot-changed response instead of a partial lock', async () => {
    let lockQueryCount = 0;
    setResponder((statement) => {
      if (statement.includes('FROM sys_locks')) {
        lockQueryCount += 1;
        return [
          {
            acquired_by: 'inv_1lock',
            acquired_at: '2026-07-23T09:00:00.000Z',
          },
        ];
      }
      return [];
    });

    const response = await get(
      '/virtual-objects/Counter/instances/customer-1/lock',
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      message: 'Object activity changed while loading—try again.',
      restate_code: 'snapshot_changed',
    });
    expect(lockQueryCount).toBe(2);
  });

  it('preserves an unrecognized lock holder kind', async () => {
    setResponder(() => [
      {
        acquired_by: 'migration-holder',
        acquired_at: '2026-07-23T09:10:00.000Z',
      },
    ]);

    const response = await get(
      '/virtual-objects/Counter/instances/customer-1/lock',
    );

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT acquired_by, acquired_at
          FROM sys_locks
          WHERE lock_name = 'Counter/customer-1'
            AND scope IS NULL
            AND acquired_by IS NOT NULL
          LIMIT 1",
      ]
    `);
    expect(await response.json()).toEqual({
      lockHolder: {
        id: 'migration-holder',
        kind: 'other',
        acquiredAt: '2026-07-23T09:10:00.000Z',
      },
    });
  });
});
