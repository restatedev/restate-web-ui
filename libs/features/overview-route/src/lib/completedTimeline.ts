import type { components } from '@restate/data-access-admin-api-spec';

type TimelineResponse =
  components['schemas']['CompletedInvocationsTimelineV2Response'];
type TimelineBucketSize =
  components['schemas']['CompletedInvocationsTimelineV2RequestBody']['bucket'];

export type CompletedTimelineRange = 'PT1H' | 'P1D' | 'P7D';

export const COMPLETED_TIMELINE_RANGES = [
  {
    value: 'PT1H',
    label: '1h',
    contextLabel: 'Past hour',
    title: 'Completed per 5 minutes',
  },
  {
    value: 'P1D',
    label: '24h',
    contextLabel: 'Past 24 hours',
    title: 'Completed per hour',
  },
  {
    value: 'P7D',
    label: '7d',
    contextLabel: 'Past 7 days',
    title: 'Completed per day',
  },
] as const satisfies readonly {
  value: CompletedTimelineRange;
  label: string;
  contextLabel: string;
  title: string;
}[];

export function getCompletedTimelineRange(value: CompletedTimelineRange) {
  return (
    COMPLETED_TIMELINE_RANGES.find((range) => range.value === value) ??
    COMPLETED_TIMELINE_RANGES[1]
  );
}

export const COMPLETED_TIMELINE_OUTCOMES = [
  'succeeded',
  'failed',
  'cancelled',
  'killed',
] as const;

export type CompletedTimelineOutcome =
  (typeof COMPLETED_TIMELINE_OUTCOMES)[number];

export type CompletedTimelineRow = {
  start: number;
  end: number;
  total: number;
} & Record<CompletedTimelineOutcome, number> &
  Record<`${CompletedTimelineOutcome}Start`, number>;

export type CompletedTimelineWindow = {
  startTime: string;
  bucket: TimelineBucketSize;
  starts: number[];
  end: number;
};

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

function addLocalDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function getCompletedTimelineCurrentStart(
  range: CompletedTimelineRange,
  now: number,
) {
  if (range === 'PT1H') return Math.floor(now / (5 * MINUTE)) * 5 * MINUTE;
  const current = new Date(now);
  if (range === 'P1D') {
    current.setMinutes(0, 0, 0);
  } else {
    current.setHours(0, 0, 0, 0);
  }
  return current.getTime();
}

export function getCompletedTimelineWindow(
  range: CompletedTimelineRange,
  currentStart: number,
): CompletedTimelineWindow {
  if (range === 'PT1H') {
    const starts = Array.from(
      { length: 12 },
      (_, index) => currentStart - (11 - index) * 5 * MINUTE,
    );
    return {
      startTime: new Date(starts[0] ?? currentStart).toISOString(),
      bucket: 'PT5M',
      starts,
      end: currentStart + 5 * MINUTE,
    };
  }
  if (range === 'P1D') {
    const starts = Array.from(
      { length: 24 },
      (_, index) => currentStart - (23 - index) * HOUR,
    );
    return {
      startTime: new Date(starts[0] ?? currentStart).toISOString(),
      bucket: 'PT1H',
      starts,
      end: currentStart + HOUR,
    };
  }
  const midnight = new Date(currentStart);
  const starts = Array.from({ length: 7 }, (_, index) =>
    addLocalDays(midnight, index - 6).getTime(),
  );
  return {
    startTime: new Date(starts[0] ?? currentStart).toISOString(),
    bucket: 'PT1H',
    starts,
    end: addLocalDays(midnight, 1).getTime(),
  };
}

function findBucketIndex(starts: number[], end: number, time: number) {
  if (time < (starts[0] ?? Infinity) || time >= end) return -1;
  for (let index = starts.length - 1; index >= 0; index--) {
    if (time >= (starts[index] ?? Infinity)) return index;
  }
  return -1;
}

export type CompletedOutcomeCounts = {
  total: number;
  outcomes: Record<CompletedTimelineOutcome, number>;
};

export type ServiceCompletions = CompletedOutcomeCounts & {
  handlers: Map<string, CompletedOutcomeCounts>;
};

function emptyOutcomeCounts(): CompletedOutcomeCounts {
  return {
    total: 0,
    outcomes: { succeeded: 0, failed: 0, cancelled: 0, killed: 0 },
  };
}

function addOutcome(
  counts: CompletedOutcomeCounts,
  outcome: CompletedTimelineOutcome,
  count: number,
) {
  counts.total += count;
  counts.outcomes[outcome] += count;
}

export function getCompletionsByService(
  services: TimelineResponse['services'] = [],
) {
  const byService = new Map<string, ServiceCompletions>();
  for (const { service, handler, outcome, count } of services) {
    const completions = byService.get(service) ?? {
      ...emptyOutcomeCounts(),
      handlers: new Map(),
    };
    addOutcome(completions, outcome, count);
    if (handler) {
      const handlerCounts =
        completions.handlers.get(handler) ?? emptyOutcomeCounts();
      addOutcome(handlerCounts, outcome, count);
      completions.handlers.set(handler, handlerCounts);
    }
    byService.set(service, completions);
  }
  return byService;
}

export function coversCompletedTimelineWindow(
  window: CompletedTimelineWindow,
  response: TimelineResponse | undefined,
) {
  return (
    response?.bucket === window.bucket &&
    Date.parse(response.startTime) <= Date.parse(window.startTime)
  );
}

export function buildCompletedTimelineRows(
  window: CompletedTimelineWindow,
  response: TimelineResponse | undefined,
): CompletedTimelineRow[] {
  const rows = window.starts.map((start, index) => {
    const row = {
      start,
      end: window.starts[index + 1] ?? window.end,
      total: 0,
    } as CompletedTimelineRow;
    for (const outcome of COMPLETED_TIMELINE_OUTCOMES) {
      row[outcome] = 0;
      row[`${outcome}Start`] = 0;
    }
    return row;
  });
  for (const bucket of response?.buckets ?? []) {
    const index = findBucketIndex(
      window.starts,
      window.end,
      new Date(bucket.start).getTime(),
    );
    const row = rows[index];
    if (!row) continue;
    row[bucket.outcome] += bucket.count;
  }
  return stackCompletedTimelineRows(rows, COMPLETED_TIMELINE_OUTCOMES);
}

export function stackCompletedTimelineRows(
  rows: CompletedTimelineRow[],
  outcomes: readonly CompletedTimelineOutcome[],
): CompletedTimelineRow[] {
  return rows.map((row) => {
    const stacked = { ...row, total: 0 };
    for (const outcome of outcomes) {
      stacked[`${outcome}Start`] = stacked.total;
      stacked.total += row[outcome];
    }
    return stacked;
  });
}

export function sumCompletedTimeline(rows: CompletedTimelineRow[]) {
  const totals = {
    total: 0,
    succeeded: 0,
    failed: 0,
    cancelled: 0,
    killed: 0,
  };
  for (const row of rows) {
    totals.total += row.total;
    for (const outcome of COMPLETED_TIMELINE_OUTCOMES) {
      totals[outcome] += row[outcome];
    }
  }
  return totals;
}

const MIN_REFETCH_INTERVAL = 30_000;
const MAX_REFETCH_INTERVAL = 600_000;

export function getCompletedTimelineRefetchInterval(
  queryDurationMs: number | undefined,
) {
  return Math.min(
    MAX_REFETCH_INTERVAL,
    Math.max(MIN_REFETCH_INTERVAL, (queryDurationMs ?? 0) * 20),
  );
}

const AXIS_STEPS = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];

export function getCompletedTimelineAxis(rows: CompletedTimelineRow[]) {
  const maxTotal = Math.max(0, ...rows.map((row) => row.total));
  if (maxTotal === 0) return { max: 2, interval: 1 };
  const rough = maxTotal / 2;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step =
    AXIS_STEPS.map((factor) => factor * magnitude).find(
      (value) => value >= rough,
    ) ?? 10 * magnitude;
  const interval = Math.max(1, Math.ceil(step));
  return { max: interval * 2, interval };
}
