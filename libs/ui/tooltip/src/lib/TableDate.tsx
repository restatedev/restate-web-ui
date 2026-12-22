import { Badge } from '@restate/ui-badge';
import { formatDurations, formatRoundedDuration } from '@restate/util-intl';
import { getDuration, useSnapshotTime } from '@restate/util-snapshot-time';
import { DateTooltip } from './DateTooltip';
import { floorAge, useAgeFromNow } from './useAgeFromNow';

export function TableDurationValue({
  milliseconds,
  detailed,
  relative,
}: {
  milliseconds: number;
  detailed: string;
  relative?: boolean;
}) {
  const rounded = formatRoundedDuration(milliseconds, { relative });
  if (rounded === detailed) return rounded;
  return (
    <>
      <span className="@min-[9rem]/time:hidden">{rounded}</span>
      <span className="hidden @min-[9rem]/time:inline">{detailed}</span>
    </>
  );
}

interface TableDateProps {
  value?: string;
  tooltipTitle: string;
  pastPrefix?: string;
  inline?: boolean;
  live?: boolean;
}

type TableDateLabelProps = Omit<TableDateProps, 'value' | 'live'> & {
  value: string;
  elapsed: number;
};

function TableDateLabel({
  value,
  elapsed,
  tooltipTitle,
  pastPrefix,
  inline,
}: TableDateLabelProps) {
  const isNow = elapsed === 0;
  const isPast = elapsed < 0;
  const prefix = isPast ? pastPrefix : 'in ';

  return (
    <Badge
      borderless
      className={
        inline
          ? 'shrink-0 bg-transparent p-0 tabular-nums'
          : '@container/time w-full bg-transparent pl-0 tabular-nums'
      }
    >
      <time dateTime={value} className="w-full truncate">
        {!isNow && prefix && (
          <span className="font-normal text-muted">{prefix}</span>
        )}
        <DateTooltip date={new Date(value)} title={tooltipTitle}>
          {isNow ? (
            'just now'
          ) : (
            <TableDurationValue
              milliseconds={elapsed}
              detailed={formatDurations(getDuration(elapsed))}
              relative
            />
          )}
        </DateTooltip>
        {isPast && (
          <span className="text-2xs font-normal text-subtle"> ago</span>
        )}
      </time>
    </Badge>
  );
}

function LiveTableDate(props: Omit<TableDateLabelProps, 'elapsed'>) {
  const age = useAgeFromNow(props.value);
  return <TableDateLabel {...props} elapsed={-floorAge(age)} />;
}

export function TableDate({ value, live = false, ...props }: TableDateProps) {
  const lastSnapshot = useSnapshotTime();
  if (!value) {
    return null;
  }
  if (live) {
    return <LiveTableDate {...props} value={value} />;
  }
  return (
    <TableDateLabel
      {...props}
      value={value}
      elapsed={new Date(value).getTime() - lastSnapshot}
    />
  );
}
