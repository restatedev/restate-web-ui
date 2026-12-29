import type { Invocation } from '@restate/data-access-admin-api-spec';
import { Badge } from '@restate/ui-badge';
import {
  HoverTooltip,
  TableDurationValue,
  TimeDetails,
} from '@restate/ui-tooltip';
import {
  durationToMilliseconds,
  formatDurations,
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
  invocation: Pick<
    Invocation,
    'duration' | 'created_at' | 'scheduled_start_at' | 'completed_at'
  >;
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

const MIN_START_DELAY_MS = 1_000;

interface DurationDetailsProps extends InvocationDurationProps {
  duration: ReturnType<typeof normaliseDuration>;
}

function DurationDetails({ invocation, duration }: DurationDetailsProps) {
  const createdAt = new Date(invocation.created_at);
  const milliseconds = durationToMilliseconds(duration);
  const completedAt = invocation.completed_at
    ? new Date(invocation.completed_at)
    : undefined;
  const countedFrom = completedAt
    ? new Date(completedAt.getTime() - milliseconds)
    : new Date(invocation.scheduled_start_at ?? createdAt);
  const isDelayed =
    countedFrom.getTime() - createdAt.getTime() >= MIN_START_DELAY_MS;
  const start = isDelayed ? countedFrom : createdAt;
  return (
    <TimeDetails
      start={start}
      end={completedAt}
      now={new Date(start.getTime() + milliseconds)}
      startLabel={isDelayed ? 'Scheduled for' : 'Created'}
      endLabel="Completed"
    />
  );
}
