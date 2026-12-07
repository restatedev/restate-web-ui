import { describe, expect, it } from 'vitest';
import { createInvocationV2QueryTestHarness } from './testUtils.js';

const V1_FEATURES = [
  'sys_invocation_status.stage_columns',
  'sys_vqueues.target_columns',
];
const V2_FEATURES = [
  ...V1_FEATURES,
  'indexes',
  'query_engine_v2_default',
  'query_engine.stats_tables',
];
const headers = (features: string[]) => ({
  'content-type': 'application/json',
  'x-restate-features': features.join(','),
});
const V1_HEADERS = headers(V1_FEATURES);
const V2_HEADERS = headers(V2_FEATURES);
const CREATED_SORT = { field: 'created_at', order: 'DESC' };
const backoffs = (operation: string, value: unknown) => ({
  field: 'num_errors',
  type: 'NUMBER',
  operation,
  value,
});
const statuses = (value: string[]) => ({
  field: 'status',
  type: 'STRING_LIST',
  operation: 'IN',
  value,
});
const handlers = (value: string[]) => ({
  field: 'target_handler_name',
  type: 'STRING_LIST',
  operation: 'IN',
  value,
});

describe('Backoffs filter', () => {
  const { sql, post, setResponder } = createInvocationV2QueryTestHarness();

  it('reads running invocations of a handler that backed off from entries on V2', async () => {
    const response = await post(
      '/v2/invocations',
      {
        filters: [
          statuses(['running']),
          handlers(['build']),
          backoffs('GREATER_THAN', 0),
        ],
        sort: CREATED_SORT,
      },
      V2_HEADERS,
    );

    expect(response.status).toBe(200);
    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              v.entry_id AS id,
              v.created_at AS created_at
            FROM sys_vqueue_entry_status v
            WHERE v.stage = 'running'
              AND v.target_handler_name IN ('build')
              AND v.num_errors > 0
            ORDER BY v.created_at DESC NULLS LAST
            LIMIT 250",
      ]
    `);
  });

  it('reads the same invocations from sys_vqueues on V1', async () => {
    await post(
      '/v2/invocations',
      {
        filters: [statuses(['running']), backoffs('GREATER_THAN', 0)],
        sort: CREATED_SORT,
      },
      V1_HEADERS,
    );

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              v.entry_id AS id,
              v.created_at AS created_at
            FROM sys_vqueues v
            WHERE v.stage = 'running'
              AND v.num_errors > 0
            ORDER BY v.created_at DESC NULLS LAST
            LIMIT 250",
      ]
    `);
  });

  it('reads every stage when no status is picked', async () => {
    await post(
      '/v2/invocations',
      {
        filters: [backoffs('GREATER_THAN', 3)],
        sort: CREATED_SORT,
      },
      V2_HEADERS,
    );

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              v.entry_id AS id,
              v.created_at AS created_at
            FROM sys_vqueue_entry_status v
            WHERE v.num_errors > 3
            ORDER BY v.created_at DESC NULLS LAST
            LIMIT 250",
      ]
    `);
  });

  it('rechecks the backoffs on the entries it hydrates', async () => {
    setResponder((statement) =>
      statement.includes('AS id')
        ? [{ id: 'inv_1', created_at: '2026-12-07T10:00:00.000Z' }]
        : [],
    );

    await post(
      '/v2/invocations',
      {
        filters: [statuses(['running']), backoffs('EQUALS', 2)],
        sort: CREATED_SORT,
      },
      V2_HEADERS,
    );

    const entryRead = sql.find((statement) =>
      statement.includes(
        'FROM sys_vqueue_entry_status v\n      WHERE v.entry_id IN',
      ),
    );
    const invocationRead = sql.find((statement) =>
      statement.includes('FROM sys_invocation'),
    );
    expect(entryRead).toContain('AND v.num_errors = 2');
    expect(invocationRead).toBeDefined();
    expect(invocationRead).not.toContain('num_errors');
  });

  it('counts the matching invocations per stage, status and service from entries', async () => {
    setResponder((statement) =>
      statement.includes('COUNT(1) AS count')
        ? [
            {
              stage: 'inbox',
              status: 'backing-off',
              service_name: 'Builds',
              count: 4,
            },
            {
              stage: 'running',
              status: 'running',
              service_name: 'Builds',
              count: 2,
            },
            {
              stage: 'paused',
              status: 'paused',
              service_name: 'Payments',
              count: 3,
            },
            {
              stage: 'finished',
              status: 'failed',
              service_name: 'Builds',
              count: 1,
            },
          ]
        : [],
    );

    const response = await post(
      '/v2/invocations/summary',
      {
        filters: [backoffs('GREATER_THAN', 0)],
        mode: { type: 'exact' },
        view: 'stages',
      },
      V2_HEADERS,
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              v.stage,
              v.status,
              v.target_service_name AS service_name,
              COUNT(1) AS count
            FROM sys_vqueue_entry_status v
            WHERE v.num_errors > 0
            GROUP BY v.stage, v.status, v.target_service_name",
      ]
    `);
    expect({
      mode: body.mode,
      isPartial: body.isPartial,
      total: body.total,
      stages: body.stageBuckets.map(
        ({ key, count }: { key: string; count: number }) => `${key} ${count}`,
      ),
      statuses: body.statusBuckets
        .filter(({ count }: { count: number }) => count > 0)
        .map(
          ({ key, count }: { key: string; count: number }) => `${key} ${count}`,
        ),
      services: body.serviceBuckets.map(
        ({ service, count }: { service: string; count: number }) =>
          `${service} ${count}`,
      ),
    }).toMatchInlineSnapshot(`
      {
        "isPartial": false,
        "mode": "exact",
        "services": [
          "Builds 7",
          "Payments 3",
        ],
        "stages": [
          "inbox 4",
          "running 2",
          "suspended 0",
          "paused 3",
          "finished 1",
        ],
        "statuses": [
          "backing-off 4",
          "running 2",
          "paused 3",
          "failed 1",
        ],
        "total": 10,
      }
    `);
  });

  it('samples entries before filtering and keeps the highlighted service out of SQL', async () => {
    setResponder((statement) =>
      statement.includes('COUNT(1) AS count')
        ? [
            {
              stage: 'inbox',
              status: 'backing-off',
              service_name: 'Builds',
              count: 4,
            },
            {
              stage: 'paused',
              status: 'paused',
              service_name: 'Payments',
              count: 3,
            },
          ]
        : [],
    );

    const response = await post(
      '/v2/invocations/summary',
      {
        filters: [
          {
            field: 'target_service_name',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['Builds'],
          },
          backoffs('GREATER_THAN', 0),
        ],
        highlightFields: ['target_service_name'],
        mode: { type: 'sampled', sampleSize: 1000 },
        view: 'all',
      },
      V2_HEADERS,
    );
    const body = await response.json();

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              v.stage,
              v.status,
              v.target_service_name AS service_name,
              COUNT(1) AS count
            FROM (
              SELECT stage, status, target_service_name, num_errors
              FROM sys_vqueue_entry_status v
              LIMIT 1000
            ) v
            WHERE v.num_errors > 0
            GROUP BY v.stage, v.status, v.target_service_name",
      ]
    `);
    expect({
      mode: body.mode,
      sample: body.sample,
      isPartial: body.isPartial,
      stageCountsArePartial: body.stageCountsArePartial,
      services: body.serviceBuckets.map(
        ({ service, isIncluded }: { service: string; isIncluded: boolean }) =>
          `${service} ${isIncluded}`,
      ),
    }).toMatchInlineSnapshot(`
      {
        "isPartial": true,
        "mode": "sampled",
        "sample": {
          "sampleSize": 1000,
        },
        "services": [
          "Builds true",
          "Payments false",
        ],
        "stageCountsArePartial": true,
      }
    `);
  });

  it('pins live stages and reads sys_vqueues on V1', async () => {
    await post(
      '/v2/invocations/summary',
      {
        filters: [backoffs('GREATER_THAN', 0)],
        mode: { type: 'exact' },
        view: 'live-stages',
      },
      V1_HEADERS,
    );

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              v.stage,
              v.status,
              v.target_service_name AS service_name,
              COUNT(1) AS count
            FROM sys_vqueues v
            WHERE v.stage IN ('inbox', 'running', 'suspended', 'paused')
              AND v.num_errors > 0
            GROUP BY v.stage, v.status, v.target_service_name",
      ]
    `);
  });

  it('pins the stages of the picked statuses', async () => {
    await post(
      '/v2/invocations/summary',
      {
        filters: [
          statuses(['backing-off', 'paused']),
          backoffs('GREATER_THAN', 0),
        ],
        mode: { type: 'exact' },
        view: 'stages',
      },
      V2_HEADERS,
    );

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              v.stage,
              v.status,
              v.target_service_name AS service_name,
              COUNT(1) AS count
            FROM sys_vqueue_entry_status v
            WHERE v.stage IN ('inbox', 'paused')
              AND ((v.stage = 'inbox' AND v.status IN ('backing-off')) OR v.stage = 'paused')
              AND v.num_errors > 0
            GROUP BY v.stage, v.status, v.target_service_name",
      ]
    `);
  });

  it('counts matching invocations for the count view', async () => {
    await post(
      '/v2/invocations/summary',
      {
        filters: [statuses(['running']), backoffs('GREATER_THAN', 0)],
        mode: { type: 'exact' },
        view: 'count',
      },
      V2_HEADERS,
    );

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              COUNT(1) AS count
            FROM sys_vqueue_entry_status v
            WHERE v.stage = 'running'
              AND v.num_errors > 0",
      ]
    `);
  });

  it('rejects a backoffs filter that is not a number', async () => {
    const asText = await post(
      '/v2/invocations',
      {
        filters: [
          {
            field: 'num_errors',
            type: 'STRING',
            operation: 'EQUALS',
            value: '2',
          },
        ],
      },
      V2_HEADERS,
    );
    const withText = await post(
      '/v2/invocations',
      { filters: [backoffs('GREATER_THAN', '0 OR TRUE')] },
      V2_HEADERS,
    );

    expect(asText.status).toBe(400);
    expect(withText.status).toBe(400);
    expect(sql).toEqual([]);
  });
});
