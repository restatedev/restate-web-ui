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
const key = (value: string) => ({
  field: 'target_service_key',
  type: 'STRING',
  operation: 'EQUALS',
  value,
});
const services = (value: string[]) => ({
  field: 'target_service_name',
  type: 'STRING_LIST',
  operation: 'IN',
  value,
});
const SEMI_JOIN_LIMIT_REACHED = (statement: string) =>
  statement.includes('AS invocation_count')
    ? [{ invocation_count: 100_001 }]
    : [];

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

  it('reports service counts as unknown when entries do not name their service', async () => {
    setResponder((statement) =>
      statement.includes('GROUP BY')
        ? [{ stage: 'running', status: 'backing-off', count: 3 }]
        : [],
    );

    const response = await post(
      '/v2/invocations/summary',
      {
        filters: [backoffs('GREATER_THAN', 0)],
        mode: { type: 'exact' },
        view: 'stages',
      },
      headers([]),
    );

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              v.stage,
              v.status,
              COUNT(1) AS count
            FROM sys_vqueues v
            WHERE v.num_errors > 0
            GROUP BY v.stage, v.status",
      ]
    `);
    expect(await response.json()).toMatchObject({
      isPartial: true,
      stageCountsArePartial: false,
      total: 3,
      serviceBuckets: [],
    });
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

  it('matches filters only invocation status has through a bounded semi-join', async () => {
    setResponder((statement) =>
      statement.includes('AS invocation_count')
        ? [{ invocation_count: 100_001 }]
        : statement.includes('v.entry_id AS id')
          ? [{ id: 'inv_1', created_at: '2026-12-07T10:00:00.000Z' }]
          : [],
    );

    const response = await post(
      '/v2/invocations',
      {
        filters: [
          statuses(['running']),
          key('order-7'),
          backoffs('GREATER_THAN', 0),
        ],
        sort: CREATED_SORT,
      },
      V2_HEADERS,
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(sql.slice(0, 2)).toMatchInlineSnapshot(`
      [
        "SELECT
              v.entry_id AS id,
              v.created_at AS created_at
            FROM sys_vqueue_entry_status v
            WHERE v.stage = 'running'
              AND v.num_errors > 0
              AND v.entry_id IN (
                SELECT ss.id
                FROM sys_invocation_status ss
                WHERE ss.target_service_key = 'order-7'
                LIMIT 100000
              )
            ORDER BY v.created_at DESC NULLS LAST
            LIMIT 250",
        "SELECT
              COUNT(1) AS invocation_count
            FROM (
              SELECT ss.id
              FROM sys_invocation_status ss
              WHERE ss.target_service_key = 'order-7'
              LIMIT 100001
            ) limited_invocations",
      ]
    `);
    expect(
      sql.find((statement) => statement.includes('FROM sys_invocation i')),
    ).toContain("AND i.target_service_key = 'order-7'");
    expect({ isPartial: body.isPartial, partial: body.partial })
      .toMatchInlineSnapshot(`
        {
          "isPartial": true,
          "partial": {
            "candidateLimit": 100000,
            "reason": "candidate-limit",
          },
        }
      `);
  });

  it('counts through the same semi-join and reports its bound', async () => {
    setResponder(SEMI_JOIN_LIMIT_REACHED);

    const response = await post(
      '/v2/invocations/summary',
      {
        filters: [
          statuses(['running']),
          key('order-7'),
          backoffs('GREATER_THAN', 0),
        ],
        mode: { type: 'exact' },
        view: 'count',
      },
      V2_HEADERS,
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              COUNT(1) AS count
            FROM sys_vqueue_entry_status v
            WHERE v.stage = 'running'
              AND v.num_errors > 0
              AND v.entry_id IN (
                SELECT ss.id
                FROM sys_invocation_status ss
                WHERE ss.target_service_key = 'order-7'
                LIMIT 100000
              )",
        "SELECT
              COUNT(1) AS invocation_count
            FROM (
              SELECT ss.id
              FROM sys_invocation_status ss
              WHERE ss.target_service_key = 'order-7'
              LIMIT 100001
            ) limited_invocations",
      ]
    `);
    expect(body.isPartial).toBe(true);
  });

  it('summarizes entries through the same semi-join and reports its bound', async () => {
    setResponder(SEMI_JOIN_LIMIT_REACHED);

    const response = await post(
      '/v2/invocations/summary',
      {
        filters: [key('order-7'), backoffs('GREATER_THAN', 0)],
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
              AND v.entry_id IN (
                SELECT ss.id
                FROM sys_invocation_status ss
                WHERE ss.target_service_key = 'order-7'
                LIMIT 100000
              )
            GROUP BY v.stage, v.status, v.target_service_name",
        "SELECT
              COUNT(1) AS invocation_count
            FROM (
              SELECT ss.id
              FROM sys_invocation_status ss
              WHERE ss.target_service_key = 'order-7'
              LIMIT 100001
            ) limited_invocations",
      ]
    `);
    expect(body.isPartial).toBe(true);
  });

  it('matches the handler through the semi-join when entries cannot filter it', async () => {
    const v1 = await post(
      '/v2/invocations',
      {
        filters: [
          statuses(['running']),
          services(['Builds']),
          handlers(['build']),
          backoffs('GREATER_THAN', 0),
        ],
      },
      V1_HEADERS,
    );
    const v2WithoutStatus = await post(
      '/v2/invocations',
      { filters: [handlers(['build']), backoffs('GREATER_THAN', 0)] },
      V2_HEADERS,
    );

    expect([v1.status, v2WithoutStatus.status]).toEqual([200, 200]);
    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              v.entry_id AS id
            FROM sys_vqueues v
            WHERE v.stage = 'running'
              AND v.target_service_name IN ('Builds')
              AND v.num_errors > 0
              AND v.entry_id IN (
                SELECT ss.id
                FROM sys_invocation_status ss
                WHERE ss.target_service_name IN ('Builds')
                  AND ss.target_handler_name IN ('build')
                LIMIT 100000
              )
            LIMIT 250",
        "SELECT
              COUNT(1) AS invocation_count
            FROM (
              SELECT ss.id
              FROM sys_invocation_status ss
              WHERE ss.target_service_name IN ('Builds')
                AND ss.target_handler_name IN ('build')
              LIMIT 100001
            ) limited_invocations",
        "SELECT
              v.entry_id AS id
            FROM sys_vqueue_entry_status v
            WHERE v.num_errors > 0
              AND v.entry_id IN (
                SELECT ss.id
                FROM sys_invocation_status ss
                WHERE ss.target_handler_name IN ('build')
                LIMIT 100000
              )
            LIMIT 250",
        "SELECT
              COUNT(1) AS invocation_count
            FROM (
              SELECT ss.id
              FROM sys_invocation_status ss
              WHERE ss.target_handler_name IN ('build')
              LIMIT 100001
            ) limited_invocations",
      ]
    `);
  });

  it('reads the whole table before the semi-join where entries lack the target columns', async () => {
    const sampled = { type: 'sampled', sampleSize: 1_000_000 };

    await post(
      '/v2/invocations/summary',
      {
        filters: [services(['Payments']), backoffs('GREATER_THAN', 0)],
        mode: sampled,
        view: 'stages',
      },
      headers([]),
    );
    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              v.stage,
              v.status,
              COUNT(1) AS count
            FROM sys_vqueues v
            WHERE v.num_errors > 0
              AND v.entry_id IN (
                SELECT ss.id
                FROM sys_invocation_status ss
                WHERE ss.target_service_name IN ('Payments')
                LIMIT 100000
              )
            GROUP BY v.stage, v.status",
        "SELECT
              COUNT(1) AS invocation_count
            FROM (
              SELECT ss.id
              FROM sys_invocation_status ss
              WHERE ss.target_service_name IN ('Payments')
              LIMIT 100001
            ) limited_invocations",
      ]
    `);

    sql.length = 0;
    await post(
      '/v2/invocations/summary',
      {
        filters: [key('order-7'), backoffs('GREATER_THAN', 0)],
        mode: sampled,
        view: 'count',
      },
      headers([]),
    );
    await post(
      '/v2/invocations',
      {
        filters: [key('order-7'), backoffs('GREATER_THAN', 0)],
        sort: CREATED_SORT,
        mode: sampled,
      },
      headers([]),
    );
    expect(sql.some((statement) => statement.includes('LIMIT 1000000'))).toBe(
      false,
    );
    expect(
      sql.filter((statement) => statement.includes('AS invocation_count')),
    ).toHaveLength(2);
  });

  it('keeps Backoffs out of the summary of an invocation ID, as the list does', async () => {
    const response = await post(
      '/v2/invocations/summary',
      {
        filters: [
          { field: 'id', type: 'STRING', operation: 'EQUALS', value: 'inv_1' },
          backoffs('GREATER_THAN', 0),
        ],
        mode: { type: 'exact' },
        view: 'stages',
      },
      V2_HEADERS,
    );

    expect(response.status).toBe(200);
    expect(sql.join('\n')).toContain("'inv_1'");
    expect(sql.join('\n')).not.toContain('num_errors');
  });

  it('keeps the queue semi-join for filters queue metadata has', async () => {
    await post(
      '/v2/invocations',
      { filters: [services(['Builds']), backoffs('GREATER_THAN', 0)] },
      V2_HEADERS,
    );

    expect(sql[0]).toContain('FROM sys_vqueue_meta vm');
    expect(sql.join('\n')).not.toContain('sys_invocation_status');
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
