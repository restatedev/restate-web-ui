import { describe, expect, it } from 'vitest';
import { createInvocationV2QueryTestHarness } from './testUtils.js';

const STAGE_COLUMNS_HEADERS = {
  'content-type': 'application/json',
  'x-restate-features': 'sys_invocation_status.stage_columns',
};
const TRANSITION_SORT = { field: 'transitioned_at', order: 'DESC' };
const handler = (value: string) => ({
  field: 'target_handler_name',
  type: 'STRING',
  operation: 'EQUALS',
  value,
});
const statuses = (operation: 'IN' | 'NOT_IN', value: string[]) => ({
  field: 'status',
  type: 'STRING_LIST',
  operation,
  value,
});
const TERMINAL = ['succeeded', 'failed', 'cancelled', 'killed'];

describe('invocation queries on servers with stage columns', () => {
  const { sql, post, setResponder } = createInvocationV2QueryTestHarness();

  it('sorts invocation-status candidates by transition time', async () => {
    const response = await post(
      '/v2/invocations',
      { filters: [handler('run')], sort: TRANSITION_SORT },
      STAGE_COLUMNS_HEADERS,
    );

    expect(response.status).toBe(200);
    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              ss.id AS id,
              ss.transitioned_at AS transitioned_at
            FROM sys_invocation_status ss
            WHERE ss.target_handler_name = 'run'
            ORDER BY ss.transitioned_at DESC NULLS LAST
            LIMIT 250",
      ]
    `);
  });

  it('hides completed invocations with completed and sorts by transition time', async () => {
    await post(
      '/v2/invocations',
      {
        filters: [handler('run'), statuses('NOT_IN', TERMINAL)],
        sort: TRANSITION_SORT,
      },
      STAGE_COLUMNS_HEADERS,
    );

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              ss.id AS id,
              ss.transitioned_at AS transitioned_at
            FROM sys_invocation_status ss
            WHERE NOT ss.completed
              AND ss.target_handler_name = 'run'
            ORDER BY ss.transitioned_at DESC NULLS LAST
            LIMIT 250",
      ]
    `);
  });

  it('picks completed invocations with completed', async () => {
    await post(
      '/v2/invocations',
      {
        filters: [handler('run'), statuses('IN', TERMINAL)],
        sort: { field: 'created_at', order: 'DESC' },
      },
      STAGE_COLUMNS_HEADERS,
    );

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              ss.id AS id,
              ss.created_at AS created_at
            FROM sys_invocation_status ss
            WHERE ss.completed
              AND ss.target_handler_name = 'run'
            ORDER BY ss.created_at DESC NULLS LAST
            LIMIT 250",
      ]
    `);
  });

  it('picks single outcomes and durable statuses by effective status', async () => {
    await post(
      '/v2/invocations',
      {
        filters: [handler('run'), statuses('IN', ['paused', 'failed'])],
        sort: TRANSITION_SORT,
      },
      STAGE_COLUMNS_HEADERS,
    );

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              ss.id AS id,
              ss.transitioned_at AS transitioned_at
            FROM sys_invocation_status ss
            WHERE ss.effective_status IN ('paused', 'failed')
              AND ss.target_handler_name = 'run'
            ORDER BY ss.transitioned_at DESC NULLS LAST
            LIMIT 250",
      ]
    `);
  });

  it('matches live statuses by their public status when entries lack a filter', async () => {
    await post(
      '/v2/invocations',
      {
        filters: [handler('run'), statuses('IN', ['running', 'backing-off'])],
        sort: TRANSITION_SORT,
      },
      STAGE_COLUMNS_HEADERS,
    );

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              ss.id AS id,
              ss.transitioned_at AS transitioned_at
            FROM sys_invocation_status ss
            WHERE ss.effective_status IN ('backing-off', 'running')
              AND ss.target_handler_name = 'run'
            ORDER BY ss.transitioned_at DESC NULLS LAST
            LIMIT 250",
      ]
    `);
  });

  it('matches yielded invocations by their public status', async () => {
    await post(
      '/v2/invocations',
      {
        filters: [
          handler('run'),
          statuses('IN', ['new', 'backing-off', 'paused', 'ready', 'yielded']),
        ],
        sort: TRANSITION_SORT,
      },
      STAGE_COLUMNS_HEADERS,
    );

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              ss.id AS id,
              ss.transitioned_at AS transitioned_at
            FROM sys_invocation_status ss
            WHERE ss.effective_status IN ('new', 'backing-off', 'ready', 'yielded', 'paused')
              AND ss.target_handler_name = 'run'
            ORDER BY ss.transitioned_at DESC NULLS LAST
            LIMIT 250",
      ]
    `);
  });

  it('reads yielded invocations from entries on older servers', async () => {
    await post('/v2/invocations', {
      filters: [handler('run'), statuses('IN', ['ready', 'yielded'])],
      sort: { field: 'created_at', order: 'DESC' },
    });

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              v.entry_id AS id,
              v.created_at AS created_at
            FROM sys_vqueues v
            WHERE v.stage = 'inbox'
              AND (v.stage = 'inbox' AND v.status IN ('started', 'ready', 'yielded'))
              AND v.entry_id IN (
                SELECT ss.id
                FROM sys_invocation_status ss
                WHERE ss.target_handler_name = 'run'
                  AND ss.status <> 'completed'
                LIMIT 100000
              )
            ORDER BY v.created_at DESC NULLS LAST
            LIMIT 250",
        "SELECT
              COUNT(1) AS invocation_count
            FROM (
              SELECT ss.id
              FROM sys_invocation_status ss
              WHERE ss.target_handler_name = 'run'
                AND ss.status <> 'completed'
              LIMIT 100001
            ) limited_invocations",
      ]
    `);
  });

  it('keeps presets on VQueues', async () => {
    await post(
      '/v2/invocations',
      {
        filters: [statuses('NOT_IN', TERMINAL)],
        sort: TRANSITION_SORT,
      },
      STAGE_COLUMNS_HEADERS,
    );

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              v.entry_id AS id,
              v.transitioned_at AS transitioned_at
            FROM sys_vqueues v
            WHERE v.stage IN ('inbox', 'running', 'suspended', 'paused')
              AND ((v.stage = 'inbox' AND v.status IN ('new', 'scheduled', 'backing-off', 'started', 'ready', 'yielded')) OR v.stage = 'running' OR v.stage = 'suspended' OR v.stage = 'paused')
            ORDER BY v.transitioned_at DESC NULLS LAST
            LIMIT 250",
      ]
    `);
  });

  it('samples the stage columns the predicate reads', async () => {
    await post(
      '/v2/invocations',
      {
        filters: [handler('run'), statuses('IN', ['failed'])],
        sort: TRANSITION_SORT,
        mode: { type: 'sampled', sampleSize: 50000 },
      },
      STAGE_COLUMNS_HEADERS,
    );

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              ss.id AS id,
              ss.transitioned_at AS transitioned_at
            FROM (
                SELECT
                  id,
                  target_handler_name,
                  effective_status,
                  transitioned_at
                FROM sys_invocation_status
                LIMIT 50000
              ) ss
            WHERE ss.effective_status IN ('failed')
              AND ss.target_handler_name = 'run'
            ORDER BY ss.transitioned_at DESC NULLS LAST
            LIMIT 250",
      ]
    `);
  });

  it('counts not completed invocations with completed', async () => {
    await post(
      '/v2/invocations/summary',
      {
        filters: [handler('run'), statuses('NOT_IN', TERMINAL)],
        view: 'count',
      },
      STAGE_COLUMNS_HEADERS,
    );

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              COUNT(1) AS count
            FROM sys_invocation_status ss
            WHERE NOT ss.completed
              AND ss.target_handler_name = 'run'",
      ]
    `);
  });

  it('groups the fallback summary by effective status without invocation state', async () => {
    setResponder(() => [
      { service_name: 'Greeter', bucket: 'ready', count: 2 },
      { service_name: 'Greeter', bucket: 'backing-off', count: 3 },
      { service_name: 'Greeter', bucket: 'running', count: 1 },
      { service_name: 'Greeter', bucket: 'failed', count: 4 },
      { service_name: 'Greeter', bucket: 'killed', count: 1 },
      { service_name: 'Checkout', bucket: 'cancelled', count: 2 },
      { service_name: 'Checkout', bucket: 'succeeded', count: 5 },
    ]);

    const response = await post(
      '/v2/invocations/summary',
      { filters: [handler('run')], mode: { type: 'exact' } },
      STAGE_COLUMNS_HEADERS,
    );
    const body = await response.json();

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              ss.target_service_name AS service_name,
              ss.effective_status AS bucket,
              COUNT(1) AS count
            FROM sys_invocation_status ss
            WHERE ss.target_handler_name = 'run'
            GROUP BY
              ss.target_service_name,
              ss.effective_status",
      ]
    `);
    expect(
      body.statusBuckets.map(
        ({ key, count }: { key: string; count: number }) => [key, count],
      ),
    ).toEqual([
      ['scheduled', 0],
      ['new', 0],
      ['yielded', 0],
      ['ready', 2],
      ['backing-off', 3],
      ['running', 1],
      ['suspended', 0],
      ['paused', 0],
      ['succeeded', 5],
      ['failed', 4],
      ['cancelled', 2],
      ['killed', 1],
    ]);
    expect(body.stageBuckets).toEqual([
      expect.objectContaining({
        key: 'inbox',
        count: 5,
        breakdownCoverage: 'full',
      }),
      expect.objectContaining({
        key: 'running',
        count: 1,
        breakdownCoverage: 'full',
      }),
      expect.objectContaining({ key: 'suspended', count: 0 }),
      expect.objectContaining({ key: 'paused', count: 0 }),
      expect.objectContaining({
        key: 'finished',
        count: 12,
        breakdownCoverage: 'full',
      }),
    ]);
    expect(body.total).toBe(18);
    expect(body.serviceBuckets[0].service).toBe('Greeter');
    expect(body.serviceBuckets[0].statusBuckets).toContainEqual(
      expect.objectContaining({
        key: 'killed',
        statuses: ['killed'],
        count: 1,
      }),
    );
  });

  it('filters the fallback summary by effective status and stage', async () => {
    await post(
      '/v2/invocations/summary',
      {
        filters: [
          handler('run'),
          statuses('IN', ['failed', 'killed']),
          {
            field: 'stage',
            type: 'STRING_LIST',
            operation: 'NOT_IN',
            value: ['paused'],
          },
        ],
        mode: { type: 'exact' },
      },
      STAGE_COLUMNS_HEADERS,
    );

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              ss.target_service_name AS service_name,
              ss.effective_status AS bucket,
              COUNT(1) AS count
            FROM sys_invocation_status ss
            WHERE ss.effective_status IN ('failed', 'killed')
              AND ss.target_handler_name = 'run'
              AND (ss.stage IN ('paused')) IS NOT TRUE
            GROUP BY
              ss.target_service_name,
              ss.effective_status",
      ]
    `);
  });

  it('samples only the columns the effective status summary reads', async () => {
    await post(
      '/v2/invocations/summary',
      {
        filters: [handler('run'), statuses('IN', ['backing-off'])],
        mode: { type: 'sampled', sampleSize: 1000 },
      },
      STAGE_COLUMNS_HEADERS,
    );

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              sampled_invocations.target_service_name AS service_name,
              sampled_invocations.effective_status AS bucket,
              COUNT(1) AS count
            FROM (
              SELECT
                target_service_name, effective_status, target_handler_name
              FROM sys_invocation_status
              LIMIT 1000
            ) sampled_invocations
            WHERE sampled_invocations.effective_status IN ('backing-off')
              AND sampled_invocations.target_handler_name = 'run'
            GROUP BY
              sampled_invocations.target_service_name,
              sampled_invocations.effective_status",
      ]
    `);
  });

  it('counts invocations by id and live status without invocation state', async () => {
    await post(
      '/v2/invocations/summary',
      {
        filters: [
          {
            field: 'id',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['inv_1'],
          },
          statuses('IN', ['running']),
        ],
        view: 'count',
      },
      STAGE_COLUMNS_HEADERS,
    );

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              COUNT(1) AS count
            FROM sys_invocation_status ss
            WHERE ss.effective_status IN ('running')
              AND ss.id IN ('inv_1')",
      ]
    `);
  });

  it('still rejects the transition sort for invocation filters on older servers', async () => {
    const response = await post('/v2/invocations', {
      filters: [handler('run')],
      sort: TRANSITION_SORT,
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      message: 'transitioned_at cannot be combined with the requested filters',
    });
    expect(sql).toEqual([]);
  });
});
