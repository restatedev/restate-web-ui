import { resolveDateBound } from '@restate/ui-query-builder';
import { isRelativeTime, type RelativeTime } from '@restate/util-humantime';

export type DateBound = Date | RelativeTime;
export type DateRangeBound = 'start' | 'end';
export interface DateInputRange {
  start?: DateBound;
  end?: DateBound;
}

export type ParsedDateInput =
  | { kind: 'empty' }
  | { kind: 'now' }
  | { kind: 'value'; value: DateBound };

const DURATION_REGEXP =
  /^(?:now\s*)?-?\s*(\d+)\s*(m|mins?|minutes?|h|hrs?|hours?|d|days?|w|wks?|weeks?)(?:\s+ago)?$/i;

const LOCAL_DATE_TIME_REGEXP =
  /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;

export function parseDurationInput(text: string): RelativeTime | undefined {
  const match = DURATION_REGEXP.exec(text.trim());
  const amount = Number(match?.[1]);
  const unit = match?.[2]?.toLowerCase();
  if (!unit || !Number.isSafeInteger(amount) || amount <= 0) {
    return undefined;
  }
  if (unit.startsWith('w')) {
    return `now-${amount * 7}d`;
  }
  if (unit.startsWith('d')) {
    return `now-${amount}d`;
  }
  if (unit.startsWith('h')) {
    return `now-${amount}h`;
  }
  return `now-${amount}m`;
}

export function parseDateInput(text: string): ParsedDateInput | undefined {
  const value = text.trim();
  if (!value) {
    return { kind: 'empty' };
  }
  if (value.toLowerCase() === 'now') {
    return { kind: 'now' };
  }
  if (isRelativeTime(value)) {
    return { kind: 'value', value };
  }
  const duration = parseDurationInput(value);
  if (duration) {
    return { kind: 'value', value: duration };
  }
  const local = LOCAL_DATE_TIME_REGEXP.exec(value);
  if (local) {
    const [, year, month, day, hours = '0', minutes = '0', seconds = '0'] =
      local;
    const date = new Date(
      Number(year),
      Number(month) - 1,
      Number(day),
      Number(hours),
      Number(minutes),
      Number(seconds),
    );
    return Number.isNaN(date.valueOf()) || date.getDate() !== Number(day)
      ? undefined
      : { kind: 'value', value: date };
  }
  if (/^\d{4}-\d{2}-\d{2}T.+(Z|[+-]\d{2}:?\d{2})$/.test(value)) {
    const date = new Date(value);
    return Number.isNaN(date.valueOf())
      ? undefined
      : { kind: 'value', value: date };
  }
  return undefined;
}

function pad(value: number) {
  return String(value).padStart(2, '0');
}

export function formatDateInput(value?: DateBound) {
  if (value === undefined) {
    return '';
  }
  if (typeof value === 'string') {
    return value;
  }
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())} ${pad(value.getHours())}:${pad(value.getMinutes())}`;
}

function startOfDay(value: Date) {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
}

function endOfDay(value: Date) {
  const date = new Date(value);
  date.setHours(23, 59, 59, 999);
  return date;
}

export function getLastInstant(value: DateBound, now = Date.now()) {
  const time = resolveDateBound(value, now);
  return startOfDay(new Date(time)).getTime() === time ? time - 1 : time;
}

export function pickCalendarDay(
  range: DateInputRange,
  bound: DateRangeBound,
  day: Date,
  now = Date.now(),
): DateInputRange {
  const dayStart = startOfDay(day);
  const dayEnd = endOfDay(day);
  if (bound === 'start') {
    const keepsEnd =
      !range.end || resolveDateBound(range.end, now) > dayStart.getTime();
    return { start: dayStart, end: keepsEnd ? range.end : undefined };
  }
  if (range.start && resolveDateBound(range.start, now) > dayEnd.getTime()) {
    return { start: dayStart, end: undefined };
  }
  return {
    start: range.start,
    end: dayEnd.getTime() >= now ? undefined : dayEnd,
  };
}
