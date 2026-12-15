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
  type IdleGapKind,
  LINEAR_WARP,
  type TimelineWarp,
} from '@restate/features-invocation-ui';

const COLLAPSE_IDLE_TIME_KEY = 'journal-collapse-idle-time';

function readCollapseIdleTime() {
  if (typeof localStorage === 'undefined') {
    return true;
  }
  try {
    return localStorage.getItem(COLLAPSE_IDLE_TIME_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function useCollapseIdleTime() {
  const [isCollapsed, setIsCollapsed] = useState(readCollapseIdleTime);
  const setCollapsed = useCallback((value: boolean) => {
    setIsCollapsed(value);
    try {
      localStorage.setItem(COLLAPSE_IDLE_TIME_KEY, String(value));
    } catch {
      return;
    }
  }, []);
  return [isCollapsed, setCollapsed] as const;
}

function toTime(value?: string) {
  if (!value) {
    return undefined;
  }
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : undefined;
}

export function getActivityIntervals(
  entryLists: JournalEntryV2[][],
  rangeStart: number,
  now: number,
): ActivityInterval[] {
  const intervals: ActivityInterval[] = [];
  const pushPoint = (
    time?: number,
    isWaitEdge?: boolean,
    isRetry?: boolean,
  ) => {
    if (time !== undefined && time >= rangeStart && time <= now) {
      intervals.push({ start: time, end: time, isWaitEdge, isRetry });
    }
  };
  for (const entries of entryLists) {
    const running = entries.find(
      (entry) => entry.category === 'event' && entry.type === 'Running',
    );
    const runningEnd = toTime(running?.end);
    for (const entry of entries) {
      if (entry.category === 'group') {
        continue;
      }
      const start = toTime(entry.start);
      if (start === undefined || start < rangeStart || start > now) {
        continue;
      }
      if (entry.type === 'Suspended' || entry.type === 'Event: Suspended') {
        continue;
      }
      const end = toTime(entry.end);
      if (
        (entry.type === 'Run' || entry.type === 'Span') &&
        entry.category === 'command'
      ) {
        const pendingEnd = Math.min(now, runningEnd ?? now);
        intervals.push({
          start,
          end: Math.max(
            start,
            end !== undefined
              ? Math.min(end, now)
              : entry.isPending
                ? pendingEnd
                : start,
          ),
        });
        continue;
      }
      const isWaitEdge =
        entry.category === 'notification' ||
        (entry.category === 'command' && commandKind(entry) !== undefined);
      const isRetry = entry.type === 'Event: TransientError';
      pushPoint(start, isWaitEdge, isRetry);
      if (entry.type !== 'Running') {
        pushPoint(end, isWaitEdge, isRetry);
      }
    }
  }
  return intervals;
}

const KIND_TOLERANCE_MS = 250;
const CALL_TYPES = new Set(['Call', 'AttachInvocation', 'GetInvocationOutput']);
const WAIT_TYPES = new Set([
  'Awakeable',
  'GetPromise',
  'PeekPromise',
  'Signal',
]);

function commandKind(entry: JournalEntryV2): IdleGapKind | undefined {
  if (entry.type === 'Sleep') {
    return 'sleep';
  }
  if (CALL_TYPES.has(String(entry.type))) {
    return 'call';
  }
  return WAIT_TYPES.has(String(entry.type)) ? 'wait' : undefined;
}

type TimedEntry = { entry: JournalEntryV2; start?: number; end?: number };

function classifyGap(
  gap: IdleGap,
  entries: TimedEntry[],
): IdleGapKind | undefined {
  const near = (time?: number) =>
    time !== undefined && Math.abs(time - gap.start) <= KIND_TOLERANCE_MS;
  const covers = ({ entry, start, end }: TimedEntry) =>
    start !== undefined &&
    start <= gap.start + KIND_TOLERANCE_MS &&
    ((end !== undefined && end >= gap.end - KIND_TOLERANCE_MS) ||
      (end === undefined && entry.isPending === true));
  const spans: { start: number; end: number; kind: IdleGapKind }[] = [];
  let isRetry = false;
  for (const timed of entries) {
    const { entry, start } = timed;
    if (entry.category === 'event') {
      if (entry.type === 'Paused' && near(start)) {
        return 'paused';
      }
      if (entry.type === 'Scheduled' && covers(timed)) {
        return 'scheduled';
      }
      if (entry.type === 'Pending' && covers(timed)) {
        return 'queued';
      }
      if (entry.type === 'Event: TransientError' && near(start)) {
        isRetry = true;
      }
      if (
        entry.type === 'Attempt' &&
        entry.resultType === 'failure' &&
        near(timed.end)
      ) {
        isRetry = true;
      }
      if (
        entry.type === 'Attempt' &&
        'outcome' in entry &&
        entry.outcome === 'suspended' &&
        near(timed.end)
      ) {
        return 'suspended';
      }
      continue;
    }
    const kind = entry.category === 'command' && commandKind(entry);
    if (!kind || start === undefined) {
      continue;
    }
    const end = timed.end ?? (entry.isPending ? gap.end : start);
    if (end > gap.start && start < gap.end) {
      spans.push({
        start: Math.max(start, gap.start),
        end: Math.min(end, gap.end),
        kind,
      });
    }
  }
  if (isRetry) {
    return 'retry';
  }
  spans.sort((a, b) => a.start - b.start);
  let covered = 0;
  let coveredUntil = gap.start;
  for (const span of spans) {
    if (span.end > coveredUntil) {
      covered += span.end - Math.max(span.start, coveredUntil);
      coveredUntil = span.end;
    }
  }
  if (covered < (gap.end - gap.start) * 0.9) {
    return undefined;
  }
  const kinds = new Set(spans.map((span) => span.kind));
  return kinds.size === 1 ? [...kinds][0] : 'wait';
}

export function classifyGaps(
  warp: TimelineWarp,
  entryLists: JournalEntryV2[][],
) {
  if (warp.gaps.length === 0) {
    return warp;
  }
  const entries = entryLists.flatMap((list) =>
    list.map((entry) => ({
      entry,
      start: toTime(entry.start),
      end: toTime(entry.end),
    })),
  );
  const kinds = new Map(
    warp.gaps.map((gap) => [gap.start, classifyGap(gap, entries)]),
  );
  return createWarp(
    warp.gaps.map((gap) => {
      const memberKinds = new Set(
        (gap.group?.starts ?? [gap.start]).map((start) => kinds.get(start)),
      );
      return {
        ...gap,
        kind: memberKinds.size === 1 ? [...memberKinds][0] : undefined,
      };
    }),
  );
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
  rawEntryLists,
  start,
  now,
  openUntil,
  widthPx,
  isEnabled,
  isAvailable,
}: {
  rawEntryLists: JournalEntryV2[][];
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
  const toggleGap = useCallback((gapStarts: number[]) => {
    setExpandedGapStarts((current) => {
      const next = new Set(current);
      const isExpanded = gapStarts.every((gapStart) => next.has(gapStart));
      for (const gapStart of gapStarts) {
        if (isExpanded) {
          next.delete(gapStart);
        } else {
          next.add(gapStart);
        }
      }
      return next;
    });
  }, []);

  const activity = useMemo(
    () => (isAvailable ? getActivityIntervals(rawEntryLists, start, now) : []),
    [isAvailable, rawEntryLists, start, now],
  );
  const roundedWidth = Math.round(widthPx / 50) * 50;
  const builtWarp = useMemo(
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
  const fullWarp = useMemo(
    () => classifyGaps(builtWarp, rawEntryLists),
    [builtWarp, rawEntryLists],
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
  return {
    warp,
    toggleGap,
    isAnimating: !isSettled,
    layoutWidthPx: roundedWidth,
    breakCount: fullWarp.gaps.length,
  };
}
