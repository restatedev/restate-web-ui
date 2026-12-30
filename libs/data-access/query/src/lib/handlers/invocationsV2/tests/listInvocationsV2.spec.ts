import { describe, expect, it, vi } from 'vitest';
import {
  createInvocationV2QueryTestHarness,
  rawInvocation,
} from './testUtils.js';

describe('POST /query/v2/invocations', () => {
  const { sql, post, setResponder } = createInvocationV2QueryTestHarness();

  describe('VQueue exact', () => {
    it('queries durable and terminal statuses from invocation status', async () => {
      await post('/v2/invocations', {
        filters: [
          {
            field: 'status',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['paused', 'failed'],
          },
          {
            field: 'target_service_name',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['myService'],
          },
          {
            field: 'scope',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'global',
          },
          {
            field: 'target_service_ty',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'workflow',
          },
          {
            field: 'limit_key',
            type: 'STRING',
            operation: 'IS NOT NULL',
          },
        ],
        sort: { field: 'created_at', order: 'DESC' },
      });

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                ss.id AS id,
                ss.created_at AS created_at
              FROM sys_invocation_status ss
              WHERE (ss.status = 'paused' OR (ss.status = 'completed' AND ss.completion_result = 'failure' AND COALESCE(LOWER(ss.completion_failure), '') NOT IN ('[409] killed', '[409] canceled', '[409] cancelled')))
                AND ss.target_service_name IN ('myService')
                AND ss.scope = 'global'
                AND ss.target_service_ty = 'workflow'
                AND ss.limit_key IS NOT NULL
              ORDER BY ss.created_at DESC NULLS LAST
              LIMIT 250",
        ]
      `);
    });

    it('keeps service filtering on invocation status when its status is sufficient', async () => {
      await post('/v2/invocations', {
        filters: [
          {
            field: 'status',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'new',
          },
          {
            field: 'target_service_name',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['myService'],
          },
        ],
      });

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                ss.id AS id
              FROM sys_invocation_status ss
              WHERE ss.status = 'inboxed'
                AND ss.target_service_name IN ('myService')
              LIMIT 250",
        ]
      `);
    });

    it('still accepts the old pending status name', async () => {
      await post('/v2/invocations', {
        filters: [
          {
            field: 'status',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'pending',
          },
          {
            field: 'target_service_name',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['myService'],
          },
        ],
      });

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                ss.id AS id
              FROM sys_invocation_status ss
              WHERE ss.status = 'inboxed'
                AND ss.target_service_name IN ('myService')
              LIMIT 250",
        ]
      `);
    });

    it('queries statuses only available from VQueues without a join', async () => {
      await post('/v2/invocations', {
        filters: [
          {
            field: 'status',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['running', 'backing-off', 'ready', 'yielded'],
          },
          {
            field: 'created_at',
            type: 'DATE',
            operation: 'AFTER',
            value: '2026-01-01T00:00:00.000Z',
          },
        ],
      });

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                v.entry_id AS id
              FROM sys_vqueues v
              WHERE v.stage IN ('inbox', 'running')
                AND ((v.stage = 'inbox' AND v.status IN ('backing-off', 'started', 'ready', 'yielded')) OR v.stage = 'running')
                AND v.created_at > '2026-01-01T00:00:00.000Z'
              LIMIT 250",
        ]
      `);
    });

    it('filters batch selection by VQueue stage', async () => {
      await post('/v2/invocations', {
        filters: [
          {
            field: 'vqueue_id',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'vq_orders',
          },
          {
            field: 'stage',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'inbox',
          },
        ],
        sort: { field: 'created_at', order: 'ASC' },
      });

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                v.entry_id AS id,
                v.created_at AS created_at
              FROM sys_vqueues v
              WHERE v.id = 'vq_orders'
                AND v.stage = 'inbox'
              ORDER BY v.created_at ASC NULLS LAST
              LIMIT 250",
        ]
      `);
    });

    it('queries the Held shortcut entirely from VQueues with transitioned_at', async () => {
      await post('/v2/invocations', {
        filters: [
          {
            field: 'status',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['new', 'backing-off', 'paused', 'ready', 'yielded'],
          },
        ],
        sort: { field: 'transitioned_at', order: 'ASC' },
      });

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                v.entry_id AS id,
                v.transitioned_at AS transitioned_at
              FROM sys_vqueues v
              WHERE v.stage IN ('inbox', 'paused')
                AND ((v.stage = 'inbox' AND v.status IN ('new', 'backing-off', 'started', 'ready', 'yielded')) OR v.stage = 'paused')
              ORDER BY v.transitioned_at ASC NULLS LAST
              LIMIT 250",
        ]
      `);
    });

    it('queries the In-flight shortcut entirely from VQueues', async () => {
      await post('/v2/invocations', {
        filters: [
          {
            field: 'status',
            type: 'STRING_LIST',
            operation: 'NOT_IN',
            value: ['succeeded', 'failed', 'cancelled', 'killed', 'scheduled'],
          },
        ],
        sort: { field: 'created_at', order: 'DESC' },
      });

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                v.entry_id AS id,
                v.created_at AS created_at
              FROM sys_vqueues v
              WHERE v.stage IN ('inbox', 'running', 'suspended', 'paused')
                AND ((v.stage = 'inbox' AND v.status IN ('new', 'backing-off', 'started', 'ready', 'yielded')) OR v.stage = 'running' OR v.stage = 'suspended' OR v.stage = 'paused')
              ORDER BY v.created_at DESC NULLS LAST
              LIMIT 250",
        ]
      `);
    });

    it('queries the Processing shortcut entirely from VQueues', async () => {
      await post('/v2/invocations', {
        filters: [
          {
            field: 'status',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['running', 'backing-off'],
          },
        ],
      });

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                v.entry_id AS id
              FROM sys_vqueues v
              WHERE v.stage IN ('inbox', 'running')
                AND ((v.stage = 'inbox' AND v.status IN ('backing-off')) OR v.stage = 'running')
              LIMIT 250",
        ]
      `);
    });

    it('reads the last error of paused rows from their journal events', async () => {
      setResponder((statement) => {
        if (statement.includes('FROM sys_journal_events')) {
          return [
            {
              id: 'inv_paused',
              error_code: 'RT0016',
              related_command_type: 'Run',
            },
          ];
        }
        if (statement.includes('FROM sys_vqueues v')) {
          return [{ id: 'inv_paused' }];
        }
        if (statement.includes('FROM sys_invocation i')) {
          return [rawInvocation('inv_paused', { status: 'paused' })];
        }
        return [
          {
            entry_id: 'inv_paused',
            stage: 'paused',
            status: 'paused',
            transitioned_at: '2026-01-01T00:00:04.000Z',
          },
        ];
      });

      const response = await post('/v2/invocations', {
        filters: [
          {
            field: 'status',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['paused'],
          },
        ],
      });

      expect(await response.json()).toMatchObject({
        rows: [
          {
            id: 'inv_paused',
            status: 'paused',
            last_failure_error_code: 'RT0016',
            last_failure_related_command_type: 'Run',
          },
        ],
      });
      expect(
        sql.filter((statement) => statement.includes('sys_journal_events')),
      ).toHaveLength(1);
    });

    it('uses a bounded service metadata semi-join and reports truncation', async () => {
      setResponder((statement) => {
        if (statement.includes('COUNT(1) AS queue_count')) {
          return [{ queue_count: 100001 }];
        }
        if (statement.includes('FROM sys_vqueues v')) {
          return [{ id: 'inv_live' }];
        }
        if (statement.includes('FROM sys_invocation i')) {
          return [
            rawInvocation('inv_live', {
              target_service_name: 'myService',
              status: 'ready',
            }),
          ];
        }
        return [
          {
            entry_id: 'inv_live',
            stage: 'inbox',
            status: 'backing-off',
            transitioned_at: '2026-01-01T00:00:04.000Z',
          },
        ];
      });

      const response = await post('/v2/invocations', {
        filters: [
          {
            field: 'status',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['new', 'backing-off', 'paused', 'ready'],
          },
          {
            field: 'target_service_name',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['myService'],
          },
        ],
        sort: { field: 'transitioned_at', order: 'DESC' },
      });

      expect(await response.json()).toMatchObject({
        rows: [{ id: 'inv_live', status: 'backing-off' }],
        mode: 'exact',
        isPartial: true,
        partial: {
          reason: 'vqueue-limit',
          queueLimit: 100000,
        },
      });
      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                v.entry_id AS id,
                v.transitioned_at AS transitioned_at
              FROM sys_vqueues v
              WHERE v.id IN (
                SELECT vm.id
                FROM sys_vqueue_meta vm
                WHERE vm.service_name IN ('myService')
                  AND (vm.num_inbox > 0 OR vm.num_paused > 0)
                LIMIT 100000
              )
                AND v.stage IN ('inbox', 'paused')
                AND ((v.stage = 'inbox' AND v.status IN ('new', 'backing-off', 'started', 'ready')) OR v.stage = 'paused')
              ORDER BY v.transitioned_at DESC NULLS LAST
              LIMIT 250",
          "SELECT
                COUNT(1) AS queue_count
              FROM (
                SELECT vm.id
                FROM sys_vqueue_meta vm
                WHERE vm.service_name IN ('myService')
                  AND (vm.num_inbox > 0 OR vm.num_paused > 0)
                LIMIT 100001
              ) limited_service_queues",
          "SELECT
                id,
        target,
        target_service_name,
        target_service_key,
        target_handler_name,
        target_service_ty,
        idempotency_key,
        invoked_by,
        invoked_by_id,
        invoked_by_subscription_id,
        invoked_by_target,
        restarted_from,
        pinned_deployment_id,
        pinned_service_protocol_version,
        journal_size,
        journal_commands_size,
        created_at,
        modified_at,
        inboxed_at,
        scheduled_at,
        scheduled_start_at,
        running_at,
        completed_at,
        completion_retention,
        journal_retention,
        retry_count,
        last_start_at,
        next_retry_at,
        last_attempt_deployment_id,
        last_attempt_server,
        last_failure,
        last_failure_error_code,
        last_failure_related_command_type,
        last_failure_related_command_index,
        last_failure_related_entry_index,
        status,
        completion_result,
        completion_failure,
        last_awaiting_on_future_json,
        suspended_waiting_for_completions,
        suspended_waiting_for_signals,
        suspended_waiting_future_json,
        scope,
        vqueue_id,
        limit_key
              FROM sys_invocation i
              WHERE i.id IN ('inv_live')
                AND i.target_service_name IN ('myService')",
          "SELECT
                v.entry_id,
                v.entry_kind,
                v.vqueue_id,
                v.stage,
                v.status,
                v.next_at,
                v.created_at,
                v.transitioned_at,
                v.first_attempt_at,
                v.latest_attempt_at,
                v.first_runnable_at,
                v.retry_attempts,
                v.retry_count_since_last_stored_command,
                v.num_attempts,
                v.num_errors,
                v.deployment
              FROM sys_vqueue_entry_status v
              WHERE v.entry_id IN ('inv_live')
              ORDER BY v.transitioned_at DESC NULLS LAST",
          "SELECT
          id,
          last_value(CASE WHEN event_type = 'Paused' THEN json_get_str(event_json, 'last_failure', 'restate_doc_error_code') ELSE json_get_str(event_json, 'restate_doc_error_code') END ORDER BY appended_at) AS error_code,
          last_value(CASE WHEN event_type = 'Paused' THEN json_get_int(event_json, 'last_failure', 'related_command_index') ELSE json_get_int(event_json, 'related_command_index') END ORDER BY appended_at) AS related_command_index,
          last_value(CASE WHEN event_type = 'Paused' THEN json_get_str(event_json, 'last_failure', 'related_command_type') ELSE json_get_str(event_json, 'related_command_type') END ORDER BY appended_at) AS related_command_type
        FROM sys_journal_events
        WHERE id IN ('inv_live') AND event_type IN ('TransientError', 'Paused')
        GROUP BY id",
        ]
      `);
    });

    it('uses VQueue metadata columns for granular scope and limit-key filters', async () => {
      await post('/v2/invocations', {
        filters: [
          {
            field: 'status',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'backing-off',
          },
          {
            field: 'scope',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'global',
          },
          {
            field: 'limit_key',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'tenant-a',
          },
        ],
      });

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                v.entry_id AS id
              FROM sys_vqueues v
              WHERE v.id IN (
                SELECT vm.id
                FROM sys_vqueue_meta vm
                WHERE vm.scope = 'global'
                  AND vm.limit_key = 'tenant-a'
                  AND (vm.num_inbox > 0)
                LIMIT 100000
              )
                AND v.stage = 'inbox'
                AND (v.stage = 'inbox' AND v.status IN ('backing-off'))
              LIMIT 250",
          "SELECT
                COUNT(1) AS queue_count
              FROM (
                SELECT vm.id
                FROM sys_vqueue_meta vm
                WHERE vm.scope = 'global'
                  AND vm.limit_key = 'tenant-a'
                  AND (vm.num_inbox > 0)
                LIMIT 100001
              ) limited_service_queues",
        ]
      `);
    });

    it('filters invocations by VQueue ID', async () => {
      await post('/v2/invocations', {
        filters: [
          {
            field: 'vqueue_id',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'vq_selected',
          },
        ],
      });

      expect(sql).toHaveLength(1);
      expect(sql[0]).toContain('FROM sys_vqueues v');
      expect(sql[0]).toMatchInlineSnapshot(`
        "SELECT
                v.entry_id AS id
              FROM sys_vqueues v
              WHERE v.id = 'vq_selected'
              LIMIT 250"
      `);
    });

    it('rejects transitioned_at when only invocation status has the finished ones', async () => {
      const response = await post('/v2/invocations', {
        filters: [
          {
            field: 'status',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['backing-off', 'failed'],
          },
          {
            field: 'target_handler_name',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'longPass',
          },
        ],
        sort: { field: 'transitioned_at', order: 'DESC' },
      });

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        message:
          'transitioned_at requires filters and statuses that expose transition timestamps',
      });
      expect(sql).toEqual([]);
    });

    it('reads live statuses of invocation filters from entries', async () => {
      await post('/v2/invocations', {
        filters: [
          {
            field: 'status',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['running', 'backing-off'],
          },
          {
            field: 'target_service_name',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['myService'],
          },
          {
            field: 'target_handler_name',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['longPass'],
          },
          {
            field: 'scope',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'global',
          },
        ],
        sort: { field: 'created_at', order: 'DESC' },
      });

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                v.entry_id AS id,
                v.created_at AS created_at
              FROM sys_vqueues v
              WHERE v.stage IN ('inbox', 'running')
                AND ((v.stage = 'inbox' AND v.status IN ('backing-off')) OR v.stage = 'running')
                AND v.entry_id IN (
                  SELECT ss.id
                  FROM sys_invocation_status ss
                  WHERE ss.target_service_name IN ('myService')
                    AND ss.target_handler_name IN ('longPass')
                    AND ss.scope = 'global'
                    AND ss.status IN ('invoked')
                  LIMIT 100000
                )
              ORDER BY v.created_at DESC NULLS LAST
              LIMIT 250",
          "SELECT
                COUNT(1) AS invocation_count
              FROM (
                SELECT ss.id
                FROM sys_invocation_status ss
                WHERE ss.target_service_name IN ('myService')
                  AND ss.target_handler_name IN ('longPass')
                  AND ss.scope = 'global'
                  AND ss.status IN ('invoked')
                LIMIT 100001
              ) limited_invocations",
        ]
      `);
    });

    it('looks up only invocations stored with a picked status', async () => {
      const storedStatus = async (value: string[]) => {
        sql.length = 0;
        await post('/v2/invocations', {
          filters: [
            { field: 'status', type: 'STRING_LIST', operation: 'IN', value },
            {
              field: 'target_handler_name',
              type: 'STRING_LIST',
              operation: 'IN',
              value: ['longPass'],
            },
          ],
        });
        return sql.map((query) => query.match(/ss\.status .*/)?.[0]);
      };

      expect(await storedStatus(['new', 'running', 'ready'])).toEqual([
        "ss.status IN ('inboxed', 'invoked')",
        "ss.status IN ('inboxed', 'invoked')",
      ]);
      expect(await storedStatus(['new', 'yielded'])).toEqual([
        "ss.status <> 'completed'",
        "ss.status <> 'completed'",
      ]);
    });

    it('reads invocation status for invocation filters when VQueues are disabled', async () => {
      await post(
        '/v2/invocations',
        {
          filters: [
            {
              field: 'status',
              type: 'STRING_LIST',
              operation: 'IN',
              value: ['running'],
            },
            {
              field: 'target_handler_name',
              type: 'STRING_LIST',
              operation: 'IN',
              value: ['longPass'],
            },
          ],
        },
        ['vqueues.disabled'],
      );

      expect(sql).toHaveLength(1);
      expect(sql[0]).toContain('FROM sys_invocation_status');
      expect(sql[0]).toContain("status IN ('invoked')");
    });

    it('reports a semi-join that reaches its bound as partial', async () => {
      setResponder((statement) =>
        statement.startsWith('SELECT COUNT(1) AS invocation_count')
          ? [{ invocation_count: 100001 }]
          : [],
      );

      const response = await post('/v2/invocations', {
        filters: [
          {
            field: 'status',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'backing-off',
          },
          {
            field: 'target_handler_name',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'longPass',
          },
        ],
      });

      expect(await response.json()).toEqual({
        rows: [],
        limit: 250,
        mode: 'exact',
        isPartial: true,
        partial: {
          reason: 'candidate-limit',
          candidateLimit: 100000,
        },
      });
    });

    it('reads yielded invocations of an invocation filter from entries', async () => {
      await post('/v2/invocations', {
        filters: [
          {
            field: 'status',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'yielded',
          },
          {
            field: 'target_handler_name',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'longPass',
          },
        ],
      });

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                v.entry_id AS id
              FROM sys_vqueues v
              WHERE v.stage = 'inbox'
                AND (v.stage = 'inbox' AND v.status IN ('yielded'))
                AND v.entry_id IN (
                  SELECT ss.id
                  FROM sys_invocation_status ss
                  WHERE ss.target_handler_name = 'longPass'
                    AND ss.status <> 'completed'
                  LIMIT 100000
                )
              LIMIT 250",
          "SELECT
                COUNT(1) AS invocation_count
              FROM (
                SELECT ss.id
                FROM sys_invocation_status ss
                WHERE ss.target_handler_name = 'longPass'
                  AND ss.status <> 'completed'
                LIMIT 100001
              ) limited_invocations",
        ]
      `);
    });

    it('reads live statuses from entries and finished ones from invocation status', async () => {
      await post('/v2/invocations', {
        filters: [
          {
            field: 'status',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['succeeded', 'backing-off'],
          },
          {
            field: 'target_handler_name',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['run'],
          },
        ],
        sort: { field: 'created_at', order: 'DESC' },
      });

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                ss.id AS id,
                ss.created_at AS created_at
              FROM sys_invocation_status ss
              WHERE (ss.status = 'completed' AND ss.completion_result = 'success')
                AND ss.target_handler_name IN ('run')
              ORDER BY ss.created_at DESC NULLS LAST
              LIMIT 250",
          "SELECT
                v.entry_id AS id,
                v.created_at AS created_at
              FROM sys_vqueues v
              WHERE v.stage = 'inbox'
                AND (v.stage = 'inbox' AND v.status IN ('backing-off'))
                AND v.entry_id IN (
                  SELECT ss.id
                  FROM sys_invocation_status ss
                  WHERE ss.target_handler_name IN ('run')
                    AND ss.status IN ('invoked')
                  LIMIT 100000
                )
              ORDER BY v.created_at DESC NULLS LAST
              LIMIT 250",
          "SELECT
                COUNT(1) AS invocation_count
              FROM (
                SELECT ss.id
                FROM sys_invocation_status ss
                WHERE ss.target_handler_name IN ('run')
                  AND ss.status IN ('invoked')
                LIMIT 100001
              ) limited_invocations",
        ]
      `);
    });

    it('queries mixed live and terminal statuses from complete VQueues', async () => {
      await post('/v2/invocations', {
        filters: [
          {
            field: 'status',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['succeeded', 'new', 'backing-off'],
          },
        ],
        sort: { field: 'created_at', order: 'DESC' },
      });

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                v.entry_id AS id,
                v.created_at AS created_at
              FROM sys_vqueues v
              WHERE v.stage IN ('inbox', 'finished')
                AND ((v.stage = 'inbox' AND v.status IN ('new', 'backing-off')) OR (v.stage = 'finished' AND v.status IN ('succeeded')))
              ORDER BY v.created_at DESC NULLS LAST
              LIMIT 250",
        ]
      `);
    });

    it('uses invocation status when no status filter is supplied', async () => {
      await post('/v2/invocations', {
        filters: [
          {
            field: 'target_service_name',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['myService'],
          },
        ],
      });

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                ss.id AS id
              FROM sys_invocation_status ss
              WHERE ss.target_service_name IN ('myService')
              LIMIT 250",
        ]
      `);
    });

    it('queries the All shortcut from VQueues', async () => {
      await post('/v2/invocations', {});

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                v.entry_id AS id
              FROM sys_vqueues v
              LIMIT 250",
        ]
      `);
    });

    it('lets SQL resolve contradictory status filters', async () => {
      await post('/v2/invocations', {
        filters: [
          {
            field: 'status',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'new',
          },
          {
            field: 'status',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'failed',
          },
        ],
      });

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                v.entry_id AS id
              FROM sys_vqueues v
              WHERE FALSE
              LIMIT 250",
        ]
      `);
    });

    it('keeps contradictory service filters in the query', async () => {
      await post('/v2/invocations', {
        filters: [
          {
            field: 'target_service_name',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'service-a',
          },
          {
            field: 'target_service_name',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'service-b',
          },
        ],
      });

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                ss.id AS id
              FROM sys_invocation_status ss
              WHERE ss.target_service_name = 'service-a'
                AND ss.target_service_name = 'service-b'
              LIMIT 250",
        ]
      `);
    });

    it('does not add a status predicate for an unfiltered transitioned_at sort', async () => {
      await post('/v2/invocations', {
        sort: { field: 'transitioned_at', order: 'DESC' },
      });

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                v.entry_id AS id,
                v.transitioned_at AS transitioned_at
              FROM sys_vqueues v
              ORDER BY v.transitioned_at DESC NULLS LAST
              LIMIT 250",
        ]
      `);
    });

    it('skips candidate scans for a bounded id list and runs both point reads', async () => {
      setResponder((statement) => {
        if (statement.includes('FROM sys_invocation i')) {
          return [rawInvocation('inv_a'), rawInvocation('inv_b')];
        }
        return [
          {
            entry_id: 'inv_b',
            stage: 'inbox',
            status: 'backing-off',
            transitioned_at: '2026-01-01T00:00:02.000Z',
            num_errors: 3,
          },
          {
            entry_id: 'inv_a',
            stage: 'running',
            status: 'started',
            transitioned_at: '2026-01-01T00:00:01.000Z',
          },
        ];
      });

      const response = await post('/v2/invocations', {
        filters: [
          {
            field: 'id',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['inv_a', 'inv_b'],
          },
          {
            field: 'status',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['running', 'backing-off'],
          },
        ],
        sort: { field: 'transitioned_at', order: 'DESC' },
      });

      expect(
        (await response.json()).rows.map((row: { id: string }) => row.id),
      ).toEqual(['inv_b', 'inv_a']);
      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                id,
        target,
        target_service_name,
        target_service_key,
        target_handler_name,
        target_service_ty,
        idempotency_key,
        invoked_by,
        invoked_by_id,
        invoked_by_subscription_id,
        invoked_by_target,
        restarted_from,
        pinned_deployment_id,
        pinned_service_protocol_version,
        journal_size,
        journal_commands_size,
        created_at,
        modified_at,
        inboxed_at,
        scheduled_at,
        scheduled_start_at,
        running_at,
        completed_at,
        completion_retention,
        journal_retention,
        retry_count,
        last_start_at,
        next_retry_at,
        last_attempt_deployment_id,
        last_attempt_server,
        last_failure,
        last_failure_error_code,
        last_failure_related_command_type,
        last_failure_related_command_index,
        last_failure_related_entry_index,
        status,
        completion_result,
        completion_failure,
        last_awaiting_on_future_json,
        suspended_waiting_for_completions,
        suspended_waiting_for_signals,
        suspended_waiting_future_json,
        scope,
        vqueue_id,
        limit_key
              FROM sys_invocation i
              WHERE i.id IN ('inv_a', 'inv_b')",
          "SELECT
                v.entry_id,
                v.entry_kind,
                v.vqueue_id,
                v.stage,
                v.status,
                v.next_at,
                v.created_at,
                v.transitioned_at,
                v.first_attempt_at,
                v.latest_attempt_at,
                v.first_runnable_at,
                v.retry_attempts,
                v.retry_count_since_last_stored_command,
                v.num_attempts,
                v.num_errors,
                v.deployment
              FROM sys_vqueue_entry_status v
              WHERE v.entry_id IN ('inv_a', 'inv_b')
              ORDER BY v.transitioned_at DESC NULLS LAST",
          "SELECT
          id,
          last_value(CASE WHEN event_type = 'Paused' THEN json_get_str(event_json, 'last_failure', 'restate_doc_error_code') ELSE json_get_str(event_json, 'restate_doc_error_code') END ORDER BY appended_at) AS error_code,
          last_value(CASE WHEN event_type = 'Paused' THEN json_get_int(event_json, 'last_failure', 'related_command_index') ELSE json_get_int(event_json, 'related_command_index') END ORDER BY appended_at) AS related_command_index,
          last_value(CASE WHEN event_type = 'Paused' THEN json_get_str(event_json, 'last_failure', 'related_command_type') ELSE json_get_str(event_json, 'related_command_type') END ORDER BY appended_at) AS related_command_type
        FROM sys_journal_events
        WHERE id IN ('inv_b') AND event_type IN ('TransientError', 'Paused')
        GROUP BY id",
        ]
      `);
    });

    it('intersects every exact id filter before point lookup', async () => {
      setResponder((statement) => {
        if (statement.includes('FROM sys_invocation i')) {
          return [rawInvocation('inv_b')];
        }
        return [
          {
            entry_id: 'inv_b',
            stage: 'inbox',
            status: 'started',
          },
        ];
      });

      const response = await post('/v2/invocations', {
        filters: [
          {
            field: 'id',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['inv_a', 'inv_b'],
          },
          {
            field: 'id',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['inv_b', 'inv_c'],
          },
        ],
      });

      expect(
        (await response.json()).rows.map((row: { id: string }) => row.id),
      ).toEqual(['inv_b']);
      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                id,
        target,
        target_service_name,
        target_service_key,
        target_handler_name,
        target_service_ty,
        idempotency_key,
        invoked_by,
        invoked_by_id,
        invoked_by_subscription_id,
        invoked_by_target,
        restarted_from,
        pinned_deployment_id,
        pinned_service_protocol_version,
        journal_size,
        journal_commands_size,
        created_at,
        modified_at,
        inboxed_at,
        scheduled_at,
        scheduled_start_at,
        running_at,
        completed_at,
        completion_retention,
        journal_retention,
        retry_count,
        last_start_at,
        next_retry_at,
        last_attempt_deployment_id,
        last_attempt_server,
        last_failure,
        last_failure_error_code,
        last_failure_related_command_type,
        last_failure_related_command_index,
        last_failure_related_entry_index,
        status,
        completion_result,
        completion_failure,
        last_awaiting_on_future_json,
        suspended_waiting_for_completions,
        suspended_waiting_for_signals,
        suspended_waiting_future_json,
        scope,
        vqueue_id,
        limit_key
              FROM sys_invocation i
              WHERE i.id IN ('inv_b')",
          "SELECT
                v.entry_id,
                v.entry_kind,
                v.vqueue_id,
                v.stage,
                v.status,
                v.next_at,
                v.created_at,
                v.transitioned_at,
                v.first_attempt_at,
                v.latest_attempt_at,
                v.first_runnable_at,
                v.retry_attempts,
                v.retry_count_since_last_stored_command,
                v.num_attempts,
                v.num_errors,
                v.deployment
              FROM sys_vqueue_entry_status v
              WHERE v.entry_id IN ('inv_b')",
        ]
      `);
    });

    it('optionally enriches a bounded page with batched flow-control context', async () => {
      vi.useFakeTimers();
      vi.setSystemTime('2026-01-01T00:00:10.000Z');
      const responses: Record<string, unknown>[][] = [
        [rawInvocation('inv_live', { vqueue_id: 'vq-live' })],
        [
          {
            entry_id: 'inv_live',
            vqueue_id: 'vq-live',
            stage: 'inbox',
            status: 'new',
            transitioned_at: '2026-01-01T00:00:04.000Z',
          },
        ],
        [
          {
            id: 'vq-live',
            queue_is_paused: false,
            num_inbox: 24,
            num_running: 3,
            num_suspended: 2,
            num_paused: 1,
            avg_inbox_duration: 'PT1.2S',
          },
        ],
        [
          {
            id: 'vq-live',
            status: 'blocked',
            blocked_on: 'lock',
            blocked_on_json: JSON.stringify({
              resource: 'lock',
              scope: 'global',
              lock_name: 'Greeter/key',
            }),
            head_entry_id: 'inv_live',
          },
        ],
      ];
      let responseIndex = 0;
      setResponder(() => responses[responseIndex++] ?? []);

      const response = await post('/v2/invocations', {
        filters: [
          {
            field: 'id',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'inv_live',
          },
        ],
        includeFlowControl: true,
      });

      expect(await response.json()).toMatchObject({
        rows: [
          {
            id: 'inv_live',
            vqueue: {
              vqueue_id: 'vq-live',
              stage: 'inbox',
              flowControl: {
                queuePaused: false,
                inboxCount: 24,
                counts: {
                  inbox: 24,
                  running: 3,
                  suspended: 2,
                  paused: 1,
                },
                timeInStage: 'PT6S',
                averageTimeInStage: 'PT1.2S',
                headEntryId: 'inv_live',
                scheduling: 'blocked',
                blockedOn: 'lock',
                blockedResource: {
                  resource: 'lock',
                  scope: 'global',
                  lockName: 'Greeter/key',
                },
              },
            },
          },
        ],
      });
      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                id,
        target,
        target_service_name,
        target_service_key,
        target_handler_name,
        target_service_ty,
        idempotency_key,
        invoked_by,
        invoked_by_id,
        invoked_by_subscription_id,
        invoked_by_target,
        restarted_from,
        pinned_deployment_id,
        pinned_service_protocol_version,
        journal_size,
        journal_commands_size,
        created_at,
        modified_at,
        inboxed_at,
        scheduled_at,
        scheduled_start_at,
        running_at,
        completed_at,
        completion_retention,
        journal_retention,
        retry_count,
        last_start_at,
        next_retry_at,
        last_attempt_deployment_id,
        last_attempt_server,
        last_failure,
        last_failure_error_code,
        last_failure_related_command_type,
        last_failure_related_command_index,
        last_failure_related_entry_index,
        status,
        completion_result,
        completion_failure,
        last_awaiting_on_future_json,
        suspended_waiting_for_completions,
        suspended_waiting_for_signals,
        suspended_waiting_future_json,
        scope,
        vqueue_id,
        limit_key
              FROM sys_invocation i
              WHERE i.id IN ('inv_live')",
          "SELECT
                v.entry_id,
                v.entry_kind,
                v.vqueue_id,
                v.stage,
                v.status,
                v.next_at,
                v.created_at,
                v.transitioned_at,
                v.first_attempt_at,
                v.latest_attempt_at,
                v.first_runnable_at,
                v.retry_attempts,
                v.retry_count_since_last_stored_command,
                v.num_attempts,
                v.num_errors,
                v.deployment
              FROM sys_vqueue_entry_status v
              WHERE v.entry_id IN ('inv_live')",
          "SELECT
          id,
          queue_is_paused,
          num_inbox,
          num_running,
          num_suspended,
          num_paused,
          avg_inbox_duration,
          avg_run_duration,
          avg_suspension_duration
        FROM sys_vqueue_meta
        WHERE id IN ('vq-live')",
          "SELECT
          id,
          status,
          blocked_on,
          blocked_on_json,
          head_entry_id,
          scheduled_at
        FROM sys_scheduler
        WHERE id IN ('vq-live')",
        ]
      `);
    });

    it('revalidates mixed direct ids against both status classes', async () => {
      setResponder((statement) => {
        if (statement.includes('FROM sys_vqueue_entry_status v')) {
          return [
            {
              entry_id: 'inv_live',
              stage: 'inbox',
              status: 'yielded',
              deployment: 'dep-live',
            },
          ];
        }
        return [rawInvocation('inv_live', { status: 'ready' })];
      });

      const response = await post('/v2/invocations', {
        filters: [
          {
            field: 'id',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'inv_live',
          },
          {
            field: 'status',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['failed', 'yielded'],
          },
          {
            field: 'deployment',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'dep-live',
          },
        ],
      });

      expect(await response.json()).toMatchObject({
        rows: [{ id: 'inv_live', status: 'yielded' }],
      });
      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                id,
        target,
        target_service_name,
        target_service_key,
        target_handler_name,
        target_service_ty,
        idempotency_key,
        invoked_by,
        invoked_by_id,
        invoked_by_subscription_id,
        invoked_by_target,
        restarted_from,
        pinned_deployment_id,
        pinned_service_protocol_version,
        journal_size,
        journal_commands_size,
        created_at,
        modified_at,
        inboxed_at,
        scheduled_at,
        scheduled_start_at,
        running_at,
        completed_at,
        completion_retention,
        journal_retention,
        retry_count,
        last_start_at,
        next_retry_at,
        last_attempt_deployment_id,
        last_attempt_server,
        last_failure,
        last_failure_error_code,
        last_failure_related_command_type,
        last_failure_related_command_index,
        last_failure_related_entry_index,
        status,
        completion_result,
        completion_failure,
        last_awaiting_on_future_json,
        suspended_waiting_for_completions,
        suspended_waiting_for_signals,
        suspended_waiting_future_json,
        scope,
        vqueue_id,
        limit_key
              FROM sys_invocation i
              WHERE i.id IN ('inv_live')
                AND i.pinned_deployment_id = 'dep-live'",
          "SELECT
                v.entry_id,
                v.entry_kind,
                v.vqueue_id,
                v.stage,
                v.status,
                v.next_at,
                v.created_at,
                v.transitioned_at,
                v.first_attempt_at,
                v.latest_attempt_at,
                v.first_runnable_at,
                v.retry_attempts,
                v.retry_count_since_last_stored_command,
                v.num_attempts,
                v.num_errors,
                v.deployment
              FROM sys_vqueue_entry_status v
              WHERE v.entry_id IN ('inv_live')
                AND v.deployment = 'dep-live'",
        ]
      `);
    });

    it('keeps a migrated direct-id row when its VQueue overlay is unavailable', async () => {
      setResponder((statement) =>
        statement.includes('FROM sys_vqueue_entry_status v')
          ? []
          : [rawInvocation('inv_live', { vqueue_id: 'vq-live' })],
      );

      const response = await post('/v2/invocations', {
        filters: [
          {
            field: 'id',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'inv_live',
          },
        ],
      });

      expect(await response.json()).toMatchObject({
        rows: [{ id: 'inv_live', status: 'ready' }],
      });
    });

    it('keeps overlay-less direct ids after rows ordered by a VQueue field', async () => {
      setResponder((statement) => {
        if (statement.includes('FROM sys_vqueue_entry_status v')) {
          return [
            {
              entry_id: 'inv_live',
              stage: 'running',
              status: 'running',
              transitioned_at: '2026-01-01T00:00:02.000Z',
            },
          ];
        }
        return [
          rawInvocation('inv_terminal', {
            status: 'completed',
            completion_result: 'success',
            completed_at: '2026-01-01T00:00:01.000Z',
          }),
          rawInvocation('inv_live'),
        ];
      });

      const response = await post('/v2/invocations', {
        filters: [
          {
            field: 'id',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['inv_terminal', 'inv_live'],
          },
        ],
        sort: { field: 'transitioned_at', order: 'DESC' },
      });

      expect(
        (await response.json()).rows.map(
          (row: { id: string; status: string }) => [row.id, row.status],
        ),
      ).toEqual([
        ['inv_live', 'running'],
        ['inv_terminal', 'succeeded'],
      ]);
    });

    it('merges the live and the finished invocations of an invocation filter', async () => {
      setResponder((statement) => {
        if (statement.includes('invocation_count')) {
          return [{ invocation_count: 1 }];
        }
        if (statement.includes('FROM sys_vqueues v')) {
          return [{ id: 'inv_live' }];
        }
        if (statement.includes('FROM sys_invocation_status ss')) {
          return [{ id: 'inv_finished' }];
        }
        if (statement.includes('FROM sys_invocation i')) {
          return [
            rawInvocation('inv_live', {
              status: 'ready',
              modified_at: '2026-01-01T00:00:04.000Z',
            }),
            rawInvocation('inv_finished', {
              status: 'completed',
              completion_result: 'success',
              modified_at: '2026-01-01T00:00:03.000Z',
            }),
          ];
        }
        return [
          {
            entry_id: 'inv_live',
            stage: 'inbox',
            status: 'backing-off',
          },
        ];
      });

      const response = await post('/v2/invocations', {
        filters: [
          {
            field: 'status',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['succeeded', 'backing-off'],
          },
          {
            field: 'target_handler_name',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['run'],
          },
        ],
        sort: { field: 'created_at', order: 'DESC' },
      });
      const body = await response.json();

      expect(body.rows.map((row: { id: string }) => row.id)).toEqual([
        'inv_live',
        'inv_finished',
      ]);
      expect(body.rows.map((row: { status: string }) => row.status)).toEqual([
        'backing-off',
        'succeeded',
      ]);
      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                ss.id AS id,
                ss.created_at AS created_at
              FROM sys_invocation_status ss
              WHERE (ss.status = 'completed' AND ss.completion_result = 'success')
                AND ss.target_handler_name IN ('run')
              ORDER BY ss.created_at DESC NULLS LAST
              LIMIT 250",
          "SELECT
                v.entry_id AS id,
                v.created_at AS created_at
              FROM sys_vqueues v
              WHERE v.stage = 'inbox'
                AND (v.stage = 'inbox' AND v.status IN ('backing-off'))
                AND v.entry_id IN (
                  SELECT ss.id
                  FROM sys_invocation_status ss
                  WHERE ss.target_handler_name IN ('run')
                    AND ss.status IN ('invoked')
                  LIMIT 100000
                )
              ORDER BY v.created_at DESC NULLS LAST
              LIMIT 250",
          "SELECT
                COUNT(1) AS invocation_count
              FROM (
                SELECT ss.id
                FROM sys_invocation_status ss
                WHERE ss.target_handler_name IN ('run')
                  AND ss.status IN ('invoked')
                LIMIT 100001
              ) limited_invocations",
          "SELECT
                id,
        target,
        target_service_name,
        target_service_key,
        target_handler_name,
        target_service_ty,
        idempotency_key,
        invoked_by,
        invoked_by_id,
        invoked_by_subscription_id,
        invoked_by_target,
        restarted_from,
        pinned_deployment_id,
        pinned_service_protocol_version,
        journal_size,
        journal_commands_size,
        created_at,
        modified_at,
        inboxed_at,
        scheduled_at,
        scheduled_start_at,
        running_at,
        completed_at,
        completion_retention,
        journal_retention,
        retry_count,
        last_start_at,
        next_retry_at,
        last_attempt_deployment_id,
        last_attempt_server,
        last_failure,
        last_failure_error_code,
        last_failure_related_command_type,
        last_failure_related_command_index,
        last_failure_related_entry_index,
        status,
        completion_result,
        completion_failure,
        last_awaiting_on_future_json,
        suspended_waiting_for_completions,
        suspended_waiting_for_signals,
        suspended_waiting_future_json,
        scope,
        vqueue_id,
        limit_key
              FROM sys_invocation i
              WHERE i.id IN ('inv_live', 'inv_finished')
                AND i.target_handler_name IN ('run')
              ORDER BY i.created_at DESC NULLS LAST",
          "SELECT
                v.entry_id,
                v.entry_kind,
                v.vqueue_id,
                v.stage,
                v.status,
                v.next_at,
                v.created_at,
                v.transitioned_at,
                v.first_attempt_at,
                v.latest_attempt_at,
                v.first_runnable_at,
                v.retry_attempts,
                v.retry_count_since_last_stored_command,
                v.num_attempts,
                v.num_errors,
                v.deployment
              FROM sys_vqueue_entry_status v
              WHERE v.entry_id IN ('inv_live', 'inv_finished')",
          "SELECT
          id,
          last_value(CASE WHEN event_type = 'Paused' THEN json_get_str(event_json, 'last_failure', 'restate_doc_error_code') ELSE json_get_str(event_json, 'restate_doc_error_code') END ORDER BY appended_at) AS error_code,
          last_value(CASE WHEN event_type = 'Paused' THEN json_get_int(event_json, 'last_failure', 'related_command_index') ELSE json_get_int(event_json, 'related_command_index') END ORDER BY appended_at) AS related_command_index,
          last_value(CASE WHEN event_type = 'Paused' THEN json_get_str(event_json, 'last_failure', 'related_command_type') ELSE json_get_str(event_json, 'related_command_type') END ORDER BY appended_at) AS related_command_type
        FROM sys_journal_events
        WHERE id IN ('inv_live') AND event_type IN ('TransientError', 'Paused')
        GROUP BY id",
        ]
      `);
    });

    it('keeps a VQueue candidate whose status changed during hydration', async () => {
      setResponder((statement) => {
        if (statement.includes('FROM sys_vqueues v')) {
          return [{ id: 'inv_a' }];
        }
        if (statement.includes('FROM sys_invocation i')) {
          return [
            rawInvocation('inv_a', {
              status: 'completed',
              completion_result: 'success',
            }),
          ];
        }
        return [{ entry_id: 'inv_a', stage: 'finished', status: 'succeeded' }];
      });

      const response = await post('/v2/invocations', {
        filters: [
          {
            field: 'status',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'running',
          },
        ],
      });

      expect(await response.json()).toMatchObject({
        rows: [{ id: 'inv_a', status: 'succeeded' }],
        statusChangedInvocationIds: ['inv_a'],
      });
    });

    it('marks a capped VQueue selection partial when retained rows changed status', async () => {
      const candidates = Array.from({ length: 250 }, (_, index) => ({
        id: `inv_${index}`,
      }));
      setResponder((statement) => {
        if (statement.includes('FROM sys_vqueues v')) return candidates;
        if (statement.includes('FROM sys_invocation i')) {
          return candidates.map(({ id }) =>
            rawInvocation(id, {
              status: 'completed',
              completion_result: 'success',
            }),
          );
        }
        return candidates.map(({ id }) => ({
          entry_id: id,
          stage: 'finished',
          status: 'succeeded',
        }));
      });

      const response = await post('/v2/invocations', {
        filters: [
          {
            field: 'status',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'running',
          },
        ],
      });
      const body = await response.json();

      expect(body.rows).toHaveLength(250);
      expect(body.statusChangedInvocationIds).toHaveLength(250);
      expect(body.isPartial).toBe(true);
    });
  });

  describe('VQueue sampled', () => {
    it('samples invocation status before durable predicates', async () => {
      await post('/v2/invocations', {
        filters: [
          {
            field: 'status',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'failed',
          },
          {
            field: 'scope',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'global',
          },
        ],
        sort: { field: 'created_at', order: 'DESC' },
        mode: { type: 'sampled', sampleSize: 50000 },
      });

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                ss.id AS id,
                ss.created_at AS created_at
              FROM (
                  SELECT
                    id,
                    scope,
                    status,
                    completion_result,
                    completion_failure,
                    created_at
                  FROM sys_invocation_status
                  LIMIT 50000
                ) ss
              WHERE (ss.status = 'completed' AND ss.completion_result = 'failure' AND COALESCE(LOWER(ss.completion_failure), '') NOT IN ('[409] killed', '[409] canceled', '[409] cancelled'))
                AND ss.scope = 'global'
              ORDER BY ss.created_at DESC NULLS LAST
              LIMIT 250",
        ]
      `);
    });

    it('samples VQueues before invoked predicates', async () => {
      await post('/v2/invocations', {
        filters: [
          {
            field: 'status',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['running', 'ready'],
          },
        ],
        mode: { type: 'sampled', sampleSize: 50000 },
      });

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                v.entry_id AS id
              FROM (
                  SELECT
                    entry_id,
                    stage,
                    status
                  FROM sys_vqueues v
                  WHERE v.stage IN ('inbox', 'running')
                  LIMIT 50000
                ) v
              WHERE v.stage IN ('inbox', 'running')
                AND ((v.stage = 'inbox' AND v.status IN ('started', 'ready')) OR v.stage = 'running')
              LIMIT 250",
        ]
      `);
    });

    it('samples invocation status inside the semi-join on 1.8.1', async () => {
      const response = await post('/v2/invocations', {
        filters: [
          {
            field: 'status',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'backing-off',
          },
          {
            field: 'target_handler_name',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'longPass',
          },
        ],
        sort: { field: 'created_at', order: 'DESC' },
        mode: { type: 'sampled', sampleSize: 50000 },
      });

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                v.entry_id AS id,
                v.created_at AS created_at
              FROM sys_vqueues v
              WHERE v.stage = 'inbox'
                AND (v.stage = 'inbox' AND v.status IN ('backing-off'))
                AND v.entry_id IN (
                  SELECT ss.id
                  FROM (SELECT id, status, target_handler_name FROM sys_invocation_status LIMIT 50000) ss
                  WHERE ss.target_handler_name = 'longPass'
                    AND ss.status IN ('invoked')
                  LIMIT 100000
                )
              ORDER BY v.created_at DESC NULLS LAST
              LIMIT 250",
        ]
      `);
      expect(await response.json()).toMatchObject({
        mode: 'sampled',
        isPartial: true,
        sample: { sampleSize: 50000 },
      });
    });

    describe.each([
      ['1.8.1', []],
      [
        '1.8.2',
        ['sys_invocation_status.stage_columns', 'sys_vqueues.target_columns'],
      ],
    ])('for one object on %s', (_, features) => {
      it.each([
        ['without a scope', { operation: 'IS NULL' }, undefined],
        ['in a scope', { operation: 'EQUALS', value: 'team-a' }, undefined],
        ['with live calls', { operation: 'IS NULL' }, 'backing-off'],
        ['with finished calls', { operation: 'IS NULL' }, 'failed'],
      ])('does not sample %s', async (_, scope, status) => {
        const filters = [
          {
            field: 'target_service_key',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'cart-1',
          },
          { field: 'scope', type: 'STRING', ...scope },
          ...(status
            ? [
                {
                  field: 'status',
                  type: 'STRING_LIST',
                  operation: 'IN',
                  value: [status],
                },
              ]
            : []),
        ];
        const mode = { type: 'sampled', sampleSize: 1_000_000 };
        const summary = '/v2/invocations/summary';
        const responses = [
          await post('/v2/invocations', { filters, mode }, features),
          await post(summary, { filters, mode }, features),
          await post(summary, { filters, mode, view: 'count' }, features),
        ];

        expect(sql.join()).toContain('FROM sys_invocation_status ss');
        expect(sql.join()).not.toContain('LIMIT 1000000');
        for (const response of responses) {
          expect(await response.json()).toMatchObject({
            mode: 'exact',
            isPartial: false,
          });
        }
      });
    });

    it('keeps the sample bound when one object needs the queue entries', async () => {
      const filters = [
        {
          field: 'target_service_key',
          type: 'STRING',
          operation: 'EQUALS',
          value: 'cart-1',
        },
        { field: 'scope', type: 'STRING', operation: 'IS NULL' },
        {
          field: 'num_errors',
          type: 'NUMBER',
          operation: 'GREATER_THAN',
          value: 0,
        },
      ];
      const mode = { type: 'sampled', sampleSize: 1_000_000 };
      const features = [
        'sys_invocation_status.stage_columns',
        'sys_vqueues.target_columns',
      ];
      const summary = '/v2/invocations/summary';
      for (const [path, body] of [
        ['/v2/invocations', { filters, mode }],
        [summary, { filters, mode }],
        [summary, { filters, mode, view: 'count' }],
      ] as const) {
        sql.length = 0;
        const response = await post(path, body, features);

        expect(sql.join()).toContain('LIMIT 1000000');
        expect(await response.json()).toMatchObject({
          mode: 'sampled',
          isPartial: true,
        });
      }
    });

    it('pages through one object in a partial scan', async () => {
      const ids = Array.from({ length: 251 }, (_, index) => `inv_${index}`);
      const createdAt = (id: string) =>
        new Date(Date.UTC(2026, 0, 1) - Number(id.slice(4))).toISOString();
      setResponder((statement) => {
        if (statement.includes('FROM sys_invocation_status ss')) {
          return ids.map((id) => ({ id, created_at: createdAt(id) }));
        }
        return statement.includes('FROM sys_invocation ')
          ? ids.map((id) => rawInvocation(id, { created_at: createdAt(id) }))
          : [];
      });
      const request = {
        filters: [
          {
            field: 'target_service_key',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'cart-1',
          },
          { field: 'scope', type: 'STRING', operation: 'IS NULL' },
        ],
        mode: { type: 'sampled', sampleSize: 1_000_000 },
        sort: { field: 'created_at', order: 'DESC' },
      };
      const first = await (await post('/v2/invocations', request)).json();

      expect(first).toMatchObject({ isPartial: false });
      expect(first.next).toBeDefined();

      const second = await post('/v2/invocations', {
        ...request,
        after: first.next,
      });
      expect(second.status).toBe(200);
    });

    it('still samples a key when any scope matches', async () => {
      await post('/v2/invocations', {
        filters: [
          {
            field: 'target_service_key',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'cart-1',
          },
        ],
        mode: { type: 'sampled', sampleSize: 1_000_000 },
      });

      expect(sql.join()).toContain('LIMIT 1000000');
    });

    it('does not sample the calls of a scope on 1.8.1', async () => {
      const response = await post('/v2/invocations', {
        filters: [
          {
            field: 'target_handler_name',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'add',
          },
          {
            field: 'scope',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'team-a',
          },
          {
            field: 'status',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['backing-off'],
          },
        ],
        mode: { type: 'sampled', sampleSize: 1_000_000 },
      });

      expect(sql.join()).not.toContain('LIMIT 1000000');
      expect(await response.json()).toMatchObject({
        mode: 'exact',
        isPartial: false,
      });
    });

    it('reads entries exactly before a service semi-join when entries lack target columns', async () => {
      const response = await post('/v2/invocations', {
        filters: [
          {
            field: 'status',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'backing-off',
          },
          {
            field: 'target_service_name',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['myService'],
          },
        ],
        mode: { type: 'sampled', sampleSize: 50000 },
      });
      const body = await response.json();

      expect(body).toMatchObject({ mode: 'exact', isPartial: false });
      expect(body.sample).toBeUndefined();
      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                v.entry_id AS id
              FROM sys_vqueues v
              WHERE v.id IN (
                SELECT vm.id
                FROM sys_vqueue_meta vm
                WHERE vm.service_name IN ('myService')
                  AND (vm.num_inbox > 0)
                LIMIT 100000
              )
                AND v.stage = 'inbox'
                AND (v.stage = 'inbox' AND v.status IN ('backing-off'))
              LIMIT 250",
          "SELECT
                COUNT(1) AS queue_count
              FROM (
                SELECT vm.id
                FROM sys_vqueue_meta vm
                WHERE vm.service_name IN ('myService')
                  AND (vm.num_inbox > 0)
                LIMIT 100001
              ) limited_service_queues",
        ]
      `);
    });

    it('reads one VQueue branch exactly for mixed live statuses and service', async () => {
      await post('/v2/invocations', {
        filters: [
          {
            field: 'status',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['paused', 'yielded'],
          },
          {
            field: 'target_service_name',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['myService'],
          },
        ],
        sort: { field: 'created_at', order: 'DESC' },
        mode: { type: 'sampled', sampleSize: 1000 },
      });

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                v.entry_id AS id,
                v.created_at AS created_at
              FROM sys_vqueues v
              WHERE v.id IN (
                SELECT vm.id
                FROM sys_vqueue_meta vm
                WHERE vm.service_name IN ('myService')
                  AND (vm.num_inbox > 0 OR vm.num_paused > 0)
                LIMIT 100000
              )
                AND v.stage IN ('inbox', 'paused')
                AND ((v.stage = 'inbox' AND v.status IN ('yielded')) OR v.stage = 'paused')
              ORDER BY v.created_at DESC NULLS LAST
              LIMIT 250",
          "SELECT
                COUNT(1) AS queue_count
              FROM (
                SELECT vm.id
                FROM sys_vqueue_meta vm
                WHERE vm.service_name IN ('myService')
                  AND (vm.num_inbox > 0 OR vm.num_paused > 0)
                LIMIT 100001
              ) limited_service_queues",
        ]
      `);
    });
  });

  describe('contract errors', () => {
    it('rejects samples above one million before querying', async () => {
      const response = await post('/v2/invocations', {
        mode: { type: 'sampled', sampleSize: 1_000_001 },
      });

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        message: 'mode.sampleSize must be at most 1000000',
      });
      expect(sql).toEqual([]);
    });

    it('rejects non-point id filters', async () => {
      const response = await post('/v2/invocations', {
        filters: [
          {
            field: 'id',
            type: 'STRING',
            operation: 'CONTAINS',
            value: 'inv',
          },
        ],
      });

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        message: 'id supports only STRING EQUALS or STRING_LIST IN filters',
      });
      expect(sql).toEqual([]);
    });

    it('rejects modified_at as a sort', async () => {
      const response = await post('/v2/invocations', {
        sort: { field: 'modified_at', order: 'DESC' },
      });

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        message: 'Unsupported invocation sort field: modified_at',
      });
      expect(sql).toEqual([]);
    });

    it('rejects first_runnable_at as a sort', async () => {
      const response = await post('/v2/invocations', {
        sort: { field: 'first_runnable_at', order: 'ASC' },
      });

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        message: 'Unsupported invocation sort field: first_runnable_at',
      });
      expect(sql).toEqual([]);
    });

    it('rejects scheduled_start_at as a sort', async () => {
      const response = await post('/v2/invocations', {
        sort: { field: 'scheduled_start_at', order: 'ASC' },
      });

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        message: 'Unsupported invocation sort field: scheduled_start_at',
      });
      expect(sql).toEqual([]);
    });

    it('rejects first_runnable_at as a filter', async () => {
      const response = await post('/v2/invocations', {
        filters: [
          {
            field: 'first_runnable_at',
            type: 'DATE',
            operation: 'AFTER',
            value: '2026-01-01T00:00:00.000Z',
          },
        ],
      });

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        message: 'Unsupported invocation filter field: first_runnable_at',
      });
      expect(sql).toEqual([]);
    });

    it('rejects scheduled_start_at as a filter', async () => {
      const response = await post('/v2/invocations', {
        filters: [
          {
            field: 'scheduled_start_at',
            type: 'DATE',
            operation: 'AFTER',
            value: '2026-01-01T00:00:00.000Z',
          },
        ],
      });

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        message: 'Unsupported invocation filter field: scheduled_start_at',
      });
      expect(sql).toEqual([]);
    });

    it('rejects num_errors as a sort', async () => {
      const response = await post('/v2/invocations', {
        sort: { field: 'num_errors', order: 'DESC' },
      });

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        message: 'Unsupported invocation sort field: num_errors',
      });
      expect(sql).toEqual([]);
    });

    it('rejects a filter field the list doesn’t know', async () => {
      const response = await post('/v2/invocations', {
        filters: [
          {
            field: 'retry_count',
            type: 'NUMBER',
            operation: 'GREATER_THAN',
            value: 0,
          },
        ],
      });

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        message: 'Unsupported invocation filter field: retry_count',
      });
      expect(sql).toEqual([]);
    });
  });
});
