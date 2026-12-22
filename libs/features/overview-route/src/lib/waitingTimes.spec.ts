import { describe, expect, it } from 'vitest';
import { formatOldestWait, getOldestDueAt } from './waitingTimes';

describe('waiting to run', () => {
  it('measures the oldest wait in whole seconds from when it became due', () => {
    const asOf = '2026-12-03T12:02:10.400Z';

    expect(formatOldestWait('2026-12-03T12:02:10.000Z', asOf)).toBe('<1s');
    expect(formatOldestWait('2026-12-03T12:02:06.000Z', asOf)).toBe('4s');
    expect(formatOldestWait('2026-12-03T10:00:00.000Z', asOf)).toBe('2h 2m');
    expect(formatOldestWait(undefined, asOf)).toBeUndefined();
  });

  it('takes the earliest due time of a group of services', () => {
    expect(
      getOldestDueAt([
        undefined,
        '2026-12-03T12:00:00.000Z',
        '2026-12-03T11:00:00.000Z',
      ]),
    ).toBe('2026-12-03T11:00:00.000Z');
    expect(getOldestDueAt([undefined])).toBeUndefined();
  });
});
