import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { JournalEntryV2 } from '@restate/data-access-admin-api-spec';
import {
  type ActivityInterval,
  buildTimelineWarp,
  createWarp,
  type IdleGap,
  LINEAR_WARP,
  type TimelineWarp,
} from '@restate/features-invocation-ui';

const IDLE_EVENT_TYPES = new Set([
  'Event: Suspended',
  'Suspended',
  'Paused',
  'Event: Paused',
]);
const HIDE_IDLE_TIME_KEY = 'journal-hide-idle-time';

function readHideIdleTime() {
  if (typeof localStorage === 'undefined') {
    return true;
  }
  try {
    return localStorage.getItem(HIDE_IDLE_TIME_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function useHideIdleTime() {
  const [isHidden, setIsHidden] = useState(readHideIdleTime);
  const setHidden = useCallback((value: boolean) => {
    setIsHidden(value);
    try {
      localStorage.setItem(HIDE_IDLE_TIME_KEY, String(value));
    } catch {
      return;
    }
  }, []);
  return [isHidden, setHidden] as const;
}

function toTime(value?: string) {
  if (!value) {
    return undefined;
  }
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : undefined;
}

export function getActivityIntervals(
  entries: { entry?: JournalEntryV2 }[],
  rangeStart: number,
  now: number,
): ActivityInterval[] {
  const intervals: ActivityInterval[] = [];
  for (const { entry } of entries) {
    const start = toTime(entry?.start);
    if (start === undefined || start < rangeStart) {
      continue;
    }
    const end = toTime(entry?.end);
    const isRun = entry?.type === 'Run' && entry.category === 'command';
    if (isRun) {
      intervals.push({
        start,
        end: end ?? (entry?.isPending ? Math.max(start, now) : start),
      });
      continue;
    }
    if (IDLE_EVENT_TYPES.has(String(entry?.type))) {
      continue;
    }
    intervals.push({ start, end: start });
    if (entry?.type === 'Running') {
      continue;
    }
    if (end !== undefined) {
      intervals.push({ start: end, end });
    }
  }
  return intervals;
}

const ANIMATION_MS = 450;

const easeInOut = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

function prefersReducedMotion() {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
}

type GapFrame = { length: number; reveal: number };

function targetFrame(gap: IdleGap, isEnabled: boolean): GapFrame {
  const isCollapsed = isEnabled && !gap.isExpanded;
  return {
    length: isCollapsed
      ? gap.timelineEnd - gap.timelineStart
      : gap.end - gap.start,
    reveal: isEnabled ? 1 : 0,
  };
}

function frameWarp(
  fullWarp: TimelineWarp,
  frames: Map<number, GapFrame>,
): TimelineWarp {
  let shift = 0;
  const gaps = fullWarp.gaps.map((gap) => {
    const realLength = gap.end - gap.start;
    const frame = frames.get(gap.start) ?? { length: realLength, reveal: 0 };
    const timelineStart = gap.start - shift;
    shift += realLength - frame.length;
    return {
      ...gap,
      timelineStart,
      timelineEnd: timelineStart + frame.length,
      reveal: frame.reveal,
    };
  });
  return createWarp(gaps);
}

export function useIdleTimeWarp({
  entries,
  start,
  now,
  openUntil,
  widthPx,
  isEnabled,
  isAvailable,
}: {
  entries: { entry?: JournalEntryV2 }[];
  start: number;
  now: number;
  openUntil?: number;
  widthPx: number;
  isEnabled: boolean;
  isAvailable: boolean;
}) {
  const [expandedGapStarts, setExpandedGapStarts] = useState<
    ReadonlySet<number>
  >(() => new Set());
  const toggleGap = useCallback((gapStart: number) => {
    setExpandedGapStarts((current) => {
      const next = new Set(current);
      if (next.has(gapStart)) {
        next.delete(gapStart);
      } else {
        next.add(gapStart);
      }
      return next;
    });
  }, []);

  const activity = useMemo(
    () => (isAvailable ? getActivityIntervals(entries, start, now) : []),
    [isAvailable, entries, start, now],
  );
  const roundedWidth = Math.round(widthPx / 50) * 50;
  const fullWarp = useMemo(
    () =>
      isAvailable && activity.length > 0
        ? buildTimelineWarp({
            activity,
            rangeStart: start,
            openUntil,
            widthPx: roundedWidth,
            expandedGapStarts,
          })
        : LINEAR_WARP,
    [isAvailable, activity, start, openUntil, roundedWidth, expandedGapStarts],
  );

  const shownFrames = useRef(new Map<number, GapFrame>());
  const [animation, setAnimation] = useState<{
    from: Map<number, GapFrame>;
    startedAt: number;
  } | null>(null);
  const [frameTime, setFrameTime] = useState(0);
  const [lastChange, setLastChange] = useState({
    isEnabled,
    expandedGapStarts,
  });
  if (
    lastChange.isEnabled !== isEnabled ||
    lastChange.expandedGapStarts !== expandedGapStarts
  ) {
    setLastChange({ isEnabled, expandedGapStarts });
    setAnimation(
      prefersReducedMotion()
        ? null
        : {
            from: new Map(shownFrames.current),
            startedAt: performance.now(),
          },
    );
  }

  useEffect(() => {
    if (!animation) {
      return;
    }
    let handle = requestAnimationFrame(function tick(time) {
      setFrameTime(time);
      if (time - animation.startedAt >= ANIMATION_MS) {
        setAnimation(null);
        return;
      }
      handle = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(handle);
  }, [animation]);

  const progress = animation
    ? easeInOut(
        Math.min(
          1,
          Math.max(0, (frameTime - animation.startedAt) / ANIMATION_MS),
        ),
      )
    : 1;
  const frames = useMemo(() => {
    const next = new Map<number, GapFrame>();
    for (const gap of fullWarp.gaps) {
      const to = targetFrame(gap, isEnabled);
      const from = animation?.from.get(gap.start) ?? {
        length: gap.end - gap.start,
        reveal: 0,
      };
      next.set(gap.start, {
        length: from.length + (to.length - from.length) * progress,
        reveal: from.reveal + (to.reveal - from.reveal) * progress,
      });
    }
    return next;
  }, [fullWarp, animation, isEnabled, progress]);
  const isSettled = !animation;

  useLayoutEffect(() => {
    shownFrames.current = frames;
  });

  const warp = useMemo(
    () =>
      isSettled
        ? isEnabled
          ? fullWarp
          : LINEAR_WARP
        : frameWarp(fullWarp, frames),
    [isSettled, isEnabled, fullWarp, frames],
  );
  return { warp, toggleGap, isAnimating: !isSettled };
}
