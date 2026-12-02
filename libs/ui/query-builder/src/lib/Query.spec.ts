import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  QueryClause,
  formatRelativeDateFilter,
  parseDateClauseValue,
  type QueryClauseSchema,
} from './Query';

const created: QueryClauseSchema<'DATE'> = {
  id: 'created_at',
  label: 'Created',
  operations: [
    { value: 'BEFORE', label: 'before' },
    { value: 'AFTER', label: 'after' },
    { value: 'BETWEEN', label: 'between' },
  ],
  type: 'DATE',
};

function fromUrl(body: unknown) {
  return QueryClause.fromJSON(created, JSON.stringify(body));
}

describe('DATE clauses', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-02T12:00:00'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps presets relative in the URL and reads them as phrases', () => {
    const lastHour = fromUrl({ operation: 'AFTER', value: 'now-1h' });
    expect(lastHour.isValid).toBe(true);
    expect(lastHour.valueLabel).toBe('in the last hour');
    expect(lastHour.operationLabel).toBeUndefined();
    expect(String(lastHour)).toBe('{"operation":"AFTER","value":"now-1h"}');

    expect(fromUrl({ operation: 'AFTER', value: 'now-15m' }).valueLabel).toBe(
      'in the last 15 minutes',
    );
    expect(fromUrl({ operation: 'AFTER', value: 'now-7d' }).valueLabel).toBe(
      'in the last 7 days',
    );
    expect(fromUrl({ operation: 'BEFORE', value: 'now-1d' }).valueLabel).toBe(
      'more than 1 day ago',
    );
  });

  it('names quick ranges like time pickers do', () => {
    expect(formatRelativeDateFilter('AFTER', 'now-1h')).toBe('Last 1 hour');
    expect(formatRelativeDateFilter('AFTER', 'now-45m')).toBe(
      'Last 45 minutes',
    );
    expect(formatRelativeDateFilter('BEFORE', 'now-7d')).toBe(
      'Older than 7 days',
    );
  });

  it('keeps relative range bounds relative', () => {
    const range = fromUrl({
      operation: 'BETWEEN',
      value: { start: 'now-2d', end: 'now-1d' },
    });
    expect(range.isValid).toBe(true);
    expect(range.valueLabel).toBe('2 days ago – 1 day ago');
    expect(String(range)).toBe(
      '{"operation":"BETWEEN","value":{"start":"now-2d","end":"now-1d"}}',
    );
  });

  it('reads absolute URLs without seconds', () => {
    const since = fromUrl({
      operation: 'AFTER',
      value: new Date('2026-12-01T11:38:52.123').toISOString(),
    });
    expect(since.isValid).toBe(true);
    expect(since.valueLabel).toBe('since Dec 1, 11:38');

    expect(
      fromUrl({
        operation: 'BEFORE',
        value: new Date('2025-12-01T11:38:00').toISOString(),
      }).valueLabel,
    ).toBe('before Dec 1, 2025, 11:38');

    expect(
      fromUrl({
        operation: 'BETWEEN',
        value: {
          start: new Date('2026-12-01T10:00:00').toISOString(),
          end: new Date('2026-12-01T10:30:00').toISOString(),
        },
      }).valueLabel.replace(/\s/g, ' '),
    ).toBe('Dec 1, 10:00 – 10:30');
  });

  it('reads whole days without times', () => {
    expect(
      fromUrl({
        operation: 'AFTER',
        value: new Date('2026-12-01T00:00:00').toISOString(),
      }).valueLabel,
    ).toBe('since Dec 1');

    expect(
      fromUrl({
        operation: 'BETWEEN',
        value: {
          start: new Date('2026-11-30T00:00:00').toISOString(),
          end: new Date('2026-12-02T00:00:00').toISOString(),
        },
      }).valueLabel.replace(/\s/g, ' '),
    ).toBe('Nov 30 – Dec 1');

    expect(
      fromUrl({
        operation: 'BETWEEN',
        value: {
          start: new Date('2026-12-01T00:00:00').toISOString(),
          end: new Date('2026-12-02T00:00:00').toISOString(),
        },
      }).valueLabel,
    ).toBe('Dec 1');

    expect(
      fromUrl({
        operation: 'BETWEEN',
        value: {
          start: new Date('2026-11-24T00:00:00').toISOString(),
          end: new Date('2026-11-26T23:59:59.999').toISOString(),
        },
      }).valueLabel.replace(/\s/g, ' '),
    ).toBe('Nov 24 – 26');
  });

  it('keeps a range that mixes relative and absolute bounds as time passes', () => {
    expect(
      fromUrl({
        operation: 'BETWEEN',
        value: {
          start: 'now-7d',
          end: new Date('2026-11-20T00:00:00').toISOString(),
        },
      }).isValid,
    ).toBe(true);
    expect(
      fromUrl({
        operation: 'BETWEEN',
        value: { start: 'now-1d', end: 'now-2d' },
      }).isValid,
    ).toBe(false);
  });

  it('reads Date values that filters already hold', () => {
    const date = new Date('2026-11-01T00:00:00');
    expect(parseDateClauseValue(date)).toBe(date);
    expect(parseDateClauseValue(new Date(Number.NaN))).toBeUndefined();
    expect(
      new QueryClause(created, {
        operation: 'AFTER',
        value: parseDateClauseValue(date),
      }).valueLabel,
    ).toBe('since Nov 1');
  });

  it('rejects values that do not fit the operation', () => {
    expect(fromUrl({ operation: 'AFTER', value: 'now-1w' }).isValid).toBe(
      false,
    );
    expect(fromUrl({ operation: 'BETWEEN', value: 'now-1h' }).isValid).toBe(
      false,
    );
    expect(
      fromUrl({
        operation: 'BETWEEN',
        value: { start: new Date('2026-12-01T10:00:00').toISOString() },
      }).isValid,
    ).toBe(false);
  });
});
