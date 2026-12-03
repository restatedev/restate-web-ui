import { Invocation } from '@restate/data-access-admin-api-spec';
import { Badge } from '@restate/ui-badge';
import { DateTooltip } from '@restate/ui-tooltip';
import { formatDurations, formatRoundedDuration } from '@restate/util-intl';
import {
  useDurationSinceLastSnapshot,
  useSnapshotTime,
} from '@restate/util-snapshot-time';
import { ComponentType } from 'react';
import { Retention } from './Retention';
import { tv } from '@restate/util-styles';
import { useInvocationTableLook } from './InvocationTableLook';
import { useStatusFit } from './StatusFit';

const styles = tv({
  slots: {
    root: 'max-w-full truncate border-none bg-transparent py-0 text-2xs font-normal text-subtle',
    text: '',
    value: '',
    prefix: '',
    anchor: '',
  },
  variants: {
    isFit: {
      true: {
        root: 'min-w-0 overflow-visible pr-0',
        text: 'flex h-lh min-w-0 flex-wrap-reverse content-end overflow-hidden whitespace-nowrap',
        value: 'min-w-[3.5ch] tabular-nums',
        prefix: 'whitespace-pre',
        anchor: 'h-lh w-0',
      },
      false: { text: 'truncate' },
    },
    hasSuffix: { true: {}, false: {} },
  },
  compoundVariants: [
    { isFit: true, hasSuffix: true, class: { value: 'min-w-[6.5ch]' } },
  ],
});
export function Duration({
  prefix,
  suffix,
  date,
  tooltipTitle,
  className,
  keepPrefix = false,
}: {
  prefix?: string;
  suffix?: string;
  date: string;
  tooltipTitle: string;
  className?: string;
  keepPrefix?: boolean;
}) {
  const durationSinceLastSnapshot = useDurationSinceLastSnapshot();
  const lastSnapshot = useSnapshotTime();
  const isCompact = useInvocationTableLook() === 'compact';
  const isFit = useStatusFit();
  const {
    root,
    text,
    value,
    prefix: prefixStyle,
    anchor,
  } = styles({
    isFit,
    hasSuffix: Boolean(suffix),
  });
  const duration = isCompact
    ? formatRoundedDuration(new Date(date).getTime() - lastSnapshot, {
        relative: true,
      })
    : formatDurations(durationSinceLastSnapshot(date));

  return (
    <Badge size="sm" className={root({ className })}>
      {isFit ? (
        <span className={text()}>
          {prefix && !keepPrefix && (
            <span className={prefixStyle()}>{`${prefix} `}</span>
          )}
          <span className={value()}>
            {keepPrefix && prefix && `${prefix} `}
            <DateTooltip date={new Date(date)} title={tooltipTitle}>
              <span className="font-medium text-muted">{duration}</span>
            </DateTooltip>
            {suffix && ` ${suffix}`}
          </span>
          <span aria-hidden className={anchor()} />
        </span>
      ) : (
        <span className={text()}>
          {prefix && `${prefix} `}
          <DateTooltip date={new Date(date)} title={tooltipTitle}>
            <span className="font-medium text-muted">{duration}</span>
          </DateTooltip>
          {suffix && ` ${suffix}`}
        </span>
      )}
    </Badge>
  );
}
const timelineStyles = tv({
  base: 'item-center inline-flex max-w-full',
  variants: {
    isFit: { true: 'min-w-0', false: '' },
  },
});

function withStatusTimeline(
  params: {
    suffix?: string;
    prefix?: string;
    compactPrefix?: string;
    keepPrefix?: boolean;
    tooltipTitle: string;
    field: keyof Invocation;
    condition?: (inv: Invocation) => boolean;
  }[],
  showRetention?: boolean,
) {
  return (props: { invocation: Invocation }) => {
    const isFit = useStatusFit();
    const isCompact = useInvocationTableLook() === 'compact' || isFit;
    const index = params.findIndex(
      ({ field, condition }) =>
        props.invocation[field] && (!condition || condition(props.invocation)),
    );
    const param = params.at(index);
    if (!param) {
      return null;
    }
    const { suffix, field, tooltipTitle, keepPrefix } = param;
    const prefix =
      isCompact && param.compactPrefix ? param.compactPrefix : param.prefix;
    const value = props.invocation[field];
    if (typeof value !== 'string') {
      return null;
    }

    return (
      <div className={timelineStyles({ isFit })}>
        <Duration
          prefix={prefix}
          suffix={suffix}
          tooltipTitle={tooltipTitle}
          date={value}
          keepPrefix={keepPrefix}
          className={isFit ? 'min-w-0' : 'shrink-0'}
        />
        {showRetention && !isCompact && (
          <Retention
            invocation={props.invocation}
            type="completion"
            prefixForCompletion=", retention "
            prefixForInProgress=", retained "
            className="-ml-1.5 hidden min-w-0 truncate xl:inline-flex"
          />
        )}
      </div>
    );
  };
}

const STATUS_TIMELINE_COMPONENTS: Partial<
  Record<Invocation['status'], ComponentType<{ invocation: Invocation }>>
> = {
  succeeded: withStatusTimeline(
    [
      {
        suffix: 'ago',
        tooltipTitle: 'Succeeded at',
        field: 'completed_at',
      },
    ],
    true,
  ),
  failed: withStatusTimeline(
    [
      {
        suffix: 'ago',
        tooltipTitle: 'Failed at',
        field: 'completed_at',
      },
    ],
    true,
  ),
  cancelled: withStatusTimeline(
    [
      {
        suffix: 'ago',
        tooltipTitle: 'Cancelled at',
        field: 'completed_at',
      },
    ],
    true,
  ),
  killed: withStatusTimeline(
    [
      {
        suffix: 'ago',
        tooltipTitle: 'Killed at',
        field: 'completed_at',
      },
    ],
    true,
  ),
  'backing-off': withStatusTimeline([
    {
      prefix: 'for',
      field: 'next_retry_at',
      tooltipTitle: 'Will run at',
    },
  ]),
  running: withStatusTimeline([
    {
      prefix: 'Current attempt in progress for',
      compactPrefix: 'attempt for',
      field: 'last_start_at',
      tooltipTitle: 'Current attempt in progress since',
      condition: (inv) => Boolean(inv.retry_count && inv.retry_count > 1),
    },
    {
      prefix: 'for',
      field: 'running_at',
      tooltipTitle: 'Running since',
    },
  ]),
  suspended: withStatusTimeline([
    {
      prefix: 'for',
      field: 'modified_at',
      tooltipTitle: 'Suspended at',
    },
  ]),
  paused: withStatusTimeline([
    {
      prefix: 'for',
      field: 'modified_at',
      tooltipTitle: 'Paused at',
    },
  ]),
  scheduled: withStatusTimeline([
    {
      prefix: 'in',
      keepPrefix: true,
      field: 'scheduled_start_at',
      tooltipTitle: 'Scheduled to run at',
    },
    {
      suffix: 'ago',
      field: 'scheduled_at',
      tooltipTitle: 'Scheduled at',
    },
  ]),
  new: withStatusTimeline([
    {
      prefix: 'for',
      field: 'inboxed_at',
      tooltipTitle: 'Waiting since',
    },
  ]),
  ready: undefined,
};

export function StatusTimeline({ invocation }: { invocation: Invocation }) {
  const Component = STATUS_TIMELINE_COMPONENTS[invocation.status];
  if (!Component) {
    return null;
  }
  return <Component invocation={invocation} />;
}
