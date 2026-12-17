import { useCallback, useRef, useState } from 'react';
import { useMove } from 'react-aria';
import { tv } from '@restate/util-styles';
import { formatDurations, formatRange } from '@restate/util-intl';
import { useJournalTimelineContext } from '@restate/features-invocation-ui';
import { getDuration } from '@restate/util-snapshot-time';
import { Tooltip, TooltipContent } from '@restate/ui-tooltip';

const styles = tv({
  base: '',
});

const panAreaStyles = tv({
  base: 'h-full cursor-grab rounded-md bg-(--lens-fill) shadow-(--lens-shadow) backdrop-brightness-110 backdrop-saturate-[1.1] transition-shadow duration-[140ms] ease-out hover:shadow-(--lens-shadow-hover) active:shadow-(--lens-shadow-active) supports-[-moz-appearance:none]:backdrop-filter-none',
});

const overlayStyles = tv({
  base: 'pointer-events-none absolute inset-y-0',
  variants: {
    side: {
      left: 'rounded-l-md bg-muted/60',
      right: 'rounded-r-md bg-muted/60',
    },
    animate: {
      true: 'transition-[width] duration-300 ease-out',
      false: '',
    },
  },
});

const handleStyles = tv({
  base: 'group absolute inset-y-0 z-20 flex w-3 cursor-ew-resize items-center justify-center',
  variants: {
    animate: {
      true: 'transition-[left,right] duration-300 ease-out',
      false: '',
    },
  },
});

const panWrapperStyles = tv({
  base: 'absolute inset-y-0 z-10',
  variants: {
    animate: {
      true: 'transition-[left,right] duration-300 ease-out',
      false: '',
    },
  },
});

const MIN_VIEWPORT_DURATION = 100;
const MIN_VIEWPORT_WIDTH_PX = 24;
const PADDING = 8;

export function ViewportSelector({
  className,
  start,
  end,
  viewportStart,
  viewportEnd,
  animate = true,
  setViewport,
  resetViewport,
  onViewportChange,
}: {
  className?: string;
  start: number;
  end: number;
  viewportStart: number;
  viewportEnd: number;
  animate?: boolean;
  setViewport: (start: number, end: number) => void;
  resetViewport?: () => void;
  onViewportChange?: (start: number, end: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const panRef = useRef<HTMLDivElement>(null);
  const optimisticViewportRef = useRef<{ start: number; end: number } | null>(
    null,
  );

  const [isDragging, setIsDragging] = useState(false);
  const [isHovering, setIsHovering] = useState(false);

  const rawDisplayStart = optimisticViewportRef.current?.start ?? viewportStart;
  const rawDisplayEnd = optimisticViewportRef.current?.end ?? viewportEnd;

  const { warp } = useJournalTimelineContext();
  const traceDuration = end - start;

  const pixelToTime = useCallback(
    (deltaX: number) => {
      if (!containerRef.current || traceDuration <= 0) return 0;
      const rect = containerRef.current.getBoundingClientRect();
      return (deltaX / rect.width) * traceDuration;
    },
    [traceDuration],
  );

  const getMinViewportDuration = useCallback(() => {
    if (!containerRef.current || traceDuration <= 0) {
      return MIN_VIEWPORT_DURATION;
    }
    const rect = containerRef.current.getBoundingClientRect();
    if (rect.width <= 0) {
      return MIN_VIEWPORT_DURATION;
    }
    const minDurationFromPixels =
      ((MIN_VIEWPORT_WIDTH_PX + 2 * PADDING) / rect.width) * traceDuration;
    return Math.max(MIN_VIEWPORT_DURATION, minDurationFromPixels);
  }, [traceDuration]);

  const minViewportDuration = getMinViewportDuration();
  const isMinWidthClamped =
    rawDisplayEnd - rawDisplayStart < minViewportDuration;
  let displayStart = rawDisplayStart;
  let displayEnd = rawDisplayEnd;
  if (isMinWidthClamped) {
    const enforcedDuration = Math.min(minViewportDuration, traceDuration);
    const maxStart = end - enforcedDuration;
    displayStart = Math.max(start, Math.min(maxStart, displayStart));
    displayEnd = displayStart + enforcedDuration;
  }

  const { moveProps: leftHandleMoveProps } = useMove({
    onMoveStart() {
      setIsDragging(true);
      optimisticViewportRef.current = {
        start: viewportStart,
        end: viewportEnd,
      };
    },
    onMove(e) {
      const deltaTime = pixelToTime(e.deltaX);
      const minViewportDuration = getMinViewportDuration();
      const prev = optimisticViewportRef.current ?? {
        start: viewportStart,
        end: viewportEnd,
      };
      const newStart = Math.max(
        start,
        Math.min(prev.start + deltaTime, prev.end - minViewportDuration),
      );
      optimisticViewportRef.current = { start: newStart, end: prev.end };
      onViewportChange?.(newStart, prev.end);
      setViewport(newStart, prev.end);
    },
    onMoveEnd() {
      setIsDragging(false);
      const final = optimisticViewportRef.current;
      optimisticViewportRef.current = null;
      if (final) {
        onViewportChange?.(final.start, final.end);
        setViewport(final.start, final.end);
      }
    },
  });

  const { moveProps: rightHandleMoveProps } = useMove({
    onMoveStart() {
      setIsDragging(true);
      optimisticViewportRef.current = {
        start: viewportStart,
        end: viewportEnd,
      };
    },
    onMove(e) {
      const deltaTime = pixelToTime(e.deltaX);
      const minViewportDuration = getMinViewportDuration();
      const prev = optimisticViewportRef.current ?? {
        start: viewportStart,
        end: viewportEnd,
      };
      const newEnd = Math.min(
        end,
        Math.max(prev.end + deltaTime, prev.start + minViewportDuration),
      );
      optimisticViewportRef.current = { start: prev.start, end: newEnd };
      onViewportChange?.(prev.start, newEnd);
      setViewport(prev.start, newEnd);
    },
    onMoveEnd() {
      setIsDragging(false);
      const final = optimisticViewportRef.current;
      optimisticViewportRef.current = null;
      if (final) {
        onViewportChange?.(final.start, final.end);
        setViewport(final.start, final.end);
      }
    },
  });

  const { moveProps: panMoveProps } = useMove({
    onMoveStart() {
      setIsDragging(true);
      optimisticViewportRef.current = {
        start: viewportStart,
        end: viewportEnd,
      };
    },
    onMove(e) {
      const deltaTime = pixelToTime(e.deltaX);
      const prev = optimisticViewportRef.current ?? {
        start: viewportStart,
        end: viewportEnd,
      };
      const viewportDuration = Math.max(
        prev.end - prev.start,
        minViewportDuration,
      );

      let newStart = prev.start + deltaTime;
      let newEnd = prev.end + deltaTime;

      if (newStart < start) {
        newStart = start;
        newEnd = start + viewportDuration;
      }
      if (newEnd > end) {
        newEnd = end;
        newStart = end - viewportDuration;
      }

      optimisticViewportRef.current = { start: newStart, end: newEnd };
      onViewportChange?.(newStart, newEnd);
      setViewport(newStart, newEnd);
    },
    onMoveEnd() {
      setIsDragging(false);
      const final = optimisticViewportRef.current;
      optimisticViewportRef.current = null;
      if (final) {
        onViewportChange?.(final.start, final.end);
        setViewport(final.start, final.end);
      }
    },
  });

  const handleDoubleClick = useCallback(() => {
    if (resetViewport) {
      resetViewport();
    } else {
      setViewport(start, end);
    }
  }, [start, end, setViewport, resetViewport]);

  if (traceDuration <= 0) return null;

  const isZoomed = displayStart > start || displayEnd < end;
  const isTooltipOpen = isZoomed && (isHovering || isDragging);
  const tooltipContent = isZoomed ? (
    <span>
      {formatRange(
        new Date(warp.toTime(displayStart)),
        new Date(warp.toTime(displayEnd)),
      )}{' '}
      <strong>
        (
        {formatDurations(
          getDuration(
            Math.round(warp.toTime(displayEnd) - warp.toTime(displayStart)),
          ),
        )}
        )
      </strong>
    </span>
  ) : null;

  const shouldAnimate = animate && !isDragging && !isMinWidthClamped;

  const leftPercent = ((displayStart - start) / traceDuration) * 100;
  const widthPercent = ((displayEnd - displayStart) / traceDuration) * 100;
  const rightPercent = 100 - leftPercent - widthPercent;

  return (
    <div ref={containerRef} className={styles({ className })}>
      {leftPercent > 0.1 && (
        <div
          className={overlayStyles({ side: 'left', animate: shouldAnimate })}
          style={{
            left: 0,
            width: `calc(${leftPercent}% + ${PADDING}px)`,
          }}
        />
      )}
      {rightPercent > 0.1 && (
        <div
          className={overlayStyles({ side: 'right', animate: shouldAnimate })}
          style={{
            right: 0,
            width: `calc(${rightPercent}% + ${PADDING}px)`,
          }}
        />
      )}
      {/* Left resize handle */}
      <div
        {...leftHandleMoveProps}
        tabIndex={0}
        className={handleStyles({ animate: shouldAnimate })}
        style={{
          left: `calc(${leftPercent}% + ${PADDING}px)`,
        }}
      >
        <div className="absolute inset-y-1 left-0.5 w-0.5 rounded-full bg-neutral/40 transition-colors duration-150 ease-out group-hover:bg-accent-vivid/80" />
      </div>

      {/* Selection box - for panning */}
      <div className="absolute inset-x-2 inset-y-0" />
      <Tooltip
        delay={isDragging ? 0 : undefined}
        isOpen={isTooltipOpen}
        onOpenChange={(open) => setIsHovering(open)}
      >
        <div
          className={panWrapperStyles({ animate: shouldAnimate })}
          style={{
            left: `calc(${leftPercent}% + ${PADDING}px)`,
            right: `calc(${rightPercent}% + ${PADDING}px)`,
          }}
          onMouseEnter={() => setIsHovering(true)}
          onMouseLeave={() => setIsHovering(false)}
        >
          <div
            ref={panRef}
            {...panMoveProps}
            tabIndex={0}
            className={panAreaStyles()}
            onDoubleClick={handleDoubleClick}
          />
        </div>
        <TooltipContent size="sm" triggerRef={panRef}>
          <div className="flex items-start gap-4 py-0 break-all **:text-xs **:text-inverse-secondary">
            <div className="flex flex-col items-start gap-1">
              {tooltipContent}
            </div>
          </div>
        </TooltipContent>
      </Tooltip>

      {/* Right resize handle */}
      <div
        {...rightHandleMoveProps}
        tabIndex={0}
        className={handleStyles({ animate: shouldAnimate })}
        style={{
          right: `calc(${rightPercent}% + ${PADDING}px)`,
        }}
      >
        <div className="absolute inset-y-1 right-0.5 w-0.5 rounded-full bg-neutral/40 transition-colors duration-150 ease-out group-hover:bg-accent-vivid/80" />
      </div>
    </div>
  );
}
