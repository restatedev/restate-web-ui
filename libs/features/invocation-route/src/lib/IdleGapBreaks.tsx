import {
  createContext,
  type CSSProperties,
  PropsWithChildren,
  use,
} from 'react';
import {
  type IdleGap,
  useJournalTimelineContext,
} from '@restate/features-invocation-ui';
import { Button as AriaButton } from 'react-aria-components';
import { Button } from '@restate/ui-button';
import { focusRing } from '@restate/ui-focus';
import { Icon, IconName } from '@restate/ui-icons';
import { HoverTooltip } from '@restate/ui-tooltip';
import { formatDurations } from '@restate/util-intl';
import { getDuration } from '@restate/util-snapshot-time';
import { tv } from '@restate/util-styles';

const IdleGapActionsContext = createContext<
  ((gapStart: number) => void) | undefined
>(undefined);

export function IdleGapActionsProvider({
  toggleGap,
  children,
}: PropsWithChildren<{
  toggleGap: (gapStart: number) => void;
}>) {
  return (
    <IdleGapActionsContext value={toggleGap}>{children}</IdleGapActionsContext>
  );
}

export function HideIdleTimeToggle({
  className,
  isHidden,
  onChange,
}: {
  className?: string;
  isHidden: boolean;
  onChange: (isHidden: boolean) => void;
}) {
  const label = isHidden ? 'Show idle time' : 'Hide idle time';
  return (
    <HoverTooltip content={label}>
      <Button
        aria-label={label}
        variant="icon"
        className={className}
        onClick={() => onChange(!isHidden)}
      >
        <Icon
          name={isHidden ? IconName.UnfoldHorizontal : IconName.FoldHorizontal}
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
    durationMs >= 3_600_000 ? 60_000 : durationMs >= 10_000 ? 1_000 : 100;
  return formatDurations(
    getDuration(Math.max(step, Math.round(durationMs / step) * step)),
  );
}

const LABEL_ROW_HEIGHT_PX = 18;
const noop = () => undefined;
const LABEL_GAP_PX = 4;

type LabelPlacement = {
  row: number;
  isCompact: boolean;
  shiftPx: number;
  left: number;
  right: number;
};

function estimateLabelWidth(text: string) {
  return text.length * 5.5 + 16;
}

function placeLabels(
  centersPx: number[],
  texts: string[],
  containerWidthPx: number,
  isExpanded: boolean[],
) {
  const rowEnds = [-Infinity, -Infinity];
  return centersPx.map((rawCenter, index): LabelPlacement => {
    const width = estimateLabelWidth(texts[index] ?? '');
    const center = Math.min(
      Math.max(rawCenter, width / 2),
      Math.max(width / 2, containerWidthPx - width / 2),
    );
    const left = center - width / 2;
    const row = rowEnds.findIndex(
      (rowEnd, rowIndex) =>
        (!isExpanded[index] || rowIndex > 0) && left >= rowEnd + LABEL_GAP_PX,
    );
    if (row >= 0) {
      rowEnds[row] = center + width / 2;
      return {
        row,
        isCompact: false,
        shiftPx: center - rawCenter,
        left,
        right: center + width / 2,
      };
    }
    return {
      row: 0,
      isCompact: true,
      shiftPx: 0,
      left: rawCenter - 8,
      right: rawCenter + 8,
    };
  });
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
  const texts = warp.gaps.map((gap) => {
    const duration = formatIdleDuration(gap.end - gap.start);
    return gap.isOpen ? `${duration} so far` : duration;
  });
  const placements = placeLabels(
    warp.gaps.map((gap) => toPx((gap.timelineStart + gap.timelineEnd) / 2)),
    texts,
    widthPx,
    warp.gaps.map((gap) => gap.isExpanded),
  );
  return {
    gaps: warp.gaps,
    texts,
    placements,
    toPx,
    overlapsLabel: (left: number, right: number) =>
      placements.some(
        (placement) =>
          placement.row === 0 &&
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
  return (
    <>
      {layout.gaps.map((gap, index) => (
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
            placement={
              layout.placements[index] ?? {
                row: 0,
                isCompact: true,
                shiftPx: 0,
                left: 0,
                right: 0,
              }
            }
            onToggle={toggleGap ?? noop}
          />
        </div>
      ))}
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
  onToggle: (gapStart: number) => void;
}) {
  const tooltip = gap.isExpanded
    ? `Idle for ${text}. Click to collapse`
    : `Idle for ${text}. Click to show at real scale`;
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
        onPress={() => onToggle(gap.start)}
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
