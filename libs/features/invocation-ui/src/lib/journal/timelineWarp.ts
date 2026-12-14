export type IdleGapKind =
  | 'sleep'
  | 'call'
  | 'wait'
  | 'retry'
  | 'paused'
  | 'scheduled'
  | 'queued';

export interface IdleGap {
  start: number;
  end: number;
  timelineStart: number;
  timelineEnd: number;
  isOpen: boolean;
  isExpanded: boolean;
  reveal?: number;
  kind?: IdleGapKind;
  isThin?: boolean;
  group?: IdleGapGroup;
}

export interface IdleGapGroup {
  starts: number[];
  totalLength: number;
  shortest: number;
  longest: number;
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
  isWaitEdge?: boolean;
  isRetry?: boolean;
}

const MIN_GAP_MS = 1_000;
const REFERENCE_WIDTH_PX = 1200;
const FALLBACK_WIDTH_PX = 800;
const MIN_WORTH_PX = 84;
const MIN_SAVED_SHARE = 0.25;
const MAX_BREAKS_SHARE = 0.4;
const SIMILAR_RATIO = 1.5;
const THIN_FROM = 4;
const THIN_PX = 10;
const MIN_BREAK_PX = 14;
const JOIN_ISLAND_MS = 100;
const MAX_BREAKS = 10;
const MIN_ACTIVITY_MS = 1;
const MIN_SHARE_OF_LONGEST = 0.01;

type Hole = { start: number; end: number; isOpen: boolean };
type PickedHole = Hole & { isThin: boolean; group?: Hole[] };

const lengthOf = (hole: Hole) => hole.end - hole.start;

function findHoles(
  intervals: ActivityInterval[],
  rangeStart: number,
  openUntil?: number,
) {
  const sorted = intervals
    .filter((interval) => Number.isFinite(interval.start))
    .sort((a, b) => a.start - b.start);
  const holes: Hole[] = [];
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

function joinHoles(holes: Hole[], activity: ActivityInterval[]) {
  const steps = activity
    .filter((interval) => interval.end > interval.start || !interval.isWaitEdge)
    .sort((a, b) => a.start - b.start);
  const retryOnly = new Map<number, boolean>();
  for (const interval of activity) {
    retryOnly.set(
      interval.start,
      (retryOnly.get(interval.start) ?? true) &&
        Boolean(interval.isRetry) &&
        interval.end === interval.start,
    );
  }
  const startsAtRetry = (hole: Hole) =>
    retryOnly.get(hole.start) === true && lengthOf(hole) >= MIN_GAP_MS;
  let stepIndex = 0;
  const joined: Hole[] = [];
  for (const hole of holes) {
    const previous = joined.at(-1);
    if (
      previous &&
      !hole.isOpen &&
      hole.start === previous.end &&
      startsAtRetry(previous) &&
      startsAtRetry(hole)
    ) {
      joined[joined.length - 1] = {
        start: previous.start,
        end: hole.end,
        isOpen: false,
      };
      continue;
    }
    if (
      previous &&
      retryOnly.get(previous.start) !== true &&
      hole.start - previous.end <= JOIN_ISLAND_MS
    ) {
      while (stepIndex < steps.length && steps[stepIndex]!.end < previous.end) {
        stepIndex++;
      }
      const step = steps[stepIndex];
      if (!step || step.start > hole.start) {
        joined[joined.length - 1] = {
          start: previous.start,
          end: hole.end,
          isOpen: hole.isOpen,
        };
        continue;
      }
    }
    joined.push(hole);
  }
  return joined;
}

function getBreakWidthPx(durationMs: number) {
  return Math.min(
    100,
    Math.max(18, 8 + 24 * Math.log10(Math.max(1, durationMs / 1_000))),
  );
}

function groupSimilar(holes: Hole[]) {
  const sorted = holes
    .filter((hole) => lengthOf(hole) >= MIN_GAP_MS)
    .sort((a, b) => lengthOf(b) - lengthOf(a));
  const cutoff = sorted[0] ? lengthOf(sorted[0]) * MIN_SHARE_OF_LONGEST : 0;
  const candidates = sorted.filter((hole) => lengthOf(hole) >= cutoff);
  const groups: Hole[][] = [];
  for (const hole of candidates) {
    if (hole.isOpen) {
      continue;
    }
    const group = groups.at(-1);
    const largest = group?.[0];
    if (
      group &&
      largest &&
      lengthOf(largest) < SIMILAR_RATIO * lengthOf(hole)
    ) {
      group.push(hole);
    } else {
      groups.push([hole]);
    }
  }
  for (const hole of candidates) {
    if (hole.isOpen) {
      groups.push([hole]);
    }
  }
  return groups.sort((a, b) => lengthOf(b[0]!) - lengthOf(a[0]!));
}

function describeGroup(group: Hole[]): IdleGapGroup {
  const lengths = group.map(lengthOf);
  return {
    starts: group.map((member) => member.start).sort((a, b) => a - b),
    totalLength: lengths.reduce((sum, length) => sum + length, 0),
    shortest: Math.min(...lengths),
    longest: Math.max(...lengths),
  };
}

function getUncappedWidthsPx(gaps: { length: number; isThin: boolean }[]) {
  const labeled = gaps.filter((gap) => !gap.isThin).length;
  const countScale = Math.min(1, (2 / Math.max(1, labeled)) ** 0.75);
  return gaps.map((gap) =>
    gap.isThin
      ? THIN_PX
      : Math.max(MIN_BREAK_PX, getBreakWidthPx(gap.length) * countScale),
  );
}

function pickGaps(
  holes: Hole[],
  totalSpan: number,
  referencePx: number,
  widthPx: number,
) {
  const groups = groupSimilar(holes);
  const chosen: { length: number; isThin: boolean }[] = [];
  const prefix: {
    breaksPx: number;
    hiddenLength: number;
    shortestLabeled: number;
    shortestThin: number;
  }[] = [];
  let hiddenLength = 0;
  let shortestLabeled = Infinity;
  let shortestThin = Infinity;
  let breaks = 0;
  for (const group of groups) {
    const isThin = group.length >= THIN_FROM;
    breaks += isThin ? 1 : group.length;
    const members = group.map((hole) => ({ length: lengthOf(hole), isThin }));
    const breaksPx = getUncappedWidthsPx([...chosen, ...members]).reduce(
      (sum, px) => sum + px,
      0,
    );
    if (breaks > MAX_BREAKS || breaksPx > referencePx * MAX_BREAKS_SHARE) {
      break;
    }
    chosen.push(...members);
    hiddenLength += members.reduce((sum, member) => sum + member.length, 0);
    const shortestMember = lengthOf(group.at(-1)!);
    if (isThin) {
      shortestThin = Math.min(shortestThin, shortestMember);
    } else {
      shortestLabeled = Math.min(shortestLabeled, shortestMember);
    }
    prefix.push({ breaksPx, hiddenLength, shortestLabeled, shortestThin });
  }
  let count = prefix.length;
  while (count > 0) {
    const { breaksPx, hiddenLength, shortestLabeled, shortestThin } =
      prefix[count - 1]!;
    const keptLength = Math.max(1, totalSpan - hiddenLength);
    const shownBreaksPx = Math.min(breaksPx, widthPx * MAX_BREAKS_SHARE);
    const shownPxPerMs = (widthPx - shownBreaksPx) / keptLength;
    const referencePxPerMs = (referencePx - breaksPx) / keptLength;
    if (
      shortestLabeled * shownPxPerMs >= MIN_WORTH_PX &&
      shortestThin * referencePxPerMs >= MIN_WORTH_PX
    ) {
      break;
    }
    count--;
  }
  return groups
    .slice(0, count)
    .flatMap((group) => {
      const isThin = group.length >= THIN_FROM;
      return group.map((hole) => ({
        ...hole,
        isThin,
        group: isThin ? group : undefined,
      }));
    })
    .sort((a, b) => a.start - b.start);
}

function getBreakWidthsPx(picked: PickedHole[], widthPx: number) {
  const widthsPx = getUncappedWidthsPx(
    picked.map((gap) => ({ length: lengthOf(gap), isThin: gap.isThin })),
  );
  const totalPx = widthsPx.reduce((sum, px) => sum + px, 0);
  const capScale = Math.min(1, (widthPx * MAX_BREAKS_SHARE) / totalPx);
  return widthsPx.map((px) => px * capScale);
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
  const width = widthPx > 0 ? widthPx : FALLBACK_WIDTH_PX;
  const referencePx = Math.max(width, REFERENCE_WIDTH_PX);
  const picked = pickGaps(
    joinHoles(holes, activity),
    totalSpan,
    referencePx,
    width,
  );
  const hiddenLength = picked.reduce((sum, gap) => sum + lengthOf(gap), 0);
  const referenceBreaksPx = getBreakWidthsPx(picked, referencePx).reduce(
    (sum, px) => sum + px,
    0,
  );
  if (
    picked.length === 0 ||
    totalSpan - hiddenLength < MIN_ACTIVITY_MS ||
    hiddenLength / totalSpan - referenceBreaksPx / referencePx < MIN_SAVED_SHARE
  ) {
    return LINEAR_WARP;
  }
  const isExpanded = (gap: { start: number }) =>
    Boolean(expandedGapStarts?.has(gap.start));
  const breakShares = getBreakWidthsPx(picked, width).map((px, index) =>
    isExpanded(picked[index]!) ? 0 : px / width,
  );
  const shareSum = breakShares.reduce((sum, share) => sum + share, 0);
  const keptLength =
    totalSpan -
    picked.reduce((sum, gap) => sum + (isExpanded(gap) ? 0 : lengthOf(gap)), 0);
  const timelineSpan = Math.max(1, keptLength) / (1 - shareSum);

  const gaps: IdleGap[] = [];
  let shift = 0;
  for (const [index, gap] of picked.entries()) {
    const realLength = lengthOf(gap);
    const expanded = isExpanded(gap);
    const breakLength = expanded
      ? realLength
      : Math.min(realLength, timelineSpan * breakShares[index]!);
    const timelineStart = gap.start - shift;
    gaps.push({
      start: gap.start,
      end: gap.end,
      timelineStart,
      timelineEnd: timelineStart + breakLength,
      isOpen: gap.isOpen,
      isExpanded: expanded,
      isThin: gap.isThin,
      group: gap.group && describeGroup(gap.group),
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
