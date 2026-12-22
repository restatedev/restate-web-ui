import { describe, expect, it, vi } from 'vitest';
import {
  COMPLETED_TIMELINE_OUTCOMES,
  buildCompletedTimelineRows,
  coversCompletedTimelineWindow,
  getCompletedTimelineAxis,
  getCompletedTimelineEnd,
  getCompletedTimelineWindow,
  getCompletionsByService,
  stackCompletedTimelineRows,
  sumCompletedTimeline,
  type CompletedTimelineRow,
} from './completedTimeline';

const windowAt = getCompletedTimelineWindow;
describe('completed timeline', () => {
  it('ends on the current five minutes or hour, so buckets keep their place while time passes', () => {
    const now = Date.parse('2026-12-03T12:43:10.123Z');
    const hour = windowAt('PT1H', getCompletedTimelineEnd('PT1H', now));
    expect(hour.bucket).toBe('PT5M');
    expect(hour.starts).toHaveLength(12);
    expect(hour.startTime).toBe('2026-12-03T11:45:00.000Z');
    expect(hour.end).toBe(Date.parse('2026-12-03T12:45:00.000Z'));
    const day = windowAt('P1D', getCompletedTimelineEnd('P1D', now));
    expect(day.bucket).toBe('PT1H');
    expect(day.starts).toHaveLength(24);
    expect(day.startTime).toBe('2026-12-02T13:00:00.000Z');
    expect(day.end).toBe(Date.parse('2026-12-03T13:00:00.000Z'));
    expect(getCompletedTimelineEnd('PT1H', hour.end)).toBe(
      hour.end + 5 * 60_000,
    );
  });

  it('keeps showing the previous window until the next one loads', () => {
    const end = Date.parse('2026-12-03T12:45:00.000Z');
    const response = (at: number) => {
      const window = windowAt('PT1H', at);
      return {
        startTime: window.startTime,
        endTime: new Date(window.end).toISOString(),
        bucket: window.bucket,
        buckets: [],
        services: [],
        queryDurationMs: 1,
      };
    };
    const window = windowAt('PT1H', end);
    expect(coversCompletedTimelineWindow(window, response(end))).toBe(true);
    expect(
      coversCompletedTimelineWindow(window, response(end - 5 * 60_000)),
    ).toBe(true);
    expect(
      coversCompletedTimelineWindow(window, response(end + 5 * 60_000)),
    ).toBe(false);
    expect(
      coversCompletedTimelineWindow(window, response(end - 60 * 60_000)),
    ).toBe(false);
    expect(
      coversCompletedTimelineWindow(windowAt('P1D', end), response(end)),
    ).toBe(false);
    expect(coversCompletedTimelineWindow(window, undefined)).toBe(false);
  });

  it('keeps the current hour when the clocks go back', () => {
    vi.stubEnv('TZ', 'Europe/Berlin');

    expect(
      ['00:30', '01:30', '02:30'].map((time) =>
        new Date(
          getCompletedTimelineEnd('P1D', Date.parse(`2026-10-25T${time}:00Z`)),
        ).toISOString(),
      ),
    ).toEqual([
      '2026-10-25T01:00:00.000Z',
      '2026-10-25T02:00:00.000Z',
      '2026-10-25T03:00:00.000Z',
    ]);
    vi.unstubAllEnvs();
  });

  it('sums the shown outcomes per service, busiest first', () => {
    const services = [
      { service: 'Payments', outcome: 'succeeded', count: 8 },
      { service: 'Payments', outcome: 'failed', count: 2 },
      { service: 'Ledger', outcome: 'succeeded', count: 20 },
      { service: 'Ledger', outcome: 'killed', count: 1 },
      { service: 'Audit', outcome: 'succeeded', count: 4 },
    ] as const;

    expect(
      getCompletionsByService([...services], COMPLETED_TIMELINE_OUTCOMES).map(
        ({ service, total }) => [service, total],
      ),
    ).toEqual([
      ['Ledger', 21],
      ['Payments', 10],
      ['Audit', 4],
    ]);
    expect(
      getCompletionsByService([...services], ['failed', 'killed']),
    ).toEqual([
      {
        service: 'Payments',
        total: 2,
        all: 10,
        outcomes: { succeeded: 8, failed: 2, cancelled: 0, killed: 0 },
      },
      {
        service: 'Ledger',
        total: 1,
        all: 21,
        outcomes: { succeeded: 20, failed: 0, cancelled: 0, killed: 1 },
      },
    ]);
  });

  it('places buckets by start time, fills the gaps and stacks the outcomes', () => {
    const window = windowAt('PT1H', Date.parse('2026-12-03T12:45:00.000Z'));
    const rows = buildCompletedTimelineRows(window, {
      startTime: window.startTime,
      endTime: new Date(window.end).toISOString(),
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
    const window = windowAt('PT1H', Date.parse('2026-12-03T12:45:00.000Z'));
    const rows = buildCompletedTimelineRows(window, {
      startTime: window.startTime,
      endTime: new Date(window.end).toISOString(),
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
