import { describe, expect, it, vi } from 'vitest';
import { listObjectsWithState } from './listObjectsWithState.js';
import type { QueryContext } from './shared.js';

function createContext(
  stateRows: Record<string, unknown>[],
  vqueueRows: Record<string, unknown>[] = [],
) {
  const query = vi.fn(async (_sql: string, id: string) => ({
    rows: id === 'state/objects-of-services' ? stateRows : vqueueRows,
  }));
  return { context: { query } as unknown as QueryContext, query };
}

describe('listObjectsWithState', () => {
  it('tells which objects with state have a VQueue', async () => {
    const { context, query } = createContext(
      [
        { service_name: 'acme.Cart', service_key: 'a/b', scope: null },
        { service_name: 'acme.Cart', service_key: 'a/b', scope: 'eu' },
      ],
      [{ service_name: 'acme.Cart', lock_name: 'acme.Cart/a/b', scope: 'eu' }],
    );

    const response = await listObjectsWithState.call(context, {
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
    LIMIT 1001`,
      `SELECT DISTINCT service_name, lock_name, scope
    FROM sys_vqueue_meta
    WHERE service_name IN ('acme.Cart', 'Orders')
      AND ((scope IS NULL AND lock_name IN ('acme.Cart/a/b')) OR (scope = 'eu' AND lock_name IN ('acme.Cart/a/b')))`,
    ]);
    expect(await response.json()).toEqual({
      objects: [
        { service: 'acme.Cart', key: 'a/b', hasVqueue: false },
        { service: 'acme.Cart', key: 'a/b', scope: 'eu', hasVqueue: true },
      ],
      truncated: false,
    });
  });

  it('keeps the objects whose values match every state filter', async () => {
    const { context, query } = createContext([]);

    const response = await listObjectsWithState.call(context, {
      services: ['Cart'],
      stateFilters: [
        {
          field: 'status',
          type: 'STRING',
          operation: 'EQUALS',
          value: "won't pay",
        },
        {
          field: 'items',
          type: 'STRING',
          operation: 'NOT_CONTAINS',
          value: 'a_b',
        },
      ],
    });

    expect(query.mock.calls.map(([sql]) => sql)).toEqual([
      `SELECT DISTINCT service_name, service_key, scope
    FROM state
    WHERE service_name IN ('Cart')
      AND key = 'status'
      AND value_utf8 IN ('won''t pay', '"won''t pay"')
    INTERSECT
    SELECT DISTINCT service_name, service_key, scope
    FROM state
    WHERE service_name IN ('Cart')
      AND key = 'items'
      AND value_utf8 NOT ILIKE '%a\\_b%'
    LIMIT 1001`,
    ]);
    expect(await response.json()).toEqual({ objects: [], truncated: false });
  });

  it('says when more objects exist', async () => {
    const { context } = createContext(
      Array.from({ length: 1_001 }, (_, index) => ({
        service_name: 'Cart',
        service_key: String(index),
        scope: null,
      })),
    );

    const response = await listObjectsWithState.call(context, {
      services: ['Cart'],
    });
    const { objects, truncated } = await response.json();

    expect(objects).toHaveLength(1_000);
    expect(truncated).toBe(true);
  });

  it('rejects an operation that state values do not support', async () => {
    const { context, query } = createContext([]);
    const response = await listObjectsWithState.call(context, {
      services: ['Cart'],
      stateFilters: [
        {
          field: 'total',
          type: 'NUMBER',
          operation: 'GREATER_THAN',
          value: 1,
        },
      ],
    });

    expect([response.status, await response.text()]).toEqual([
      400,
      'Unsupported state filter operation for total: GREATER_THAN',
    ]);
    expect(query).not.toHaveBeenCalled();
  });
});
