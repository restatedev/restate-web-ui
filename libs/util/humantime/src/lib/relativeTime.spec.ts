import { describe, expect, it } from 'vitest';
import {
  isRelativeTime,
  parseRelativeTime,
  resolveRelativeTime,
} from './relativeTime.js';

describe('relative time', () => {
  it('parses minutes, hours and days before now', () => {
    expect(parseRelativeTime('now-15m')).toEqual({
      amount: 15,
      unit: 'm',
      ms: 15 * 60 * 1000,
    });
    expect(parseRelativeTime('now-24h')?.ms).toBe(24 * 60 * 60 * 1000);
    expect(parseRelativeTime('now-7d')?.ms).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it('rejects anything else', () => {
    for (const value of [
      'now',
      'now-0h',
      'now+1h',
      'now-1w',
      'now-1.5h',
      ' now-1h',
      '2026-12-01T10:00:00.000Z',
      1,
      undefined,
    ]) {
      expect(isRelativeTime(value)).toBe(false);
    }
  });

  it('resolves relative times against now and keeps other values', () => {
    const now = Date.parse('2026-12-02T12:00:00.000Z');
    expect(resolveRelativeTime('now-1h', now)).toBe('2026-12-02T11:00:00.000Z');
    expect(resolveRelativeTime('now-1d', now)).toBe('2026-12-01T12:00:00.000Z');
    expect(resolveRelativeTime('2026-12-01T10:00:00.000Z', now)).toBe(
      '2026-12-01T10:00:00.000Z',
    );
  });
});
