import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createInvocationV2QueryTestHarness } from './testUtils.js';

describe('POST /query/v2/invocations/completed-timeline', () => {
  const { sql, post, setResponder } = createInvocationV2QueryTestHarness();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime('2026-01-02T00:30:00.000Z');
  });

  it('buckets finished entries by outcome', async () => {
    setResponder(() => [
      {
        bucket_start: '2026-01-01T01:00:00Z',
        status: 'succeeded',
        count: 40,
      },
      {
        bucket_start: '2026-01-01T01:00:00Z',
        status: 'failed',
        count: '3',
      },
      {
        bucket_start: '2026-01-01T00:00:00Z',
        status: 'killed',
        count: 1,
      },
      {
        bucket_start: '2026-01-01T00:00:00Z',
        status: 'future-status',
        count: 9,
      },
    ]);

    const response = await post('/v2/invocations/completed-timeline', {
      startTime: '2026-01-01T00:00:00.000Z',
      bucket: 'PT1H',
    });

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              date_bin(INTERVAL '1 hour', transitioned_at, TIMESTAMP '2026-01-01T00:00:00.000Z') AS bucket_start,
              status,
              COUNT(1) AS count
            FROM sys_vqueue_entry_status
            WHERE stage = 'finished'
              AND transitioned_at >= '2026-01-01T00:00:00.000Z'
            GROUP BY 1, 2",
      ]
    `);
    expect(await response.json()).toMatchObject({
      startTime: '2026-01-01T00:00:00.000Z',
      bucket: 'PT1H',
      buckets: [
        { start: '2026-01-01T00:00:00.000Z', outcome: 'killed', count: 1 },
        { start: '2026-01-01T01:00:00.000Z', outcome: 'failed', count: 3 },
        { start: '2026-01-01T01:00:00.000Z', outcome: 'succeeded', count: 40 },
      ],
    });
  });

  it('rejects an unknown bucket, a bad start and too many buckets', async () => {
    const unknownBucket = await post('/v2/invocations/completed-timeline', {
      startTime: '2026-01-01T00:00:00.000Z',
      bucket: 'PT1M',
    });
    const badStart = await post('/v2/invocations/completed-timeline', {
      startTime: 'yesterday',
      bucket: 'PT1H',
    });
    const tooMany = await post('/v2/invocations/completed-timeline', {
      startTime: '2025-01-01T00:00:00.000Z',
      bucket: 'PT5M',
    });

    expect([unknownBucket.status, badStart.status, tooMany.status]).toEqual([
      400, 400, 400,
    ]);
    expect(sql).toEqual([]);
  });
});
