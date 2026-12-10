import { formatDurations, formatRoundedDuration } from '@restate/util-intl';
import { useDurationSinceLastSnapshot } from '@restate/util-snapshot-time';
import { tv } from '@restate/util-styles';
import { ReactNode, useEffect, useState } from 'react';
import { DateTooltip } from './DateTooltip';

const styles = tv({
  base: 'text-xs text-tertiary tabular-nums',
});

const JUST_NOW_MS = 10_000;
const MINUTE_MS = 60_000;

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

function useAgeFromNow(date: string) {
  const [now, setNow] = useState(() => Date.now());
  const age = Math.max(0, now - new Date(date).getTime());
  useEffect(() => {
    if (!Number.isFinite(age)) return;
    const step = age < MINUTE_MS ? JUST_NOW_MS : MINUTE_MS;
    const timeout = setTimeout(() => setNow(Date.now()), step - (age % step));
    return () => clearTimeout(timeout);
  }, [age]);
  return age;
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
