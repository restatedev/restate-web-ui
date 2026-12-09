import { describe, expect, it } from 'vitest';
import type { QueryContext } from '../../shared.js';
import {
  clearResolvedLastErrors,
  resolveLastErrorFilters,
} from '../list/lastErrorFilter.js';
import { createInvocationV2QueryTestHarness } from './testUtils.js';

const lastError = (value: string[]) => ({
  field: 'last_error',
  type: 'STRING_LIST',
  operation: 'IN',
  value,
});

const heldUpRows = [
  { entry_id: 'inv_mismatch' },
  { entry_id: 'inv_handler' },
  { entry_id: 'inv_run' },
  { entry_id: 'inv_network' },
];

const lastFailureRows = [
  {
    id: 'inv_mismatch',
    error_code: 'RT0016',
    related_command_type: 'Run',
  },
  { id: 'inv_handler', error_code: 'RT0007', related_command_type: null },
  { id: 'inv_run', error_code: 'RT0007', related_command_type: 'Run' },
  { id: 'inv_network', error_code: 'RT0010', related_command_type: null },
];

describe('last_error filter', () => {
  const { sql, post, setResponder } = createInvocationV2QueryTestHarness();

  function respondWithHeldUp() {
    setResponder((statement) => {
      if (
        statement.startsWith('SELECT v.entry_id, v.created_at FROM sys_vqueues')
      ) {
        return heldUpRows;
      }
      if (statement.includes('FROM sys_journal_events')) {
        return lastFailureRows;
      }
      return [];
    });
  }

  it('lists only the held-up invocations whose last error is of the asked kinds', async () => {
    respondWithHeldUp();
    const response = await post('/v2/invocations', {
      filters: [lastError(['journal-mismatch', 'handler'])],
    });

    expect(response.status).toBe(200);
    expect(sql[0]).toBe(
      "SELECT v.entry_id, v.created_at FROM sys_vqueues v WHERE v.stage IN ('inbox', 'paused') AND (v.stage = 'paused' OR v.status = 'backing-off') LIMIT 2000",
    );
    expect(sql[1]).toContain(
      "WHERE id IN ('inv_mismatch', 'inv_handler', 'inv_run', 'inv_network') AND event_type IN ('TransientError', 'Paused')",
    );
    const hydration = sql.slice(2);
    expect(hydration.length).toBeGreaterThan(0);
    for (const statement of hydration) {
      expect(statement).not.toContain('inv_run');
      expect(statement).not.toContain('inv_network');
    }
    expect(hydration.join('\n')).toContain("'inv_mismatch', 'inv_handler'");
  });

  it('reads the held-up entries from sys_vqueue_entry_status on query engine V2', async () => {
    respondWithHeldUp();
    await post(
      '/v2/invocations',
      { filters: [lastError(['handler'])] },
      {
        'content-type': 'application/json',
        'x-restate-features': 'query_engine_v2_default',
      },
    );

    expect(sql[0]).toBe(
      "SELECT v.entry_id, v.created_at FROM sys_vqueue_entry_status v WHERE v.stage IN ('inbox', 'paused') AND (v.stage = 'paused' OR v.status = 'backing-off') LIMIT 2000",
    );
  });

  it('narrows the held-up entries by the other filters the entries have', async () => {
    respondWithHeldUp();
    await post('/v2/invocations', {
      filters: [
        lastError(['handler']),
        {
          field: 'deployment',
          type: 'STRING_LIST',
          operation: 'IN',
          value: ['dp_1'],
        },
      ],
    });

    expect(sql[0]).toBe(
      "SELECT v.entry_id, v.created_at FROM sys_vqueues v WHERE v.stage IN ('inbox', 'paused') AND (v.stage = 'paused' OR v.status = 'backing-off') AND v.deployment IN ('dp_1') LIMIT 2000",
    );
  });

  it('reads the held-up entries once for the list and the summary of one page', async () => {
    respondWithHeldUp();
    await post('/v2/invocations', { filters: [lastError(['handler'])] });
    await post('/v2/invocations/summary', {
      filters: [lastError(['handler'])],
    });

    expect(
      sql.filter((statement) =>
        statement.includes('v.entry_id, v.created_at FROM'),
      ),
    ).toHaveLength(1);
  });

  it('applies the other filters to the ids of a batch action', async () => {
    setResponder((statement) => {
      if (
        statement.startsWith('SELECT v.entry_id, v.created_at FROM sys_vqueues')
      ) {
        return heldUpRows;
      }
      if (statement.includes('FROM sys_journal_events')) {
        return lastFailureRows;
      }
      if (statement.includes('FROM sys_invocation ')) {
        return [
          {
            id: 'inv_mismatch',
            target_service_name: 'Greeter',
            target_service_key: 'k1',
            status: 'paused',
            created_at: '2026-01-01T00:00:01.000Z',
          },
          {
            id: 'inv_handler',
            target_service_name: 'Greeter',
            target_service_key: 'k2',
            status: 'paused',
            created_at: '2026-01-01T00:00:02.000Z',
          },
        ];
      }
      return [];
    });
    const response = await post('/invocations/kill', {
      filters: [
        lastError(['journal-mismatch', 'handler']),
        {
          field: 'target_service_key',
          type: 'STRING',
          operation: 'EQUALS',
          value: 'k1',
        },
      ],
    });

    expect(await response.text()).toContain(
      'invocations_batch_operations/kill',
    );
    const hydration = sql.find((statement) =>
      statement.includes('FROM sys_invocation '),
    );
    expect(hydration).toContain("target_service_key = 'k1'");
  });

  it('resolves the filter before a batch action reaches the server', async () => {
    respondWithHeldUp();
    const response = await post('/invocations/kill', {
      filters: [
        {
          field: 'status',
          type: 'STRING_LIST',
          operation: 'IN',
          value: ['backing-off', 'paused'],
        },
        lastError(['handler']),
      ],
    });

    expect(await response.text()).toContain(
      'invocations_batch_operations/kill',
    );
    expect(sql[0]).toContain('v.entry_id, v.created_at FROM sys_vqueues v');
    expect(sql.slice(2).join('\n')).not.toContain("'inv_run'");
  });

  it('counts only the matching invocations in the summary', async () => {
    respondWithHeldUp();
    const response = await post('/v2/invocations/summary', {
      filters: [lastError(['run'])],
    });

    expect(response.status).toBe(200);
    const counted = sql.slice(2).join('\n');
    expect(counted).toContain("'inv_run'");
    expect(counted).not.toContain("'inv_handler'");
  });

  it('matches nothing when no held-up invocation has the asked kind', async () => {
    setResponder((statement) =>
      statement.startsWith('SELECT v.entry_id, v.created_at FROM sys_vqueues')
        ? [{ entry_id: 'inv_network' }]
        : statement.includes('FROM sys_journal_events')
          ? [{ id: 'inv_network', error_code: 'RT0010' }]
          : [],
    );
    const response = await post('/v2/invocations', {
      filters: [lastError(['handler'])],
    });
    const body = await response.json();

    expect(body.rows).toEqual([]);
    expect(sql).toHaveLength(2);
  });

  it('rejects an unknown kind', async () => {
    const response = await post('/v2/invocations', {
      filters: [lastError(['flaky'])],
    });

    expect(response.status).toBe(400);
    expect(sql).toHaveLength(0);
  });

  it('reads again for a request that joined a read whose caller went away', async () => {
    clearResolvedLastErrors();
    const context = (signal: AbortSignal) =>
      ({
        baseUrl: 'http://restate.test',
        features: new Set<string>(),
        adminApi: async () => undefined as never,
        query: (sql: string) =>
          new Promise<{ rows: Record<string, unknown>[] }>(
            (resolve, reject) => {
              const timer = setTimeout(
                () =>
                  resolve({
                    rows: sql.includes('sys_journal_events')
                      ? [{ id: 'inv_mismatch', error_code: 'RT0016' }]
                      : [{ entry_id: 'inv_mismatch' }],
                  }),
                20,
              );
              signal.addEventListener('abort', () => {
                clearTimeout(timer);
                reject(new DOMException('aborted', 'AbortError'));
              });
            },
          ),
      }) satisfies QueryContext;
    const filters = [lastError(['journal-mismatch'])] as Parameters<
      typeof resolveLastErrorFilters
    >[1];
    const gone = new AbortController();
    const first = resolveLastErrorFilters(context(gone.signal), filters);
    const second = resolveLastErrorFilters(
      context(new AbortController().signal),
      filters,
    );
    gone.abort();

    await expect(first).rejects.toThrow('aborted');
    await expect(second).resolves.toMatchObject({
      filters: [{ field: 'id', value: ['inv_mismatch'] }],
    });
  });

  function staticContext(
    population: { entry_id: string; created_at: string }[],
    failures: { id: string; error_code: string }[],
    sql: string[] = [],
  ) {
    return {
      baseUrl: 'http://restate.test',
      features: new Set<string>(),
      adminApi: async () => undefined as never,
      query: async (statement: string) => {
        sql.push(statement);
        return {
          rows: statement.includes('sys_journal_events')
            ? failures
            : population,
        };
      },
    } satisfies QueryContext;
  }

  const createdAt = (index: number) =>
    new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString();

  it('gives a batch action the oldest matches and the point the next page starts after', async () => {
    clearResolvedLastErrors();
    const population = Array.from({ length: 300 }, (_, index) => ({
      entry_id: `inv_${299 - index}`,
      created_at: createdAt(299 - index),
    }));
    const sql: string[] = [];
    const result = await resolveLastErrorFilters(
      staticContext(
        population,
        population.map(({ entry_id }) => ({
          id: entry_id,
          error_code: 'RT0016',
        })),
        sql,
      ),
      [lastError(['journal-mismatch'])] as Parameters<
        typeof resolveLastErrorFilters
      >[1],
      { ordered: true },
    );

    expect(sql[0]).toContain('ORDER BY v.created_at LIMIT 2000');
    expect(result).toMatchObject({
      isPartial: true,
      lastCreatedAt: createdAt(249),
    });
    const ids =
      'filters' in result
        ? (result.filters.at(-1) as { value?: string[] } | undefined)?.value
        : [];
    expect(ids).toHaveLength(250);
    expect(ids).toContain('inv_0');
    expect(ids).not.toContain('inv_250');
  });

  it('leaves invocations created at the same time as the 251st to the next batch page', async () => {
    clearResolvedLastErrors();
    const population = Array.from({ length: 251 }, (_, index) => ({
      entry_id: `inv_${index}`,
      created_at: createdAt(Math.min(index, 249)),
    }));
    const result = await resolveLastErrorFilters(
      staticContext(
        population,
        population.map(({ entry_id }) => ({
          id: entry_id,
          error_code: 'RT0016',
        })),
      ),
      [lastError(['journal-mismatch'])] as Parameters<
        typeof resolveLastErrorFilters
      >[1],
      { ordered: true },
    );

    expect(result).toMatchObject({
      isPartial: true,
      lastCreatedAt: createdAt(248),
    });
    const ids =
      'filters' in result
        ? (result.filters.at(-1) as { value?: string[] } | undefined)?.value
        : [];
    expect(ids).toHaveLength(249);
    expect(ids).not.toContain('inv_249');
    expect(ids).not.toContain('inv_250');
  });

  it('starts the next batch page after the last entry read when the read was capped', async () => {
    clearResolvedLastErrors();
    const population = Array.from({ length: 2000 }, (_, index) => ({
      entry_id: `inv_${index}`,
      created_at: createdAt(index),
    }));
    const result = await resolveLastErrorFilters(
      staticContext(population, [{ id: 'inv_3', error_code: 'RT0016' }]),
      [lastError(['journal-mismatch'])] as Parameters<
        typeof resolveLastErrorFilters
      >[1],
      { ordered: true },
    );

    expect(result).toMatchObject({
      isPartial: true,
      lastCreatedAt: createdAt(1999),
      filters: [{ field: 'id', value: ['inv_3'] }],
    });
  });
});
