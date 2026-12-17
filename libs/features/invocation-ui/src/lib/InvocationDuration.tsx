import type { Invocation } from '@restate/data-access-admin-api-spec';
import { Badge } from '@restate/ui-badge';
import { HoverTooltip, TableDurationValue } from '@restate/ui-tooltip';
import {
  durationToMilliseconds,
  formatDateTime,
  formatDurations,
  formatRange,
  normaliseDuration,
  parseISODuration,
} from '@restate/util-intl';
import { tv } from '@restate/util-styles';

const durationTextStyles = tv({
  base: 'w-full truncate',
  variants: {
    isOngoing: { true: 'font-normal text-muted', false: '' },
  },
});

export interface InvocationDurationProps {
  invocation: Pick<Invocation, 'duration' | 'created_at' | 'completed_at'>;
}

export function InvocationDuration({ invocation }: InvocationDurationProps) {
  if (!invocation.duration) {
    return null;
  }
  const durationObject = normaliseDuration(
    parseISODuration(invocation.duration),
  );
  const isCompleted = Boolean(invocation.completed_at);
  return (
    <Badge
      borderless
      className="@container/time w-full justify-end bg-transparent pl-0 text-end tabular-nums"
    >
      <HoverTooltip
        className="mx-[-0.1em] max-w-full truncate rounded-xs px-[0.1em] underline decoration-subtle decoration-dashed decoration-from-font underline-offset-[0.2em] hover:bg-tint"
        content={
          <DurationDetails invocation={invocation} duration={durationObject} />
        }
      >
        <span
          className={durationTextStyles({
            isOngoing: !isCompleted,
          })}
        >
          <TableDurationValue
            milliseconds={durationToMilliseconds(durationObject)}
            detailed={formatDurations(durationObject)}
          />
        </span>
      </HoverTooltip>
    </Badge>
  );
}

interface DurationDetailsProps extends InvocationDurationProps {
  duration: ReturnType<typeof normaliseDuration>;
}

function DurationDetails({ invocation, duration }: DurationDetailsProps) {
  const createdAt = new Date(invocation.created_at);
  const completedAt = invocation.completed_at
    ? new Date(invocation.completed_at)
    : undefined;
  return (
    <div className="flex flex-col gap-3">
      <div className="text-base font-semibold capitalize">Duration</div>
      <div className="inline font-medium">
        <div className="inline font-normal opacity-80">
          {completedAt ? (
            formatRange(createdAt, completedAt)
          ) : (
            <span>{formatDateTime(createdAt, 'system')} – now</span>
          )}
        </div>
        <div className="inline font-semibold">
          {'  '}({formatDurations(duration)})
        </div>
      </div>
    </div>
  );
}
