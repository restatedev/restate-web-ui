import type {
  Invocation,
  InvocationStatus,
  JournalEntryV2,
} from '@restate/data-access-admin-api-spec';
import { useGetInvocationJournalWithInvocationV2 } from '@restate/data-access-admin-api-hooks';
import { formatDurations } from '@restate/util-intl';
import { getDuration } from '@restate/util-snapshot-time';
import { CSSProperties, memo, PropsWithChildren, use } from 'react';
import { tv } from '@restate/util-styles';
import {
  type TimelineWarp,
  useJournalTimelineContext,
} from '@restate/features-invocation-ui';
import { useTimelineEngineContext } from '@restate/ui-timeline-zoom';
import { Ellipsis } from '@restate/ui-loading';
import { EntryTooltip } from '@restate/features-invocation-ui';
import { Icon, IconName } from '@restate/ui-icons';
import { isEntryCompletionAmbiguous } from '@restate/features-invocation-ui';
import { ErrorBoundary } from './ErrorBoundry';
import {
  getChildTooltipEntry,
  getSendChildSummary,
  getSendLabel,
  getSendStatusLabel,
  getSendTone,
  getSendTrailLayout,
  toTime,
  type SendChild,
  type SendTone,
} from './sendChild';
import {
  getSpanUntilNow,
  scaleTimelinePercent,
  scaleTimelinePercentFromEnd,
  TIMELINE_ENTRY_DRAW_WINDOW_MARGINS,
  timelineEntrySpanStyle,
} from './TimelineScale';
import { MarchingDashes } from './MarchingDashes';
import { getFoldMask, type SpanFold } from './foldCut';
import {
  SegmentWidthContext,
  type SegmentWidthStore,
  useIsSegmentWide,
} from './segmentWidth';

const pointStyles = tv({
  base: 'relative h-full w-[2px] rounded-full',
  slots: {
    line: 'absolute top-1/2 left-px h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full',
    circle:
      'absolute top-1/2 left-px h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border bg-inherit shadow-xs',
  },
  variants: {
    variant: {
      success: {
        line: 'bg-success',
        circle: 'border-surface bg-success-muted',
      },
      danger: {
        line: 'bg-danger',
        circle: 'border-surface bg-danger-muted',
      },
      warning: {
        line: 'bg-warning',
        circle: 'border-surface bg-warning-muted',
      },
      info: {
        line: 'bg-info',
        circle: 'border-surface bg-info-muted',
      },
      default: {
        line: 'bg-neutral',
        circle: 'border-surface bg-subtle',
      },
    },
  },
  defaultVariants: { variant: 'info' },
});

const pendingStyles = tv({
  base: 'absolute top-0 right-0 bottom-0 left-[calc(100%-200px)] rounded-md mask-[linear-gradient(to_right,transparent_calc(100%-200px),black_100%)] mix-blend-overlay [background:repeating-linear-gradient(-45deg,--theme(--background-color-shade/15%),--theme(--background-color-shade/15%)_8px,--theme(--background-color-highlight/40%)_8px,--theme(--background-color-highlight/40%)_16px)]',
  variants: {
    isLive: {
      true: 'animate-moveAndGrow',
      false: '',
    },
  },
  defaultVariants: {
    isLive: false,
  },
});

function Pending({
  className,
  isLive,
}: {
  className?: string;
  isLive?: boolean;
}) {
  return <div className={pendingStyles({ className, isLive })} />;
}

function Point({
  className,
  style,
  variant,
}: {
  className?: string;
  style?: CSSProperties;
  variant?: 'success' | 'info' | 'danger' | 'warning' | 'default';
}) {
  const { base, circle, line } = pointStyles({ variant });
  return (
    <div style={style} className={base({ className })}>
      <div className={circle()}></div>
      <div className={line()}></div>
    </div>
  );
}

const lineStyles = tv({
  base: '',
  slots: {
    line: 'relative h-full rounded-md border border-surface/80 bg-linear-to-r via-100% shadow-xs',
  },
  variants: {
    variant: {
      success: {
        line: 'from-success-strong to-success-strong',
      },
      danger: {
        line: 'from-danger-strong to-danger-strong',
      },
      warning: {
        line: 'from-warning-strong to-warning-strong',
      },
      backingOff: {
        line: 'bg-[linear-gradient(to_right,var(--background-color-warning-strong)_calc(100%-200px),--theme(--background-color-warning-strong/0)_100%)]',
      },
      info: {
        line: 'from-info-strong to-info-strong',
      },
      state: {
        line: 'border-[var(--background-color-info-strong)] from-info-subtle to-info-subtle shadow-none',
      },
      working: {
        line: 'border-transparent from-info-muted to-info-muted text-[var(--background-color-info-vivid)] shadow-none',
      },
      retrying: {
        line: 'border-transparent from-warning-muted to-warning-muted text-[var(--background-color-warning-vivid)] shadow-none',
      },
      default: {
        line: 'border-dashed border-neutral-strong/40 bg-transparent *:mix-blend-burn',
      },
      idleWarning: {
        line: 'border-dashed border-warning-strong/60 from-warning-vivid/10 to-warning-vivid/10',
      },
      idlePending: {
        line: 'border-dashed border-pending-strong/60 from-pending-vivid/10 to-pending-vivid/10',
      },
      idleNeutral: {
        line: 'border-dashed border-neutral-strong/40 from-tint to-tint',
      },
    },
    isAmbiguous: {
      true: {
        line: 'to-tint',
      },
      false: {},
    },
    isOpenEnded: {
      true: { line: 'rounded-r-none border-r-0' },
      false: {},
    },
  },
  compoundVariants: [
    {
      variant: 'success',
      isAmbiguous: true,
      className: {
        line: 'via-success-strong',
      },
    },
    {
      variant: 'danger',
      isAmbiguous: true,
      className: {
        line: 'via-danger-strong',
      },
    },
    {
      variant: 'warning',
      isAmbiguous: true,
      className: {
        line: 'via-warning-strong',
      },
    },
    {
      variant: 'info',
      isAmbiguous: true,
      className: {
        line: 'via-info-strong',
      },
    },
  ],
  defaultVariants: { variant: 'info', isAmbiguous: false },
});

const failurePeriodStyles = tv({
  base: 'absolute top-px bottom-px max-w-full rounded-full bg-[linear-gradient(to_right,--theme(--background-color-warning-strong/0)_0px,--theme(--background-color-warning-strong/1)_20px,--theme(--background-color-warning-strong/1)_calc(100%-20px),--theme(--background-color-warning-strong/0)_100%)] transition-all duration-[var(--timeline-glide,300ms)]',
  variants: { isWorking: { true: 'opacity-30', false: '' } },
});

const WORK_VARIANTS: Partial<
  Record<ReturnType<typeof getLineVariant>, 'working' | 'retrying'>
> = {
  info: 'working',
  warning: 'retrying',
};

const DASHED_LINE_VARIANTS = new Set<string | undefined>([
  'default',
  'idleNeutral',
  'idleWarning',
  'idlePending',
]);

function Line({
  className,
  style,
  variant,
  children,
  isAmbiguous,
  isOpenEnded,
}: PropsWithChildren<{
  className?: string;
  style?: CSSProperties;
  isAmbiguous?: boolean;
  isOpenEnded?: boolean;
  variant?:
    | 'success'
    | 'info'
    | 'danger'
    | 'warning'
    | 'default'
    | 'idleNeutral'
    | 'idleWarning'
    | 'idlePending'
    | 'backingOff'
    | 'state'
    | 'working'
    | 'retrying';
}>) {
  const { line } = lineStyles({ variant, isAmbiguous, isOpenEnded });
  return (
    <div style={style} className={line({ className })}>
      {(variant === 'working' || variant === 'retrying') && <MarchingDashes />}
      {children}
    </div>
  );
}

const progressStyles = tv({
  base: 'relative flex h-full min-w-[4px] -translate-x-px flex-col items-start justify-center gap-0.5 transition-all duration-[var(--timeline-glide,300ms)]',
  slots: {
    segmentContainer:
      'flex h-2 w-full items-center transition-all duration-300 *:w-full',
    durationRow: 'absolute inset-x-0 top-[calc(50%+6px)] flex',
    duration:
      'ml-auto font-sans text-xs leading-3 whitespace-nowrap text-muted',
  },
  variants: {
    hasPastRetries: {
      true: { segmentContainer: 'relative' },
      false: {},
    },
  },
});

function getPointVariant(entry?: JournalEntryV2) {
  if (entry?.type === 'Event: TransientError') {
    return 'warning';
  }
  if (entry?.type === 'Paused') {
    return 'warning';
  }
  if (entry?.type === 'Retrying') {
    return 'warning';
  }
  if (entry?.type === 'Cancel' && entry.category === 'notification') {
    return 'default';
  }
  if (entry?.type === 'Killed') {
    return 'default';
  }

  if (
    (entry?.category === 'notification' &&
      [
        'Call',
        'Sleep',
        'GetPromise',
        'PeekPromise',
        'CompletePromise',
        'CompleteAwakeable',
        'Run',
        'AttachInvocation',
        'Signal',
      ].includes(String(entry?.type))) ||
    entry?.type === 'Output'
  ) {
    return entry.resultType === 'failure' ? 'danger' : 'success';
  }
}

function getLineVariant(
  entry?: JournalEntryV2,
  invocation?: Invocation,
  targetInvocationStatus?: InvocationStatus,
  isTargetInvocationStatusPending?: boolean,
) {
  if (entry?.isRetrying) {
    return invocation?.status === 'backing-off' ? 'backingOff' : 'warning';
  }

  if (entry?.resultType === 'failure') {
    return 'danger';
  }
  if (isTargetInvocationStatusPending) {
    return 'default';
  }
  switch (targetInvocationStatus) {
    case 'suspended':
      return 'idleNeutral';
    case 'paused':
      return 'idleWarning';
    case 'backing-off':
      return 'backingOff';
    case 'new':
    case 'ready':
    case 'yielded':
      return 'idlePending';
    case 'scheduled':
      return 'default';
  }
  if (
    entry?.type === 'Suspended' ||
    entry?.type === 'Sleep' ||
    entry?.type === 'GetPromise' ||
    entry?.type === 'PeekPromise' ||
    entry?.type === 'Awakeable'
  ) {
    return 'idleNeutral';
  }
  if (entry?.type === 'Pending') {
    return 'idlePending';
  }
  if (entry?.type === 'Paused') {
    return 'idleWarning';
  }
  if (entry?.type === 'Retrying') {
    return 'warning';
  }
  if (entry?.type === 'Scheduled') {
    return 'default';
  }

  return 'info';
}

const entryProgressStyles = tv({
  base: '[&~&]:hidden',
});
export const EntryProgress = memo(function EntryProgress(
  props: PropsWithChildren<{
    entry?: JournalEntryV2;
    className?: string;
    style?: CSSProperties;
    showDuration?: boolean;
    isSummary?: boolean;
    onError?: () => void;
    invocation?: ReturnType<
      typeof useGetInvocationJournalWithInvocationV2
    >['data'];
    precomputedRelatedEntries?: JournalEntryV2[];
    targetInvocationStatus?: InvocationStatus;
    isTargetInvocationStatusPending?: boolean;
    drawSendTrail?: boolean;
    isSendChildShown?: boolean;
    sendChild?: SendChild;
    childNow?: number;
  }>,
) {
  return (
    <ErrorBoundary entry={props.entry} onError={props.onError}>
      <InnerEntryProgress
        {...props}
        className={entryProgressStyles({ className: props.className })}
      />
    </ErrorBoundary>
  );
});

const markerStyles = tv({
  base: 'pointer-events-none absolute top-1/2 right-2 left-2 h-2 -translate-y-1/2',
  variants: {
    hideWhenNarrow: {
      true: '@max-[1rem]/segment:hidden',
      false: '',
    },
  },
  defaultVariants: { hideWhenNarrow: true },
});

const relatedEntryStyles = tv({
  base: 'pointer-events-auto absolute inset-0',
  variants: {
    hideWhenNarrow: {
      true: '@max-[1rem]/segment:hidden',
      false: '',
    },
  },
  defaultVariants: { hideWhenNarrow: true },
});

function WideSegmentOnly({
  store,
  entry,
  invocation,
  children,
}: PropsWithChildren<{
  store: SegmentWidthStore;
  entry: JournalEntryV2;
  invocation?: ReturnType<
    typeof useGetInvocationJournalWithInvocationV2
  >['data'];
}>) {
  const span = getEntrySpan(entry, invocation, useJournalTimelineContext());
  const isWide = useIsSegmentWide(
    store,
    span.isPoint ? 0 : (span.relativeEnd || 0) - (span.relativeStart || 0),
  );
  return isWide ? children : null;
}

function InnerEntryProgress({
  className,
  children,
  style,
  showDuration = true,
  isSummary = false,
  entry,
  invocation,
  precomputedRelatedEntries,
  targetInvocationStatus,
  isTargetInvocationStatusPending,
  drawSendTrail,
  isSendChildShown,
  sendChild,
  childNow,
}: PropsWithChildren<{
  entry?: JournalEntryV2;
  className?: string;
  style?: CSSProperties;
  showDuration?: boolean;
  isSummary?: boolean;
  invocation?: ReturnType<
    typeof useGetInvocationJournalWithInvocationV2
  >['data'];
  precomputedRelatedEntries?: JournalEntryV2[];
  targetInvocationStatus?: InvocationStatus;
  isTargetInvocationStatusPending?: boolean;
  drawSendTrail?: boolean;
  isSendChildShown?: boolean;
  sendChild?: SendChild;
  childNow?: number;
}>) {
  const timeline = useJournalTimelineContext();
  const { dataUpdatedAt, isLive, start, toFraction } = timeline;

  if (!entry?.start) {
    return null;
  }

  if (drawSendTrail) {
    return (
      <SendTrail
        entry={entry}
        child={sendChild}
        isChildShown={Boolean(isSendChildShown)}
        now={childNow ?? dataUpdatedAt}
      />
    );
  }

  const entryEnd = entry?.end
    ? new Date(entry.end ?? entry.start).getTime()
    : undefined;

  const isCopiedFromRestart = Boolean(
    invocation?.invoked_by === 'restart_as_new' &&
    entry.start &&
    start &&
    new Date(entry.start).getTime() < start,
  );

  const isPoint = Boolean(!entryEnd && !entry?.isPending);
  const { base, segmentContainer, durationRow, duration } = progressStyles();
  const {
    isAmbiguous: entryCompletionIsAmbiguous,
    unambiguousEnd,
    mode,
  } = isEntryCompletionAmbiguous(entry, invocation);

  if (isCopiedFromRestart) {
    return (
      <EntryProgressContainer
        entry={entry}
        className={base({ className })}
        style={{ zIndex: 2 }}
        invocation={invocation}
        isCopiedFromRestart
      >
        <div className="flex w-full items-center">
          <div className="flex-auto border-b-2 border-dotted border-strong" />
          <div className="">
            <Point variant="default" />
          </div>
        </div>
        <EntryTooltip
          entry={entry}
          invocation={invocation}
          className="absolute h-full w-full"
          isCopiedFromRestart
        >
          <div className="h-full w-full" />
        </EntryTooltip>
      </EntryProgressContainer>
    );
  }

  if (entry?.type === 'Scheduled') {
    return (
      <EntryProgressContainer
        entry={entry}
        className={base({ className })}
        style={{ zIndex: 2 }}
        invocation={invocation}
      >
        <div className="flex w-full items-center">
          <div className="flex-auto border-b-2 border-dotted border-strong" />
          <div className="">
            <Point variant="default" />
          </div>
        </div>
        <EntryTooltip
          entry={entry}
          invocation={invocation}
          className="absolute h-full w-full"
        >
          <div className="h-full w-full" />
        </EntryTooltip>
      </EntryProgressContainer>
    );
  }

  if (entry.type === 'Event: Paused') {
    return null;
  }

  let startTransientError: number | undefined;
  let endTransientError: number | undefined;
  if (precomputedRelatedEntries) {
    for (const related of precomputedRelatedEntries) {
      if (related.type !== 'Event: TransientError' || !related.start) continue;
      const time = new Date(related.start).getTime();
      if (!time) continue;
      startTransientError = Math.min(startTransientError ?? time, time);
      endTransientError = Math.max(endTransientError ?? time, time);
    }
  }
  const hasPastRetries =
    startTransientError !== undefined && !entry.isRetrying && !entry.isPending;

  // TODO: move to middleware
  const isPending =
    entry?.isPending &&
    !entryCompletionIsAmbiguous &&
    !(
      entry.type === 'Run' &&
      entry.category === 'command' &&
      !['running'].includes(String(invocation?.status))
    );
  const lineVariant = getLineVariant(
    entry,
    invocation,
    targetInvocationStatus,
    isTargetInvocationStatusPending,
  );
  const isStateRow =
    !isSummary && entry.type === 'Running' && entry.category === 'event';
  const workVariant =
    isPending && !isPoint && isLive && !isStateRow && !isSummary
      ? WORK_VARIANTS[lineVariant]
      : undefined;
  const isLineDashed =
    !isPoint && (Boolean(workVariant) || DASHED_LINE_VARIANTS.has(lineVariant));
  const folds =
    !isPoint && timeline.warp.gaps.length > 0
      ? getFoldsInSpan(
          getEntrySpan(entry, invocation, timeline),
          timeline.warp,
          toFraction,
        )
      : [];
  const segmentWidthStore = use(SegmentWidthContext);
  const markers = Boolean(precomputedRelatedEntries?.length) && (
    <div
      className={markerStyles({
        hideWhenNarrow: !segmentWidthStore,
      })}
    >
      {precomputedRelatedEntries?.map((relevantEntry) => {
        return (
          <InnerEntryProgress
            key={relevantEntry.index}
            entry={relevantEntry}
            invocation={invocation}
            className={relatedEntryStyles({
              hideWhenNarrow: !segmentWidthStore,
            })}
          />
        );
      })}
      {startTransientError !== undefined && endTransientError !== undefined && (
        <div
          className={failurePeriodStyles({ isWorking: Boolean(workVariant) })}
          style={{
            left: `max(calc(${scaleTimelinePercent(toFraction(startTransientError))} - 20px), 0px)`,
            right: `max(calc(${scaleTimelinePercentFromEnd(toFraction(endTransientError))} - 20px), ${entryEnd || unambiguousEnd ? scaleTimelinePercentFromEnd(toFraction(new Date((entryEnd || unambiguousEnd)!).getTime())) : '0%'}, 0px)`,
          }}
        />
      )}
    </div>
  );
  const barLine = (
    <Line
      variant={isStateRow ? 'state' : (workVariant ?? lineVariant)}
      isOpenEnded={isStateRow && Boolean(entry.isPending)}
      isAmbiguous={entryCompletionIsAmbiguous}
      style={isLineDashed ? TIMELINE_ENTRY_DRAW_WINDOW_MARGINS : undefined}
    >
      {isPending && !workVariant && !isStateRow && (
        <div className="absolute inset-0 overflow-hidden rounded-md">
          <Pending isLive={isLive && isSummary} />
        </div>
      )}
    </Line>
  );
  const foldMask =
    folds.length > 0
      ? getFoldMask(folds, { shiftPx: BAR_SHIFT_PX })
      : undefined;
  const line = <FoldCut mask={foldMask}>{barLine}</FoldCut>;
  return (
    <>
      <EntryProgressContainer
        entry={entry}
        className={base({ className })}
        invocation={invocation}
        hasDashedLine={isLineDashed}
      >
        <div className={segmentContainer({ hasPastRetries })}>
          {isPoint ? <Point variant={getPointVariant(entry)} /> : line}
          {hasPastRetries && (
            <span className="absolute top-1/2 -right-2 h-1.5 w-1.5! -translate-y-1/2 rounded-full bg-warning shadow-xs" />
          )}
        </div>
        {showDuration && !isPoint && (
          <div className={durationRow()}>
            <div className={duration()}>
              {isPending ? (
                <Ellipsis>
                  {formatDurations(
                    getDuration(
                      dataUpdatedAt - new Date(entry.start).getTime(),
                    ),
                  )}
                </Ellipsis>
              ) : entryCompletionIsAmbiguous ? (
                <Icon
                  name={
                    mode === 'paused' ? IconName.Pause : IconName.ClockAlert
                  }
                  size="xs"
                />
              ) : (
                formatDurations(
                  getDuration(
                    (entryEnd ??
                      new Date(unambiguousEnd ?? dataUpdatedAt).getTime()) -
                      new Date(entry.start).getTime(),
                  ),
                )
              )}
            </div>
          </div>
        )}
        <EntryTooltip
          entry={entry}
          invocation={invocation}
          className="absolute h-full w-full"
          targetInvocationStatus={targetInvocationStatus}
        >
          <div className="h-full w-full" />
        </EntryTooltip>
      </EntryProgressContainer>
      {markers &&
        (segmentWidthStore ? (
          <WideSegmentOnly
            store={segmentWidthStore}
            entry={entry}
            invocation={invocation}
          >
            {markers}
          </WideSegmentOnly>
        ) : (
          <EntryProgressContainer
            className="@container/segment h-0"
            entry={entry}
            invocation={invocation}
          >
            {markers}
          </EntryProgressContainer>
        ))}
    </>
  );
}

function getFoldsInSpan(
  {
    relativeStart = 0,
    relativeEnd = 0,
    isOpen,
  }: ReturnType<typeof getEntrySpan>,
  warp: TimelineWarp,
  toFraction: (time: number) => number,
): SpanFold[] {
  const width = relativeEnd - relativeStart;
  if (!(width > 0)) {
    return [];
  }
  const toPercent = (fraction: number) => {
    const offset = (fraction - relativeStart) * 100;
    return isOpen
      ? `${offset} / ${getSpanUntilNow(relativeStart, relativeEnd)}`
      : offset / width;
  };
  return warp.gaps.flatMap((gap) => {
    const from = Math.max(toFraction(gap.start), relativeStart);
    const to = Math.min(toFraction(gap.end), relativeEnd);
    return gap.isExpanded || to <= from
      ? []
      : [
          {
            from: toPercent(from),
            to: toPercent(to),
            reveal: gap.reveal ?? 1,
          },
        ];
  });
}

const BAR_SHIFT_PX = 1;

function FoldCut({ mask, children }: PropsWithChildren<{ mask?: string }>) {
  if (!mask) {
    return children;
  }
  return (
    <div
      className="-my-1 flex h-[calc(100%+0.5rem)] items-center py-1 *:w-full"
      style={{ maskImage: mask, WebkitMaskImage: mask }}
    >
      {children}
    </div>
  );
}

function getEntrySpan(
  entry: JournalEntryV2,
  invocation: ReturnType<
    typeof useGetInvocationJournalWithInvocationV2
  >['data'],
  {
    start,
    dataUpdatedAt,
    toFraction,
  }: {
    start: number;
    dataUpdatedAt: number;
    toFraction: (time: number) => number;
  },
  isCopiedFromRestart?: boolean,
) {
  const { unambiguousEnd } = isEntryCompletionAmbiguous(entry, invocation);
  const entryStart = isCopiedFromRestart
    ? start
    : entry?.start
      ? new Date(entry.start).getTime()
      : undefined;
  const entryEnd = unambiguousEnd
    ? new Date(unambiguousEnd).getTime()
    : entry?.end
      ? new Date(entry.end ?? entry.start).getTime()
      : undefined;

  const isPoint =
    isCopiedFromRestart || Boolean(!entryEnd && !entry?.isPending);

  const isOpen = !isPoint && !entryEnd;
  const relativeStart = entryStart ? toFraction(entryStart) : entryStart;
  const relativeEnd = entryEnd
    ? toFraction(entryEnd)
    : isOpen
      ? toFraction(dataUpdatedAt)
      : undefined;
  return { isPoint, isOpen, relativeStart, relativeEnd };
}

export function hasEntryProgress(
  entry: JournalEntryV2 | undefined,
  invocation: ReturnType<
    typeof useGetInvocationJournalWithInvocationV2
  >['data'],
  start: number,
  drawSendTrail?: boolean,
) {
  if (!entry?.start) {
    return false;
  }
  return (
    drawSendTrail ||
    entry.type !== 'Event: Paused' ||
    Boolean(
      invocation?.invoked_by === 'restart_as_new' &&
      start &&
      new Date(entry.start).getTime() < start,
    )
  );
}

export function EntryProgressContainer({
  className,
  children,
  style,
  entry,
  invocation,
  isCopiedFromRestart,
  hasDashedLine,
}: PropsWithChildren<{
  entry?: JournalEntryV2;
  className?: string;
  style?: CSSProperties;
  invocation?: ReturnType<
    typeof useGetInvocationJournalWithInvocationV2
  >['data'];
  isCopiedFromRestart?: boolean;
  hasDashedLine?: boolean;
}>) {
  const timeline = useJournalTimelineContext();

  if (!entry?.start) {
    return null;
  }

  const { isPoint, isOpen, relativeStart, relativeEnd } = getEntrySpan(
    entry,
    invocation,
    timeline,
    isCopiedFromRestart,
  );
  const span = isOpen
    ? getSpanUntilNow(relativeStart || 0, relativeEnd || 0)
    : (relativeEnd || 0) - (relativeStart || 0);

  return (
    <div
      style={{
        ...(relativeStart !== undefined && {
          left: scaleTimelinePercent(relativeStart),
        }),
        width: isPoint ? '2px' : scaleTimelinePercent(span),
        zIndex: isPoint ? 2 : 0,
        ...(hasDashedLine &&
          !isPoint &&
          timelineEntrySpanStyle(relativeStart || 0, span)),
        ...style,
      }}
      className={className}
    >
      {children}
    </div>
  );
}

export const timelineBaselineStyles = tv({
  base: 'pointer-events-none absolute top-1/2 h-px -translate-y-px border-b border-dashed border-strong/70',
  variants: {
    isHidden: { true: 'invisible', false: '' },
  },
});

function useTimelinePosition() {
  const { isLive, warp } = useJournalTimelineContext();
  const {
    coordinateStart,
    coordinateEnd,
    viewportStart: timelineViewportStart,
    viewportEnd: timelineViewportEnd,
    nowMs: timelineNowMs,
  } = useTimelineEngineContext();
  const margin = (timelineViewportEnd - timelineViewportStart) * 0.05;
  const toPercent = (time: number) =>
    Math.min(
      1,
      Math.max(
        0,
        (warp.toTimeline(time) - coordinateStart) /
          Math.max(1, coordinateEnd - coordinateStart),
      ),
    ) * 100;
  const clampMin = warp.toTime(timelineViewportStart - margin);
  const clampMax = warp.toTime(timelineViewportEnd + margin);
  return {
    left: (time: number) => `${toPercent(time)}%`,
    right: (time: number) => `${100 - toPercent(time)}%`,
    clamp: (time: number) => Math.min(clampMax, Math.max(clampMin, time)),
    start: warp.toTime(coordinateStart),
    end: warp.toTime(coordinateEnd),
    nowMs: warp.toTime(timelineNowMs),
    isLive,
    viewportStart: warp.toTime(timelineViewportStart),
    viewportEnd: warp.toTime(timelineViewportEnd),
  };
}

const FADE_OUT =
  'mask-[linear-gradient(to_right,black_calc(100%-72px),transparent)]';

const DOTTED_LINE =
  'absolute top-1/2 h-[2.5px] -translate-y-1/2 bg-[radial-gradient(circle_at_center,currentColor_1.05px,transparent_1.4px)] bg-size-[7px_2.5px]';

const FADE_IN =
  'mask-[linear-gradient(to_right,--theme(--background-color-surface/35%),var(--background-color-surface))]';

const sendTrailStyles = tv({
  slots: {
    root: 'pointer-events-none absolute inset-y-0 right-2 left-2',
    hoverLayer: 'absolute inset-y-0 right-2 left-2',
    lines: 'absolute inset-0 mask-(image:--fold-cut)',
    wait: [DOTTED_LINE, 'text-(--border-color-neutral-strong)/60'],
    trail: DOTTED_LINE,
    anchor: 'absolute inset-y-0 w-0',
    arrow:
      'absolute top-1/2 right-0 h-2.5 w-1.5 -translate-y-1/2 overflow-visible fill-none',
    label: 'absolute font-sans text-xs leading-3 whitespace-nowrap text-muted',
    target: 'absolute inset-y-0',
  },
  variants: {
    tone: {
      success: {
        trail: 'text-(--border-color-success-strong)',
        arrow: 'stroke-(--border-color-success-strong)',
      },
      danger: {
        trail: 'text-(--border-color-danger-strong)',
        arrow: 'stroke-(--border-color-danger-strong)',
      },
      info: {
        trail: 'text-(--border-color-info-strong)',
        arrow: 'stroke-(--border-color-info-strong)',
      },
      warning: {
        trail: 'text-(--border-color-warning-strong)',
        arrow: 'stroke-(--border-color-warning-strong)',
      },
      pending: {
        trail: 'text-(--border-color-pending-strong)',
        arrow: 'stroke-(--border-color-pending-strong)',
      },
      neutral: {
        trail: 'text-(--border-color-neutral-strong)',
        arrow: 'stroke-(--border-color-neutral-strong)',
      },
    },
    labelSide: {
      after: { label: 'top-1/2 left-0 ml-2 -translate-y-1/2' },
      below: { label: 'top-[calc(50%+5px)] right-1.5' },
    },
    withStatus: {
      true: { label: 'text-2xs' },
      false: {},
    },
    fadeWait: {
      true: { wait: FADE_OUT },
      false: {},
    },
    fadeTrail: {
      true: { trail: FADE_OUT },
      false: { trail: FADE_IN },
    },
  },
});

const sendNoteStyles = tv({
  base: '',
  variants: {
    tone: {
      success: 'text-success-subtle',
      danger: 'text-danger-subtle',
      info: 'text-info-subtle',
      warning: 'text-warning-subtle',
      pending: 'text-pending-subtle',
      neutral: 'text-inverse',
    },
  },
});

const SEND_POINT_VARIANT: Record<
  SendTone,
  'success' | 'danger' | 'info' | 'warning' | 'default'
> = {
  success: 'success',
  danger: 'danger',
  info: 'info',
  warning: 'warning',
  pending: 'default',
  neutral: 'default',
};

const SEND_LINE_GAP = '10px';
const SEND_POINT_MIN_OFFSET = '4px';

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function SendPoint({ left }: { left: string }) {
  return (
    <span
      className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 text-muted"
      style={{ left }}
    >
      <Icon name={IconName.Invocation} className="h-full w-full" />
    </span>
  );
}

function SendTrail({
  entry,
  child,
  isChildShown,
  now: statusesNow,
}: {
  entry: JournalEntryV2;
  child?: SendChild;
  isChildShown: boolean;
  now: number;
}) {
  const position = useTimelinePosition();
  const { dataUpdatedAt } = useJournalTimelineContext();
  const now = position.isLive ? dataUpdatedAt : statusesNow;
  const sendAt = toTime(entry.start) ?? position.start;
  const summary = getSendChildSummary(
    child,
    now,
    'invokeTime' in entry ? entry.invokeTime : undefined,
  );
  const tone = getSendTone(child?.status);
  const sendLeft = position.left(sendAt);
  const visibleStart = position.clamp(position.start);
  const layout =
    summary && !isChildShown
      ? getSendTrailLayout({
          sendAt,
          summary,
          rangeEnd: position.end,
          nowMs: position.isLive ? position.nowMs : now,
          viewportStart: position.viewportStart,
          viewportEnd: position.viewportEnd,
        })
      : undefined;
  const pointLeft = `calc(${sendLeft} + ${SEND_LINE_GAP} + ${SEND_POINT_MIN_OFFSET})`;
  const styles = sendTrailStyles({
    tone,
    labelSide: layout?.labelSide,
    withStatus: layout?.withStatus,
    fadeWait: layout?.fadeWait,
    fadeTrail: layout?.continuesPastEnd,
  });
  const segmentLeft = (time: number) =>
    `max(${position.left(position.clamp(time))}, calc(${sendLeft} + ${SEND_LINE_GAP}))`;
  const lines = layout && (
    <>
      {layout.runAt > sendAt && (
        <div
          className={styles.wait()}
          style={{
            left: segmentLeft(sendAt),
            right: position.right(position.clamp(layout.runAt)),
          }}
        />
      )}
      <div
        className={styles.trail()}
        style={{
          left: segmentLeft(layout.runAt),
          right: position.right(position.clamp(layout.lineEnd)),
        }}
      />
    </>
  );

  return (
    <>
      <div className={styles.root()}>
        <div
          className={timelineBaselineStyles()}
          style={{
            left:
              visibleStart <= position.start
                ? '-0.5rem'
                : position.left(visibleStart),
            right: `calc(${position.right(position.clamp(sendAt))} + ${SEND_LINE_GAP})`,
          }}
        />
        {layout && summary && (
          <>
            <div className={styles.lines()}>{lines}</div>
            <div
              className={styles.anchor()}
              style={{
                left: `max(${position.left(layout.lineEnd)}, ${pointLeft})`,
              }}
            >
              {layout.continuesPastEnd ? (
                <svg viewBox="0 0 6 10" className={styles.arrow()}>
                  <path
                    d="M0.75 0.75 L5.25 5 L0.75 9.25"
                    strokeWidth={1.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              ) : (
                <Point
                  variant={SEND_POINT_VARIANT[tone]}
                  className="absolute inset-y-0 left-0"
                />
              )}
              <div className={styles.label()}>
                {getSendLabel(summary, layout)}
              </div>
            </div>
          </>
        )}
        <SendPoint left={sendLeft} />
      </div>
      <div className={styles.hoverLayer()}>
        <div
          className={styles.target()}
          style={{
            left: `calc(${sendLeft} - 0.5rem)`,
            right: layout
              ? `min(${position.right(position.clamp(layout.lineEnd))}, calc(100% - ${pointLeft} - 0.5rem))`
              : `calc(${position.right(sendAt)} - 0.5rem)`,
          }}
        >
          <EntryTooltip
            entry={getChildTooltipEntry(
              entry,
              layout || isChildShown ? summary : undefined,
            )}
            now={now}
            startLabel={
              summary && summary.runningAt === undefined ? 'Queued' : undefined
            }
            className="absolute inset-0"
            note={
              <>
                Separate invocation
                {child?.status && (
                  <>
                    {' · '}
                    <span className={sendNoteStyles({ tone })}>
                      {capitalize(getSendStatusLabel(child.status))}
                    </span>
                  </>
                )}
              </>
            }
          >
            <div className="h-full w-full" />
          </EntryTooltip>
        </div>
      </div>
    </>
  );
}
