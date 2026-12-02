import { DurationFormat } from '@formatjs/intl-durationformat';
import {
  durationToMilliseconds,
  formatCompactISODuration,
  formatDurations,
  formatMilliseconds,
  formatRoundedDuration,
} from './formatDuration';

describe('formatDurations', () => {
  it.each([
    [{ milliseconds: 331 }, '331ms'],
    [{ seconds: 0.331 }, '331ms'],
    [{ milliseconds: 999 }, '999ms'],
    [{ seconds: 1 }, '1s'],
    [{ seconds: 1, milliseconds: 31 }, '1.031s'],
  ])('formats %o as %s', (duration, expected) => {
    expect(formatDurations(duration)).toBe(expected);
  });

  it('formats a duration only once', () => {
    const formatToParts = vi.spyOn(DurationFormat.prototype, 'formatToParts');
    const duration = { minutes: 41, seconds: 3, milliseconds: 0 };
    expect(formatDurations(duration)).toBe('41m 3s');
    expect(formatDurations({ ...duration })).toBe('41m 3s');
    expect(formatToParts).toHaveBeenCalledTimes(1);
    formatToParts.mockRestore();
  });

  it('keeps durations with the same numbers apart by style', () => {
    const duration = { minutes: 1, seconds: 30 };
    expect(formatDurations(duration)).toBe('1m 30s');
    expect(formatDurations(duration, { style: 'long' })).toBe(
      '1 minute, 30 seconds',
    );
    expect(formatDurations(duration)).toBe('1m 30s');
  });

  it('keeps durations apart when the same numbers sit in other units', () => {
    expect(formatDurations({ hours: 3, minutes: 0 })).toBe('3h');
    expect(formatDurations({ minutes: 3, seconds: 0 })).toBe('3m');
  });

  it('formats correctly after more durations than it keeps', () => {
    for (let seconds = 1; seconds <= 2_100; seconds++) {
      formatDurations({ hours: 1, seconds });
    }
    expect(formatDurations({ hours: 1, seconds: 7 })).toBe('1h 7s');
    expect(formatDurations({ hours: 1, seconds: 2_050 })).toBe('1h 2,050s');
  });
});

describe('formatCompactISODuration', () => {
  it.each([
    ['PT49H', '2.04d'],
    ['PT1H11M59S', '1.18h'],
    ['PT7M30S', '7.5m'],
    ['PT7.588S', '7.59s'],
    ['PT0.017S', '17ms'],
    ['PT0S', '0ms'],
    ['invalid', 'invalid'],
  ])('formats %s as %s', (duration, expected) => {
    expect(formatCompactISODuration(duration)).toBe(expected);
  });
});

describe('formatMilliseconds', () => {
  it.each([
    [0, '0ms'],
    [17, '17ms'],
    [999, '999ms'],
    [1000, '1s'],
    [7588, '7.588s'],
    [90000, '1m 30s'],
  ])('formats %d milliseconds as %s', (milliseconds, expected) => {
    expect(formatMilliseconds(milliseconds)).toBe(expected);
  });
});

describe('formatRoundedDuration', () => {
  const second = 1000;
  const minute = 60 * second;
  const hour = 60 * minute;

  it.each([
    [487, '487ms'],
    [1354, '1.4s'],
    [9960, '10s'],
    [12_487, '12s'],
    [59_600, '1m'],
    [5 * minute + 13 * second, '5m'],
    [59 * minute + 40 * second, '1h'],
    [22 * hour + 59 * minute, '23h'],
    [23 * hour + 40 * minute, '1d'],
    [-(3 * hour), '3h'],
  ])('rounds %d ms to %s', (milliseconds, expected) => {
    expect(formatRoundedDuration(milliseconds)).toBe(expected);
  });

  it.each([
    [300, '1s'],
    [1354, '1s'],
    [21 * hour + 11 * minute, '21h'],
  ])('rounds %d ms ago to %s', (milliseconds, expected) => {
    expect(formatRoundedDuration(milliseconds, { relative: true })).toBe(
      expected,
    );
  });

  it('turns duration parts into milliseconds', () => {
    expect(durationToMilliseconds({ hours: 1, minutes: 2, seconds: 3.5 })).toBe(
      hour + 2 * minute + 3500,
    );
  });
});
