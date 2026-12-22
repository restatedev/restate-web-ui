import { describe, expect, it } from 'vitest';
import { createInvocationV2QueryTestHarness } from './testUtils.js';

const INDEX_HEADERS = {
  'content-type': 'application/json',
  'x-restate-features': 'indexes_v1,track_status_gauges',
};

const OBJECT_FILTERS = [
  {
    field: 'target_service_ty',
    type: 'STRING',
    operation: 'EQUALS',
    value: 'virtual_object',
  },
  {
    field: 'target_service_name',
    type: 'STRING',
    operation: 'EQUALS',
    value: 'Counter',
  },
  {
    field: 'target_service_key',
    type: 'STRING',
    operation: 'EQUALS',
    value: 'hot',
  },
];

const ROWS = [
  ['greet', 'inbox', 'new', 4],
  ['greet', 'inbox', 'scheduled', 1],
  ['greet', 'running', 'started', 1],
  ['add', 'finished', 'succeeded', 9],
].map(([handler, stage, status, num_entries]) => ({
  service_name: 'Counter',
  handler,
  stage,
  status,
  num_entries,
}));

type SummaryResponse = {
  mode: string;
  total: number;
  stageBuckets: { key: string; count: number }[];
  serviceBuckets: { service: string }[];
};

describe('invocation summary from sys_virtual_object_stats', () => {
  const harness = createInvocationV2QueryTestHarness();

  function respondWithStats() {
    harness.setResponder((sql) =>
      sql.includes('FROM sys_virtual_object_stats') ? ROWS : [],
    );
  }

  it('counts an unscoped object inbox', async () => {
    respondWithStats();

    const response = await harness.post(
      '/v2/invocations/summary',
      {
        view: 'count',
        mode: { type: 'sampled', sampleSize: 1_000_000 },
        filters: [
          ...OBJECT_FILTERS,
          { field: 'scope', type: 'NULL', operation: 'IS' },
          {
            field: 'status',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['scheduled', 'new', 'ready', 'yielded', 'backing-off'],
          },
        ],
      },
      INDEX_HEADERS,
    );
    const body = (await response.json()) as SummaryResponse;

    expect(body.mode).toBe('exact');
    expect(body.total).toBe(5);
    expect(harness.sql).toMatchInlineSnapshot(`
      [
        "SELECT service_name, handler, kind, stage, status, SUM(num_entries) AS num_entries
      FROM sys_virtual_object_stats
      WHERE service_name = 'Counter'
        AND scope IS NULL
        AND key = 'hot'
      GROUP BY service_name, handler, kind, stage, status",
      ]
    `);
  });

  it('builds stage buckets for a scoped object', async () => {
    respondWithStats();

    const response = await harness.post(
      '/v2/invocations/summary',
      {
        view: 'all',
        filters: [
          ...OBJECT_FILTERS,
          { field: 'scope', type: 'STRING', operation: 'EQUALS', value: 'a' },
        ],
      },
      INDEX_HEADERS,
    );
    const body = (await response.json()) as SummaryResponse;

    expect(body.total).toBe(15);
    expect(
      Object.fromEntries(
        body.stageBuckets.map(({ key, count }) => [key, count]),
      ),
    ).toEqual({ inbox: 5, running: 1, suspended: 0, paused: 0, finished: 9 });
    expect(harness.sql).toMatchInlineSnapshot(`
      [
        "SELECT service_name, handler, kind, stage, status, SUM(num_entries) AS num_entries
      FROM sys_virtual_object_stats
      WHERE service_name = 'Counter'
        AND scope = 'a'
        AND key = 'hot'
      GROUP BY service_name, handler, kind, stage, status",
      ]
    `);
  });

  it('counts virtual objects from service stats, and former ones from object stats', async () => {
    const statsRow = (service_name: string, num_entries: number) => ({
      service_name,
      handler: 'run',
      kind: 'invocation',
      stage: 'finished',
      status: 'succeeded',
      num_entries,
    });
    harness.setResponder((sql) => {
      if (sql.includes('FROM sys_service_stats')) {
        return [
          statsRow('Counter', 10),
          statsRow('Greeter', 10),
          statsRow('NowAService', 10),
          statsRow('RemovedObject', 10),
        ];
      }
      if (sql.includes('FROM sys_service')) {
        return [
          { name: 'Counter', ty: 'virtual_object' },
          { name: 'Greeter', ty: 'service' },
          { name: 'NowAService', ty: 'service' },
        ];
      }
      return [statsRow('NowAService', 4), statsRow('RemovedObject', 10)];
    });

    const response = await harness.post(
      '/v2/invocations/summary',
      { view: 'all', filters: OBJECT_FILTERS.slice(0, 1) },
      INDEX_HEADERS,
    );
    const body = (await response.json()) as SummaryResponse;

    expect(body.mode).toBe('exact');
    expect(body.total).toBe(24);
    expect(body.serviceBuckets.map(({ service }) => service).sort()).toEqual([
      'Counter',
      'NowAService',
      'RemovedObject',
    ]);
    expect(harness.sql).toMatchInlineSnapshot(`
      [
        "SELECT service_name, handler, kind, stage, status, num_entries
      FROM sys_service_stats",
        "SELECT name, ty FROM sys_service",
        "SELECT service_name, handler, kind, stage, status, SUM(num_entries) AS num_entries
      FROM sys_virtual_object_stats
      WHERE service_name IN ('Greeter', 'NowAService', 'RemovedObject')
      GROUP BY service_name, handler, kind, stage, status",
      ]
    `);
  });

  it('leaves state mutations out of the count for batch actions', async () => {
    harness.setResponder((sql) =>
      sql.includes('FROM sys_virtual_object_stats')
        ? [
            ...ROWS.map((row) => ({ ...row, kind: 'invocation' })),
            {
              service_name: 'Counter',
              handler: null,
              kind: 'state-mutation',
              stage: 'inbox',
              status: 'new',
              num_entries: 3,
            },
          ]
        : [],
    );
    const total = async (view: string) => {
      const response = await harness.post(
        '/v2/invocations/summary',
        { view, filters: OBJECT_FILTERS },
        INDEX_HEADERS,
      );
      return ((await response.json()) as SummaryResponse).total;
    };

    expect(await total('count')).toBe(15);
    expect(await total('all')).toBe(18);
  });

  it('falls back without a virtual object service type filter', async () => {
    harness.setResponder(() => []);

    await harness.post(
      '/v2/invocations/summary',
      { view: 'count', filters: OBJECT_FILTERS.slice(1) },
      INDEX_HEADERS,
    );

    expect(harness.sql).toMatchInlineSnapshot(`
      [
        "SELECT
              COUNT(1) AS count
            FROM sys_invocation_status ss
            WHERE ss.target_service_name = 'Counter'
              AND ss.target_service_key = 'hot'",
      ]
    `);
  });
});
