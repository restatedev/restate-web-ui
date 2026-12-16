import { describe, expect, it, vi } from 'vitest';
import {
  countPastRetentionObjects,
  listPastRetentionObjects,
} from './pastRetentionObjects.js';
import type { QueryContext } from './shared.js';

function createContext(rows: Record<string, unknown>[] = []) {
  const query = vi.fn(async (_sql: string) => ({ rows }));
  return { context: { query } as unknown as QueryContext, query };
}

const pastRetention = (
  stateConditions: string[] = [''],
  filters: { lock?: string; state?: string } = {},
) => `SELECT lock_name, scope
    FROM (
      SELECT lock_name, scope, 1 AS source
      FROM sys_vqueue_meta
      WHERE service_name IN ('acme.Cart', 'Orders')
        AND lock_name IS NOT NULL
        AND num_inbox + num_running + num_suspended + num_paused + num_finished > 0${filters.lock ?? ''}
      ${stateConditions
        .map(
          (condition, index) => `UNION ALL
      SELECT concat(service_name, '/', service_key) AS lock_name, scope, ${2 ** (index + 1)} AS source
      FROM state
      WHERE service_name IN ('acme.Cart', 'Orders')${condition}${filters.state ?? ''}`,
        )
        .join('\n      ')}
    )
    GROUP BY lock_name, scope
    HAVING BIT_OR(source) = ${stateConditions.length === 2 ? 6 : 2}`;

describe('listPastRetentionObjects', () => {
  it('lists the objects that have state but no VQueue', async () => {
    const { context, query } = createContext([
      { lock_name: 'acme.Cart/a/b', scope: null },
      { lock_name: 'acme.Cart/a/b', scope: 'eu' },
    ]);

    const response = await listPastRetentionObjects.call(context, {
      services: ['acme.Cart', 'Orders'],
      filters: [
        { field: 'key', type: 'STRING', operation: 'CONTAINS', value: 'a' },
      ],
    });

    expect(query.mock.calls.map(([sql]) => sql)).toEqual([
      `${pastRetention([''], {
        lock: "\n      AND SUBSTR(lock_name, STRPOS(lock_name, '/') + 1) ILIKE '%a%'",
        state: "\n      AND service_key ILIKE '%a%'",
      })}
    ORDER BY lock_name ASC, scope ASC NULLS FIRST
    LIMIT 251`,
    ]);
    expect(await response.json()).toEqual({
      objects: [
        { service: 'acme.Cart', key: 'a/b' },
        { service: 'acme.Cart', key: 'a/b', scope: 'eu' },
      ],
    });
  });

  it('keeps the objects whose values match every state filter', async () => {
    const { context, query } = createContext();

    await listPastRetentionObjects.call(context, {
      services: ['acme.Cart', 'Orders'],
      stateFilters: [
        {
          field: 'status',
          type: 'STRING',
          operation: 'NOT_EQUALS',
          value: 'open',
        },
        {
          field: 'note',
          type: 'STRING',
          operation: 'NOT_CONTAINS',
          value: '50%',
        },
      ],
    });

    expect(query.mock.calls.map(([sql]) => sql)).toEqual([
      `${pastRetention([
        `
        AND key = 'status' AND (value_utf8 NOT IN ('open', '"open"') OR value_utf8 IS NULL)`,
        `
        AND key = 'note' AND (value_utf8 NOT ILIKE '%50\\%%' OR value_utf8 IS NULL)`,
      ])}
    ORDER BY lock_name ASC, scope ASC NULLS FIRST
    LIMIT 251`,
    ]);
  });

  it.each([
    [{ service: 'Cart', key: "o'1" }, 'scope IS NOT NULL'],
    [{ service: 'Cart', key: "o'1", scope: 'eu' }, "scope > 'eu'"],
  ])('continues after the cursor %o', async (cursor, afterScope) => {
    const { context, query } = createContext();

    await listPastRetentionObjects.call(context, {
      services: ['Cart'],
      cursor,
    });

    const sql = query.mock.calls[0]?.[0];
    for (const lockName of [
      'lock_name',
      "concat(service_name, '/', service_key)",
    ]) {
      expect(sql).toContain(
        `AND (${lockName} > 'Cart/o''1' OR (${lockName} = 'Cart/o''1' AND ${afterScope}))`,
      );
    }
  });

  it('returns a cursor only when there is a next page', async () => {
    const rows = Array.from({ length: 251 }, (_, index) => ({
      lock_name: `Cart/${index}`,
      scope: null,
    }));
    const list = async (found: typeof rows) =>
      (
        await listPastRetentionObjects.call(createContext(found).context, {
          services: ['Cart'],
        })
      ).json();

    const full = await list(rows);
    expect(full.objects).toHaveLength(250);
    expect(full.nextCursor).toEqual({ service: 'Cart', key: '249' });
    expect(await list(rows.slice(0, 250))).not.toHaveProperty('nextCursor');
  });

  it('sends no query without services and rejects unknown operations', async () => {
    const { context, query } = createContext();

    const empty = await listPastRetentionObjects.call(context, {
      services: [],
    });
    const rejected = await listPastRetentionObjects.call(context, {
      services: ['Cart'],
      stateFilters: [
        { field: 'total', type: 'NUMBER', operation: 'GREATER_THAN', value: 1 },
      ],
    });

    expect(await empty.json()).toEqual({ objects: [] });
    expect(rejected.status).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });
});

describe('countPastRetentionObjects', () => {
  it('counts the same objects', async () => {
    const { context, query } = createContext([{ total: 20_000 }]);

    const response = await countPastRetentionObjects.call(context, {
      services: ['acme.Cart', 'Orders'],
    });

    expect(query.mock.calls.map(([sql]) => sql)).toEqual([
      `SELECT COUNT(*) AS total
    FROM (
    ${pastRetention()}
    )`,
    ]);
    expect(await response.json()).toEqual({ total: 20_000 });
  });
});
