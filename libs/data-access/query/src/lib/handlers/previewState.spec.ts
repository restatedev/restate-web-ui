import { describe, expect, it, vi } from 'vitest';
import { previewState } from './previewState.js';
import type { QueryContext } from './shared.js';

function createContext(rows: Record<string, unknown>[]) {
  const query = vi.fn(async (sql: string) => ({
    rows: sql.includes('scope IS NULL') ? rows : [],
  }));
  return { context: { query } as unknown as QueryContext, query };
}

describe('previewState', () => {
  it('previews objects of several services, scoped ones in a query of their own', async () => {
    const { context, query } = createContext([
      {
        service_name: 'acme.Cart',
        service_key: '1',
        scope: null,
        key: 'status',
        value_length: 6,
        value: '226f6b22',
        num_keys: 2,
        total_length: 5_006,
      },
      {
        service_name: 'acme.Cart',
        service_key: '1',
        scope: null,
        key: 'items',
        value_length: 5_000,
        value: null,
        num_keys: 2,
        total_length: 5_006,
      },
    ]);

    const response = await previewState.call(context, {
      objects: [
        { service: 'acme.Cart', key: '1' },
        { service: 'acme.Cart', key: '2' },
        { service: 'Orders', key: '1' },
        { service: 'Orders', key: '1', scope: 'eu' },
        { service: 'Orders', key: '2', scope: 'us' },
      ],
    });

    const previewsWhere = (
      condition: string,
    ) => `SELECT service_name, service_key, scope, key, value_length, value, num_keys, total_length
    FROM (
      SELECT
        *,
        ROW_NUMBER() OVER (PARTITION BY service_name, service_key, scope ORDER BY value_length, key) AS position,
        COUNT(*) OVER (PARTITION BY service_name, service_key, scope) AS num_keys,
        SUM(value_length) OVER (PARTITION BY service_name, service_key, scope) AS total_length
      FROM (
        SELECT service_name, service_key, scope, key, value_length,
          CASE WHEN value_length <= 2048 THEN value END AS value
        FROM state
        WHERE ${condition}
        LIMIT 50000
      )
    )
    WHERE position <= 4`;
    expect(query.mock.calls.map(([sql]) => sql)).toEqual([
      previewsWhere(`scope IS NULL
          AND service_key IN ('1', '2')
          AND ((service_name = 'acme.Cart' AND service_key IN ('1', '2')) OR (service_name = 'Orders' AND service_key IN ('1')))`),
      previewsWhere(`(scope = 'eu' OR scope = 'us')
          AND service_key IN ('1', '2')
          AND ((service_name = 'Orders' AND scope = 'eu' AND service_key IN ('1')) OR (service_name = 'Orders' AND scope = 'us' AND service_key IN ('2')))`),
    ]);
    expect(await response.json()).toEqual({
      objects: [
        {
          service: 'acme.Cart',
          key: '1',
          numKeys: 2,
          size: 5_006,
          entries: [
            { name: 'status', size: 6, value: 'Im9rIg==' },
            { name: 'items', size: 5_000 },
          ],
        },
      ],
      truncated: false,
    });
  });

  it('says when the objects have too many keys to read', async () => {
    const { context } = createContext([
      {
        service_name: 'Cart',
        service_key: '1',
        scope: null,
        key: 'a',
        value_length: 1,
        value: '31',
        num_keys: 50_000,
        total_length: 50_000,
      },
    ]);

    const response = await previewState.call(context, {
      objects: [{ service: 'Cart', key: '1' }],
    });

    expect((await response.json()).truncated).toBe(true);
  });

  it('sends no query without objects', async () => {
    const { context, query } = createContext([]);
    const response = await previewState.call(context, { objects: [] });

    expect(await response.json()).toEqual({ objects: [], truncated: false });
    expect(query).not.toHaveBeenCalled();
  });
});
