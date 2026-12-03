import { describe, expect, it } from 'vitest';
import {
  buildCompletedTimelineRows,
  coversCompletedTimelineWindow,
  getCompletedTimelineAxis,
  getCompletedTimelineCurrentStart,
  getCompletedTimelineWindow,
  getCompletionsByService,
  stackCompletedTimelineRows,
  sumCompletedTimeline,
  type CompletedTimelineRow,
} from './completedTimeline';

function windowAt(range: 'PT1H' | 'P1D' | 'P7D', now: number) {
  return getCompletedTimelineWindow(
    range,
    getCompletedTimelineCurrentStart(range, now),
  );
}

describe('completed timeline', () => {
  it('ends the past hour with the five-minute step that is still filling', () => {
    const window = windowAt('PT1H', Date.parse('2026-12-03T12:43:10.000Z'));

    expect(window.bucket).toBe('PT5M');
    expect(window.starts).toHaveLength(12);
    expect(window.startTime).toBe('2026-12-03T11:45:00.000Z');
    expect(window.end).toBe(Date.parse('2026-12-03T12:45:00.000Z'));
  });

  it('uses local hours for the past 24 hours and local days for the past 7 days', () => {
    const now = new Date(2026, 11, 3, 13, 40).getTime();
    const day = windowAt('P1D', now);
    const week = windowAt('P7D', now);

    expect(day.bucket).toBe('PT1H');
    expect(day.starts).toHaveLength(24);
    expect(day.starts.at(-1)).toBe(new Date(2026, 11, 3, 13).getTime());
    expect(day.end).toBe(new Date(2026, 11, 3, 14).getTime());
    expect(week.bucket).toBe('PT1H');
    expect(week.starts).toEqual([
      new Date(2026, 10, 27).getTime(),
      new Date(2026, 10, 28).getTime(),
      new Date(2026, 10, 29).getTime(),
      new Date(2026, 10, 30).getTime(),
      new Date(2026, 11, 1).getTime(),
      new Date(2026, 11, 2).getTime(),
      new Date(2026, 11, 3).getTime(),
    ]);
    expect(week.end).toBe(new Date(2026, 11, 4).getTime());
  });

  it('keeps each hour in its local day across a daylight saving change', () => {
    const timeZone = process.env.TZ;
    process.env.TZ = 'America/New_York';
    try {
      const window = windowAt('P7D', new Date(2026, 10, 3, 12).getTime());
      const rows = buildCompletedTimelineRows(window, {
        startTime: window.startTime,
        bucket: 'PT1H',
        queryDurationMs: 3,
        services: [],
        buckets: [
          { start: '2026-11-02T04:00:00.000Z', outcome: 'succeeded', count: 3 },
          { start: '2026-11-02T05:00:00.000Z', outcome: 'succeeded', count: 7 },
        ],
      });

      expect(window.startTime).toBe('2026-10-28T04:00:00.000Z');
      expect(rows.map(({ succeeded }) => succeeded)).toEqual([
        0, 0, 0, 0, 3, 7, 0,
      ]);
    } finally {
      if (timeZone === undefined) delete process.env.TZ;
      else process.env.TZ = timeZone;
    }
  });

  it('reuses earlier data only when it covers the whole window at the same step', () => {
    const now = Date.parse('2026-12-03T12:43:10.000Z');
    const day = windowAt('P1D', now);
    const week = windowAt('P7D', now);
    const response = (startTime: string, bucket: 'PT5M' | 'PT1H') => ({
      startTime,
      bucket,
      buckets: [],
      services: [],
      queryDurationMs: 1,
    });

    expect(
      coversCompletedTimelineWindow(day, response(week.startTime, 'PT1H')),
    ).toBe(true);
    expect(
      coversCompletedTimelineWindow(week, response(day.startTime, 'PT1H')),
    ).toBe(false);
    expect(
      coversCompletedTimelineWindow(day, response(week.startTime, 'PT5M')),
    ).toBe(false);
    expect(coversCompletedTimelineWindow(day, undefined)).toBe(false);
  });

  it('sums the outcomes of each service and of each of its handlers', () => {
    const byService = getCompletionsByService([
      {
        service: 'Payments',
        handler: 'charge',
        outcome: 'succeeded',
        count: 8,
      },
      { service: 'Payments', handler: 'charge', outcome: 'failed', count: 2 },
      { service: 'Payments', handler: 'refund', outcome: 'killed', count: 1 },
      { service: 'Ledger', outcome: 'succeeded', count: 5 },
    ]);

    expect(byService.get('Payments')).toEqual({
      total: 11,
      outcomes: { succeeded: 8, failed: 2, cancelled: 0, killed: 1 },
      handlers: new Map([
        [
          'charge',
          {
            total: 10,
            outcomes: { succeeded: 8, failed: 2, cancelled: 0, killed: 0 },
          },
        ],
        [
          'refund',
          {
            total: 1,
            outcomes: { succeeded: 0, failed: 0, cancelled: 0, killed: 1 },
          },
        ],
      ]),
    });
    expect(byService.get('Ledger')?.total).toBe(5);
    expect(byService.get('Ledger')?.handlers.size).toBe(0);
  });

  it('places buckets by start time, fills the gaps and stacks the outcomes', () => {
    const window = windowAt('PT1H', Date.parse('2026-12-03T12:43:10.000Z'));
    const rows = buildCompletedTimelineRows(window, {
      startTime: window.startTime,
      bucket: 'PT5M',
      queryDurationMs: 12,
      services: [],
      buckets: [
        { start: '2026-12-03T12:40:00.000Z', outcome: 'succeeded', count: 10 },
        { start: '2026-12-03T12:40:00.000Z', outcome: 'failed', count: 2 },
        { start: '2026-12-03T11:45:00.000Z', outcome: 'killed', count: 4 },
        { start: '2026-12-03T10:00:00.000Z', outcome: 'succeeded', count: 99 },
      ],
    });

    expect(rows).toHaveLength(12);
    expect(rows[0]).toMatchObject({ killed: 4, total: 4, killedStart: 0 });
    expect(rows.slice(1, 11).every(({ total }) => total === 0)).toBe(true);
    expect(rows[11]).toMatchObject({
      start: Date.parse('2026-12-03T12:40:00.000Z'),
      end: Date.parse('2026-12-03T12:45:00.000Z'),
      succeeded: 10,
      failed: 2,
      total: 12,
      succeededStart: 0,
      failedStart: 10,
      cancelledStart: 12,
      killedStart: 12,
    });
    expect(sumCompletedTimeline(rows)).toEqual({
      total: 16,
      succeeded: 10,
      failed: 2,
      cancelled: 0,
      killed: 4,
    });
  });

  it('stacks only the outcomes left in the legend', () => {
    const window = windowAt('PT1H', Date.parse('2026-12-03T12:43:10.000Z'));
    const rows = buildCompletedTimelineRows(window, {
      startTime: window.startTime,
      bucket: 'PT5M',
      queryDurationMs: 12,
      services: [],
      buckets: [
        { start: '2026-12-03T11:45:00.000Z', outcome: 'succeeded', count: 90 },
        { start: '2026-12-03T11:45:00.000Z', outcome: 'failed', count: 6 },
        { start: '2026-12-03T11:45:00.000Z', outcome: 'killed', count: 4 },
      ],
    });

    const [failures] = stackCompletedTimelineRows(rows, [
      'failed',
      'cancelled',
      'killed',
    ]);
    expect(failures).toMatchObject({
      succeeded: 90,
      total: 10,
      failedStart: 0,
      cancelledStart: 6,
      killedStart: 6,
    });
    expect(rows[0]).toMatchObject({ total: 100, failedStart: 90 });
  });

  it('rounds the value axis up so the tallest stack fits', () => {
    const rows = (totals: number[]) =>
      totals.map((total) => ({ total })) as CompletedTimelineRow[];

    expect(getCompletedTimelineAxis(rows([0, 0]))).toEqual({
      max: 2,
      interval: 1,
    });
    expect(getCompletedTimelineAxis(rows([1, 3]))).toEqual({
      max: 4,
      interval: 2,
    });
    expect(getCompletedTimelineAxis(rows([800, 12_345]))).toEqual({
      max: 16_000,
      interval: 8_000,
    });
  });
});
