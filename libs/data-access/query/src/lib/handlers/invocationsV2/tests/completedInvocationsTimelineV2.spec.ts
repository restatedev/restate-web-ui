import { beforeEach, describe, expect, it, vi } from 'vitest';
import { INVOCATION_ENTRY_INDEX_FEATURES } from '../../../uiFeatures.js';
import { createInvocationV2QueryTestHarness } from './testUtils.js';

describe('POST /query/v2/invocations/completed-timeline', () => {
  const { sql, post, setResponder } = createInvocationV2QueryTestHarness();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime('2026-01-02T00:30:00.000Z');
  });

  it('buckets finished entries by outcome and sums them per service in the same query', async () => {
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
      {
        bucket_start: null,
        service_name: 'Payments',
        status: 'succeeded',
        count: 40,
      },
      {
        bucket_start: null,
        service_name: 'Payments',
        status: 'failed',
        count: '3',
      },
      {
        bucket_start: null,
        service_name: 'Ledger',
        status: 'killed',
        count: 1,
      },
    ]);

    const response = await post(
      '/v2/invocations/completed-timeline',
      {
        startTime: '2026-01-01T00:00:00.000Z',
        endTime: '2026-01-02T00:00:00.000Z',
        bucket: 'PT1H',
      },
      { 'x-restate-features': INVOCATION_ENTRY_INDEX_FEATURES.join(',') },
    );

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              date_bin(INTERVAL '1 hour', transitioned_at, TIMESTAMP '2026-01-01T00:00:00.000Z') AS bucket_start,
              target_service_name AS service_name,
              status,
              COUNT(1) AS count
            FROM sys_vqueue_entry_status
            WHERE stage = 'finished' AND entry_kind = 'invocation'
              AND transitioned_at >= '2026-01-01T00:00:00.000Z' AND transitioned_at < '2026-01-02T00:00:00.000Z'
            GROUP BY GROUPING SETS (
              (date_bin(INTERVAL '1 hour', transitioned_at, TIMESTAMP '2026-01-01T00:00:00.000Z'), status),
              (target_service_name, status)
            )",
      ]
    `);
    expect(await response.json()).toMatchObject({
      startTime: '2026-01-01T00:00:00.000Z',
      endTime: '2026-01-02T00:00:00.000Z',
      bucket: 'PT1H',
      buckets: [
        { start: '2026-01-01T00:00:00.000Z', outcome: 'killed', count: 1 },
        { start: '2026-01-01T01:00:00.000Z', outcome: 'failed', count: 3 },
        { start: '2026-01-01T01:00:00.000Z', outcome: 'succeeded', count: 40 },
      ],
      services: [
        { service: 'Ledger', outcome: 'killed', count: 1 },
        { service: 'Payments', outcome: 'failed', count: 3 },
        { service: 'Payments', outcome: 'succeeded', count: 40 },
      ],
    });
  });

  it('rejects an empty or inverted window before querying', async () => {
    const result = await post('/v2/invocations/completed-timeline', {
      startTime: '2026-01-02T00:00:00.000Z',
      endTime: '2026-01-02T00:00:00.000Z',
      bucket: 'PT5M',
    });
    expect(result.status).toBe(400);
    expect(sql).toEqual([]);
  });

  it('rejects an unknown bucket, a bad start and too many buckets', async () => {
    const unknownBucket = await post('/v2/invocations/completed-timeline', {
      startTime: '2026-01-01T00:00:00.000Z',
      endTime: '2026-01-02T00:00:00.000Z',
      bucket: 'PT1M',
    });
    const badStart = await post('/v2/invocations/completed-timeline', {
      startTime: 'yesterday',
      endTime: '2026-01-02T00:00:00.000Z',
      bucket: 'PT1H',
    });
    const tooMany = await post('/v2/invocations/completed-timeline', {
      startTime: '2025-01-01T00:00:00.000Z',
      endTime: '2026-01-02T00:00:00.000Z',
      bucket: 'PT5M',
    });

    expect([unknownBucket.status, badStart.status, tooMany.status]).toEqual([
      400, 400, 400,
    ]);
    expect(sql).toEqual([]);
  });
});
