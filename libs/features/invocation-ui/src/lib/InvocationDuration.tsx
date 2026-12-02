import type { Invocation } from '@restate/data-access-admin-api-spec';
import { Badge } from '@restate/ui-badge';
import { HoverTooltip } from '@restate/ui-tooltip';
import { Ellipsis } from '@restate/ui-loading';
import {
  durationToMilliseconds,
  formatDateTime,
  formatDurations,
  formatRange,
  formatRoundedDuration,
  normaliseDuration,
  parseISODuration,
} from '@restate/util-intl';
import { tv } from '@restate/util-styles';
import { useInvocationTableLook } from './InvocationTableLook';

const durationTextStyles = tv({
  base: 'w-full truncate',
  variants: {
    isOngoing: { true: 'font-normal text-muted', false: '' },
  },
});

export interface InvocationDurationProps {
  invocation: Pick<Invocation, 'duration' | 'created_at' | 'completed_at'>;
}

// Extracted from the main invocation table for reuse by tenant view.
export function InvocationDuration({ invocation }: InvocationDurationProps) {
  const look = useInvocationTableLook();
  if (!invocation.duration) {
    return null;
  }
  const durationObject = normaliseDuration(
    parseISODuration(invocation.duration),
  );
  const formatted = formatDurations(durationObject);
  const isCompact = look === 'compact';
  const shown = isCompact
    ? formatRoundedDuration(durationToMilliseconds(durationObject))
    : formatted;
  const createdAt = new Date(invocation.created_at);
  const completedAt = invocation.completed_at
    ? new Date(invocation.completed_at)
    : undefined;
  const isCompleted = !!completedAt;
  return (
    <Badge borderless className="w-full bg-transparent pl-0">
      <HoverTooltip
        className="mx-[-0.1em] max-w-full truncate rounded-xs px-[0.1em] underline decoration-subtle decoration-dashed decoration-from-font underline-offset-[0.2em] hover:bg-tint"
        content={
          <div className="flex flex-col gap-3">
            <div className="text-base font-semibold capitalize">Duration</div>
            <div className="inline font-medium">
              <div className="inline font-normal opacity-80">
                {isCompleted ? (
                  formatRange(createdAt, completedAt)
                ) : (
                  <span>
                    {formatDateTime(createdAt, 'system')} –{' '}
                    <Ellipsis>now</Ellipsis>
                  </span>
                )}
              </div>
              <div className="inline font-semibold">
                {'  '}({formatted})
              </div>
            </div>
          </div>
        }
      >
        <span
          className={durationTextStyles({
            isOngoing: isCompact && !isCompleted,
          })}
        >
          {shown} {!isCompleted && !isCompact && <Ellipsis />}
        </span>
      </HoverTooltip>
    </Badge>
  );
}
