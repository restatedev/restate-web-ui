import { describe, expect, it, vi } from 'vitest';
import { listUserLimits } from './listUserLimits.js';
import type { QueryContext } from './shared.js';

const counter = {
  scope: 'tenant',
  l1: 'checkout',
  l2: null,
  level: '1',
  usage: 3,
  concurrency_limit: 5,
  rule_pattern: 'tenant/*',
  available: 2,
  num_waiters: 1,
};

function querySql(query: ReturnType<typeof vi.fn>) {
  return query.mock.calls.map(([sql]) => sql);
}

describe('listUserLimits', () => {
  it.each(['ASC', 'DESC'] as const)(
    'continues in %s counter order across nullable key levels',
    async (order) => {
      const query = vi
        .fn()
        .mockResolvedValueOnce({
          rows: [counter, { ...counter, l2: 'fast', level: '2' }],
        })
        .mockResolvedValueOnce({ rows: [] });
      const context = { query } as unknown as QueryContext;
      const sort = { field: 'counter', order } as const;
      const first = await listUserLimits.call(context, { sort, limit: 1 });
      const { next } = await first.json();
      expect(next).toEqual({
        scope: 'tenant',
        l1: 'checkout',
        l2: null,
        level: '1',
      });
      const response = await listUserLimits.call(context, {
        sort,
        after: next,
        rulePattern: "tenant's/*",
        limit: 1,
      });
      const op = order === 'ASC' ? '>' : '<';
      expect(querySql(query)[1])
        .toContain(`WHERE rule_pattern = 'tenant''s/*' AND ((scope ${op} 'tenant') OR (scope = 'tenant' AND l1 ${op} 'checkout') OR (scope = 'tenant' AND l1 = 'checkout' AND l2 IS NOT NULL) OR (scope = 'tenant' AND l1 = 'checkout' AND l2 IS NULL AND level ${op} '1'))
    ORDER BY scope ${order} NULLS FIRST, l1 ${order} NULLS FIRST, l2 ${order} NULLS FIRST, level ${order} NULLS FIRST
    LIMIT 2`);
      expect(await response.json()).toEqual({ limits: [], hasMore: false });
    },
  );

  it('does not continue on a mutable counter ordering', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [counter, counter] });
    const context = { query } as unknown as QueryContext;
    const first = await listUserLimits.call(context, { limit: 1 });
    expect(await first.json()).toEqual({ limits: [counter], hasMore: true });
    const more = await listUserLimits.call(context, {
      after: counter,
      sort: { field: 'waiting', order: 'ASC' },
    });
    expect(more.status).toBe(400);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('bounds the global counter list', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [counter] });
    const context = { query } as unknown as QueryContext;

    const response = await listUserLimits.call(context);

    expect(querySql(query)).toMatchInlineSnapshot(`
      [
        "SELECT scope, l1, l2, level, usage, concurrency_limit, rule_pattern, available, num_waiters
          FROM sys_user_limits
          WHERE rule_pattern IS NOT NULL
          ORDER BY COALESCE(num_waiters, 0) DESC, (concurrency_limit IS NULL) ASC, COALESCE(CAST(usage AS DOUBLE) / concurrency_limit, 0) DESC, COALESCE(rule_pattern, '') ASC, scope ASC, COALESCE(l1, '') ASC, COALESCE(l2, '') ASC
          LIMIT 1001",
      ]
    `);
    expect(await response.json()).toEqual({
      limits: [counter],
      hasMore: false,
    });
  });

  it('includes unlimited counters only when requested', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const context = { query } as unknown as QueryContext;

    await listUserLimits.call(context, { includeUnlimited: true });

    expect(querySql(query)).toMatchInlineSnapshot(`
      [
        "SELECT scope, l1, l2, level, usage, concurrency_limit, rule_pattern, available, num_waiters
          FROM sys_user_limits
          ORDER BY COALESCE(num_waiters, 0) DESC, (concurrency_limit IS NULL) ASC, COALESCE(CAST(usage AS DOUBLE) / concurrency_limit, 0) DESC, COALESCE(rule_pattern, '') ASC, scope ASC, COALESCE(l1, '') ASC, COALESCE(l2, '') ASC
          LIMIT 1001",
      ]
    `);
  });

  it('filters counters by an exact rule pattern', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const context = { query } as unknown as QueryContext;

    await listUserLimits.call(context, {
      includeUnlimited: true,
      rulePattern: "tenant's/*",
    });

    expect(querySql(query)).toMatchInlineSnapshot(`
      [
        "SELECT scope, l1, l2, level, usage, concurrency_limit, rule_pattern, available, num_waiters
          FROM sys_user_limits
          WHERE rule_pattern = 'tenant''s/*'
          ORDER BY COALESCE(num_waiters, 0) DESC, (concurrency_limit IS NULL) ASC, COALESCE(CAST(usage AS DOUBLE) / concurrency_limit, 0) DESC, COALESCE(rule_pattern, '') ASC, scope ASC, COALESCE(l1, '') ASC, COALESCE(l2, '') ASC
          LIMIT 1001",
      ]
    `);
  });

  it('sorts usage by utilization and ranks unlimited counters last', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const context = { query } as unknown as QueryContext;

    await listUserLimits.call(context, {
      sort: { field: 'usage', order: 'DESC' },
    });

    expect(querySql(query)).toMatchInlineSnapshot(`
      [
        "SELECT scope, l1, l2, level, usage, concurrency_limit, rule_pattern, available, num_waiters
          FROM sys_user_limits
          WHERE rule_pattern IS NOT NULL
          ORDER BY (concurrency_limit IS NULL) ASC, COALESCE(CAST(usage AS DOUBLE) / concurrency_limit, 0) DESC, COALESCE(num_waiters, 0) DESC, COALESCE(rule_pattern, '') ASC, scope ASC, COALESCE(l1, '') ASC, COALESCE(l2, '') ASC
          LIMIT 1001",
      ]
    `);
  });

  it('sorts waiting first, then usage and rule pattern', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const context = { query } as unknown as QueryContext;

    await listUserLimits.call(context, {
      sort: { field: 'waiting', order: 'ASC' },
    });

    expect(querySql(query)).toMatchInlineSnapshot(`
      [
        "SELECT scope, l1, l2, level, usage, concurrency_limit, rule_pattern, available, num_waiters
          FROM sys_user_limits
          WHERE rule_pattern IS NOT NULL
          ORDER BY COALESCE(num_waiters, 0) ASC, (concurrency_limit IS NULL) ASC, COALESCE(CAST(usage AS DOUBLE) / concurrency_limit, 0) DESC, COALESCE(rule_pattern, '') ASC, scope ASC, COALESCE(l1, '') ASC, COALESCE(l2, '') ASC
          LIMIT 1001",
      ]
    `);
  });

  it('sorts by rule pattern', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const context = { query } as unknown as QueryContext;

    await listUserLimits.call(context, {
      sort: { field: 'pattern', order: 'ASC' },
    });

    expect(querySql(query)).toMatchInlineSnapshot(`
      [
        "SELECT scope, l1, l2, level, usage, concurrency_limit, rule_pattern, available, num_waiters
          FROM sys_user_limits
          WHERE rule_pattern IS NOT NULL
          ORDER BY COALESCE(rule_pattern, '') ASC, COALESCE(num_waiters, 0) DESC, (concurrency_limit IS NULL) ASC, COALESCE(CAST(usage AS DOUBLE) / concurrency_limit, 0) DESC, scope ASC, COALESCE(l1, '') ASC, COALESCE(l2, '') ASC
          LIMIT 1001",
      ]
    `);
  });

  it('rejects unsupported sort fields', async () => {
    const query = vi.fn();
    const context = { query } as unknown as QueryContext;

    const response = await listUserLimits.call(context, {
      sort: { field: 'limit', order: 'ASC' },
    } as never);

    expect(response.status).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });

  it('pushes search into the bounded server query', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const context = { query } as unknown as QueryContext;

    await listUserLimits.call(context, { search: "Tenant's checkout" });

    expect(querySql(query)).toMatchInlineSnapshot(`
      [
        "SELECT scope, l1, l2, level, usage, concurrency_limit, rule_pattern, available, num_waiters
          FROM sys_user_limits
          WHERE rule_pattern IS NOT NULL AND (
          scope ILIKE '%Tenant''s checkout%'
          OR l1 ILIKE '%Tenant''s checkout%'
          OR l2 ILIKE '%Tenant''s checkout%'
        )
          ORDER BY COALESCE(num_waiters, 0) DESC, (concurrency_limit IS NULL) ASC, COALESCE(CAST(usage AS DOUBLE) / concurrency_limit, 0) DESC, COALESCE(rule_pattern, '') ASC, scope ASC, COALESCE(l1, '') ASC, COALESCE(l2, '') ASC
          LIMIT 1001",
      ]
    `);
  });

  it('splits hierarchical searches into positional filters', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const context = { query } as unknown as QueryContext;

    await listUserLimits.call(context, {
      search: 'Tenant / Checkout / Priority',
    });

    expect(querySql(query)).toMatchInlineSnapshot(`
      [
        "SELECT scope, l1, l2, level, usage, concurrency_limit, rule_pattern, available, num_waiters
          FROM sys_user_limits
          WHERE rule_pattern IS NOT NULL AND (
          scope ILIKE '%Tenant%'
          AND l1 ILIKE '%Checkout%'
          AND l2 ILIKE '%Priority%'
        )
          ORDER BY COALESCE(num_waiters, 0) DESC, (concurrency_limit IS NULL) ASC, COALESCE(CAST(usage AS DOUBLE) / concurrency_limit, 0) DESC, COALESCE(rule_pattern, '') ASC, scope ASC, COALESCE(l1, '') ASC, COALESCE(l2, '') ASC
          LIMIT 1001",
      ]
    `);
  });

  it('pushes structured scope and whole limit-key filters into the query', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const context = { query } as unknown as QueryContext;

    await listUserLimits.call(context, {
      filters: [
        {
          field: 'scope',
          type: 'STRING',
          operation: 'CONTAINS',
          value: "Tenant's",
        },
        {
          field: 'limitKey',
          type: 'STRING',
          operation: 'EQUALS',
          value: 'Checkout/Priority',
        },
      ],
    });

    expect(querySql(query)).toMatchInlineSnapshot(`
      [
        "SELECT scope, l1, l2, level, usage, concurrency_limit, rule_pattern, available, num_waiters
          FROM sys_user_limits
          WHERE rule_pattern IS NOT NULL AND scope ILIKE '%Tenant''s%' AND (l1 = 'Checkout' AND l2 = 'Priority')
          ORDER BY COALESCE(num_waiters, 0) DESC, (concurrency_limit IS NULL) ASC, COALESCE(CAST(usage AS DOUBLE) / concurrency_limit, 0) DESC, COALESCE(rule_pattern, '') ASC, scope ASC, COALESCE(l1, '') ASC, COALESCE(l2, '') ASC
          LIMIT 1001",
      ]
    `);
  });

  it('matches a one-segment whole limit key without an L2 value', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const context = { query } as unknown as QueryContext;

    await listUserLimits.call(context, {
      filters: [
        {
          field: 'limitKey',
          type: 'STRING',
          operation: 'EQUALS',
          value: 'Checkout',
        },
      ],
    });

    expect(querySql(query)).toMatchInlineSnapshot(`
      [
        "SELECT scope, l1, l2, level, usage, concurrency_limit, rule_pattern, available, num_waiters
          FROM sys_user_limits
          WHERE rule_pattern IS NOT NULL AND (l1 = 'Checkout' AND l2 IS NULL)
          ORDER BY COALESCE(num_waiters, 0) DESC, (concurrency_limit IS NULL) ASC, COALESCE(CAST(usage AS DOUBLE) / concurrency_limit, 0) DESC, COALESCE(rule_pattern, '') ASC, scope ASC, COALESCE(l1, '') ASC, COALESCE(l2, '') ASC
          LIMIT 1001",
      ]
    `);
  });

  it('supports literal contains for an assembled limit key', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const context = { query } as unknown as QueryContext;

    await listUserLimits.call(context, {
      filters: [
        {
          field: 'limitKey',
          type: 'STRING',
          operation: 'CONTAINS',
          value: 'out/pri',
        },
      ],
    });

    expect(querySql(query)).toMatchInlineSnapshot(`
      [
        "SELECT scope, l1, l2, level, usage, concurrency_limit, rule_pattern, available, num_waiters
          FROM sys_user_limits
          WHERE rule_pattern IS NOT NULL AND CONCAT_WS('/', l1, l2) ILIKE '%out/pri%'
          ORDER BY COALESCE(num_waiters, 0) DESC, (concurrency_limit IS NULL) ASC, COALESCE(CAST(usage AS DOUBLE) / concurrency_limit, 0) DESC, COALESCE(rule_pattern, '') ASC, scope ASC, COALESCE(l1, '') ASC, COALESCE(l2, '') ASC
          LIMIT 1001",
      ]
    `);
  });

  it('rejects unsupported structured filters', async () => {
    const query = vi.fn();
    const context = { query } as unknown as QueryContext;

    const response = await listUserLimits.call(context, {
      filters: [
        {
          field: 'l1',
          type: 'STRING',
          operation: 'CONTAINS',
          value: 'checkout',
        },
      ],
    } as never);

    expect(response.status).toBe(400);
    expect(await response.text()).toBe(
      'Unsupported filter for l1: unsupported STRING operation CONTAINS',
    );
    expect(query).not.toHaveBeenCalled();
  });

  it('reports when the bounded result has more counters', async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [counter, { ...counter, l1: 'payments' }],
    });
    const context = { query } as unknown as QueryContext;

    const response = await listUserLimits.call(context, { limit: 1 });
    const body = await response.json();

    expect(querySql(query)).toMatchInlineSnapshot(`
      [
        "SELECT scope, l1, l2, level, usage, concurrency_limit, rule_pattern, available, num_waiters
          FROM sys_user_limits
          WHERE rule_pattern IS NOT NULL
          ORDER BY COALESCE(num_waiters, 0) DESC, (concurrency_limit IS NULL) ASC, COALESCE(CAST(usage AS DOUBLE) / concurrency_limit, 0) DESC, COALESCE(rule_pattern, '') ASC, scope ASC, COALESCE(l1, '') ASC, COALESCE(l2, '') ASC
          LIMIT 2",
      ]
    `);
    expect(body.limits).toEqual([counter]);
    expect(body.hasMore).toBe(true);
  });
});
