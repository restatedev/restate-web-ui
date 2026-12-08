import {
  statusMatches,
  type InvocationSummaryMatchCount,
} from './invocationSummaryMatchCount';
import type { StatusFilter } from './statusFilter';

export const NEW_COUNT_POLL_FIRST_DELAY_MS = 60_000;
export const NEW_COUNT_POLL_GROWTH = 1.2;
export const NEW_COUNT_POLL_MAX_DELAY_MS = 300_000;
export const NEW_COUNT_POLL_MAX_ATTEMPTS = 20;

export function getNewCountPollDelay(attempt: number) {
  return Math.min(
    NEW_COUNT_POLL_FIRST_DELAY_MS * NEW_COUNT_POLL_GROWTH ** attempt,
    NEW_COUNT_POLL_MAX_DELAY_MS,
  );
}

type StageCount = {
  name: string;
  count: number;
  statuses: string[];
  breakdownIsPartial: boolean;
};

type StatusCount = {
  name: string;
  count: number;
  statuses: string[];
};

export type InvocationCountsSnapshot = {
  updatedAt: number;
  matchingCount: InvocationSummaryMatchCount | undefined;
  byStage: StageCount[];
  byStatus: StatusCount[];
  fullyCountedStages?: ReadonlySet<string>;
  stageCountsArePartial?: boolean;
};

export type NewInvocationCounts = {
  total: number | undefined;
  byStatus: ReadonlyMap<string, number>;
};

export const NO_NEW_INVOCATIONS: NewInvocationCounts = {
  total: undefined,
  byStatus: new Map(),
};

function isExactStatusCount(
  {
    byStage,
    fullyCountedStages,
    stageCountsArePartial,
  }: InvocationCountsSnapshot,
  statuses: string[],
) {
  if (stageCountsArePartial) return false;
  const stage = byStage.find((stage) =>
    statuses.every((status) => stage.statuses.includes(status)),
  );
  return Boolean(
    stage &&
    (stage.statuses.length === statuses.length ||
      !stage.breakdownIsPartial ||
      fullyCountedStages?.has(stage.name)),
  );
}

export function getNewInvocationCounts(
  shown: InvocationCountsSnapshot | undefined,
  latest: InvocationCountsSnapshot | undefined,
  rowsUpdatedAt: number,
  statusFilter?: StatusFilter,
): NewInvocationCounts {
  if (
    !shown ||
    !latest ||
    latest.updatedAt <= shown.updatedAt ||
    latest.updatedAt <= rowsUpdatedAt
  ) {
    return NO_NEW_INVOCATIONS;
  }

  const totalGrowth =
    shown.matchingCount &&
    latest.matchingCount &&
    !shown.matchingCount.isPartial &&
    !latest.matchingCount.isPartial
      ? latest.matchingCount.count - shown.matchingCount.count
      : 0;

  const shownByStatus = new Map(
    shown.byStatus.map((entry) => [entry.name, entry]),
  );
  const byStatus = new Map<string, number>();
  for (const entry of latest.byStatus) {
    const before = shownByStatus.get(entry.name);
    if (
      !before ||
      !entry.statuses.every((status) => statusMatches(status, statusFilter)) ||
      !isExactStatusCount(shown, entry.statuses) ||
      !isExactStatusCount(latest, entry.statuses)
    ) {
      continue;
    }
    const growth = entry.count - before.count;
    if (growth > 0) byStatus.set(entry.name, growth);
  }

  if (totalGrowth <= 0 && byStatus.size === 0) return NO_NEW_INVOCATIONS;
  return { total: totalGrowth > 0 ? totalGrowth : undefined, byStatus };
}
