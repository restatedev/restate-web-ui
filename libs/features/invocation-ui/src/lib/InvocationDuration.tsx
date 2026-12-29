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
  return (
    <TimeDetails
      start={createdAt}
      end={
        invocation.completed_at ? new Date(invocation.completed_at) : undefined
      }
      now={new Date(createdAt.getTime() + durationToMilliseconds(duration))}
      startLabel="Created"
      endLabel="Completed"
    />
  );
}
