import { describe, expect, it } from 'vitest';
import { createInvocationV2QueryTestHarness } from './testUtils.js';

const V1_FEATURES = [
  'sys_invocation_status.stage_columns',
  'sys_vqueues.target_columns',
];
const V2_WITHOUT_STATS = [...V1_FEATURES, 'query_engine_v2_default'];
const V2_FEATURES = [
  ...V2_WITHOUT_STATS,
  'indexes',
  'query_engine.stats_tables',
];
const headers = (features: string[]) => ({
  'content-type': 'application/json',
  'x-restate-features': features.join(','),
});
const QUEUE = 'vq_1605123WyTr04leIR453foXDBAePzw79y4';
const ENTRY = 'inv_1605123WyTr023lOhryG0yNc1zt3HN7v1L';

describe('VQueue entries on query engine V2', () => {
  const { sql, get, post, setResponder } = createInvocationV2QueryTestHarness();
  const entryReads = () =>
    sql.filter((statement) => statement.includes('sys_vqueue_entry_status'));
  const vqueuesReads = () =>
    sql.filter((statement) => statement.includes('sys_vqueues'));

  it('reads an object’s inbox by queue on V2 and keeps sys_vqueues on V1', async () => {
    setResponder((statement) =>
      statement.startsWith('SELECT id FROM sys_vqueue_meta')
        ? [{ id: QUEUE }]
        : [],
    );

    await get(
      '/virtual-objects/Account/instances/held-001/inbox',
      headers(V2_FEATURES),
    );
    expect(vqueuesReads()).toEqual([]);
    expect(entryReads()).toMatchInlineSnapshot(`
      [
        "SELECT
            vqueue_id,
            entry_id AS id,
            entry_kind AS kind,
            stage,
            status,
            has_lock,
            next_at AS run_at,
            sequence_number,
            created_at,
            transitioned_at
          FROM sys_vqueue_entry_status
          WHERE vqueue_id = 'vq_1605123WyTr04leIR453foXDBAePzw79y4'
            AND stage = 'inbox'
          LIMIT 26",
      ]
    `);

    sql.length = 0;
    await get(
      '/virtual-objects/Account/instances/held-001/inbox',
      headers(V1_FEATURES),
    );
    expect(entryReads()).toEqual([]);
    expect(vqueuesReads()).toMatchInlineSnapshot(`
      [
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
          WHERE id = 'vq_1605123WyTr04leIR453foXDBAePzw79y4'
            AND stage = 'inbox'
          LIMIT 26",
      ]
    `);
  });

  it('narrows V2 inbox reads to the partition of the scope or unscoped object key', async () => {
    await get(
      '/virtual-objects/LabObject/instances/a-1/inbox?scope=acme',
      headers(V2_FEATURES),
    );
    await get(
      '/virtual-objects/LabObject/instances/a-1/stats?scope=acme',
      headers(V2_FEATURES),
    );
    await get(
      '/virtual-objects/LabObject/instances/a%271/stats',
      headers(V2_WITHOUT_STATS),
    );

    expect(vqueuesReads()).toEqual([]);
    expect(entryReads()).toMatchInlineSnapshot(`
      [
        "SELECT
            v.vqueue_id,
            v.entry_id AS id,
            v.entry_kind AS kind,
            v.stage,
            v.status,
            v.has_lock,
            v.next_at AS run_at,
            v.sequence_number,
            v.created_at,
            v.transitioned_at
          FROM sys_vqueue_entry_status v
          WHERE v.vqueue_id IN (
            SELECT vm.id
            FROM sys_vqueue_meta vm
            WHERE vm.service_name = 'LabObject'
              AND vm.lock_name = 'LabObject/a-1'
              AND vm.scope = 'acme'
              AND vm.num_inbox > 0
            LIMIT 250
          )
            AND v.stage = 'inbox'
            AND v.scope = 'acme'
          ORDER BY v.has_lock DESC, v.next_at ASC NULLS LAST, v.sequence_number ASC
          LIMIT 26",
        "SELECT MIN(v.transitioned_at) AS oldest_inboxed_at
          FROM sys_vqueue_entry_status v
          WHERE v.vqueue_id IN (
            SELECT vm.id
            FROM sys_vqueue_meta vm
            WHERE vm.service_name = 'LabObject'
              AND vm.lock_name = 'LabObject/a-1'
              AND vm.scope = 'acme'
              AND vm.num_inbox > 0
          )
            AND v.stage = 'inbox'
            AND v.scope = 'acme'",
        "SELECT MIN(v.transitioned_at) AS oldest_inboxed_at
          FROM sys_vqueue_entry_status v
          WHERE v.vqueue_id IN (
            SELECT vm.id
            FROM sys_vqueue_meta vm
            WHERE vm.service_name = 'LabObject'
              AND vm.lock_name = 'LabObject/a''1'
              AND vm.scope IS NULL
              AND vm.num_inbox > 0
          )
            AND v.stage = 'inbox'
            AND v.scope IS NULL
            AND v.target_service_key = 'a''1'",
      ]
    `);
  });

  it('reads a VQueue’s entries and the focused entry’s position on V2', async () => {
    setResponder((statement) => {
      if (statement.includes('FROM sys_vqueue_meta')) {
        return [
          {
            id: QUEUE,
            service_name: 'Account',
            lock_name: 'Account/held-001',
            num_inbox: 40,
          },
        ];
      }
      if (statement.includes('e.entry_id =')) {
        return [{ entry_id: ENTRY, vqueue_id: QUEUE, stage: 'inbox' }];
      }
      return [];
    });

    await get(
      `/vqueues/${QUEUE}/entries?stage=suspended`,
      headers(V2_FEATURES),
    );
    await get(`/vqueues/${QUEUE}?focusEntryId=${ENTRY}`, headers(V2_FEATURES));

    expect(vqueuesReads()).toEqual([]);
    expect(
      entryReads().filter(
        (statement) =>
          !statement.includes('e.entry_id =') &&
          !statement.includes('FROM sys_scheduler'),
      ),
    ).toMatchInlineSnapshot(`
      [
        "SELECT
            vqueue_id,
            entry_id AS id,
            entry_kind AS kind,
            stage,
            status,
            has_lock,
            sequence_number,
            created_at,
            transitioned_at,
            first_runnable_at,
            first_attempt_at,
            latest_attempt_at,
            num_attempts,
            num_errors,
            num_pauses,
            num_suspensions,
            num_yields
          FROM sys_vqueue_entry_status
          WHERE vqueue_id = 'vq_1605123WyTr04leIR453foXDBAePzw79y4'
            AND stage = 'suspended'
          LIMIT 26",
        "SELECT position
      FROM (
        SELECT
          entry_id,
          ROW_NUMBER() OVER (
            ORDER BY has_lock DESC, next_at ASC, sequence_number ASC, entry_id ASC
          ) AS position
        FROM sys_vqueue_entry_status
        WHERE vqueue_id = 'vq_1605123WyTr04leIR453foXDBAePzw79y4'
          AND stage = 'inbox'
      ) ranked
      WHERE entry_id = 'inv_1605123WyTr023lOhryG0yNc1zt3HN7v1L'",
      ]
    `);
  });

  it('reads ranked VQueue metadata in one query before topping up on V2', async () => {
    const busy = { id: QUEUE, service_name: 'Account', num_inbox: 4 };
    const recent = { id: 'vq_recent', service_name: 'Account', num_inbox: 0 };
    setResponder((statement) => {
      if (statement.startsWith('WITH busy')) return [busy];
      if (statement.includes('FROM sys_vqueue_meta')) return [recent];
      return [];
    });

    const response = await post(
      '/limits/vqueues',
      {},
      headers(V2_WITHOUT_STATS),
    );

    expect(vqueuesReads()).toEqual([]);
    expect(entryReads()).toEqual([]);
    expect(sql).toHaveLength(3);
    expect(sql[0]).toMatchInlineSnapshot(`
      "WITH busy AS (
          SELECT id, num_inbox + num_running + num_suspended + num_paused AS workload
          FROM sys_vqueue_meta
          WHERE (num_inbox + num_running + num_suspended + num_paused) > 0
          ORDER BY workload DESC
          LIMIT 251
      )
      SELECT id, queue_is_paused, service_name, scope, limit_key, lock_name, last_enqueued_at, last_start_at, last_attempt_at, last_finish_at, avg_queue_duration, avg_inbox_duration, avg_run_duration, avg_suspension_duration, avg_end_to_end_duration, avg_blocked_on_concurrency_rules, avg_blocked_on_invoker_concurrency, avg_blocked_on_invoker_throttling, avg_blocked_on_lock, num_inbox, num_running, num_suspended, num_paused, num_finished
      FROM sys_vqueue_meta
      JOIN busy USING (id)
      ORDER BY busy.workload DESC, GREATEST(last_enqueued_at, last_start_at, last_attempt_at, last_finish_at) DESC NULLS LAST, COALESCE(service_name, '') ASC, id ASC"
    `);
    expect(sql[1]).toContain('LIMIT 250');
    expect(sql[2]).toContain('FROM sys_scheduler');
    expect(await response.json()).toEqual({
      vqueues: [busy, recent],
      hasMore: false,
    });
  });

  it('uses the extra busy VQueue only for pagination on V2', async () => {
    const first = { id: QUEUE, num_inbox: 4 };
    setResponder((statement) =>
      statement.startsWith('WITH busy')
        ? [first, { id: 'vq_next', num_inbox: 2 }]
        : [],
    );

    const response = await post(
      '/limits/vqueues',
      { limit: 1 },
      headers(V2_FEATURES),
    );

    expect(sql).toHaveLength(2);
    expect(sql[0]).toContain('LIMIT 2');
    expect(sql[1]).toContain(`FROM sys_scheduler\nWHERE id IN ('${QUEUE}')`);
    expect(await response.json()).toEqual({ vqueues: [first], hasMore: true });
  });

  it('breaks down inbox and finished entries on V2', async () => {
    await post(
      '/v2/invocations/inbox',
      { groupBy: 'due', serviceNames: ['Account'] },
      headers(V2_FEATURES),
    );
    await post(
      '/v2/invocations/inbox',
      { groupBy: 'status' },
      headers(V2_WITHOUT_STATS),
    );
    await post(
      '/v2/invocations/finished-breakdown',
      { mode: { type: 'sampled', sampleSize: 50_000 } },
      headers(V2_FEATURES),
    );

    expect(vqueuesReads()).toEqual([]);
    expect(
      entryReads().map((statement) =>
        statement.replace(/'\d{4}-\d{2}-\d{2}T[\d:.]+Z'/g, "'<now>'"),
      ),
    ).toMatchInlineSnapshot(`
      [
        "SELECT
              COUNT(1) AS total,
              SUM(
                CASE
                  WHEN v.first_runnable_at <= '<now>' THEN 1
                  ELSE 0
                END
              ) AS due,
              SUM(
                CASE
                  WHEN v.first_runnable_at <= '<now>' THEN 0
                  ELSE 1
                END
              ) AS not_due
            FROM sys_vqueue_entry_status v
            WHERE v.stage = 'inbox'
              AND v.target_service_name IN ('Account')",
        "SELECT
              v.status,
              COUNT(1) AS count
            FROM sys_vqueue_entry_status v
            WHERE v.stage = 'inbox'
            GROUP BY v.status",
        "SELECT
              sampled_finished.status,
              COUNT(1) AS count
            FROM (
              SELECT status
              FROM sys_vqueue_entry_status
              WHERE stage = 'finished'
              LIMIT 50000
            ) sampled_finished
            GROUP BY sampled_finished.status",
      ]
    `);
  });

  it.each([
    ['1.8.1', []],
    ['1.8.2 on V1', V1_FEATURES],
  ])(
    'matches a deployment on entry status, which has it during the first attempt, on %s',
    async (_, features) => {
      const filters = [
        {
          field: 'deployment',
          type: 'STRING',
          operation: 'EQUALS',
          value: 'dp_1',
        },
        {
          field: 'status',
          type: 'STRING_LIST',
          operation: 'IN',
          value: ['running'],
        },
      ];

      await post('/v2/invocations', { filters }, headers(features));
      await post(
        '/v2/invocations/summary',
        { filters, mode: { type: 'exact' }, view: 'count' },
        headers(features),
      );

      expect(vqueuesReads()).toEqual([]);
      expect(entryReads()).toMatchInlineSnapshot(`
        [
          "SELECT
                v.entry_id AS id
              FROM sys_vqueue_entry_status v
              WHERE v.stage = 'running'
                AND v.deployment = 'dp_1'
              LIMIT 250",
          "SELECT
                COUNT(1) AS count
              FROM sys_vqueue_entry_status v
              WHERE v.entry_kind = 'invocation'
                AND v.stage = 'running'
                AND v.deployment = 'dp_1'",
        ]
      `);
    },
  );

  it('finds drained deployments from unfinished entries on V2 without stats', async () => {
    await get('/deployments/drained', headers(V2_WITHOUT_STATS));

    expect(vqueuesReads()).toEqual([]);
    expect(entryReads()).toMatchInlineSnapshot(`
      [
        "WITH active_deployments AS (
          SELECT deployment_id AS id
          FROM sys_service
          WHERE deployment_id IS NOT NULL

          UNION

          SELECT deployment AS id
          FROM sys_vqueue_entry_status
          WHERE stage IN ('inbox', 'running', 'suspended', 'paused')
            AND deployment IS NOT NULL
      )
      SELECT id
      FROM sys_deployment

      EXCEPT

      SELECT id
      FROM active_deployments",
      ]
    `);
  });
});
