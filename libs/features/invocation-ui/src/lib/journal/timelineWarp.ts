export type IdleGapKind =
  | 'sleep'
  | 'call'
  | 'wait'
  | 'retry'
  | 'paused'
  | 'scheduled'
  | 'queued';

export interface IdleGap {
  id: number;
  start: number;
  end: number;
  length: number;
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
  isRetry?: boolean;
}

const MIN_GAP_MS = 1_000;
const REFERENCE_WIDTH_PX = 1200;
const FALLBACK_WIDTH_PX = 800;
const MIN_WORTH_PX = 84;
const MIN_SAVED_SHARE = 0.25;
const SIMILAR_RATIO = 1.5;
const THIN_FROM = 4;
const THIN_PX = 10;
const SHORT_FOLD_PX = 40;
const MIN_FOLD_PX = 18;
const MIN_FOLD_GAIN_PX = 12;
const MAX_BREAKS = 10;
const MIN_ACTIVITY_MS = 1;
const READABLE_STEP_PX = 16;
const FOLD_MARGIN_PX = 26;
const FOLD_NOW_MARGIN_PX = 44;
const MAX_FOLDS_SHARE = 0.35;
const MAX_FOLD_MARGINS_SHARE = 0.15;

type Hole = { start: number; end: number; isOpen: boolean };
type PickedHole = Hole & { isThin: boolean; group?: Hole[] };

const lengthOf = (hole: Hole) => hole.end - hole.start;

const getFoldPx = (hole: Hole) =>
  Math.max(SHORT_FOLD_PX, 30 + 11 * Math.log10(lengthOf(hole) / 1_000));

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

function joinRetries(holes: Hole[], activity: ActivityInterval[]) {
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
      joined[joined.length - 1] = { ...previous, end: hole.end };
    } else {
      joined.push(hole);
    }
  }
  return joined;
}

function groupSimilar(holes: Hole[]) {
  const candidates = holes
    .filter((hole) => lengthOf(hole) >= MIN_GAP_MS)
    .sort((a, b) => lengthOf(b) - lengthOf(a));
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

function getShortStep(activity: ActivityInterval[], openUntil = Infinity) {
  const lengths = activity
    .filter(({ end }) => end < openUntil)
    .map(({ start, end }) => end - start)
    .filter((length) => length >= MIN_ACTIVITY_MS)
    .sort((a, b) => a - b);
  return lengths[(lengths.length - 1) >> 2] ?? 0;
}

function pickGaps(
  holes: Hole[],
  shortStep: number,
  totalSpan: number,
  referencePx: number,
  widthPx: number,
) {
  const isThinGroup = (group: Hole[]) => group.length >= THIN_FROM;
  const getMinFoldsShare = (groups: Hole[][]) =>
    groups.reduce(
      (sum, group) =>
        sum +
        group.length *
          (isThinGroup(group) ? THIN_PX / referencePx : MIN_FOLD_PX / widthPx),
      0,
    );
  const sumFoldsPx = (groups: Hole[][]) =>
    groups.reduce(
      (sum, group) =>
        sum +
        (isThinGroup(group)
          ? group.length * THIN_PX
          : group.reduce((px, hole) => px + getFoldPx(hole), 0)),
      0,
    );
  const getStepsPx = (groups: Hole[][]) => {
    const marginsPx =
      groups.filter((group) => !isThinGroup(group)).flat().length *
      2 *
      FOLD_MARGIN_PX;
    return (
      widthPx -
      Math.min(sumFoldsPx(groups), widthPx * MAX_FOLDS_SHARE) -
      Math.min(marginsPx, widthPx * MAX_FOLD_MARGINS_SHARE)
    );
  };
  const groups = groupSimilar(holes);
  const picked: Hole[][] = [];
  let shownLength = totalSpan;
  let breaks = 0;
  for (const group of groups) {
    const isNextWait = group[0]!.isOpen && picked.length > 0;
    if (
      !isNextWait &&
      (shortStep / shownLength) * getStepsPx(picked) >= READABLE_STEP_PX
    ) {
      continue;
    }
    shownLength -= group.reduce((sum, hole) => sum + lengthOf(hole), 0);
    breaks += isThinGroup(group) ? 1 : group.length;
    if (
      breaks > MAX_BREAKS ||
      getMinFoldsShare([...picked, group]) > MAX_FOLDS_SHARE
    ) {
      break;
    }
    picked.push(group);
  }
  while (picked.length > 0) {
    const foldsPx = sumFoldsPx(picked);
    const hiddenLength = picked
      .flat()
      .reduce((sum, hole) => sum + lengthOf(hole), 0);
    const keptLength = Math.max(1, totalSpan - hiddenLength);
    const pxPerMs = (width: number) =>
      (width - Math.min(foldsPx, width * MAX_FOLDS_SHARE)) / keptLength;
    const notWorth = picked.findLastIndex((group) => {
      const shortest = group.at(-1)!;
      return isThinGroup(group)
        ? lengthOf(shortest) * pxPerMs(referencePx) < MIN_WORTH_PX
        : lengthOf(shortest) * pxPerMs(widthPx) <
            Math.max(MIN_WORTH_PX, getFoldPx(shortest) + MIN_FOLD_GAIN_PX);
    });
    if (notWorth < 0) {
      break;
    }
    picked.splice(notWorth, 1);
  }
  return picked
    .flatMap((group) => {
      const isThin = isThinGroup(group);
      return group.map((hole) => ({
        ...hole,
        isThin,
        group: isThin ? group : undefined,
      }));
    })
    .sort((a, b) => a.start - b.start);
}

function getFoldWidthsPx(picked: PickedHole[], widthPx: number) {
  const folds = picked.map((gap) => {
    const minPx = gap.isThin ? 0 : MIN_FOLD_PX;
    return { minPx, extraPx: (gap.isThin ? THIN_PX : getFoldPx(gap)) - minPx };
  });
  const totalMinPx = folds.reduce((sum, { minPx }) => sum + minPx, 0);
  const totalExtraPx = folds.reduce((sum, { extraPx }) => sum + extraPx, 0);
  const scale = Math.min(
    1,
    Math.max(0, widthPx * MAX_FOLDS_SHARE - totalMinPx) / totalExtraPx,
  );
  return folds.map(({ minPx, extraPx }) => minPx + extraPx * scale);
}

function getFoldMarginsPx(
  picked: PickedHole[],
  widthPx: number,
  isExpanded: (gap: { start: number }) => boolean,
) {
  const margins = picked.map((gap) =>
    gap.isThin || isExpanded(gap)
      ? { before: 0, after: 0 }
      : {
          before: FOLD_MARGIN_PX,
          after: gap.isOpen ? FOLD_NOW_MARGIN_PX : FOLD_MARGIN_PX,
        },
  );
  const totalPx = margins.reduce(
    (sum, { before, after }) => sum + before + after,
    0,
  );
  const scale = Math.min(
    1,
    (widthPx * MAX_FOLD_MARGINS_SHARE) / Math.max(1, totalPx),
  );
  return margins.map(({ before, after }) => ({
    before: before * scale,
    after: after * scale,
  }));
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
    joinRetries(holes, activity),
    getShortStep(activity, openUntil),
    totalSpan,
    referencePx,
    width,
  );
  const hiddenLength = picked.reduce((sum, gap) => sum + lengthOf(gap), 0);
  const referenceFoldsPx = getFoldWidthsPx(picked, referencePx).reduce(
    (sum, px) => sum + px,
    0,
  );
  if (
    picked.length === 0 ||
    totalSpan - hiddenLength < MIN_ACTIVITY_MS ||
    hiddenLength / totalSpan - referenceFoldsPx / referencePx < MIN_SAVED_SHARE
  ) {
    return LINEAR_WARP;
  }
  const isExpanded = (gap: { start: number }) =>
    Boolean(expandedGapStarts?.has(gap.start));
  const breakShares = getFoldWidthsPx(picked, width).map((px, index) =>
    isExpanded(picked[index]!) ? 0 : px / width,
  );
  const marginsPx = getFoldMarginsPx(picked, width, isExpanded);
  const marginShare = marginsPx.reduce(
    (sum, { before, after }) => sum + (before + after) / width,
    0,
  );
  const shareSum = breakShares.reduce((sum, share) => sum + share, 0);
  const keptLength =
    totalSpan -
    picked.reduce((sum, gap) => sum + (isExpanded(gap) ? 0 : lengthOf(gap)), 0);
  const timelineSpan = Math.max(1, keptLength) / (1 - shareSum - marginShare);
  const msPerPx = timelineSpan / width;

  const gaps: IdleGap[] = [];
  let shift = 0;
  for (const [index, pickedGap] of picked.entries()) {
    const expanded = isExpanded(pickedGap);
    const maxMargin = lengthOf(pickedGap) * 0.2;
    const gap = {
      ...pickedGap,
      start:
        pickedGap.start +
        Math.min(maxMargin, marginsPx[index]!.before * msPerPx),
      end:
        pickedGap.end - Math.min(maxMargin, marginsPx[index]!.after * msPerPx),
    };
    const realLength = lengthOf(gap);
    const breakLength = expanded
      ? realLength
      : Math.min(realLength, timelineSpan * breakShares[index]!);
    const timelineStart = gap.start - shift;
    gaps.push({
      id: pickedGap.start,
      start: gap.start,
      end: gap.end,
      length: lengthOf(pickedGap),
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
