import { describe, expect, it } from 'vitest';
import { createInvocationV2QueryTestHarness } from './testUtils.js';

const V1_FEATURES = [
  'sys_invocation_status.stage_columns',
  'sys_vqueues.target_columns',
];
const V2_FEATURES = [...V1_FEATURES, 'query_engine_v2_default'];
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

  it.each([
    ['1.8.1', []],
    ['1.8.2 on V1', V1_FEATURES],
  ])(
    'looks up running calls in their first attempt by ID on %s',
    async (_, features) => {
      respondWithFirstAttempts(['inv_1', 'inv_2'], ['inv_1']);
      await post(
        '/v2/invocations',
        { filters: [deployment('IN'), statuses('running')] },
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
              FROM sys_vqueues v
              WHERE v.stage = 'running'
                AND (v.deployment IN ('dp_1') OR v.entry_id IN ('inv_1'))
              LIMIT 250",
        ]
      `);
    },
  );

  it('leaves first attempts on the deployment out of "is not"', async () => {
    respondWithFirstAttempts(['inv_1', 'inv_2'], ['inv_1']);
    await post(
      '/v2/invocations/summary',
      { filters: [deployment('NOT_IN'), statuses('running')], ...COUNT },
      headers([]),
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
              COUNT(1) AS count
            FROM sys_vqueues v
            WHERE v.entry_kind = 'invocation'
              AND v.stage = 'running'
              AND (v.deployment NOT IN ('dp_1') OR v.deployment IS NULL)
              AND v.entry_id NOT IN ('inv_1')",
      ]
    `);
  });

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
        mode: { type: 'sampled', sampleSize: 1_000_000 },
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
              AND (v.deployment IN ('dp_1') OR v.entry_id IN ('inv_1'))"
    `);
  });

  it('combines with a handler filter on 1.8.1 without scanning past the sample', async () => {
    respondWithFirstAttempts(['inv_1'], ['inv_1']);
    const response = await post(
      '/v2/invocations',
      {
        filters: [
          deployment('IN'),
          statuses('running'),
          {
            field: 'target_handler_name',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['run'],
          },
        ],
        mode: { type: 'sampled', sampleSize: 1_000_000 },
      },
      headers([]),
    );

    expect(lastStatement()).toMatchInlineSnapshot(`
      "SELECT
              v.entry_id AS id
            FROM sys_vqueues v
            WHERE v.stage = 'running'
              AND (v.deployment IN ('dp_1') OR v.entry_id IN ('inv_1'))
              AND v.entry_id IN (
                SELECT ss.id
                FROM (SELECT id, status, target_handler_name FROM sys_invocation_status LIMIT 1000000) ss
                WHERE ss.target_handler_name IN ('run')
                  AND ss.status IN ('invoked')
                LIMIT 100000
              )
            LIMIT 250"
    `);
    expect(await response.json()).toMatchObject({
      mode: 'sampled',
      isPartial: true,
      sample: { sampleSize: 1_000_000 },
    });
  });

  it('is partial when more calls are in their first attempt than it looks up', async () => {
    const ids = Array.from({ length: 5_001 }, (_, index) => `inv_${index}`);
    respondWithFirstAttempts(ids, []);
    const response = await post(
      '/v2/invocations',
      { filters: [deployment('IN'), statuses('running')] },
      headers([]),
    );

    expect(await response.json()).toMatchObject({
      isPartial: true,
      partial: { reason: 'candidate-limit', candidateLimit: 5_000 },
    });
    expect(
      sql.filter((statement) => statement.includes('v.entry_id IN (')),
    ).toHaveLength(5);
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
});
