import { describe, expect, it } from 'vitest';
import { getInvocationIds } from './getInvocationIds.js';
import type { QueryContext } from './shared.js';

describe('getInvocationIds SQL', () => {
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

  it('moves past full reads without matching invocations', async () => {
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

  it('refines a 1000-invocation batch page in groups of 500', async () => {
    const sql: string[] = [];
    const context = {
      features: new Set(),
      query(statement: string, id: string) {
        sql.push(statement.trim());
        if (id === 'invocations-v2/best-effort-candidates') {
          return Promise.resolve({
            rows: Array.from({ length: 1000 }, (_, index) => ({
              id: `inv_${index}`,
              created_at: `2026-08-20T10:${String(Math.floor(index / 60)).padStart(2, '0')}:${String(index % 60).padStart(2, '0')}.000Z`,
              raw_status: 'invoked',
            })),
          });
        }
        const ids = [...statement.matchAll(/'inv_(\d+)'/g)].map(
          ([, index]) => `inv_${index}`,
        );
        return Promise.resolve({
          rows: ids.map((entry_id) => ({
            entry_id,
            stage: 'inbox',
            status: 'backing-off',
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

    const candidateStatusSql = (start: number) => `SELECT
        v.entry_id,
        v.stage,
        v.status
      FROM sys_vqueue_entry_status v
      WHERE v.entry_id IN (${Array.from(
        { length: 500 },
        (_, index) => `'inv_${start + index}'`,
      ).join(', ')})`;
    expect(sql).toEqual([
      `SELECT
        ss.id AS id,
        ss.created_at AS created_at
      FROM sys_invocation_status ss
      WHERE ss.status IN ('invoked')
        AND ss.target_handler_name = 'run'
      ORDER BY ss.created_at ASC NULLS LAST
      LIMIT 1000`,
      candidateStatusSql(0),
      candidateStatusSql(500),
    ]);
    expect(result.invocationIds).toHaveLength(1000);
  });

  it('retains completion fields for a terminal stored-status fallback', async () => {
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
              ss.id AS id,
              ss.created_at AS created_at,
              ss.status AS raw_status,
              ss.completion_result,
              ss.completion_failure
            FROM sys_invocation_status ss
            WHERE ss.status IN ('invoked', 'completed')
              AND ss.target_handler_name = 'run'
            ORDER BY ss.created_at ASC NULLS LAST
            LIMIT 1000",
      ]
    `);
  });
});
