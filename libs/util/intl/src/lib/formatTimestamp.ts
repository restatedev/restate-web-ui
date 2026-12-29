type TimestampOptions = {
  hasMilliseconds?: boolean;
  timeZone?: 'system' | 'UTC';
  referenceDate?: Date;
};

const formatters = new Map<string, Intl.DateTimeFormat>();

function getFormatter(
  hasYear: boolean,
  hasMilliseconds: boolean,
  timeZone: 'system' | 'UTC',
) {
  const key = [hasYear, hasMilliseconds, timeZone].join('|');
  const cached = formatters.get(key);
  if (cached) {
    return cached;
  }
  const formatter = new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric',
    ...(hasYear && { year: 'numeric' }),
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    ...(hasMilliseconds && { fractionalSecondDigits: 3 }),
    ...(timeZone === 'UTC' && { timeZone }),
  });
  formatters.set(key, formatter);
  return formatter;
}

export function formatTimestamp(
  value: Date,
  {
    hasMilliseconds = false,
    timeZone = 'system',
    referenceDate = new Date(),
  }: TimestampOptions = {},
) {
  if (isNaN(value.valueOf())) {
    return '';
  }
  const year =
    timeZone === 'UTC' ? value.getUTCFullYear() : value.getFullYear();
  const hasYear = year !== referenceDate.getFullYear();
  return getFormatter(hasYear, hasMilliseconds, timeZone).format(value);
}

const zoneFormatter = new Intl.DateTimeFormat('en', { timeZoneName: 'short' });

export function getTimeZoneLabel(value: Date) {
  return (
    zoneFormatter
      .formatToParts(value)
      .find(({ type }) => type === 'timeZoneName')?.value ?? 'Local'
  );
}

const PRECISE_BELOW_MS = 60_000;

export function formatTimestampRange(
  start: Date,
  end: Date,
  referenceDate = new Date(),
) {
  const hasMilliseconds =
    Math.abs(end.getTime() - start.getTime()) < PRECISE_BELOW_MS;
  return {
    start: formatTimestamp(start, { hasMilliseconds, referenceDate }),
    end: formatTimestamp(end, { hasMilliseconds, referenceDate }),
  };
}
