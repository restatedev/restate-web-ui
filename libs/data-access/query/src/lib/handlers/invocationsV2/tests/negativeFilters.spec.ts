import { describe, expect, it } from 'vitest';
import { createInvocationV2QueryTestHarness } from './testUtils.js';

describe('negative filters', () => {
  const { sql, post } = createInvocationV2QueryTestHarness();

  it('keeps invocations without a value for the filtered field', async () => {
    await post('/v2/invocations', {
      filters: [
        {
          field: 'invoked_by_service_name',
          type: 'STRING_LIST',
          operation: 'NOT_IN',
          value: ['Checkout', 'Cart'],
        },
        {
          field: 'idempotency_key',
          type: 'STRING',
          operation: 'NOT_EQUALS',
          value: 'key-1',
        },
        {
          field: 'scope',
          type: 'STRING',
          operation: 'NOT_CONTAINS',
          value: 'acme',
        },
      ],
      sort: { field: 'created_at', order: 'DESC' },
    });

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              ss.id AS id,
              ss.created_at AS created_at
            FROM sys_invocation_status ss
            WHERE (ss.invoked_by_service_name NOT IN ('Checkout', 'Cart') OR ss.invoked_by_service_name IS NULL)
              AND (ss.idempotency_key != 'key-1' OR ss.idempotency_key IS NULL)
              AND (ss.scope NOT LIKE '%acme%' OR ss.scope IS NULL)
            ORDER BY ss.created_at DESC NULLS LAST
            LIMIT 250",
      ]
    `);
  });

  it('leaves out the null check for fields every invocation has', async () => {
    await post('/v2/invocations', {
      filters: [
        {
          field: 'target_handler_name',
          type: 'STRING_LIST',
          operation: 'NOT_IN',
          value: ['run'],
        },
      ],
      sort: { field: 'created_at', order: 'DESC' },
    });

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              ss.id AS id,
              ss.created_at AS created_at
            FROM sys_invocation_status ss
            WHERE ss.target_handler_name NOT IN ('run')
            ORDER BY ss.created_at DESC NULLS LAST
            LIMIT 250",
      ]
    `);
  });
});
