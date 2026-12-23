import { describe, expect, it } from 'vitest';
import { getProblemsRefetchInterval } from './overviewPolling';

describe('getProblemsRefetchInterval', () => {
  it('waits ten times as long as the last read took, and longer after an error', () => {
    expect(getProblemsRefetchInterval(undefined, false)).toBe(10_000);
    expect(getProblemsRefetchInterval(200, false)).toBe(10_000);
    expect(getProblemsRefetchInterval(4_000, false)).toBe(40_000);
    expect(getProblemsRefetchInterval(100_000, false)).toBe(1_000_000);
    expect(getProblemsRefetchInterval(200, true)).toBe(60_000);
    expect(getProblemsRefetchInterval(100_000, true)).toBe(1_000_000);
  });
});
