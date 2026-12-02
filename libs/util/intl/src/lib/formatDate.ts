const shortOptions: Intl.DateTimeFormatOptions = {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
};
const shortFormatter = new Intl.DateTimeFormat('en', shortOptions);
const shortWithYearFormatter = new Intl.DateTimeFormat('en', {
  ...shortOptions,
  year: 'numeric',
});

const dayOptions: Intl.DateTimeFormatOptions = {
  month: 'short',
  day: 'numeric',
};
const dayFormatter = new Intl.DateTimeFormat('en', dayOptions);
const dayWithYearFormatter = new Intl.DateTimeFormat('en', {
  ...dayOptions,
  year: 'numeric',
});

function isSameYear(dates: Date[], referenceDate: Date) {
  return dates.every(
    (date) => date.getFullYear() === referenceDate.getFullYear(),
  );
}

function getShortFormatter(dates: Date[], referenceDate: Date) {
  return isSameYear(dates, referenceDate)
    ? shortFormatter
    : shortWithYearFormatter;
}

function getDayFormatter(dates: Date[], referenceDate: Date) {
  return isSameYear(dates, referenceDate) ? dayFormatter : dayWithYearFormatter;
}

export function formatShortDate(value: Date, referenceDate: Date = new Date()) {
  if (isNaN(value.valueOf())) {
    return '';
  }
  return getDayFormatter([value], referenceDate).format(value);
}

export function formatDayRange(
  start: Date,
  end: Date,
  referenceDate: Date = new Date(),
) {
  if (isNaN(start.valueOf()) || isNaN(end.valueOf())) {
    return '';
  }
  return getDayFormatter([start, end], referenceDate).formatRange(start, end);
}

export function formatShortDateTime(
  value: Date,
  referenceDate: Date = new Date(),
) {
  if (isNaN(value.valueOf())) {
    return '';
  }
  return getShortFormatter([value], referenceDate).format(value);
}

export function formatDateRange(
  start: Date,
  end: Date,
  referenceDate: Date = new Date(),
) {
  if (isNaN(start.valueOf()) || isNaN(end.valueOf())) {
    return '';
  }
  return getShortFormatter([start, end], referenceDate).formatRange(start, end);
}

export function formatTimeZoneName(
  value: Date = new Date(),
  timeZoneName: Intl.DateTimeFormatOptions['timeZoneName'] = 'short',
) {
  return (
    new Intl.DateTimeFormat('en', { timeZoneName })
      .formatToParts(value)
      .find((part) => part.type === 'timeZoneName')?.value ?? ''
  );
}
