import { describe, expect, it } from 'vitest';
import { createInvocationV2QueryTestHarness } from './testUtils.js';

const headers = (features: string) => ({
  'content-type': 'application/json',
  'x-restate-features': features,
});
const TARGET_COLUMNS = headers('sys_vqueues.target_columns');
const STATS_WITHOUT_FLAG = headers(
  'sys_vqueues.target_columns,query_engine_v2_default,query_engine.stats_tables',
);
const STATS = {
  ...STATS_WITHOUT_FLAG,
  'x-restate-ui-features': 'scope_switcher',
};
const LEGACY_STATS = headers('track_status_gauges');
const SCOPE_FILTER = {
  field: 'scope',
  type: 'STRING',
  operation: 'EQUALS',
  value: "acme.eu'1",
};

describe('counts of one scope', () => {
  const { sql, post, get, setResponder } = createInvocationV2QueryTestHarness();

  describe('GET /query/scopes', () => {
    it('adds up the scope stats', async () => {
      setResponder(() => [
        { scope: 'acme.eu', not_completed: 12 },
        { scope: 'globex', not_completed: null },
      ]);
      const response = await get('/scopes', STATS);

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT scope, SUM(CASE WHEN stage IN ('inbox', 'running', 'suspended', 'paused') THEN num_entries ELSE 0 END) AS not_completed
        FROM sys_scope_stats
        WHERE kind = 'invocation'
        GROUP BY scope
        ORDER BY not_completed DESC, scope ASC
        LIMIT 1001",
        ]
      `);
      expect(await response.json()).toEqual({
        scopes: [
          { scope: 'acme.eu', notCompleted: 12 },
          { scope: 'globex', notCompleted: 0 },
        ],
        hasMore: false,
      });
    });

    it.each([
      ['without stats tables', TARGET_COLUMNS],
      ['with stats tables that have no scopes', LEGACY_STATS],
      ['with the scope switcher off', STATS_WITHOUT_FLAG],
    ])('reads VQueue metadata %s', async (_, requestHeaders) => {
      await get('/scopes', requestHeaders);
      expect(sql).toEqual([
        `SELECT scope, SUM(num_inbox) + SUM(num_running) + SUM(num_suspended) + SUM(num_paused) AS not_completed
FROM sys_vqueue_meta
WHERE scope IS NOT NULL
GROUP BY scope
ORDER BY not_completed DESC, scope ASC
LIMIT 1001`,
      ]);
    });

    it('says when there are more scopes', async () => {
      setResponder(() =>
        Array.from({ length: 1001 }, (_, index) => ({
          scope: `scope-${index}`,
          not_completed: 1,
        })),
      );
      const body = await (await get('/scopes', STATS)).json();
      expect(body.scopes).toHaveLength(1000);
      expect(body.hasMore).toBe(true);
    });
  });

  describe('POST /query/v2/invocations/summary', () => {
    it('adds up the scope stats', async () => {
      setResponder(() => [
        {
          service_name: 'acme.Cart',
          handler: 'add',
          kind: 'invocation',
          stage: 'running',
          status: 'started',
          num_entries: 3,
        },
      ]);
      const response = await post(
        '/v2/invocations/summary',
        { filters: [SCOPE_FILTER], mode: { type: 'exact' }, view: 'all' },
        STATS,
      );

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT service_name, handler, kind, stage, status, SUM(num_entries) AS num_entries
        FROM sys_scope_stats
        WHERE scope = 'acme.eu''1'
        GROUP BY service_name, handler, kind, stage, status",
        ]
      `);
      expect(await response.json()).toMatchObject({ total: 3 });
    });

    it('does not read scope stats for another operation', async () => {
      await post(
        '/v2/invocations/summary',
        {
          filters: [{ ...SCOPE_FILTER, operation: 'CONTAINS' }],
          mode: { type: 'exact' },
          view: 'stages',
        },
        STATS,
      );
      expect(sql.join()).not.toContain('sys_scope_stats');
    });

    it.each([
      ['on servers that only have the older ones', LEGACY_STATS],
      ['with the scope switcher off', STATS_WITHOUT_FLAG],
    ])('does not read scope stats %s', async (_, requestHeaders) => {
      await post(
        '/v2/invocations/summary',
        { filters: [SCOPE_FILTER], mode: { type: 'exact' }, view: 'stages' },
        requestHeaders,
      );
      expect(sql.join()).not.toContain('sys_scope_stats');
    });
  });

  describe('POST /query/v2/invocations/finished-breakdown', () => {
    const body = {
      mode: { type: 'sampled', sampleSize: 5 },
      startTime: '2026-01-01T00:00:00.000Z',
      scope: "acme.eu'1",
    };

    it('filters entries that have a scope', async () => {
      await post('/v2/invocations/finished-breakdown', body, TARGET_COLUMNS);
      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                sampled_finished.status,
                COUNT(1) AS count
              FROM (
                SELECT status
                FROM sys_vqueues
                WHERE stage = 'finished'
                  AND scope = 'acme.eu''1'
                  AND transitioned_at >= '2026-01-01T00:00:00.000Z'
                LIMIT 5
              ) sampled_finished
              GROUP BY sampled_finished.status",
        ]
      `);
    });

    it('reads the partition of the scope with query engine V2', async () => {
      await post('/v2/invocations/finished-breakdown', body, STATS);
      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                sampled_finished.status,
                COUNT(1) AS count
              FROM (
                SELECT status
                FROM sys_vqueue_entry_status
                WHERE stage = 'finished'
                  AND scope = 'acme.eu''1'
                  AND transitioned_at >= '2026-01-01T00:00:00.000Z'
                LIMIT 5
              ) sampled_finished
              GROUP BY sampled_finished.status",
        ]
      `);
    });

    it('finds the queues of the scope on 1.8.1 and calls the count partial', async () => {
      const response = await post('/v2/invocations/finished-breakdown', body);
      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                status,
                COUNT(1) AS count
              FROM sys_vqueues
              WHERE stage = 'finished'
                AND id IN (SELECT id FROM sys_vqueue_meta WHERE scope = 'acme.eu''1' AND num_finished > 0 LIMIT 100000)
                AND transitioned_at >= '2026-01-01T00:00:00.000Z'
              GROUP BY status",
        ]
      `);
      expect(await response.json()).toMatchObject({
        mode: 'exact',
        isPartial: true,
      });
    });
  });

  describe('POST /query/v2/invocations/inbox', () => {
    const body = {
      groupBy: 'status',
      serviceNames: ['acme.Cart'],
      scope: "acme.eu'1",
    };

    it('adds up the scope stats', async () => {
      setResponder(() => [
        { stage: 'inbox', status: 'new', num_entries: 4 },
        { stage: 'running', status: 'started', num_entries: 1 },
      ]);
      const response = await post('/v2/invocations/inbox', body, STATS);
      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT stage, status, SUM(num_entries) AS num_entries
        FROM sys_scope_stats
        WHERE scope = 'acme.eu''1'
          AND service_name IN ('acme.Cart')
        GROUP BY stage, status",
        ]
      `);
      expect(await response.json()).toMatchObject({ total: 4 });
    });

    it('filters entries that have a scope', async () => {
      await post('/v2/invocations/inbox', body, TARGET_COLUMNS);
      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                v.status,
                COUNT(1) AS count
              FROM sys_vqueues v
              WHERE v.stage = 'inbox'
                AND v.target_service_name IN ('acme.Cart') AND v.scope = 'acme.eu''1'
              GROUP BY v.status",
        ]
      `);
    });

    it('filters queues on 1.8.1', async () => {
      await post('/v2/invocations/inbox', body);
      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                v.status,
                COUNT(1) AS count
              FROM sys_vqueues v
              WHERE v.id IN (
                SELECT vm.id
                FROM sys_vqueue_meta vm
                WHERE vm.service_name IN ('acme.Cart') AND vm.scope = 'acme.eu''1'
                  AND vm.num_inbox > 0
                LIMIT 100000
              )
                AND v.stage = 'inbox'
              GROUP BY v.status",
        ]
      `);
    });

    it('rejects a scope it would ignore', async () => {
      const response = await post('/v2/invocations/inbox', {
        groupBy: 'due',
        scope: 'acme.eu',
      });
      expect(response.status).toBe(400);
      expect(sql).toEqual([]);
    });
  });
});
