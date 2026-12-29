import { describe, expect, it, vi } from 'vitest';
import type { BatchInvocationsResponse } from '@restate/data-access-admin-api-spec';
import { batchRestartAsNewInvocations } from './batchRestartAsNewInvocations.js';
import type { QueryContext } from './shared.js';
import { testContext } from './testContext.js';

describe('batchRestartAsNewInvocations', () => {
  it.each(['later', 'same'] as const)(
    'does not chase replacements that finish in a %s millisecond',
    async (when) => {
      const timestamp = '2026-08-20T10:00:00.000Z';
      const originals = ['inv_a', 'inv_b', 'inv_c', 'inv_d', 'inv_e'];
      const rows = originals.map((id, i) => ({
        id,
        created_at:
          when === 'same'
            ? timestamp
            : new Date(Date.parse(timestamp) - i).toISOString(),
      }));
      const submitted: string[] = [];
      const context = testContext({
        features: new Set<string>(),
        async query(sql: string) {
          const boundary = sql.match(/created_at <= '([^']+)'/)?.[1];
          const limit = Number(sql.match(/LIMIT (\d+)/)?.[1]);
          return {
            rows: rows
              .filter((row) => !boundary || row.created_at <= boundary)
              .slice(0, limit),
          };
        },
        adminApi: (async (
          _: string,
          { json }: { json: { invocation_ids: string[] } },
        ) => {
          const ids = json.invocation_ids;
          submitted.push(...ids);
          const succeeded = ids.map((old_invocation_id) => ({
            old_invocation_id,
            new_invocation_id: old_invocation_id + '_new',
          }));
          rows.unshift(
            ...succeeded.map(({ new_invocation_id }) => ({
              id: new_invocation_id,
              created_at:
                when === 'same' ? timestamp : '2026-08-20T11:00:00.000Z',
            })),
          );
          return { succeeded, failed: [] };
        }) as QueryContext['adminApi'],
      });
      let after: BatchInvocationsResponse['next'];
      for (let i = 0; i < 5; i++) {
        const response = await batchRestartAsNewInvocations.call(context, {
          filters: [
            {
              field: 'status',
              type: 'STRING',
              operation: 'EQUALS',
              value: 'completed',
            },
          ],
          pageSize: 2,
          after,
        });
        const result: BatchInvocationsResponse = await response.json();
        if (i === 0 && when === 'later') {
          expect(result.next?.ids).toEqual(['inv_b', 'inv_b_new']);
        }
        if (!result.hasMore) break;
        after = result.next;
        expect(after).toBeDefined();
      }
      expect(submitted).toEqual(originals);
    },
  );

  it.each([
    ['missing', ['inv_a']],
    ['duplicate', ['inv_a', 'inv_a']],
    ['unexpected', ['inv_a', 'inv_c']],
  ] as const)(
    'stops on %s outcomes even with a successful HTTP status',
    async (_, outcomes) => {
      const adminApi = vi.fn().mockResolvedValue({
        succeeded: outcomes.map((old_invocation_id) => ({
          old_invocation_id,
          new_invocation_id: old_invocation_id + '_new',
        })),
        failed: [],
      });
      const context = { adminApi } as unknown as QueryContext;
      await expect(
        batchRestartAsNewInvocations.call(context, {
          invocationIds: ['inv_a', 'inv_b'],
        }),
      ).rejects.toThrow('Could not confirm every restart');
      expect(adminApi).toHaveBeenCalledOnce();
    },
  );

  it('accounts for successes and explicit failures separately', async () => {
    const adminApi = vi.fn().mockResolvedValue({
      succeeded: [
        { old_invocation_id: 'inv_a', new_invocation_id: 'inv_a_new' },
      ],
      failed: [{ invocation_id: 'inv_b', error: 'Not found' }],
    });
    const context = { adminApi } as unknown as QueryContext;
    const response = await batchRestartAsNewInvocations.call(context, {
      invocationIds: ['inv_a', 'inv_b'],
    });
    expect(await response.json()).toMatchObject({
      successful: 1,
      failed: 1,
      failedInvocationIds: [{ invocationId: 'inv_b', error: 'Not found' }],
    });
  });

  it('does not send an empty batch when no matches remain', async () => {
    const adminApi = vi.fn();
    const context = testContext({
      features: new Set(),
      query: async () => ({ rows: [] }),
      adminApi,
    });
    const response = await batchRestartAsNewInvocations.call(context, {
      filters: [],
    });
    expect(await response.json()).toMatchObject({
      successful: 0,
      failed: 0,
      hasMore: false,
    });
    expect(adminApi).not.toHaveBeenCalled();
  });
});
