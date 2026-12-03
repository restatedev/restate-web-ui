import { describe, expect, it } from 'vitest';
import { createInvocationV2QueryTestHarness } from './testUtils.js';

describe('POST /query/v2/invocations/busiest-keys', () => {
  const { sql, post, setResponder } = createInvocationV2QueryTestHarness();

  it('reads the targets with the most actions in the last minute', async () => {
    setResponder(() => [
      {
        scope: 'northwind',
        service_name: 'Payments',
        service_key: null,
        num_actions: 496,
        partition_action_share: 0.4,
      },
      {
        scope: null,
        service_name: 'Ledger',
        service_key: 'acct-1001',
        num_actions: '208',
        partition_action_share: 0.28,
      },
      {
        service_name: 'Ledger',
        service_key: 'acct-1002',
        num_actions: 0,
        partition_action_share: 0,
      },
    ]);

    const response = await post('/v2/invocations/busiest-keys', {});

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              scope,
              service_name,
              service_key,
              num_actions,
              partition_action_share
            FROM sys_most_active_targets
            ORDER BY num_actions DESC
            LIMIT 6",
      ]
    `);
    expect(await response.json()).toMatchObject({
      keys: [
        {
          service: 'Payments',
          scope: 'northwind',
          actions: 496,
          partitionShare: 0.4,
        },
        {
          service: 'Ledger',
          key: 'acct-1001',
          actions: 208,
          partitionShare: 0.28,
        },
      ],
    });
  });
});
