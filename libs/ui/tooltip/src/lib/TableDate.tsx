import { Badge } from '@restate/ui-badge';
import { formatDurations, formatRoundedDuration } from '@restate/util-intl';
import { getDuration, useSnapshotTime } from '@restate/util-snapshot-time';
import { DateTooltip } from './DateTooltip';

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

export function TableDate({
  value,
  tooltipTitle,
  pastPrefix,
  inline,
}: {
  value?: string;
  tooltipTitle: string;
  pastPrefix?: string;
  inline?: boolean;
}) {
  const lastSnapshot = useSnapshotTime();
  if (!value) {
    return null;
  }
  const date = new Date(value);
  const elapsed = date.getTime() - lastSnapshot;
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
        {prefix && <span className="font-normal text-muted">{prefix}</span>}
        <DateTooltip date={date} title={tooltipTitle}>
          <TableDurationValue
            milliseconds={elapsed}
            detailed={formatDurations(getDuration(elapsed))}
            relative
          />
        </DateTooltip>
        {isPast && (
          <span className="text-2xs font-normal text-subtle"> ago</span>
        )}
      </time>
    </Badge>
  );
}
