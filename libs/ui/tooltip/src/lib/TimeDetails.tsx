import { ReactNode } from 'react';
import { Copy } from '@restate/ui-copy';
import {
  formatDateToISO,
  formatDurations,
  formatTimestamp,
  formatTimestampRange,
  getTimeZoneLabel,
} from '@restate/util-intl';
import { getDuration } from '@restate/util-snapshot-time';
import { tv } from '@restate/util-styles';

type TimeRow = { label?: string; value: ReactNode; copyText?: string };

const styles = tv({
  slots: {
    root: 'flex flex-col gap-1.5 py-1 text-xs break-normal whitespace-nowrap',
    title: 'font-semibold text-inverse',
    rows: 'grid grid-cols-[auto_auto_auto] items-center justify-start gap-x-3 gap-y-1',
    label: 'text-inverse-tertiary',
    value: 'text-inverse-secondary tabular-nums',
    copy: 'rounded-xs bg-transparent hover:bg-inverse-emphasis pressed:bg-inverse-strong [&_svg]:text-inverse-secondary',
  },
  variants: { hasLabel: { false: { value: 'col-span-2' }, true: {} } },
});

function getPointRows(date: Date, hasUtc?: boolean): TimeRow[] {
  const local = formatTimestamp(date);
  const zone = getTimeZoneLabel(date);
  if (!hasUtc) {
    return [{ value: local }];
  }
  return [
    ...(zone === 'UTC' ? [] : [{ label: zone, value: local }]),
    { label: 'UTC', value: formatTimestamp(date, { timeZone: 'UTC' }) },
  ];
}

function getRangeRows({
  start,
  end,
  now,
  endNote,
  hasDuration = true,
  startLabel = 'Started',
  endLabel = 'Ended',
}: Omit<TimeDetailsProps, 'title' | 'hasUtc' | 'isCopyable'>): TimeRow[] {
  const until = end ?? now ?? start;
  const text = formatTimestampRange(start, until);
  const duration = formatDurations(
    getDuration(Math.max(0, until.getTime() - start.getTime())),
  );
  return [
    { label: startLabel, value: text.start, copyText: formatDateToISO(start) },
    ...(end
      ? [{ label: endLabel, value: text.end, copyText: formatDateToISO(end) }]
      : endNote
        ? [{ label: endLabel, value: endNote }]
        : []),
    ...(!hasDuration || (endNote && !end)
      ? []
      : [{ label: 'Duration', value: end ? duration : `${duration} so far` }]),
  ];
}

export interface TimeDetailsProps {
  title?: ReactNode;
  start: Date;
  end?: Date;
  now?: Date;
  endNote?: ReactNode;
  startLabel?: string;
  endLabel?: string;
  hasUtc?: boolean;
  hasDuration?: boolean;
  isCopyable?: boolean;
}

export function TimeDetails({
  title,
  start,
  end,
  now,
  endNote,
  startLabel,
  endLabel,
  hasUtc,
  hasDuration,
  isCopyable,
}: TimeDetailsProps) {
  const isRange = Boolean(end || now || endNote);
  const rows = isRange
    ? getRangeRows({
        start,
        end,
        now,
        endNote,
        hasDuration,
        startLabel,
        endLabel,
      })
    : getPointRows(start, hasUtc);
  const { root, rows: list, title: heading, label, copy } = styles();
  return (
    <div className={root()}>
      {title && <div className={heading()}>{title}</div>}
      <dl className={list()}>
        {rows.map((row, index) => {
          const copyText =
            row.copyText ?? (index === 0 ? formatDateToISO(start) : undefined);
          return (
            <div key={row.label ?? index} className="contents">
              {row.label && <dt className={label()}>{row.label}</dt>}
              <dd className={styles({ hasLabel: Boolean(row.label) }).value()}>
                {row.value}
              </dd>
              <dd className="h-4">
                {isCopyable && copyText && (
                  <Copy copyText={copyText} size="2xs" className={copy()} />
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}
