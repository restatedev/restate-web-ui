import { describe, expect, it } from 'vitest';
import { createInvocationV2QueryTestHarness } from './testUtils.js';

const V1_FEATURES = [
  'sys_invocation_status.stage_columns',
  'sys_vqueues.target_columns',
];
const V2_FEATURES = [...V1_FEATURES, 'query_engine_v2_default'];
const AFFINITY_FEATURES = [...V1_FEATURES, 'sys_vqueues.affinity_column'];
const headers = (features: string[]) => ({
  'content-type': 'application/json',
  'x-restate-features': features.join(','),
});
const statuses = (...value: string[]) => ({
  field: 'status',
  type: 'STRING_LIST',
  operation: 'IN',
  value,
});
const deployment = (operation: 'IN' | 'NOT_IN') => ({
  field: 'deployment',
  type: 'STRING_LIST',
  operation,
  value: ['dp_1'],
});
const COUNT = { mode: { type: 'exact' }, view: 'count' };
const SAMPLED = { type: 'sampled', sampleSize: 1_000_000 };

describe('Deployment filter', () => {
  const { sql, post, setResponder } = createInvocationV2QueryTestHarness();
  const respondWithFirstAttempts = (all: string[], onDeployment: string[]) =>
    setResponder((statement) => {
      const ids = statement.includes('v.deployment IS NULL LIMIT')
        ? all
        : statement.startsWith(
              'SELECT v.entry_id FROM sys_vqueue_entry_status v',
            )
          ? onDeployment.filter((id) => statement.includes(`'${id}'`))
          : [];
      return ids.map((entry_id) => ({ entry_id }));
    });
  const lastStatement = () => sql[sql.length - 1];
  const readsDeployment = (statement: string) => ({
    from: /FROM (sys_\w+)/.exec(statement)?.[1],
    lines: statement
      .split('\n')
      .filter((line) => /deployment.*(IN|NULL)|affinity/.test(line))
      .map((line) => line.trim()),
  });

  it.each([
    ['1.8.1', []],
    ['1.8.2 on V1', V1_FEATURES],
  ])(
    'looks up running calls in their first attempt by ID for a partial list on %s',
    async (_, features) => {
      respondWithFirstAttempts(['inv_1', 'inv_2'], ['inv_1']);
      await post(
        '/v2/invocations',
        { filters: [deployment('IN'), statuses('running')], mode: SAMPLED },
        headers(features),
      );

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT v.entry_id
              FROM sys_vqueues v
              WHERE v.stage = 'running'
                AND v.deployment IS NULL
              LIMIT 5001",
          "SELECT v.entry_id
              FROM sys_vqueue_entry_status v
              WHERE v.entry_id IN ('inv_1', 'inv_2')
                AND v.deployment IN ('dp_1')",
          "SELECT
                v.entry_id AS id
              FROM (
                  SELECT
                    entry_id,
                    stage,
                    deployment
                  FROM sys_vqueues v
                  WHERE v.stage = 'running'
                  LIMIT 1000000
                ) v
              WHERE v.stage = 'running'
                AND (v.deployment IN ('dp_1') OR (v.deployment IS NULL AND v.entry_id IN ('inv_1')))
              LIMIT 250",
        ]
      `);
    },
  );

  it('skips the lookup when no selected status is running', async () => {
    await post(
      '/v2/invocations/summary',
      {
        filters: [deployment('IN'), statuses('suspended', 'succeeded')],
        ...COUNT,
      },
      headers([]),
    );

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              COUNT(1) AS count
            FROM sys_vqueues v
            WHERE v.entry_kind = 'invocation'
              AND v.stage IN ('suspended', 'finished')
              AND (v.stage = 'suspended' OR (v.stage = 'finished' AND v.status IN ('succeeded')))
              AND v.deployment IN ('dp_1')",
      ]
    `);
  });

  it('keeps the entry ID in a sample that matches first attempts by it', async () => {
    respondWithFirstAttempts(['inv_1'], ['inv_1']);
    await post(
      '/v2/invocations/summary',
      {
        filters: [deployment('IN'), statuses('running')],
        mode: SAMPLED,
        view: 'count',
      },
      headers([]),
    );

    expect(lastStatement()).toMatchInlineSnapshot(`
      "SELECT
              COUNT(1) AS count
            FROM (
              SELECT
                entry_kind,
                entry_id,
                stage,
                deployment
              FROM sys_vqueues v
              WHERE v.stage = 'running'
              LIMIT 1000000
            ) v
            WHERE v.entry_kind = 'invocation'
              AND v.stage = 'running'
              AND (v.deployment IN ('dp_1') OR (v.deployment IS NULL AND v.entry_id IN ('inv_1')))"
    `);
  });

  it('filters entry status in one read on V1 when the request is exact', async () => {
    respondWithFirstAttempts(['inv_1'], ['inv_1']);
    const filters = [deployment('IN'), statuses('running')];
    await post('/v2/invocations', { filters }, headers([]));
    await post('/v2/invocations/summary', { filters, ...COUNT }, headers([]));

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              v.entry_id AS id
            FROM sys_vqueue_entry_status v
            WHERE v.stage = 'running'
              AND v.deployment IN ('dp_1')
            LIMIT 250",
        "SELECT
              COUNT(1) AS count
            FROM sys_vqueue_entry_status v
            WHERE v.entry_kind = 'invocation'
              AND v.stage = 'running'
              AND v.deployment IN ('dp_1')",
      ]
    `);
  });

  it('filters entry status in one read on V1 when a service makes a partial scan exact', async () => {
    respondWithFirstAttempts(['inv_1'], ['inv_1']);
    const filters = [
      deployment('IN'),
      { ...statuses('Payments'), field: 'target_service_name' },
      statuses('running'),
    ];
    await post('/v2/invocations', { filters, mode: SAMPLED }, headers([]));

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              v.entry_id AS id
            FROM sys_vqueue_entry_status v
            WHERE v.vqueue_id IN (
              SELECT vm.id
              FROM sys_vqueue_meta vm
              WHERE vm.service_name IN ('Payments')
                AND (vm.num_running > 0)
              LIMIT 100000
            )
              AND v.stage = 'running'
              AND v.deployment IN ('dp_1')
            LIMIT 250",
        "SELECT
              COUNT(1) AS queue_count
            FROM (
              SELECT vm.id
              FROM sys_vqueue_meta vm
              WHERE vm.service_name IN ('Payments')
                AND (vm.num_running > 0)
              LIMIT 100001
            ) limited_service_queues",
      ]
    `);
  });

  it('filters entry status on V1 for "is not", and keeps calls without a deployment', async () => {
    respondWithFirstAttempts(['inv_1'], ['inv_1']);
    const filters = [deployment('NOT_IN'), statuses('running')];
    await post('/v2/invocations', { filters }, headers([]));
    await post('/v2/invocations', { filters, mode: SAMPLED }, headers([]));

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              v.entry_id AS id
            FROM sys_vqueue_entry_status v
            WHERE v.stage = 'running'
              AND (v.deployment NOT IN ('dp_1') OR v.deployment IS NULL)
            LIMIT 250",
        "SELECT
              v.entry_id AS id
            FROM (
                SELECT
                  entry_id,
                  stage,
                  deployment
                FROM sys_vqueue_entry_status v
                WHERE v.stage = 'running'
                LIMIT 1000000
              ) v
            WHERE v.stage = 'running'
              AND (v.deployment NOT IN ('dp_1') OR v.deployment IS NULL)
            LIMIT 250",
      ]
    `);
  });

  it('reads entry status when more calls are in their first attempt than it looks up', async () => {
    const ids = Array.from({ length: 5_001 }, (_, index) => `inv_${index}`);
    respondWithFirstAttempts(ids, []);
    await post(
      '/v2/invocations',
      { filters: [deployment('IN'), statuses('running')], mode: SAMPLED },
      headers([]),
    );

    expect(sql).toHaveLength(2);
    expect(lastStatement()).toContain('FROM sys_vqueue_entry_status');
  });

  it('reads the deployment from entry status on V2', async () => {
    await post(
      '/v2/invocations/summary',
      { filters: [deployment('IN'), statuses('running')], ...COUNT },
      headers(V2_FEATURES),
    );

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              COUNT(1) AS count
            FROM sys_vqueue_entry_status v
            WHERE v.entry_kind = 'invocation'
              AND v.stage = 'running'
              AND v.deployment IN ('dp_1')",
      ]
    `);
  });

  describe('with the affinity column', () => {
    it('matches calls that wait for the deployment, in the list and its details', async () => {
      setResponder((statement) =>
        statement.includes('LIMIT 250') ? [{ id: 'inv_1' }] : [],
      );
      await post(
        '/v2/invocations',
        { filters: [deployment('IN'), statuses('scheduled')], mode: SAMPLED },
        headers(AFFINITY_FEATURES),
      );

      expect(sql.map(readsDeployment)).toMatchInlineSnapshot(`
        [
          {
            "from": "sys_vqueues",
            "lines": [
              "affinity_deployment",
              "AND COALESCE(v.deployment, v.affinity_deployment) IN ('dp_1')",
            ],
          },
          {
            "from": "sys_invocation",
            "lines": [
              "AND COALESCE(i.pinned_deployment_id, i.affinity_deployment_id) IN ('dp_1')",
            ],
          },
          {
            "from": "sys_vqueue_entry_status",
            "lines": [
              "AND COALESCE(v.deployment, v.affinity_deployment) IN ('dp_1')",
            ],
          },
        ]
      `);
    });

    it('leaves them out for "is not"', async () => {
      await post(
        '/v2/invocations',
        { filters: [deployment('NOT_IN'), statuses('scheduled')] },
        headers(AFFINITY_FEATURES),
      );

      expect(sql.map(readsDeployment)).toMatchInlineSnapshot(`
        [
          {
            "from": "sys_vqueues",
            "lines": [
              "AND (COALESCE(v.deployment, v.affinity_deployment) NOT IN ('dp_1') OR COALESCE(v.deployment, v.affinity_deployment) IS NULL)",
            ],
          },
        ]
      `);
    });

    it('counts them on V2', async () => {
      await post(
        '/v2/invocations/summary',
        { filters: [deployment('IN'), statuses('scheduled')], ...COUNT },
        headers([...AFFINITY_FEATURES, 'query_engine_v2_default']),
      );

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                COUNT(1) AS count
              FROM sys_vqueue_entry_status v
              WHERE v.entry_kind = 'invocation'
                AND v.stage = 'inbox'
                AND (v.stage = 'inbox' AND v.status IN ('scheduled'))
                AND COALESCE(v.deployment, v.affinity_deployment) IN ('dp_1')",
        ]
      `);
    });

    it('matches them when a service filter reads the queues first', async () => {
      await post(
        '/v2/invocations',
        {
          filters: [
            deployment('IN'),
            { ...statuses('Payments'), field: 'target_service_name' },
            statuses('running'),
          ],
        },
        headers(['sys_vqueues.affinity_column']),
      );

      expect(sql.map(readsDeployment)).toMatchInlineSnapshot(`
        [
          {
            "from": "sys_vqueue_entry_status",
            "lines": [
              "AND COALESCE(v.deployment, v.affinity_deployment) IN ('dp_1')",
            ],
          },
          {
            "from": "sys_vqueue_meta",
            "lines": [],
          },
        ]
      `);
    });

    it('matches them when another filter needs the invocation table', async () => {
      await post(
        '/v2/invocations',
        {
          filters: [
            deployment('IN'),
            { ...statuses('order-1'), field: 'target_service_key' },
          ],
          mode: SAMPLED,
        },
        headers(AFFINITY_FEATURES),
      );

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                ss.id AS id
              FROM (
                  SELECT
                    id,
                    pinned_deployment_id,
                    affinity_deployment_id,
                    target_service_key
                  FROM sys_invocation_status
                  LIMIT 1000000
                ) ss
              WHERE COALESCE(ss.pinned_deployment_id, ss.affinity_deployment_id) IN ('dp_1')
                AND ss.target_service_key IN ('order-1')
              LIMIT 250",
        ]
      `);
    });
  });
});
