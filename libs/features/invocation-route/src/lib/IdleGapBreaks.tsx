import {
  createContext,
  type CSSProperties,
  PropsWithChildren,
  use,
} from 'react';
import {
  type IdleGap,
  type IdleGapKind,
  useJournalTimelineContext,
} from '@restate/features-invocation-ui';
import { useRestateContext } from '@restate/features-restate-context';
import { Button as AriaButton } from 'react-aria-components';
import { Button } from '@restate/ui-button';
import { focusRing } from '@restate/ui-focus';
import { Icon, IconName } from '@restate/ui-icons';
import { HoverTooltip } from '@restate/ui-tooltip';
import { formatDurations } from '@restate/util-intl';
import { getDuration } from '@restate/util-snapshot-time';
import { tv } from '@restate/util-styles';

const IdleGapActionsContext = createContext<
  ((gapStarts: number[]) => void) | undefined
>(undefined);

export function IdleGapActionsProvider({
  toggleGap,
  children,
}: PropsWithChildren<{
  toggleGap: (gapStarts: number[]) => void;
}>) {
  return (
    <IdleGapActionsContext value={toggleGap}>{children}</IdleGapActionsContext>
  );
}

export function CollapseIdleTimeToggle({
  className,
  isCollapsed,
  breaks,
  onChange,
}: {
  className?: string;
  isCollapsed: boolean;
  breaks: number;
  onChange: (isCollapsed: boolean) => void;
}) {
  const { onAnalyticsEvent } = useRestateContext();
  const label = isCollapsed ? 'Expand idle time' : 'Collapse idle time';
  return (
    <HoverTooltip content={label}>
      <Button
        aria-label={label}
        variant="icon"
        className={className}
        onClick={() => {
          onChange(!isCollapsed);
          onAnalyticsEvent?.('idle_time_toggled', {
            collapsed: !isCollapsed,
            breaks,
          });
        }}
      >
        <Icon
          name={
            isCollapsed ? IconName.UnfoldHorizontal : IconName.FoldHorizontal
          }
          size="md"
        />
      </Button>
    </HoverTooltip>
  );
}

const HATCH_SIZE_PX = 6;
const HATCH_TILE = `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' width='${HATCH_SIZE_PX}' height='${HATCH_SIZE_PX}'><path d='M-1 1 L1 -1 M0 ${HATCH_SIZE_PX} L${HATCH_SIZE_PX} 0 M${HATCH_SIZE_PX - 1} ${HATCH_SIZE_PX + 1} L${HATCH_SIZE_PX + 1} ${HATCH_SIZE_PX - 1}' stroke='black' stroke-width='1'/></svg>`,
)}")`;

const HATCH_STYLE: CSSProperties = {
  maskImage: HATCH_TILE,
  WebkitMaskImage: HATCH_TILE,
  maskSize: `${HATCH_SIZE_PX}px ${HATCH_SIZE_PX}px`,
  WebkitMaskSize: `${HATCH_SIZE_PX}px ${HATCH_SIZE_PX}px`,
};

const TIMELINE_BACKGROUND: CSSProperties = {
  backgroundColor: 'var(--background-color-surface)',
  backgroundImage:
    'linear-gradient(var(--background-color-tint-subtle), var(--background-color-tint-subtle))',
};

const gapLabelStyles = tv({
  extend: focusRing,
  base: 'pointer-events-auto absolute left-1/2 flex cursor-pointer items-center gap-0.5 rounded-full border bg-surface px-1.5 font-sans text-2xs whitespace-nowrap text-muted shadow-xs hover:bg-muted hover:text-secondary pressed:bg-emphasis',
});

const breakStyles = tv({
  slots: {
    band: 'pointer-events-none absolute inset-y-0',
    fill: 'absolute inset-0 border-x border-tint',
    hatch: 'absolute inset-y-0 right-px left-px bg-tint-strong',
  },
  variants: {
    isExpanded: {
      true: {
        fill: 'border-dashed border-strong',
        hatch: 'hidden',
      },
      false: {},
    },
  },
});

export function formatIdleDuration(durationMs: number) {
  const step =
    durationMs >= 36_000_000
      ? 3_600_000
      : durationMs >= 3_600_000
        ? 60_000
        : durationMs >= 10_000
          ? 1_000
          : 100;
  const round = step === 3_600_000 ? Math.floor : Math.round;
  return formatDurations(
    getDuration(Math.max(step, round(durationMs / step) * step)),
  );
}

const KIND_LABELS: Record<IdleGapKind, string> = {
  sleep: 'Sleep',
  call: 'Call',
  wait: 'Waiting',
  retry: 'Retry',
  paused: 'Paused',
  scheduled: 'Scheduled',
  queued: 'Queued',
  suspended: 'Suspended',
};

const KIND_SENTENCES: Record<IdleGapKind, string> = {
  sleep: 'Sleeping for',
  call: 'Waiting on a call for',
  wait: 'Waiting for',
  retry: 'Waiting to retry for',
  paused: 'Paused for',
  scheduled: 'Scheduled to start after',
  queued: 'Queued for',
  suspended: 'Suspended for',
};

function isGroupLead(gap: IdleGap) {
  return !gap.group || gap.group.starts[0] === gap.start;
}

export function getGapText(gap: IdleGap) {
  const prefix = gap.kind ? `${KIND_LABELS[gap.kind]} ` : '';
  if (gap.group) {
    const { starts, totalLength, shortest, longest } = gap.group;
    const approximately = longest > shortest * 1.15 ? '≈' : '';
    return `${prefix}${starts.length}× ${approximately}${formatIdleDuration(totalLength / starts.length)}`;
  }
  const duration = formatIdleDuration(gap.end - gap.start);
  return `${prefix}${duration}${gap.isOpen ? ' so far' : ''}`;
}

function getGapTooltip(gap: IdleGap) {
  const action = gap.isExpanded ? 'Click to collapse' : 'Click to expand';
  if (gap.group) {
    const { starts, totalLength, shortest, longest } = gap.group;
    const each =
      longest > shortest * 1.15
        ? `${formatIdleDuration(shortest)} to ${formatIdleDuration(longest)} each`
        : `about ${formatIdleDuration(totalLength / starts.length)} each`;
    return `${starts.length} similar pauses, ${each}, ${formatIdleDuration(totalLength)} in total. ${action}`;
  }
  const duration = formatIdleDuration(gap.end - gap.start);
  const sentence = gap.kind
    ? `${KIND_SENTENCES[gap.kind]} ${duration}`
    : `No journal entries for ${duration}`;
  return `${sentence}${gap.isOpen ? ' so far' : ''}. ${action}`;
}

const NOW_BADGE_PX = 44;
const LABEL_ROW_HEIGHT_PX = 18;
const LABEL_GAP_PX = 4;

type LabelPlacement = {
  row: number;
  isCompact: boolean;
  shiftPx: number;
  left: number;
  right: number;
};

const COMPACT_LABEL_PX = 16;

function estimateLabelWidth(text: string) {
  return text.length * 5.5 + 16;
}

export function placeLabels(
  centersPx: number[],
  texts: string[],
  containerWidthPx: number,
  isExpanded: boolean[],
  isOpen: boolean[],
) {
  const rows: { left: number; right: number }[][] = [[], [], []];
  const order = centersPx
    .map((_, index) => index)
    .sort((a, b) => Number(isOpen[b]) - Number(isOpen[a]) || a - b);
  const placements: (LabelPlacement | undefined)[] = [];
  const place = (index: number, width: number, isCompact: boolean) => {
    const rawCenter = centersPx[index] ?? 0;
    const rightEdge = containerWidthPx - (isOpen[index] ? NOW_BADGE_PX : 0);
    const center = Math.min(
      Math.max(rawCenter, width / 2),
      Math.max(width / 2, rightEdge - width / 2),
    );
    const left = center - width / 2;
    const right = center + width / 2;
    const row = rows.findIndex(
      (taken, rowIndex) =>
        (!isExpanded[index] || rowIndex > 0) &&
        taken.every(
          (other) =>
            left >= other.right + LABEL_GAP_PX ||
            right + LABEL_GAP_PX <= other.left,
        ),
    );
    if (row < 0) {
      return undefined;
    }
    rows[row]!.push({ left, right });
    return { row, isCompact, shiftPx: center - rawCenter, left, right };
  };
  for (const index of order) {
    placements[index] =
      place(index, estimateLabelWidth(texts[index] ?? ''), false) ??
      place(index, COMPACT_LABEL_PX, true);
  }
  return placements;
}

export function useIdleGapLabelLayout({
  start,
  end,
  widthPx,
}: {
  start: number;
  end: number;
  widthPx: number;
}) {
  const { warp } = useJournalTimelineContext();
  const span = Math.max(1, end - start);
  const toPx = (value: number) => ((value - start) / span) * widthPx;
  const gaps = warp.gaps.filter(isGroupLead);
  const texts = gaps.map(getGapText);
  const placements = placeLabels(
    gaps.map((gap) => toPx((gap.timelineStart + gap.timelineEnd) / 2)),
    texts,
    widthPx,
    gaps.map((gap) => gap.isExpanded),
    gaps.map((gap) => gap.isOpen),
  );
  return {
    gaps,
    texts,
    placements,
    toPx,
    overlapsLabel: (left: number, right: number) =>
      placements.some(
        (placement) =>
          placement?.row === 0 &&
          left < placement.right + LABEL_GAP_PX &&
          right > placement.left - LABEL_GAP_PX,
      ),
  };
}

export function IdleGapLabels({
  layout,
}: {
  layout: ReturnType<typeof useIdleGapLabelLayout>;
}) {
  const toggleGap = use(IdleGapActionsContext);
  const { onAnalyticsEvent } = useRestateContext();
  return (
    <>
      {layout.gaps.map((gap, index) => {
        const placement = layout.placements[index];
        if (!placement) {
          return null;
        }
        return (
          <div
            key={gap.start}
            className="absolute top-0 w-0"
            style={{
              left: layout.toPx((gap.timelineStart + gap.timelineEnd) / 2),
            }}
          >
            <GapLabel
              gap={gap}
              text={layout.texts[index] ?? ''}
              placement={placement}
              onToggle={(gapStarts) => {
                toggleGap?.(gapStarts);
                onAnalyticsEvent?.('idle_break_toggled', {
                  expanded: !gap.isExpanded,
                  kind: gap.kind,
                  open: gap.isOpen,
                  pauses: gapStarts.length,
                });
              }}
            />
          </div>
        );
      })}
    </>
  );
}

function GapLabel({
  gap,
  text,
  placement,
  onToggle,
}: {
  gap: IdleGap;
  text: string;
  placement: LabelPlacement;
  onToggle: (gapStarts: number[]) => void;
}) {
  const tooltip = getGapTooltip(gap);
  return (
    <HoverTooltip content={tooltip}>
      <AriaButton
        aria-label={tooltip}
        className={({ isFocusVisible }) => gapLabelStyles({ isFocusVisible })}
        style={{
          top: 2 + placement.row * LABEL_ROW_HEIGHT_PX,
          opacity: gap.reveal ?? 1,
          transform: `translateX(calc(-50% + ${placement.shiftPx}px))`,
        }}
        onPress={() => onToggle(gap.group?.starts ?? [gap.start])}
      >
        {gap.isExpanded && <Icon name={IconName.FoldHorizontal} size="xs" />}
        {placement.isCompact ? '…' : text}
      </AriaButton>
    </HoverTooltip>
  );
}

export function IdleGapBreaks({ start, end }: { start: number; end: number }) {
  const { warp } = useJournalTimelineContext();
  if (warp.gaps.length === 0) {
    return null;
  }
  const span = Math.max(1, end - start);
  const toPercent = (value: number) => ((value - start) / span) * 100;

  return (
    <div className="pointer-events-none absolute inset-0 z-[1]">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute inset-y-0 right-2 left-2">
          {warp.gaps.map((gap) => {
            const { band, fill, hatch } = breakStyles({
              isExpanded: gap.isExpanded,
            });
            const left = toPercent(gap.timelineStart);
            const width = toPercent(gap.timelineEnd) - left;
            return (
              <div
                key={gap.start}
                className={band()}
                style={{
                  left: `${left}%`,
                  width: `${width}%`,
                  opacity: gap.reveal ?? 1,
                }}
              >
                <div
                  className={fill()}
                  style={gap.isExpanded ? undefined : TIMELINE_BACKGROUND}
                />
                <div className={hatch()} style={HATCH_STYLE} />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function OverviewIdleGaps({
  start,
  end,
}: {
  start: number;
  end: number;
}) {
  const { warp } = useJournalTimelineContext();
  if (warp.gaps.length === 0) {
    return null;
  }
  const span = Math.max(1, end - start);
  return (
    <div className="pointer-events-none absolute inset-y-0 right-2 left-2">
      {warp.gaps
        .filter((gap) => !gap.isExpanded)
        .map((gap) => (
          <div
            key={gap.start}
            className="absolute inset-y-1 w-[3px] -translate-x-1/2 bg-surface"
            style={{
              left: `${(((gap.timelineStart + gap.timelineEnd) / 2 - start) / span) * 100}%`,
              opacity: gap.reveal ?? 1,
            }}
          />
        ))}
    </div>
  );
}
