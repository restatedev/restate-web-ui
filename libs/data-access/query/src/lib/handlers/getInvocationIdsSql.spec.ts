import { describe, expect, it, vi } from 'vitest';
import type { InvocationFilterV2 } from './invocationsV2/shared.js';
import { batchKillInvocations } from './batchKillInvocations.js';
import { batchResumeInvocations } from './batchResumeInvocations.js';
import { summaryInvocationsV2 } from './invocationsV2/summaryInvocationsV2.js';
import { getInvocationIds } from './getInvocationIds.js';
import { rawInvocation } from './invocationsV2/tests/testUtils.js';
import {
  SYS_INVOCATION_LIST_SELECT_COLUMNS,
  type QueryContext,
} from './shared.js';

function idQueries(invocations: object[], entries: object[] = []) {
  const sql: string[] = [];
  const context = {
    features: new Set<string>(),
    async query(statement: string, id: string) {
      sql.push(statement.trim());
      if (id === 'invocations-v2/rows-by-ids') return { rows: invocations };
      if (id === 'invocations-v2/vqueue-status-by-ids')
        return { rows: entries };
      throw new Error(`Unexpected query: ${id}`);
    },
  } as unknown as QueryContext;
  return { context, sql };
}

describe('getInvocationIds SQL', () => {
  it('does not send a Kill request when the service key excludes the ID at execution', async () => {
    const { context } = idQueries([]);
    const adminApi = vi.fn();
    const response = await batchKillInvocations.call(
      { ...context, adminApi },
      {
        filters: [
          { field: 'id', type: 'STRING', operation: 'EQUALS', value: 'inv_1' },
          {
            field: 'target_service_key',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'other',
          },
        ],
      },
    );
    expect(await response.json()).toMatchObject({
      successful: 0,
      failed: 0,
      hasMore: false,
    });
    expect(adminApi).not.toHaveBeenCalled();
  });

  it('counts an explicit ID using its live Yielded status on a legacy server', async () => {
    const { context } = idQueries(
      [rawInvocation('inv_1', { status: 'invoked' })],
      [{ entry_id: 'inv_1', stage: 'inbox', status: 'yielded' }],
    );
    const filters = [
      { field: 'id', type: 'STRING', operation: 'EQUALS', value: 'inv_1' },
      {
        field: 'status',
        type: 'STRING',
        operation: 'EQUALS',
        value: 'yielded',
      },
      {
        field: 'status',
        type: 'STRING_LIST',
        operation: 'NOT_IN',
        value: ['succeeded', 'failed', 'cancelled', 'killed'],
      },
    ] satisfies InvocationFilterV2[];
    const preview = await summaryInvocationsV2.call(context, {
      filters,
      mode: { type: 'exact' },
      view: 'count',
    });
    expect(await preview.json()).toMatchObject({ total: 1, isPartial: false });
    const result = await getInvocationIds.call(context, { filters });
    expect(result.invocationIds).toEqual(['inv_1']);
  });

  it('counts selected IDs across list pages and rechecks Backing off at execution', async () => {
    const ids = Array.from({ length: 251 }, (_, i) => 'inv_' + i);
    const filters = [
      {
        field: 'id',
        type: 'STRING_LIST',
        operation: 'IN',
        value: ids,
        isActionImplicitFilter: true,
      },
      {
        field: 'status',
        type: 'STRING',
        operation: 'EQUALS',
        value: 'backing-off',
      },
    ] as const;
    const { context, sql } = idQueries([
      rawInvocation('inv_0', { status: 'backing-off' }),
      rawInvocation('inv_1', { status: 'paused' }),
      rawInvocation('inv_250', { status: 'backing-off' }),
    ]);
    const preview = await summaryInvocationsV2.call(context, {
      filters: [...filters],
      view: 'count',
    });
    expect(await preview.json()).toMatchObject({ total: 2, isPartial: false });
    expect(sql).toHaveLength(4);
    expect(sql[0]).not.toContain("'inv_250'");
    expect(sql[2]).toContain("WHERE i.id IN ('inv_250')");

    const refreshed = idQueries([
      rawInvocation('inv_0', { status: 'paused' }),
      rawInvocation('inv_1', { status: 'paused' }),
      rawInvocation('inv_250', { status: 'backing-off' }),
    ]);
    const adminApi = vi
      .fn()
      .mockResolvedValue({ succeeded: ['inv_250'], failed: [] });
    await batchResumeInvocations.call(
      { ...refreshed.context, adminApi },
      {
        filters: [
          { ...filters[0], value: ['inv_0', 'inv_1', 'inv_250'] },
          filters[1],
        ],
      },
    );
    expect(adminApi).toHaveBeenCalledExactlyOnceWith(
      '/internal/invocations_batch_operations/resume',
      {
        method: 'POST',
        json: { invocation_ids: ['inv_250'], deployment: undefined },
      },
    );
  });

  it('returns no IDs when the service key excludes the explicit invocation', async () => {
    const { context, sql } = idQueries(
      [],
      [{ entry_id: 'inv_1', stage: 'running', status: 'running' }],
    );

    const result = await getInvocationIds.call(context, {
      filters: [
        {
          field: 'target_service_key',
          type: 'STRING',
          operation: 'EQUALS',
          value: 'does-not-match',
        },
        { field: 'id', type: 'STRING', operation: 'EQUALS', value: 'inv_1' },
        {
          field: 'status',
          type: 'STRING_LIST',
          operation: 'NOT_IN',
          value: ['completed'],
        },
      ],
    });

    expect(result).toEqual({
      invocationIds: [],
      hasMore: false,
      next: undefined,
    });
    expect(sql).toEqual([
      `SELECT
        ${SYS_INVOCATION_LIST_SELECT_COLUMNS.join(',\n')}
      FROM sys_invocation i
      WHERE i.id IN ('inv_1')
        AND i.target_service_key = 'does-not-match'
      ORDER BY i.created_at ASC NULLS LAST`,
      `SELECT
        v.entry_id,
        v.entry_kind,
        v.vqueue_id,
        v.stage,
        v.status,
        v.next_at,
        v.created_at,
        v.transitioned_at,
        v.first_attempt_at,
        v.latest_attempt_at,
        v.first_runnable_at,
        v.retry_attempts,
        v.retry_count_since_last_stored_command,
        v.num_attempts,
        v.num_errors,
        v.deployment
      FROM sys_vqueue_entry_status v
      WHERE v.entry_id IN ('inv_1')`,
    ]);
  });

  it('retries only the selected IDs that are still backing off', async () => {
    const { context } = idQueries(
      [
        rawInvocation('inv_retry', { status: 'pending' }),
        rawInvocation('inv_running', { status: 'backing-off' }),
      ],
      [
        { entry_id: 'inv_retry', stage: 'inbox', status: 'backing-off' },
        { entry_id: 'inv_running', stage: 'running', status: 'running' },
        { entry_id: 'inv_missing', stage: 'inbox', status: 'backing-off' },
      ],
    );

    const result = await getInvocationIds.call(context, {
      filters: [
        {
          field: 'id',
          type: 'STRING_LIST',
          operation: 'IN',
          value: ['inv_running', 'inv_retry', 'inv_missing', 'inv_retry'],
        },
        {
          field: 'status',
          type: 'STRING',
          operation: 'EQUALS',
          value: 'backing-off',
        },
      ],
      pageSize: 1,
    });

    expect(result.invocationIds).toEqual(['inv_retry']);
    expect(result.hasMore).toBe(false);
  });

  it('intersects legacy status filters with action eligibility without a queue entry', async () => {
    const { context } = idQueries([
      rawInvocation('inv_new', { status: 'pending' }),
      rawInvocation('inv_done', {
        status: 'completed',
        completion_result: 'success',
      }),
      rawInvocation('inv_paused', { status: 'paused' }),
    ]);

    const result = await getInvocationIds.call(context, {
      filters: [
        {
          field: 'id',
          type: 'STRING_LIST',
          operation: 'IN',
          value: ['inv_new', 'inv_done', 'inv_paused'],
        },
        {
          field: 'status',
          type: 'STRING_LIST',
          operation: 'IN',
          value: ['pending', 'completed'],
        },
        {
          field: 'status',
          type: 'STRING',
          operation: 'NOT_EQUALS',
          value: 'completed',
        },
      ],
    });

    expect(result.invocationIds).toEqual(['inv_new']);
  });

  it('requires a matching queue entry for a stage filter', async () => {
    const { context, sql } = idQueries([rawInvocation('inv_1')]);

    const result = await getInvocationIds.call(context, {
      filters: [
        { field: 'id', type: 'STRING', operation: 'EQUALS', value: 'inv_1' },
        {
          field: 'stage',
          type: 'STRING',
          operation: 'EQUALS',
          value: 'paused',
        },
      ],
    });

    expect(result.invocationIds).toEqual([]);
    expect(sql[1]).toContain("AND v.stage = 'paused'");
  });

  it('pages explicit IDs by creation time and skips previously seen ties', async () => {
    const at = '2026-08-20T10:00:01.000Z';
    const { context, sql } = idQueries([
      rawInvocation('inv_later', { created_at: '2026-08-20T10:00:02Z' }),
      rawInvocation('inv_first', { created_at: '2026-08-20T10:00:00Z' }),
      rawInvocation('inv_tie1', { created_at: at }),
      rawInvocation('inv_tie2', { created_at: '2026-08-20T10:00:01Z' }),
    ]);
    const options: Parameters<typeof getInvocationIds>[0] = {
      filters: [
        {
          field: 'id',
          type: 'STRING_LIST',
          operation: 'IN',
          value: ['inv_later', 'inv_first', 'inv_tie1', 'inv_tie2'],
        },
        {
          field: 'created_at',
          type: 'DATE',
          operation: 'BEFORE',
          value: '2026-08-20T10:00:03Z',
        },
      ],
      pageSize: 2,
    };

    const first = await getInvocationIds.call(context, options);
    expect(first).toEqual({
      invocationIds: ['inv_first', 'inv_tie1'],
      hasMore: true,
      next: { value: at, ids: ['inv_tie1'] },
    });
    expect(sql[0]).toContain("AND i.created_at < '2026-08-20T10:00:03Z'");
    const last = await getInvocationIds.call(context, {
      ...options,
      after: first.next,
    });
    expect(last.invocationIds).toEqual(['inv_tie2', 'inv_later']);
    expect(last.hasMore).toBe(false);
  });

  it('selects unfinished invocations without status refinement', async () => {
    const sql: string[] = [];
    const context = {
      features: new Set<string>(),
      query(statement: string) {
        sql.push(statement.trim());
        return Promise.resolve({ rows: [] });
      },
    } as unknown as QueryContext;

    await getInvocationIds.call(context, {
      filters: [
        {
          field: 'status',
          type: 'STRING_LIST',
          operation: 'NOT_IN',
          value: ['completed'],
        },
        {
          field: 'target_handler_name',
          type: 'STRING',
          operation: 'EQUALS',
          value: 'run',
        },
      ],
      pageSize: 1000,
    });

    expect(sql).toHaveLength(1);
    expect(sql[0]).toContain('FROM sys_invocation_status ss');
    expect(sql[0]).toContain("ss.status != 'completed'");
    expect(sql[0]).toContain("ss.target_handler_name = 'run'");
    expect(sql[0]).not.toContain('completion_');
    expect(sql[0]).not.toContain('sys_vqueue_entry_status');
  });

  it('selects the batch page with the complete V2 candidate query', async () => {
    const sql: string[] = [];
    const context = {
      features: new Set(),
      query(statement: string) {
        sql.push(statement.trim());
        return Promise.resolve({ rows: [] });
      },
    } as unknown as QueryContext;

    const result = await getInvocationIds.call(context, {
      filters: [
        {
          field: 'vqueue_id',
          type: 'STRING',
          operation: 'EQUALS',
          value: 'vq_orders',
        },
        {
          field: 'stage',
          type: 'STRING',
          operation: 'EQUALS',
          value: 'inbox',
        },
      ],
      pageSize: 1000,
      after: { value: '2026-08-20T10:00:00.000Z', ids: [] },
    });

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              v.entry_id AS id,
              v.created_at AS created_at
            FROM sys_vqueues v
            WHERE v.id = 'vq_orders'
              AND v.stage = 'inbox'
              AND v.created_at >= '2026-08-20T10:00:00.000Z'
            ORDER BY v.created_at ASC NULLS LAST
            LIMIT 1000",
      ]
    `);
    expect(result).toEqual({
      invocationIds: [],
      hasMore: false,
      next: undefined,
    });
  });

  it('counts and selects the same inbox invocations of one Virtual Object', async () => {
    const sql: string[] = [];
    const context = {
      features: new Set(),
      query(statement: string) {
        sql.push(statement.trim());
        return Promise.resolve({ rows: [] });
      },
    } as unknown as QueryContext;
    const filters = [
      {
        field: 'target_service_name',
        type: 'STRING',
        operation: 'EQUALS',
        value: 'acme.Cart',
      },
      {
        field: 'target_service_key',
        type: 'STRING',
        operation: 'EQUALS',
        value: 'cart.1',
      },
      { field: 'scope', type: 'NULL', operation: 'IS' },
      {
        field: 'status',
        type: 'STRING_LIST',
        operation: 'IN',
        value: ['scheduled', 'new'],
      },
      {
        field: 'vqueue_id',
        type: 'STRING_LIST',
        operation: 'IN',
        value: ['vq_cart_1'],
      },
    ] satisfies InvocationFilterV2[];

    await summaryInvocationsV2.call(context, {
      filters,
      mode: { type: 'exact' },
      view: 'count',
    });
    await getInvocationIds.call(context, { filters });

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              COUNT(1) AS count
            FROM sys_invocation_status ss
            WHERE (ss.status = 'inboxed' OR ss.status = 'scheduled')
              AND ss.target_service_name = 'acme.Cart'
              AND ss.target_service_key = 'cart.1'
              AND ss.scope IS NULL
              AND ss.vqueue_id IN ('vq_cart_1')",
        "SELECT
              ss.id AS id,
              ss.created_at AS created_at
            FROM sys_invocation_status ss
            WHERE (ss.status = 'inboxed' OR ss.status = 'scheduled')
              AND ss.target_service_name = 'acme.Cart'
              AND ss.target_service_key = 'cart.1'
              AND ss.scope IS NULL
              AND ss.vqueue_id IN ('vq_cart_1')
            ORDER BY ss.created_at ASC NULLS LAST
            LIMIT 1000",
      ]
    `);
  });

  it('skips state mutations but pages past them', async () => {
    const sql: string[] = [];
    const context = {
      features: new Set(),
      query(statement: string) {
        sql.push(statement.trim());
        return Promise.resolve({
          rows: [
            { id: 'inv_1', created_at: '2026-08-20T10:00:00.000Z' },
            { id: 'mut_1', created_at: '2026-08-20T10:00:01.000Z' },
          ],
        });
      },
    } as unknown as QueryContext;

    const result = await getInvocationIds.call(context, {
      filters: [
        {
          field: 'vqueue_id',
          type: 'STRING',
          operation: 'EQUALS',
          value: 'vq_orders',
        },
      ],
      pageSize: 2,
    });

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              v.entry_id AS id,
              v.created_at AS created_at
            FROM sys_vqueues v
            WHERE v.id = 'vq_orders'
            ORDER BY v.created_at ASC NULLS LAST
            LIMIT 2",
      ]
    `);
    expect(result).toEqual({
      invocationIds: ['inv_1'],
      hasMore: true,
      next: { value: '2026-08-20T10:00:01.000Z', ids: ['mut_1'] },
    });
  });

  it('kills every invocation once when pages end inside a millisecond', async () => {
    let entries = [
      ['inv_1', '2026-08-20T10:00:00.500Z'],
      ['inv_2', '2026-08-20T10:00:00.900Z'],
      ['inv_3', '2026-08-20T10:00:00.900Z'],
      ['inv_4', '2026-08-20T10:00:01Z'],
      ['inv_5', '2026-08-20T10:00:01.500Z'],
      ['inv_6', '2026-08-20T10:00:01.700Z'],
    ].map(([id = '', created_at = '']) => ({ id, created_at }));
    const context = {
      features: new Set(),
      query(statement: string) {
        const [, operator, bound = ''] =
          statement.match(/created_at (>=?) '([^']+)'/) ?? [];
        const limit = Number(statement.match(/LIMIT (\d+)/)?.[1]);
        return Promise.resolve({
          rows: entries
            .filter(({ created_at }) => {
              const time = Date.parse(created_at);
              const boundTime = Date.parse(bound);
              return operator === '>'
                ? time > boundTime
                : !operator || time >= boundTime;
            })
            .slice(0, limit),
        });
      },
    } as unknown as QueryContext;

    const killed: string[] = [];
    let page: Awaited<ReturnType<typeof getInvocationIds>> | undefined;
    do {
      page = await getInvocationIds.call(context, {
        filters: [
          {
            field: 'vqueue_id',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'vq_orders',
          },
        ],
        pageSize: 2,
        after: page?.next,
      });
      const pageIds = new Set(page.invocationIds);
      killed.push(...pageIds);
      entries = entries.filter(({ id }) => !pageIds.has(id));
    } while (page.hasMore && page.next);

    expect(killed).toEqual([
      'inv_1',
      'inv_2',
      'inv_3',
      'inv_4',
      'inv_5',
      'inv_6',
    ]);
    expect(entries).toEqual([]);
  });

  it('pages through every candidate when the live semi-join reaches its bound', async () => {
    const at = (ms: number) =>
      new Date(Date.UTC(2026, 7, 20, 10) + ms).toISOString();
    const running = (from: number, to: number) =>
      Array.from({ length: to - from + 1 }, (_, index) => ({
        id: `inv_r${from + index}`,
        created_at: at(from + index),
        status: 'running',
      }));
    let entries = [
      ...running(0, 599),
      { id: 'inv_m1', created_at: at(600), status: 'backing-off' },
      ...running(601, 1200),
      { id: 'inv_m2', created_at: at(1300), status: 'backing-off' },
    ];
    const context = {
      features: new Set(),
      query(statement: string, id: string) {
        if (id === 'invocations-v2/candidate-invocation-count') {
          return Promise.resolve({ rows: [{ invocation_count: 100001 }] });
        }
        if (id === 'invocations-v2/candidates-from-vqueues') {
          return Promise.resolve({ rows: [] });
        }
        if (id !== 'invocations-v2/best-effort-candidates') {
          return Promise.resolve({
            rows: entries
              .filter((entry) => statement.includes(`'${entry.id}'`))
              .map((entry) => ({
                entry_id: entry.id,
                stage: 'inbox',
                status: entry.status,
              })),
          });
        }
        const bound = statement.match(/created_at >= '([^']+)'/)?.[1];
        const limit = Number(statement.match(/LIMIT (\d+)/)?.[1]);
        return Promise.resolve({
          rows: entries
            .filter(({ created_at }) => !bound || created_at >= bound)
            .slice(0, limit)
            .map(({ id, created_at }) => ({
              id,
              created_at,
              raw_status: 'invoked',
            })),
        });
      },
    } as unknown as QueryContext;

    const pages: string[][] = [];
    let page: Awaited<ReturnType<typeof getInvocationIds>> | undefined;
    do {
      page = await getInvocationIds.call(context, {
        filters: [
          {
            field: 'status',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'backing-off',
          },
          {
            field: 'target_handler_name',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'run',
          },
        ],
        pageSize: 1,
        after: page?.next,
      });
      const pageIds = new Set(page.invocationIds);
      pages.push(page.invocationIds);
      entries = entries.filter(({ id }) => !pageIds.has(id));
    } while (page.hasMore && page.next);

    expect(pages).toEqual([[], ['inv_m1'], ['inv_m2'], []]);
  });

  it('reads a page of live invocations of a handler from entries', async () => {
    const sql: string[] = [];
    const context = {
      features: new Set(),
      query(statement: string, id: string) {
        sql.push(statement.trim());
        return Promise.resolve({
          rows:
            id === 'invocations-v2/candidate-invocation-count'
              ? [{ invocation_count: 1000 }]
              : Array.from({ length: 1000 }, (_, index) => ({
                  id: `inv_${index}`,
                  created_at: `2026-08-20T10:${String(Math.floor(index / 60)).padStart(2, '0')}:${String(index % 60).padStart(2, '0')}.000Z`,
                })),
        });
      },
    } as unknown as QueryContext;

    const result = await getInvocationIds.call(context, {
      filters: [
        {
          field: 'status',
          type: 'STRING',
          operation: 'EQUALS',
          value: 'backing-off',
        },
        {
          field: 'target_handler_name',
          type: 'STRING',
          operation: 'EQUALS',
          value: 'run',
        },
      ],
      pageSize: 1000,
    });

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              v.entry_id AS id,
              v.created_at AS created_at
            FROM sys_vqueues v
            WHERE v.stage = 'inbox'
              AND (v.stage = 'inbox' AND v.status IN ('backing-off'))
              AND v.entry_id IN (
                SELECT ss.id
                FROM sys_invocation_status ss
                WHERE ss.target_handler_name = 'run'
                  AND ss.status IN ('invoked')
                LIMIT 100000
              )
            ORDER BY v.created_at ASC NULLS LAST
            LIMIT 1000",
        "SELECT
              COUNT(1) AS invocation_count
            FROM (
              SELECT ss.id
              FROM sys_invocation_status ss
              WHERE ss.target_handler_name = 'run'
                AND ss.status IN ('invoked')
              LIMIT 100001
            ) limited_invocations",
      ]
    `);
    expect(result.invocationIds).toHaveLength(1000);
  });

  it('selects live invocations from entries and finished ones from invocation status', async () => {
    const sql: string[] = [];
    const context = {
      features: new Set(),
      query(statement: string) {
        sql.push(statement.trim());
        return Promise.resolve({ rows: [] });
      },
    } as unknown as QueryContext;

    await getInvocationIds.call(context, {
      filters: [
        {
          field: 'status',
          type: 'STRING_LIST',
          operation: 'IN',
          value: ['backing-off', 'failed'],
        },
        {
          field: 'target_handler_name',
          type: 'STRING',
          operation: 'EQUALS',
          value: 'run',
        },
      ],
      pageSize: 1000,
    });

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              v.entry_id AS id,
              v.created_at AS created_at
            FROM sys_vqueues v
            WHERE v.stage = 'inbox'
              AND (v.stage = 'inbox' AND v.status IN ('backing-off'))
              AND v.entry_id IN (
                SELECT ss.id
                FROM sys_invocation_status ss
                WHERE ss.target_handler_name = 'run'
                  AND ss.status IN ('invoked')
                LIMIT 100000
              )
            ORDER BY v.created_at ASC NULLS LAST
            LIMIT 1000",
        "SELECT
              COUNT(1) AS invocation_count
            FROM (
              SELECT ss.id
              FROM sys_invocation_status ss
              WHERE ss.target_handler_name = 'run'
                AND ss.status IN ('invoked')
              LIMIT 100001
            ) limited_invocations",
        "SELECT
              ss.id AS id,
              ss.created_at AS created_at
            FROM sys_invocation_status ss
            WHERE (ss.status = 'completed' AND ss.completion_result = 'failure' AND COALESCE(LOWER(ss.completion_failure), '') NOT IN ('[409] killed', '[409] canceled', '[409] cancelled'))
              AND ss.target_handler_name = 'run'
            ORDER BY ss.created_at ASC NULLS LAST
            LIMIT 1000",
      ]
    `);
  });
});
