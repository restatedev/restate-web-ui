import { describe, expect, it, vi } from 'vitest';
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
const V2_WITHOUT_STATS_HEADERS = headers(
  V2_FEATURES.filter((feature) => feature !== 'query_engine.stats_tables'),
);
const CREATED_SORT = { field: 'created_at', order: 'DESC' };
const filter = (field: string, value: string) => ({
  field,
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
const statuses = (value: string[]) => ({
  field: 'status',
  type: 'STRING_LIST',
  operation: 'IN',
  value,
});

describe('VQueue queries on servers whose entries name their target', () => {
  const { sql, post } = createInvocationV2QueryTestHarness();

  it('pages one service’s entries without a queue metadata subquery', async () => {
    const response = await post(
      '/v2/invocations',
      {
        filters: [services(['Lab']), statuses(['suspended'])],
        sort: CREATED_SORT,
      },
      V1_HEADERS,
    );

    expect(response.status).toBe(200);
    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              v.entry_id AS id,
              v.created_at AS created_at
            FROM sys_vqueues v
            WHERE v.stage = 'suspended'
              AND v.target_service_name IN ('Lab')
            ORDER BY v.created_at DESC NULLS LAST
            LIMIT 250",
      ]
    `);
  });

  it('pages one scope’s entries without a queue metadata subquery', async () => {
    await post(
      '/v2/invocations',
      {
        filters: [filter('scope', 'acme'), statuses(['new'])],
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
            WHERE v.stage = 'inbox'
              AND (v.stage = 'inbox' AND v.status IN ('new'))
              AND v.scope = 'acme'
            ORDER BY v.created_at DESC NULLS LAST
            LIMIT 250",
      ]
    `);
  });

  it('reads limit keys from invocation status without complete V2 indexes', async () => {
    await post(
      '/v2/invocations',
      {
        filters: [filter('limit_key', 'eu/team-a'), statuses(['new'])],
        sort: CREATED_SORT,
      },
      V1_HEADERS,
    );

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              ss.id AS id,
              ss.created_at AS created_at
            FROM sys_invocation_status ss
            WHERE ss.effective_status IN ('new')
              AND ss.limit_key = 'eu/team-a'
            ORDER BY ss.created_at DESC NULLS LAST
            LIMIT 250",
      ]
    `);
  });

  it('filters limit keys on entries when V2 reads complete indexes', async () => {
    await post(
      '/v2/invocations',
      {
        filters: [filter('limit_key', 'eu/team-a'), statuses(['new'])],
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
            WHERE v.stage = 'inbox'
              AND (v.stage = 'inbox' AND v.status IN ('new'))
              AND v.limit_key = 'eu/team-a'
            ORDER BY v.created_at DESC NULLS LAST
            LIMIT 250",
      ]
    `);
  });

  it('reads handlers from invocation status without complete V2 indexes', async () => {
    await post(
      '/v2/invocations',
      {
        filters: [filter('target_handler_name', 'run'), statuses(['paused'])],
        sort: CREATED_SORT,
      },
      V1_HEADERS,
    );

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              ss.id AS id,
              ss.created_at AS created_at
            FROM sys_invocation_status ss
            WHERE ss.effective_status IN ('paused')
              AND ss.target_handler_name = 'run'
            ORDER BY ss.created_at DESC NULLS LAST
            LIMIT 250",
      ]
    `);
  });

  it('filters handlers on entries when V2 reads complete indexes', async () => {
    await post(
      '/v2/invocations',
      {
        filters: [filter('target_handler_name', 'run'), statuses(['paused'])],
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
            WHERE v.stage = 'paused'
              AND v.target_handler_name = 'run'
            ORDER BY v.created_at DESC NULLS LAST
            LIMIT 250",
      ]
    `);
  });

  it('selects the filtered target columns in a sampled page', async () => {
    await post(
      '/v2/invocations',
      {
        filters: [services(['Lab']), statuses(['suspended'])],
        sort: CREATED_SORT,
        mode: { type: 'sampled', sampleSize: 1000 },
      },
      V1_HEADERS,
    );

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              v.entry_id AS id,
              v.created_at AS created_at
            FROM (
                SELECT
                  entry_id,
                  stage,
                  target_service_name,
                  created_at
                FROM sys_vqueues v
                WHERE v.stage = 'suspended'
                LIMIT 1000
              ) v
            WHERE v.stage = 'suspended'
              AND v.target_service_name IN ('Lab')
            ORDER BY v.created_at DESC NULLS LAST
            LIMIT 250",
      ]
    `);
  });

  it('counts one service’s entries without a queue metadata subquery', async () => {
    const response = await post(
      '/v2/invocations/summary',
      {
        view: 'count',
        filters: [services(['Lab']), statuses(['running'])],
      },
      V1_HEADERS,
    );

    expect(await response.json()).toMatchObject({ isPartial: false });
    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              COUNT(1) AS count
            FROM sys_vqueues v
            WHERE v.entry_kind = 'invocation'
              AND v.stage = 'running'
              AND v.target_service_name IN ('Lab')",
      ]
    `);
  });

  it('samples entries before a limit-key semi-join on V1', async () => {
    const response = await post(
      '/v2/invocations',
      {
        filters: [filter('limit_key', 'tenant-1'), statuses(['running'])],
        mode: { type: 'sampled', sampleSize: 1000 },
      },
      V1_HEADERS,
    );

    expect(await response.json()).toMatchObject({
      mode: 'sampled',
      isPartial: true,
      sample: { sampleSize: 1000 },
    });
    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              v.entry_id AS id
            FROM (
                SELECT
                  id,
                  entry_id,
                  stage
                FROM sys_vqueues v
                WHERE v.stage = 'running'
                LIMIT 1000
              ) v
            WHERE v.id IN (
              SELECT vm.id
              FROM sys_vqueue_meta vm
              WHERE vm.limit_key = 'tenant-1'
                AND (vm.num_running > 0)
              LIMIT 100000
            )
              AND v.stage = 'running'
            LIMIT 250",
      ]
    `);
  });

  it('samples entries before a limit-key semi-join in a count on V1', async () => {
    const response = await post(
      '/v2/invocations/summary',
      {
        view: 'count',
        filters: [filter('limit_key', 'tenant-1'), statuses(['running'])],
        mode: { type: 'sampled', sampleSize: 1000 },
      },
      V1_HEADERS,
    );

    expect(await response.json()).toMatchObject({
      mode: 'sampled',
      isPartial: true,
      sample: { sampleSize: 1000 },
    });
    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              COUNT(1) AS count
            FROM (
              SELECT
                id,
                entry_kind,
                stage
              FROM sys_vqueues v
              WHERE v.stage = 'running'
              LIMIT 1000
            ) v
            WHERE v.id IN (
              SELECT vm.id
              FROM sys_vqueue_meta vm
              WHERE vm.limit_key = 'tenant-1'
                AND (vm.num_running > 0)
            )
              AND v.entry_kind = 'invocation'
              AND v.stage = 'running'",
      ]
    `);
  });

  it('breaks down the inbox of selected services exactly', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-02T00:00:00.000Z'));
    const due = await post(
      '/v2/invocations/inbox',
      { groupBy: 'due', serviceNames: ['Lab'] },
      V1_HEADERS,
    );
    const status = await post(
      '/v2/invocations/inbox',
      { groupBy: 'status', serviceNames: ['Lab'] },
      V1_HEADERS,
    );

    expect(await due.json()).toMatchObject({ isPartial: false });
    expect(await status.json()).toMatchObject({ isPartial: false });
    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              COUNT(1) AS total,
              SUM(
                CASE
                  WHEN v.first_runnable_at <= '2026-01-02T00:00:00.000Z' THEN 1
                  ELSE 0
                END
              ) AS due,
              SUM(
                CASE
                  WHEN v.first_runnable_at <= '2026-01-02T00:00:00.000Z' THEN 0
                  ELSE 1
                END
              ) AS not_due
            FROM sys_vqueues v
            WHERE v.stage = 'inbox'
              AND v.target_service_name IN ('Lab')",
        "SELECT
              v.status,
              COUNT(1) AS count
            FROM sys_vqueues v
            WHERE v.stage = 'inbox'
              AND v.target_service_name IN ('Lab')
            GROUP BY v.status",
      ]
    `);
  });

  it('plans selections that read finished entries without target columns', async () => {
    await post(
      '/v2/invocations',
      { filters: [services(['Lab'])], sort: CREATED_SORT },
      V2_HEADERS,
    );
    await post(
      '/v2/invocations',
      {
        filters: [services(['Lab']), statuses(['running', 'succeeded'])],
        sort: CREATED_SORT,
      },
      V1_HEADERS,
    );
    await post(
      '/v2/invocations/summary',
      { view: 'count', filters: [services(['Lab']), statuses(['succeeded'])] },
      V1_HEADERS,
    );

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              ss.id AS id,
              ss.created_at AS created_at
            FROM sys_invocation_status ss
            WHERE ss.target_service_name IN ('Lab')
            ORDER BY ss.created_at DESC NULLS LAST
            LIMIT 250",
        "SELECT
              v.entry_id AS id,
              v.created_at AS created_at
            FROM sys_vqueues v
            WHERE v.id IN (
              SELECT vm.id
              FROM sys_vqueue_meta vm
              WHERE vm.service_name IN ('Lab')
                AND (vm.num_running > 0 OR vm.num_finished > 0)
              LIMIT 100000
            )
              AND v.stage IN ('running', 'finished')
              AND (v.stage = 'running' OR (v.stage = 'finished' AND v.status IN ('succeeded')))
            ORDER BY v.created_at DESC NULLS LAST
            LIMIT 250",
        "SELECT
              COUNT(1) AS queue_count
            FROM (
              SELECT vm.id
              FROM sys_vqueue_meta vm
              WHERE vm.service_name IN ('Lab')
                AND (vm.num_running > 0 OR vm.num_finished > 0)
              LIMIT 100001
            ) limited_service_queues",
        "SELECT
              COUNT(1) AS count
            FROM sys_invocation_status ss
            WHERE ss.effective_status IN ('succeeded')
              AND ss.target_service_name IN ('Lab')",
      ]
    `);
  });

  it('reads statuses that entries can’t serve from invocation status when V2 reads complete indexes', async () => {
    await post(
      '/v2/invocations',
      {
        filters: [services(['Lab']), statuses(['running', 'succeeded'])],
        sort: CREATED_SORT,
      },
      V2_HEADERS,
    );
    await post(
      '/v2/invocations/summary',
      {
        view: 'count',
        filters: [services(['Lab']), statuses(['running', 'succeeded'])],
      },
      V2_HEADERS,
    );
    await post(
      '/v2/invocations',
      {
        filters: [filter('idempotency_key', 'order-1'), statuses(['ready'])],
        sort: CREATED_SORT,
      },
      V2_HEADERS,
    );

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              ss.id AS id,
              ss.created_at AS created_at
            FROM sys_invocation_status ss
            WHERE ss.effective_status IN ('running', 'succeeded')
              AND ss.target_service_name IN ('Lab')
            ORDER BY ss.created_at DESC NULLS LAST
            LIMIT 250",
        "SELECT service_name, handler, kind, stage, status, num_entries
      FROM sys_service_stats
      WHERE service_name IN ('Lab')",
        "SELECT
              ss.id AS id,
              ss.created_at AS created_at
            FROM sys_invocation_status ss
            WHERE ss.effective_status IN ('ready')
              AND ss.idempotency_key = 'order-1'
            ORDER BY ss.created_at DESC NULLS LAST
            LIMIT 250",
      ]
    `);
  });

  it('scans for filters that match few finished rows instead of walking the V2 index', async () => {
    const orderBy = async (
      filters: Record<string, unknown>[],
      requestHeaders: Record<string, string>,
    ) => {
      sql.length = 0;
      await post(
        '/v2/invocations',
        { filters, sort: CREATED_SORT },
        requestHeaders,
      );
      return sql[0]?.match(/ORDER BY .*/)?.[0];
    };
    const key = filter('idempotency_key', 'order-1');
    const byScan = 'ORDER BY CAST(ss.created_at AS BIGINT) DESC NULLS LAST';
    const byIndex = 'ORDER BY ss.created_at DESC NULLS LAST';

    expect(await orderBy([key], V2_HEADERS)).toBe(byScan);
    expect(await orderBy([filter('invoked_by_id', 'inv_1')], V2_HEADERS)).toBe(
      byScan,
    );
    expect(
      await orderBy([key, statuses(['running', 'failed'])], V2_HEADERS),
    ).toBe(byScan);
    expect(await orderBy([key, statuses(['running'])], V2_HEADERS)).toBe(
      byIndex,
    );
    expect(await orderBy([key], V1_HEADERS)).toBe(byIndex);
    expect(
      await orderBy(
        [{ ...key, operation: 'IS NOT NULL', value: undefined }],
        V2_HEADERS,
      ),
    ).toBe(byIndex);
  });

  const scopedSummary = async (
    scopeFilter: Record<string, unknown>,
    requestHeaders: Record<string, string>,
  ) => {
    const response = await post(
      '/v2/invocations/summary',
      {
        filters: [scopeFilter],
        mode: { type: 'sampled', sampleSize: 10 },
      },
      requestHeaders,
    );
    const summary = (await response.json()) as {
      stageBuckets: { key: string; breakdownIsPartial: boolean }[];
    };
    return summary.stageBuckets
      .filter(({ key }) => key === 'inbox' || key === 'finished')
      .map(({ key, breakdownIsPartial }) => [key, breakdownIsPartial]);
  };

  it('keeps scoped summary breakdowns on queue metadata on V1', async () => {
    expect(await scopedSummary(filter('scope', 'acme'), V1_HEADERS)).toEqual([
      ['inbox', true],
      ['finished', true],
    ]);
    expect(sql.slice(1)).toMatchInlineSnapshot(`
      [
        "SELECT
              sampled_inbox.status,
              COUNT(1) AS count
            FROM (
              SELECT
                v.id,
                v.status
              FROM sys_vqueues v
              WHERE v.stage = 'inbox'
              LIMIT 10
            ) sampled_inbox
            WHERE sampled_inbox.id IN (
                SELECT vm.id
                FROM sys_vqueue_meta vm
                WHERE vm.scope = 'acme'
                  AND vm.num_inbox > 0
                LIMIT 100000
              )
            GROUP BY sampled_inbox.status",
        "SELECT
              sampled_finished.status,
              COUNT(1) AS count
            FROM (
              SELECT
                v.id,
                v.status
              FROM sys_vqueues v
              WHERE v.stage = 'finished'
              LIMIT 10
            ) sampled_finished
            WHERE sampled_finished.id IN (
                SELECT vm.id
                FROM sys_vqueue_meta vm
                WHERE vm.scope = 'acme'
                  AND vm.num_finished > 0
                LIMIT 100000
              )
            GROUP BY sampled_finished.status",
      ]
    `);
  });

  it('samples one scope’s entries inside its partition on V2 without stats', async () => {
    expect(
      await scopedSummary(filter('scope', 'acme'), V2_WITHOUT_STATS_HEADERS),
    ).toEqual([
      ['inbox', false],
      ['finished', false],
    ]);
    expect(sql.slice(1)).toMatchInlineSnapshot(`
      [
        "SELECT
              sampled_inbox.status,
              COUNT(1) AS count
            FROM (
              SELECT
                v.vqueue_id AS id,
                v.status
              FROM sys_vqueue_entry_status v
              WHERE v.stage = 'inbox'
                AND v.scope = 'acme'
              LIMIT 10
            ) sampled_inbox
            GROUP BY sampled_inbox.status",
        "SELECT
              sampled_finished.status,
              COUNT(1) AS count
            FROM (
              SELECT
                v.vqueue_id AS id,
                v.status
              FROM sys_vqueue_entry_status v
              WHERE v.stage = 'finished'
                AND v.scope = 'acme'
              LIMIT 10
            ) sampled_finished
            GROUP BY sampled_finished.status",
      ]
    `);
  });

  it('keeps scope searches on queue metadata on V2', async () => {
    expect(
      await scopedSummary(
        { field: 'scope', type: 'STRING', operation: 'CONTAINS', value: 'ac' },
        V2_HEADERS,
      ),
    ).toEqual([
      ['inbox', true],
      ['finished', true],
    ]);
    expect(
      sql.slice(1).map((statement) => statement.includes('sys_vqueue_meta')),
    ).toEqual([true, true]);
  });
});
