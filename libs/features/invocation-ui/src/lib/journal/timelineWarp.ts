export interface IdleGap {
  start: number;
  end: number;
  timelineStart: number;
  timelineEnd: number;
  isOpen: boolean;
  isExpanded: boolean;
  reveal?: number;
}

export interface TimelineWarp {
  gaps: IdleGap[];
  toTimeline: (time: number) => number;
  toTime: (timelineTime: number) => number;
}

export const LINEAR_WARP: TimelineWarp = {
  gaps: [],
  toTimeline: (time) => time,
  toTime: (timelineTime) => timelineTime,
};

export interface ActivityInterval {
  start: number;
  end: number;
}

const MIN_IDLE_GAP_MS = 2_000;
const MIN_COMPRESSION = 2;
const BREAK_WIDTH_PX = 28;
const MAX_BREAKS_SHARE = 0.5;
const MAX_GAPS = 200;
const FALLBACK_WIDTH_PX = 800;

function findHoles(
  intervals: ActivityInterval[],
  rangeStart: number,
  openUntil?: number,
) {
  const sorted = intervals
    .filter((interval) => Number.isFinite(interval.start))
    .sort((a, b) => a.start - b.start);
  const holes: { start: number; end: number; isOpen: boolean }[] = [];
  let coveredUntil = rangeStart;
  for (const interval of sorted) {
    if (interval.start > coveredUntil) {
      holes.push({ start: coveredUntil, end: interval.start, isOpen: false });
    }
    coveredUntil = Math.max(coveredUntil, interval.end);
  }
  if (openUntil !== undefined && openUntil > coveredUntil) {
    holes.push({ start: coveredUntil, end: openUntil, isOpen: true });
  }
  return {
    holes,
    lastActivity: Math.max(coveredUntil, openUntil ?? coveredUntil),
  };
}

function logWeight(durationMs: number) {
  return 0.6 + 0.35 * Math.log10(Math.max(1, durationMs / MIN_IDLE_GAP_MS));
}

export function buildTimelineWarp({
  activity,
  rangeStart,
  openUntil,
  widthPx,
  expandedGapStarts,
}: {
  activity: ActivityInterval[];
  rangeStart: number;
  openUntil?: number;
  widthPx: number;
  expandedGapStarts?: ReadonlySet<number>;
}): TimelineWarp {
  const { holes, lastActivity } = findHoles(activity, rangeStart, openUntil);
  if (holes.length === 0) {
    return LINEAR_WARP;
  }
  const totalSpan = Math.max(1, lastActivity - rangeStart);
  const breakShare =
    BREAK_WIDTH_PX / (widthPx > 0 ? widthPx : FALLBACK_WIDTH_PX);

  const weightOf = (gap: { start: number; end: number }) =>
    logWeight(gap.end - gap.start);
  const candidates = holes
    .filter((hole) => hole.end - hole.start >= MIN_IDLE_GAP_MS)
    .sort((a, b) => b.end - b.start - (a.end - a.start))
    .slice(0, MAX_GAPS);
  let pickedCount = 0;
  let pickedLength = 0;
  let pickedWeight = 0;
  for (const [index, candidate] of candidates.entries()) {
    const length = candidate.end - candidate.start;
    const weight = weightOf(candidate);
    pickedLength += length;
    pickedWeight += weight;
    const share = Math.min(breakShare, MAX_BREAKS_SHARE / pickedWeight);
    const span =
      Math.max(1, totalSpan - pickedLength) / (1 - share * pickedWeight);
    if (length >= MIN_COMPRESSION * span * share * weight) {
      pickedCount = index + 1;
    }
  }
  const picked = candidates.slice(0, pickedCount);
  if (picked.length === 0) {
    return LINEAR_WARP;
  }
  picked.sort((a, b) => a.start - b.start);

  const isExpanded = (gap: { start: number }) =>
    Boolean(expandedGapStarts?.has(gap.start));
  const collapsed = picked.filter((gap) => !isExpanded(gap));
  const weights = collapsed.map(weightOf);
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  const share = Math.min(breakShare, MAX_BREAKS_SHARE / Math.max(1, weightSum));
  const keptLength =
    totalSpan - collapsed.reduce((sum, gap) => sum + gap.end - gap.start, 0);
  const timelineSpan = Math.max(1, keptLength) / (1 - share * weightSum);

  const gaps: IdleGap[] = [];
  let shift = 0;
  let collapsedIndex = 0;
  for (const gap of picked) {
    const realLength = gap.end - gap.start;
    const expanded = isExpanded(gap);
    const breakLength = expanded
      ? realLength
      : Math.min(realLength, timelineSpan * share * weights[collapsedIndex++]!);
    const timelineStart = gap.start - shift;
    gaps.push({
      start: gap.start,
      end: gap.end,
      timelineStart,
      timelineEnd: timelineStart + breakLength,
      isOpen: gap.isOpen,
      isExpanded: expanded,
    });
    shift += realLength - breakLength;
  }

  return createWarp(gaps);
}

export function createWarp(gaps: IdleGap[]): TimelineWarp {
  if (gaps.length === 0) {
    return LINEAR_WARP;
  }
  const findGap = (value: number, key: 'start' | 'timelineStart') => {
    let low = 0;
    let high = gaps.length - 1;
    let found = -1;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (gaps[mid]![key] <= value) {
        found = mid;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    return found;
  };

  return {
    gaps,
    toTimeline: (time) => {
      const index = findGap(time, 'start');
      if (index < 0) {
        return time;
      }
      const gap = gaps[index]!;
      if (time >= gap.end) {
        return gap.timelineEnd + (time - gap.end);
      }
      const realLength = gap.end - gap.start;
      return (
        gap.timelineStart +
        ((time - gap.start) / realLength) *
          (gap.timelineEnd - gap.timelineStart)
      );
    },
    toTime: (timelineTime) => {
      const index = findGap(timelineTime, 'timelineStart');
      if (index < 0) {
        return timelineTime;
      }
      const gap = gaps[index]!;
      if (timelineTime >= gap.timelineEnd) {
        return gap.end + (timelineTime - gap.timelineEnd);
      }
      const breakLength = gap.timelineEnd - gap.timelineStart;
      return (
        gap.start +
        ((timelineTime - gap.timelineStart) / Math.max(breakLength, 1e-9)) *
          (gap.end - gap.start)
      );
    },
  };
}
