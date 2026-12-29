import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { RestateError } from '@restate/util-errors';
import { setQueryClient } from '@restate/util-react-query';
import { setFeatureFlag, setQueryEngine } from '@restate/util-feature-flag';
import { SERVER_COLUMNS_QUERY } from '@restate/data-access-query';
import { client } from './client';
import './middleware';

describe('/query origin headers', () => {
  beforeEach(() => setQueryClient(new QueryClient()));
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  async function sendQuery(headers?: Record<string, string>) {
    const fetch = vi.fn().mockResolvedValue(Response.json({ rows: [] }));
    vi.stubGlobal('fetch', fetch);
    await client.POST('/query', {
      baseUrl: 'https://restate.test',
      body: { query: 'SELECT 1' },
      headers,
    });
    const [request] = fetch.mock.calls[0] as [Request];
    return request.headers;
  }

  it('marks queries as built-in by default', async () => {
    const headers = await sendQuery();
    expect(headers.get('X-Restate-Query-Client')).toBe('ui');
    expect(headers.get('X-Restate-Query-Origin')).toBe('built-in');
  });

  it('preserves an explicit origin', async () => {
    const headers = await sendQuery({ 'X-Restate-Query-Origin': 'user' });
    expect(headers.get('X-Restate-Query-Client')).toBe('ui');
    expect(headers.get('X-Restate-Query-Origin')).toBe('user');
  });

  it('does not tag non-query requests', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({}));
    vi.stubGlobal('fetch', fetch);
    await client.GET('/version', { baseUrl: 'https://restate.test' });
    const [{ headers }] = fetch.mock.calls[0] as [Request];
    expect(headers.has('X-Restate-Query-Client')).toBe(false);
    expect(headers.has('X-Restate-Query-Origin')).toBe(false);
  });

  it('omits the query level when the flag is off', async () => {
    const headers = await sendQuery();
    expect(headers.has('X-Restate-Query-Level')).toBe(false);
  });

  it('sends the operator query level when the flag is on', async () => {
    setFeatureFlag('FEATURE_OPERATOR_QUERY_LEVEL', true);
    const headers = await sendQuery();
    expect(headers.get('X-Restate-Query-Level')).toBe('operator');
  });

  it('passes the operator query level through the /query/* handler', async () => {
    setFeatureFlag('FEATURE_OPERATOR_QUERY_LEVEL', true);
    const fetch = vi
      .fn()
      .mockImplementation(async () =>
        Response.json({ version: '1.7.2', rows: [] }),
      );
    vi.stubGlobal('fetch', fetch);

    await client
      .GET('/query/invocations/{invocationId}/paused-error', {
        baseUrl: 'https://restate.test',
        params: { path: { invocationId: 'inv_1' } },
      })
      .catch(() => undefined);

    const sqlRequest = fetch.mock.calls
      .map(([request]) => request as Request)
      .find(
        (request) =>
          new URL(request.url).searchParams.get('name') ===
          'invocations/paused-error',
      );
    expect(sqlRequest?.headers.get('X-Restate-Query-Level')).toBe('operator');
  });

  it('does not tag other admin requests with the query level', async () => {
    setFeatureFlag('FEATURE_OPERATOR_QUERY_LEVEL', true);
    const fetch = vi.fn().mockResolvedValue(Response.json({}));
    vi.stubGlobal('fetch', fetch);
    await client.GET('/version', { baseUrl: 'https://restate.test' });
    const [{ headers }] = fetch.mock.calls[0] as [Request];
    expect(headers.has('X-Restate-Query-Level')).toBe(false);
  });

  it('leaves the query engine to the server by default', async () => {
    const headers = await sendQuery();
    expect(headers.has('X-Restate-Query-Engine')).toBe(false);
  });

  it('sends the chosen query engine', async () => {
    setQueryEngine('v2');
    const headers = await sendQuery();
    expect(headers.get('X-Restate-Query-Engine')).toBe('v2');
  });

  it('keeps a query engine the request picked itself', async () => {
    setQueryEngine('v2');
    const headers = await sendQuery({ 'X-Restate-Query-Engine': 'v1' });
    expect(headers.get('X-Restate-Query-Engine')).toBe('v1');
  });

  it('passes the chosen query engine through the /query/* handler', async () => {
    setQueryEngine('v2');
    const fetch = vi
      .fn()
      .mockImplementation(async () =>
        Response.json({ version: '1.8.2', rows: [] }),
      );
    vi.stubGlobal('fetch', fetch);

    await client
      .GET('/query/invocations/{invocationId}/paused-error', {
        baseUrl: 'https://restate.test',
        params: { path: { invocationId: 'inv_1' } },
      })
      .catch(() => undefined);

    const requests = fetch.mock.calls.map(([request]) => request as Request);
    const sqlRequest = requests.find(
      (request) => new URL(request.url).pathname === '/query',
    );
    const versionRequest = requests.find(
      (request) => new URL(request.url).pathname === '/version',
    );
    expect(sqlRequest?.headers.get('X-Restate-Query-Engine')).toBe('v2');
    expect(versionRequest?.headers.has('X-Restate-Query-Engine')).toBe(false);
  });
});

describe('/query/* errors', () => {
  beforeEach(() => setQueryClient(new QueryClient()));
  afterEach(() => vi.unstubAllGlobals());

  const pausedError = (sqlResponse: Response) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (request: Request) =>
        new URL(request.url).searchParams.get('name') ===
        'invocations/paused-error'
          ? sqlResponse
          : Response.json({ version: '1.8.2', rows: [] }),
      ),
    );
    return client.GET('/query/invocations/{invocationId}/paused-error', {
      baseUrl: 'https://restate.test',
      params: { path: { invocationId: 'inv_1' } },
    });
  };

  it('keeps the status and code of a failed SQL query', async () => {
    const failure = pausedError(
      Response.json(
        { message: 'Too many queries', restate_code: 'RT0001' },
        { status: 429 },
      ),
    );
    await expect(failure).rejects.toBeInstanceOf(RestateError);
    await expect(failure).rejects.toMatchObject({
      message: 'Too many queries',
      restateCode: 'RT0001',
      status: 429,
    });
  });

  it('throws when the handler answers with an error', async () => {
    await expect(
      pausedError(Response.json({ rows: [] })),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe('/query UI table flags', () => {
  beforeEach(() => setQueryClient(new QueryClient()));
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  async function handlerSql(
    serverFeatures: Record<string, boolean>,
    send: () => Promise<unknown>,
    queryEngine?: Record<string, boolean | string>,
    serverColumns: Record<string, string[]> | Response = {},
  ) {
    const statements: string[] = [];
    const fetch = vi.fn(async (request: Request) => {
      const { pathname } = new URL(request.url);
      if (pathname === '/query') {
        const body = (await request.clone().json()) as { query: string };
        if (body.query === SERVER_COLUMNS_QUERY) {
          return serverColumns instanceof Response
            ? serverColumns
            : Response.json({
                rows: Object.entries(serverColumns).flatMap(
                  ([table_name, columns]) =>
                    columns.map((column_name) => ({ table_name, column_name })),
                ),
              });
        }
        statements.push(body.query);
      }
      return pathname === '/version'
        ? Response.json({
            version: '1.8.0',
            features: serverFeatures,
            ...(queryEngine && { query_engine: queryEngine }),
          })
        : Response.json({ rows: [] });
    });
    vi.stubGlobal('fetch', fetch);
    await send().catch(() => undefined);
    return statements;
  }

  const drained = () =>
    client.GET('/query/deployments/drained', {
      baseUrl: 'https://restate.test',
    });
  const vqueues = () =>
    client.POST('/query/limits/vqueues', {
      baseUrl: 'https://restate.test',
      body: {},
    });

  it('uses stats tables whenever the server reports track_status_gauges', async () => {
    expect(await handlerSql({ track_status_gauges: true }, drained))
      .toMatchInlineSnapshot(`
      [
        "WITH active_deployments AS (
          SELECT deployment_id AS id
          FROM sys_service
          WHERE deployment_id IS NOT NULL

          UNION

          SELECT deployment_id AS id
          FROM sys_deployment_stats
          WHERE stage IN ('inbox', 'running', 'suspended', 'paused')
      )
      SELECT id
      FROM sys_deployment

      EXCEPT

      SELECT id
      FROM active_deployments",
      ]
    `);
    expect(await handlerSql({ track_status_gauges: true }, vqueues))
      .toMatchInlineSnapshot(`
      [
        "SELECT id, COUNT(*) AS workload
          FROM sys_vqueues
          WHERE stage IN ('inbox', 'running', 'suspended', 'paused')
          GROUP BY id
          ORDER BY workload DESC
          LIMIT 251",
        "SELECT id, queue_is_paused, service_name, scope, limit_key, lock_name, last_enqueued_at, last_start_at, last_attempt_at, last_finish_at, avg_queue_duration, avg_inbox_duration, avg_run_duration, avg_suspension_duration, avg_end_to_end_duration, avg_blocked_on_concurrency_rules, avg_blocked_on_invoker_concurrency, avg_blocked_on_invoker_throttling, avg_blocked_on_lock, num_inbox, num_running, num_suspended, num_paused, num_finished
          FROM sys_vqueue_meta
          WHERE (COALESCE(num_inbox, 0) + COALESCE(num_running, 0) + COALESCE(num_suspended, 0) + COALESCE(num_paused, 0)) = 0
            AND (queue_is_paused = true
              OR GREATEST(last_enqueued_at, last_start_at, last_attempt_at, last_finish_at) > now() - INTERVAL '24 hours')
          LIMIT 251",
      ]
    `);
  });

  it.each([
    [
      'track_status_gauges only',
      { track_status_gauges: true },
      undefined,
      true,
    ],
    ['query_engine.stats_tables only', {}, { stats_tables: true }, true],
    [
      'both signals',
      { track_status_gauges: true },
      { stats_tables: true },
      true,
    ],
    ['neither signal', {}, undefined, false],
    [
      'query_engine.stats_tables false without track_status_gauges',
      {},
      { stats_tables: false },
      false,
    ],
    [
      'query_engine.stats_tables false overrides track_status_gauges',
      { track_status_gauges: true },
      { stats_tables: false },
      false,
    ],
  ])(
    'picks the stats tables from the server signals: %s',
    async (_, serverFeatures, queryEngine, usesStats) => {
      const [sql] = await handlerSql(serverFeatures, drained, queryEngine);
      expect(sql).toContain(
        usesStats
          ? 'FROM sys_deployment_stats'
          : 'FROM sys_vqueue_entry_status',
      );
      expect(sql?.includes('sys_deployment_stats')).toBe(usesStats);
    },
  );

  it('uses index tables only when the index flag is on', async () => {
    localStorage.setItem('FEATURE_INDEXES_V1', 'true');
    expect(await handlerSql({ indexes_v1: true }, vqueues))
      .toMatchInlineSnapshot(`
      [
        "SELECT vqueue_id
      FROM _idx_busy_vqueue
      ORDER BY total_non_completed DESC, last_modified DESC
      LIMIT 251",
      ]
    `);
    expect(await handlerSql({ indexes_v1: true }, drained))
      .toMatchInlineSnapshot(`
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

  it('uses VQueues when the server does not report track_status_gauges', async () => {
    expect(await handlerSql({ indexes_v1: true }, drained))
      .toMatchInlineSnapshot(`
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

  it('ignores the index flag when the server supports neither feature', async () => {
    localStorage.setItem('FEATURE_INDEXES_V1', 'true');
    expect(await handlerSql({}, drained)).toMatchInlineSnapshot(`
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
    expect(await handlerSql({}, vqueues)).toMatchInlineSnapshot(`
      [
        "SELECT id, COUNT(*) AS workload
          FROM sys_vqueues
          WHERE stage IN ('inbox', 'running', 'suspended', 'paused')
          GROUP BY id
          ORDER BY workload DESC
          LIMIT 251",
        "SELECT id, queue_is_paused, service_name, scope, limit_key, lock_name, last_enqueued_at, last_start_at, last_attempt_at, last_finish_at, avg_queue_duration, avg_inbox_duration, avg_run_duration, avg_suspension_duration, avg_end_to_end_duration, avg_blocked_on_concurrency_rules, avg_blocked_on_invoker_concurrency, avg_blocked_on_invoker_throttling, avg_blocked_on_lock, num_inbox, num_running, num_suspended, num_paused, num_finished
          FROM sys_vqueue_meta
          WHERE (COALESCE(num_inbox, 0) + COALESCE(num_running, 0) + COALESCE(num_suspended, 0) + COALESCE(num_paused, 0)) = 0
            AND (queue_is_paused = true
              OR GREATEST(last_enqueued_at, last_start_at, last_attempt_at, last_finish_at) > now() - INTERVAL '24 hours')
          LIMIT 251",
      ]
    `);
  });

  describe('invocation stage columns', () => {
    const handlerTransitionSort = () =>
      client.POST('/query/v2/invocations', {
        baseUrl: 'https://restate.test',
        body: {
          filters: [
            {
              field: 'target_handler_name',
              type: 'STRING',
              operation: 'EQUALS',
              value: 'run',
            },
          ],
          sort: { field: 'transitioned_at', order: 'DESC' },
        },
      });
    const STAGE_COLUMNS = [
      'stage',
      'effective_status',
      'completed',
      'transitioned_at',
    ];

    it('sorts by transition time when the server has every stage column', async () => {
      expect(
        await handlerSql({}, handlerTransitionSort, undefined, {
          sys_invocation_status: STAGE_COLUMNS,
        }),
      ).toMatchInlineSnapshot(`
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

    it.each([
      [
        'a column is missing',
        { sys_invocation_status: STAGE_COLUMNS.slice(0, 3) },
      ],
      ['the columns are on another table', { sys_vqueues: STAGE_COLUMNS }],
      ['the probe fails', new Response('nope', { status: 400 })],
    ])('keeps the old queries when %s', async (_, columns) => {
      expect(
        await handlerSql({}, handlerTransitionSort, undefined, columns),
      ).toEqual([]);
    });
  });

  describe('VQueue target columns', () => {
    const runningOfService = () =>
      client.POST('/query/v2/invocations', {
        baseUrl: 'https://restate.test',
        body: {
          filters: [
            {
              field: 'target_service_name',
              type: 'STRING_LIST',
              operation: 'IN',
              value: ['Lab'],
            },
            {
              field: 'status',
              type: 'STRING_LIST',
              operation: 'IN',
              value: ['running'],
            },
          ],
        },
      });
    const TARGET_COLUMNS = [
      'target_service_name',
      'target_handler_name',
      'scope',
      'target_service_key',
      'limit_key',
    ];

    it('filters entries by service when VQueue entries name it', async () => {
      expect(
        await handlerSql({}, runningOfService, undefined, {
          sys_vqueues: TARGET_COLUMNS,
        }),
      ).toMatchInlineSnapshot(`
        [
          "SELECT
                v.entry_id AS id
              FROM sys_vqueues v
              WHERE v.stage = 'running'
                AND v.target_service_name IN ('Lab')
              LIMIT 250",
        ]
      `);
    });

    const scopeSummary = () =>
      client.POST('/query/v2/invocations/summary', {
        baseUrl: 'https://restate.test',
        body: {
          filters: [
            {
              field: 'scope',
              type: 'STRING',
              operation: 'EQUALS',
              value: 'acme',
            },
          ],
          mode: { type: 'sampled', sampleSize: 10 },
        },
      });

    it.each([
      ['v1', 'v2', 'sys_vqueues', true],
      ['v2', 'v1', 'sys_vqueue_entry_status', false],
    ] as const)(
      'follows the %s engine picked in Labs on a %s server for scoped summaries',
      async (engine, serverEngine, entriesTable, readsQueueMetadata) => {
        setQueryEngine(engine);
        const statements = await handlerSql(
          { indexes: true, query_engine_v2_default: serverEngine === 'v2' },
          scopeSummary,
          { default_engine: serverEngine, stats_tables: true },
          { sys_vqueues: TARGET_COLUMNS },
        );
        const breakdowns = statements.filter((statement) =>
          statement.includes(`FROM ${entriesTable} v`),
        );
        expect(breakdowns).toHaveLength(2);
        expect(
          breakdowns.map((statement) => statement.includes('sys_vqueue_meta')),
        ).toEqual([readsQueueMetadata, readsQueueMetadata]);
      },
    );

    it('bounds the queues through their metadata when a column is missing', async () => {
      expect(
        await handlerSql({}, runningOfService, undefined, {
          sys_vqueues: TARGET_COLUMNS.slice(0, 2),
        }),
      ).toMatchInlineSnapshot(`
        [
          "SELECT
                v.entry_id AS id
              FROM sys_vqueues v
              WHERE v.id IN (
                SELECT vm.id
                FROM sys_vqueue_meta vm
                WHERE vm.service_name IN ('Lab')
                  AND (vm.num_running > 0)
                LIMIT 100000
              )
                AND v.stage = 'running'
              LIMIT 250",
          "SELECT
                COUNT(1) AS queue_count
              FROM (
                SELECT vm.id
                FROM sys_vqueue_meta vm
                WHERE vm.service_name IN ('Lab')
                  AND (vm.num_running > 0)
                LIMIT 100001
              ) limited_service_queues",
        ]
      `);
    });
  });
});
