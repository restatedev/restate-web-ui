import { describe, expect, it, vi } from 'vitest';
import { listDrainedDeployments } from './listDrainedDeployments.js';
import type { QueryContext } from './shared.js';

function querySql(query: ReturnType<typeof vi.fn>) {
  return query.mock.calls.map(([sql]) => sql);
}

describe('listDrainedDeployments', () => {
  it('uses unfinished invocation VQueues to identify active deployments', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ id: 'dp_drained' }] });
    const context = {
      query,
      features: new Set(),
    } as unknown as QueryContext;

    const response = await listDrainedDeployments.call(context);

    expect(querySql(query)).toMatchInlineSnapshot(`
      [
        "WITH active_deployments AS (
          SELECT deployment_id AS id
          FROM sys_service
          WHERE deployment_id IS NOT NULL

          UNION

          SELECT deployment AS id
          FROM sys_vqueue_entry_status
          WHERE stage IN ('inbox', 'running', 'suspended', 'paused')
            AND deployment IS NOT NULL
      )
      SELECT id
      FROM sys_deployment

      EXCEPT

      SELECT id
      FROM active_deployments",
      ]
    `);
    expect(await response.json()).toEqual({
      deployment_ids: ['dp_drained'],
    });
  });

  function createContext(waitingIds: string[], features: string[] = []) {
    const query = vi.fn(async (_sql: string, id: string) => {
      if (id === 'deployments/waiting-invocations') {
        return { rows: waitingIds.map((entry_id) => ({ entry_id })) };
      }
      if (id.endsWith('waiting-invocation-targets')) {
        return { rows: [{ id: 'dp_awaited' }] };
      }
      return { rows: [{ id: 'dp_drained' }, { id: 'dp_awaited' }] };
    });
    const context = {
      query,
      features: new Set(['sys_invocation.affinity_columns', ...features]),
    } as unknown as QueryContext;
    return { query, context };
  }

  it('leaves out a deployment that an invocation waits for, reading the waiting ones first', async () => {
    const { query, context } = createContext(['inv_1', 'inv_2']);

    const response = await listDrainedDeployments.call(context);

    expect(await response.json()).toEqual({
      deployment_ids: ['dp_drained'],
    });
    expect(query.mock.calls.map(([, id]) => id)).toEqual([
      'deployments/waiting-invocations',
      'deployments/waiting-invocation-targets',
      'deployments/drained',
    ]);
    expect(querySql(query).slice(0, 2)).toMatchInlineSnapshot(`
      [
        "SELECT entry_id
        FROM sys_vqueues
        WHERE stage IN ('inbox', 'running', 'suspended', 'paused')
          AND deployment IS NULL
          AND entry_kind = 'invocation'
        LIMIT 5001",
        "SELECT DISTINCT affinity_deployment_id AS id
        FROM sys_invocation_status
        WHERE id IN ('inv_1', 'inv_2')
          AND pinned_deployment_id IS NULL
          AND affinity_deployment_id IS NOT NULL",
      ]
    `);
  });

  it('checks waiting invocations next to the stats and reads V2 entries', async () => {
    const { query, context } = createContext(
      [],
      ['query_engine.stats_tables', 'query_engine_v2_default'],
    );

    const response = await listDrainedDeployments.call(context);

    expect(await response.json()).toEqual({
      deployment_ids: ['dp_drained', 'dp_awaited'],
    });
    expect(query.mock.calls.map(([, id]) => id)).toEqual([
      'deployments/waiting-invocations',
      'deployments/drained-from-stats',
    ]);
    expect(querySql(query)).toMatchInlineSnapshot(`
      [
        "SELECT entry_id
        FROM sys_vqueue_entry_status
        WHERE stage IN ('inbox', 'running', 'suspended', 'paused')
          AND deployment IS NULL
          AND entry_kind = 'invocation'
        LIMIT 5001",
        "WITH active_deployments AS (
          SELECT deployment_id AS id
          FROM sys_service
          WHERE deployment_id IS NOT NULL

          UNION

          SELECT deployment_id AS id
          FROM sys_deployment_stats
          WHERE stage IN ('inbox', 'running', 'suspended', 'paused')
      )
      SELECT id
      FROM sys_deployment

      EXCEPT

      SELECT id
      FROM active_deployments",
      ]
    `);
  });

  it('checks at most 5,000 waiting invocations', async () => {
    const { query, context } = createContext(
      Array.from({ length: 5_001 }, (_, index) => `inv_${index}`),
    );

    const response = await listDrainedDeployments.call(context);

    expect(await response.json()).toEqual({
      deployment_ids: ['dp_drained'],
    });
    const targets = querySql(query).slice(1, -1);
    expect(targets).toHaveLength(5);
    expect(targets.join()).toContain("'inv_4999'");
    expect(targets.join()).not.toContain("'inv_5000'");
  });

  it('checks all of them with one scan when asked to', async () => {
    const { query, context } = createContext(
      Array.from({ length: 5_001 }, (_, index) => `inv_${index}`),
    );

    const response = await listDrainedDeployments.call(context, true);

    expect(await response.json()).toEqual({
      deployment_ids: ['dp_drained'],
    });
    expect(query.mock.calls.map(([, id]) => id)).toEqual([
      'deployments/waiting-invocations',
      'deployments/all-waiting-invocation-targets',
      'deployments/drained',
    ]);
    expect(querySql(query)[1]).toMatchInlineSnapshot(`
      "SELECT DISTINCT affinity_deployment_id AS id
        FROM sys_invocation_status
        WHERE status != 'completed'
          AND pinned_deployment_id IS NULL
          AND affinity_deployment_id IS NOT NULL"
    `);
  });

  it('reads waiting deployments from the entries too, and still looks up calls whose entry has none', async () => {
    const { query, context } = createContext(
      ['inv_1'],
      ['sys_vqueues.affinity_column'],
    );

    const response = await listDrainedDeployments.call(context);

    expect(await response.json()).toEqual({ deployment_ids: ['dp_drained'] });
    expect(query.mock.calls.map(([, id]) => id)).toEqual([
      'deployments/waiting-invocations',
      'deployments/waiting-invocation-targets',
      'deployments/drained',
    ]);
    expect(querySql(query)[0]).toMatchInlineSnapshot(`
      "SELECT entry_id
        FROM sys_vqueues
        WHERE stage IN ('inbox', 'running', 'suspended', 'paused')
          AND deployment IS NULL
          AND affinity_deployment IS NULL
          AND entry_kind = 'invocation'
        LIMIT 5001"
    `);
    expect(querySql(query).at(-1)).toMatchInlineSnapshot(`
      "WITH active_deployments AS (
          SELECT deployment_id AS id
          FROM sys_service
          WHERE deployment_id IS NOT NULL

          UNION

          SELECT COALESCE(deployment, affinity_deployment) AS id
          FROM sys_vqueue_entry_status
          WHERE stage IN ('inbox', 'running', 'suspended', 'paused')
            AND COALESCE(deployment, affinity_deployment) IS NOT NULL
      )
      SELECT id
      FROM sys_deployment

      EXCEPT

      SELECT id
      FROM active_deployments"
    `);
  });
});
