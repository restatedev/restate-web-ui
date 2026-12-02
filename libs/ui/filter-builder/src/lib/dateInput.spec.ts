import { describe, expect, it } from 'vitest';
import {
  formatDateInput,
  getLastInstant,
  parseDateInput,
  parseDurationInput,
  pickCalendarDay,
} from './dateInput';

describe('parseDurationInput', () => {
  it('reads short and long durations', () => {
    expect(parseDurationInput('45m')).toBe('now-45m');
    expect(parseDurationInput('6 hours')).toBe('now-6h');
    expect(parseDurationInput('3d')).toBe('now-3d');
    expect(parseDurationInput('3 days ago')).toBe('now-3d');
    expect(parseDurationInput('2w')).toBe('now-14d');
    expect(parseDurationInput('now-6h')).toBe('now-6h');
  });

  it('ignores text that is not a duration', () => {
    expect(parseDurationInput('45')).toBeUndefined();
    expect(parseDurationInput('0m')).toBeUndefined();
    expect(parseDurationInput('hour')).toBeUndefined();
  });
});

describe('parseDateInput', () => {
  it('reads empty, now and relative values', () => {
    expect(parseDateInput('  ')).toEqual({ kind: 'empty' });
    expect(parseDateInput('Now')).toEqual({ kind: 'now' });
    expect(parseDateInput('now-6h')).toEqual({
      kind: 'value',
      value: 'now-6h',
    });
    expect(parseDateInput('3d')).toEqual({ kind: 'value', value: 'now-3d' });
  });

  it('reads local dates and ISO timestamps', () => {
    expect(parseDateInput('2026-12-01 10:30')).toEqual({
      kind: 'value',
      value: new Date(2026, 11, 1, 10, 30),
    });
    expect(parseDateInput('2026-12-01')).toEqual({
      kind: 'value',
      value: new Date(2026, 11, 1),
    });
    expect(parseDateInput('2026-12-01T10:30:00Z')).toEqual({
      kind: 'value',
      value: new Date('2026-12-01T10:30:00Z'),
    });
  });

  it('reads a day without a time in To as the end of that day', () => {
    expect(parseDateInput('2026-12-01', 'end')).toEqual({
      kind: 'value',
      value: new Date(2026, 11, 1, 23, 59, 59, 999),
    });
    expect(parseDateInput('2026-12-01 10:30', 'end')).toEqual({
      kind: 'value',
      value: new Date(2026, 11, 1, 10, 30),
    });
  });

  it('rejects dates that do not exist', () => {
    expect(parseDateInput('2026-02-30')).toBeUndefined();
    expect(parseDateInput('2026-13-01')).toBeUndefined();
    expect(parseDateInput('2026-12-01 10:60')).toBeUndefined();
    expect(parseDateInput('2026-12-01 24:00')).toBeUndefined();
    expect(parseDateInput('2026-02-30T12:00:00Z')).toBeUndefined();
    expect(parseDateInput('0050-01-01')).toBeUndefined();
    expect(parseDateInput('2026-12-0')).toBeUndefined();
    expect(parseDateInput('yesterday')).toBeUndefined();
  });
});

describe('formatDateInput', () => {
  it('writes values the parser reads back', () => {
    const date = new Date(2026, 11, 1, 9, 5);
    expect(formatDateInput(date)).toBe('2026-12-01 09:05');
    expect(parseDateInput(formatDateInput(date))).toEqual({
      kind: 'value',
      value: date,
    });
    expect(formatDateInput('now-6h')).toBe('now-6h');
    expect(formatDateInput(undefined)).toBe('');
  });
});

describe('pickCalendarDay', () => {
  const now = new Date(2026, 11, 2, 12, 0).getTime();
  const day = (date: number, month = 10) => new Date(2026, month, date);
  const endOf = (date: number, month = 10) =>
    new Date(2026, month, date, 23, 59, 59, 999);

  it('sets From to the start of the day and keeps a later To', () => {
    expect(
      pickCalendarDay(
        { start: 'now-1h', end: endOf(28) },
        'start',
        day(24),
        now,
      ),
    ).toEqual({ start: day(24), end: endOf(28) });
  });

  it('drops a To that is before the new From', () => {
    expect(pickCalendarDay({ end: endOf(20) }, 'start', day(24), now)).toEqual({
      start: day(24),
      end: undefined,
    });
  });

  it('sets only To to the end of the day', () => {
    expect(pickCalendarDay({ start: 'now-30d' }, 'end', day(26), now)).toEqual({
      start: 'now-30d',
      end: endOf(26),
    });
  });

  it('leaves To open when the day is today', () => {
    expect(pickCalendarDay({ start: day(24) }, 'end', day(2, 11), now)).toEqual(
      { start: day(24), end: undefined },
    );
  });

  it('starts over when To is before From', () => {
    expect(pickCalendarDay({ start: 'now-1h' }, 'end', day(26), now)).toEqual({
      start: day(26),
      end: undefined,
    });
  });
});

describe('getLastInstant', () => {
  it('moves a midnight end back into the previous day', () => {
    const midnight = new Date(2026, 10, 27);
    expect(getLastInstant(midnight)).toBe(midnight.getTime() - 1);
    const evening = new Date(2026, 10, 26, 18, 30);
    expect(getLastInstant(evening)).toBe(evening.getTime());
  });
});
