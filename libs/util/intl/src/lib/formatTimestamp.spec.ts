import { describe, expect, it } from 'vitest';
import { formatTimestamp, formatTimestampRange } from './formatTimestamp';

const now = new Date('2026-12-29T12:00:00Z');
const plain = (text: string) => text.replace(/\u202f/g, ' ');

describe('formatTimestamp', () => {
  it('leaves out the current year and the milliseconds', () => {
    expect(
      plain(
        formatTimestamp(new Date('2026-11-16T13:54:03.240Z'), {
          referenceDate: now,
        }),
      ),
    ).toBe('Nov 16, 1:54:03 PM');
  });

  it('shows another year', () => {
    expect(
      plain(
        formatTimestamp(new Date('2025-11-16T13:54:03.240Z'), {
          referenceDate: now,
        }),
      ),
    ).toBe('Nov 16, 2025, 1:54:03 PM');
  });

  it('shows the year when UTC is already in the next one', () => {
    const newYearsEve = Object.assign(new Date('2027-01-01T01:00:00Z'), {
      getFullYear: () => 2026,
    });
    expect(
      plain(
        formatTimestamp(newYearsEve, { timeZone: 'UTC', referenceDate: now }),
      ),
    ).toBe('Jan 1, 2027, 1:00:00 AM');
  });

  it('returns nothing for an invalid date', () => {
    expect(formatTimestamp(new Date('nope'))).toBe('');
  });
});

describe('formatTimestampRange', () => {
  const range = (start: string, end: string) => {
    const text = formatTimestampRange(new Date(start), new Date(end), now);
    return [plain(text.start), plain(text.end)];
  };

  it('shows milliseconds for a short step', () => {
    expect(
      range('2026-11-16T13:54:03.240Z', '2026-11-16T13:54:03.259Z'),
    ).toEqual(['Nov 16, 1:54:03.240 PM', 'Nov 16, 1:54:03.259 PM']);
  });

  it('leaves out the milliseconds of a long wait', () => {
    expect(
      range('2026-11-16T13:54:03.240Z', '2026-11-17T12:02:55.565Z'),
    ).toEqual(['Nov 16, 1:54:03 PM', 'Nov 17, 12:02:55 PM']);
  });
});
