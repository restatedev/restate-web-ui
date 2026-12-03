import type { components } from '@restate/data-access-admin-api-spec';
import type { QueryContext } from '../shared.js';
import { vqueueEntriesTable } from '../vqueue.js';
import { badRequest, sqlString } from './shared.js';

export type CompletedInvocationsTimelineV2Args =
  components['schemas']['CompletedInvocationsTimelineV2RequestBody'];
type TimelineBucket =
  components['schemas']['CompletedInvocationsTimelineBucketV2'];
type Outcome = TimelineBucket['outcome'];

const BUCKETS = {
  PT5M: { interval: '5 minutes', ms: 5 * 60_000 },
  PT1H: { interval: '1 hour', ms: 60 * 60_000 },
  P1D: { interval: '1 day', ms: 24 * 60 * 60_000 },
} as const;

const MAX_BUCKETS = 1_000;

const FINISHED_OUTCOMES = new Set<string>([
  'succeeded',
  'failed',
  'cancelled',
  'killed',
]);

type TimelineRow = {
  bucket_start?: unknown;
  stage?: unknown;
  status?: unknown;
  count?: unknown;
};

function toOutcome(stage: unknown, status: unknown): Outcome | undefined {
  if (stage === 'paused') return 'paused';
  if (stage === 'finished' && FINISHED_OUTCOMES.has(String(status))) {
    return status as Outcome;
  }
  return undefined;
}

export async function completedInvocationsTimelineV2(
  this: QueryContext,
  { startTime, bucket }: CompletedInvocationsTimelineV2Args,
): Promise<Response> {
  const size = BUCKETS[bucket as keyof typeof BUCKETS];
  if (!size) return badRequest('bucket must be PT5M, PT1H or P1D');
  const start = new Date(startTime);
  if (!Number.isFinite(start.getTime())) {
    return badRequest('startTime must be a date-time');
  }
  if ((Date.now() - start.getTime()) / size.ms > MAX_BUCKETS) {
    return badRequest(`The range can span at most ${MAX_BUCKETS} buckets`);
  }
  const startIso = start.toISOString();
  const { table } = vqueueEntriesTable(this.features);
  const startedAt = Date.now();
  const { rows } = (await this.query(
    `
      SELECT
        date_bin(INTERVAL '${size.interval}', transitioned_at, TIMESTAMP ${sqlString(startIso)}) AS bucket_start,
        stage,
        status,
        COUNT(1) AS count
      FROM ${table}
      WHERE stage IN ('finished', 'paused')
        AND transitioned_at >= ${sqlString(startIso)}
      GROUP BY 1, 2, 3
    `.trim(),
    'invocations-v2/completed-timeline-from-vqueues',
  )) as { rows: TimelineRow[] };
  const queryDurationMs = Date.now() - startedAt;

  const counts = new Map<string, TimelineBucket>();
  for (const row of rows) {
    const outcome = toOutcome(row.stage, row.status);
    const bucketStart = new Date(String(row.bucket_start ?? ''));
    const count = Number(row.count);
    if (!outcome || !Number.isFinite(bucketStart.getTime())) continue;
    if (!Number.isFinite(count) || count <= 0) continue;
    const start = bucketStart.toISOString();
    const key = `${start}\x00${outcome}`;
    const existing = counts.get(key);
    if (existing) {
      existing.count += count;
    } else {
      counts.set(key, { start, outcome, count });
    }
  }
  const buckets = [...counts.values()].sort(
    (a, b) =>
      a.start.localeCompare(b.start) || a.outcome.localeCompare(b.outcome),
  );

  return Response.json({
    startTime: startIso,
    bucket,
    buckets,
    queryDurationMs,
  });
}
