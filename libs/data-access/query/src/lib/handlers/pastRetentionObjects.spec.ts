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

const WITHOUT_VQUEUE = `AND NOT EXISTS (
        SELECT 1
        FROM sys_vqueue_meta
        WHERE sys_vqueue_meta.service_name IN ('acme.Cart', 'Orders')
          AND sys_vqueue_meta.lock_name = concat(state.service_name, '/', state.service_key)
          AND (sys_vqueue_meta.scope IS NOT DISTINCT FROM state.scope)
      )`;

describe('listPastRetentionObjects', () => {
  it('lists the objects that have state but no VQueue', async () => {
    const { context, query } = createContext([
      { service_name: 'acme.Cart', service_key: 'a/b', scope: null },
      { service_name: 'acme.Cart', service_key: 'a/b', scope: 'eu' },
    ]);

    const response = await listPastRetentionObjects.call(context, {
      services: ['acme.Cart', 'Orders'],
      filters: [
        { field: 'key', type: 'STRING', operation: 'CONTAINS', value: 'a' },
      ],
    });

    expect(query.mock.calls.map(([sql]) => sql)).toEqual([
      `SELECT DISTINCT service_name, service_key, scope
    FROM state
    WHERE service_name IN ('acme.Cart', 'Orders')
      AND service_key ILIKE '%a%'
      ${WITHOUT_VQUEUE}
    ORDER BY service_name ASC, service_key ASC, scope ASC NULLS FIRST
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

    const matchingState = (condition: string) => `AND EXISTS (
        SELECT 1
        FROM state AS matching_state
        WHERE matching_state.service_name IN ('acme.Cart', 'Orders')
          AND matching_state.service_name = state.service_name
          AND matching_state.service_key = state.service_key
          AND (matching_state.scope IS NOT DISTINCT FROM state.scope)
          AND ${condition}
      )`;
    expect(query.mock.calls.map(([sql]) => sql)).toEqual([
      `SELECT DISTINCT service_name, service_key, scope
    FROM state
    WHERE service_name IN ('acme.Cart', 'Orders')
      ${WITHOUT_VQUEUE}
      ${matchingState(`matching_state.key = 'status'
          AND matching_state.value_utf8 NOT IN ('open', '"open"')`)}
      ${matchingState(`matching_state.key = 'note'
          AND matching_state.value_utf8 NOT ILIKE '%50\\%%'`)}
    ORDER BY service_name ASC, service_key ASC, scope ASC NULLS FIRST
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

    expect(query.mock.calls[0]?.[0]).toContain(
      `AND (service_name > 'Cart' OR (service_name = 'Cart' AND (service_key > 'o''1' OR (service_key = 'o''1' AND ${afterScope}))))`,
    );
  });

  it('returns a cursor only when there is a next page', async () => {
    const rows = Array.from({ length: 251 }, (_, index) => ({
      service_name: 'Cart',
      service_key: String(index),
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
    SELECT DISTINCT service_name, service_key, scope
    FROM state
    WHERE service_name IN ('acme.Cart', 'Orders')
      ${WITHOUT_VQUEUE}
    )`,
    ]);
    expect(await response.json()).toEqual({ total: 20_000 });
  });
});
