import { describe, expect, it } from 'vitest';
import {
  buildCompletedTimelineRows,
  getCompletedTimelineAxis,
  getCompletedTimelineCurrentStart,
  getCompletedTimelineWindow,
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
    expect(week.bucket).toBe('P1D');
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

  it('places buckets by start time, fills the gaps and stacks the outcomes', () => {
    const window = windowAt('PT1H', Date.parse('2026-12-03T12:43:10.000Z'));
    const rows = buildCompletedTimelineRows(window, {
      startTime: window.startTime,
      bucket: 'PT5M',
      queryDurationMs: 12,
      buckets: [
        { start: '2026-12-03T12:40:00.000Z', outcome: 'succeeded', count: 10 },
        { start: '2026-12-03T12:40:00.000Z', outcome: 'failed', count: 2 },
        { start: '2026-12-03T12:40:00.000Z', outcome: 'paused', count: 1 },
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
      paused: 1,
      total: 13,
      succeededStart: 0,
      failedStart: 10,
      cancelledStart: 12,
      killedStart: 12,
      pausedStart: 12,
    });
    expect(sumCompletedTimeline(rows)).toEqual({
      total: 17,
      succeeded: 10,
      failed: 2,
      cancelled: 0,
      killed: 4,
      paused: 1,
    });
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
