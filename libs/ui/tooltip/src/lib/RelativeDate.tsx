import { formatDurations, formatRoundedDuration } from '@restate/util-intl';
import { useDurationSinceLastSnapshot } from '@restate/util-snapshot-time';
import { tv } from '@restate/util-styles';
import { ReactNode } from 'react';
import { DateTooltip } from './DateTooltip';
import { JUST_NOW_MS, useAgeFromNow } from './useAgeFromNow';

const styles = tv({
  base: 'text-xs text-tertiary tabular-nums',
});

interface RelativeDateProps {
  date: string;
  title: string;
  className?: string;
  showAgo?: boolean;
  tooltipClassName?: string;
  live?: boolean;
}

function RelativeDateLabel({
  date,
  title,
  className,
  tooltipClassName,
  ariaLabel,
  children,
}: Omit<RelativeDateProps, 'showAgo' | 'live'> & {
  ariaLabel?: string;
  children: ReactNode;
}) {
  return (
    <DateTooltip
      date={new Date(date)}
      title={title}
      className={tooltipClassName}
    >
      <time
        dateTime={date}
        aria-label={ariaLabel}
        className={styles({ className })}
      >
        {children}
      </time>
    </DateTooltip>
  );
}

function SnapshotRelativeDate({
  showAgo = true,
  ...props
}: Omit<RelativeDateProps, 'live'>) {
  const durationSinceLastSnapshot = useDurationSinceLastSnapshot();
  const duration = formatDurations(durationSinceLastSnapshot(props.date));
  return (
    <RelativeDateLabel
      {...props}
      ariaLabel={showAgo ? undefined : `${duration} ago`}
    >
      {duration}
      {showAgo && ' ago'}
    </RelativeDateLabel>
  );
}

function LiveRelativeDate({
  showAgo = true,
  ...props
}: Omit<RelativeDateProps, 'live'>) {
  const age = useAgeFromNow(props.date);
  if (age < JUST_NOW_MS) {
    return <RelativeDateLabel {...props}>just now</RelativeDateLabel>;
  }
  const duration = formatRoundedDuration(age - (age % JUST_NOW_MS), {
    relative: true,
  });
  return (
    <RelativeDateLabel
      {...props}
      ariaLabel={showAgo ? undefined : `${duration} ago`}
    >
      {duration}
      {showAgo && ' ago'}
    </RelativeDateLabel>
  );
}

export function RelativeDate({ live = false, ...props }: RelativeDateProps) {
  return live ? (
    <LiveRelativeDate {...props} />
  ) : (
    <SnapshotRelativeDate {...props} />
  );
}
