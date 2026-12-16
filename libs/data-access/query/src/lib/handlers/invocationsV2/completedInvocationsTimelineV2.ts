import type { components } from '@restate/data-access-admin-api-spec';
import type { QueryContext } from '../shared.js';
import { badRequest, sqlString } from './shared.js';

export type CompletedInvocationsTimelineV2Args =
  components['schemas']['CompletedInvocationsTimelineV2RequestBody'];
type TimelineBucket =
  components['schemas']['CompletedInvocationsTimelineBucketV2'];
type TimelineService =
  components['schemas']['CompletedInvocationsTimelineServiceV2'];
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
  service_name?: unknown;
  status?: unknown;
  count?: unknown;
};

function stringValue(value: unknown): string | undefined {
  return value === null || value === undefined || value === ''
    ? undefined
    : String(value);
}

function toOutcome(status: unknown): Outcome | undefined {
  return FINISHED_OUTCOMES.has(String(status))
    ? (status as Outcome)
    : undefined;
}

export async function completedInvocationsTimelineV2(
  this: QueryContext,
  { startTime, endTime, bucket }: CompletedInvocationsTimelineV2Args,
): Promise<Response> {
  const size = BUCKETS[bucket as keyof typeof BUCKETS];
  if (!size) return badRequest('bucket must be PT5M, PT1H or P1D');
  const start = new Date(startTime);
  if (!Number.isFinite(start.getTime())) {
    return badRequest('startTime must be a date-time');
  }
  const end = new Date(endTime);
  if (!Number.isFinite(end.getTime()) || end <= start)
    return badRequest('endTime must be a date-time after startTime');
  const endIso = end.toISOString();
  if ((end.getTime() - start.getTime()) / size.ms > MAX_BUCKETS) {
    return badRequest(`The range can span at most ${MAX_BUCKETS} buckets`);
  }
  const startIso = start.toISOString();
  const bucketStart = `date_bin(INTERVAL '${size.interval}', transitioned_at, TIMESTAMP ${sqlString(startIso)})`;
  const startedAt = Date.now();
  const { rows } = (await this.query(
    `
      SELECT
        ${bucketStart} AS bucket_start,
        target_service_name AS service_name,
        status,
        COUNT(1) AS count
      FROM sys_vqueue_entry_status
      WHERE stage = 'finished' AND entry_kind = 'invocation'
        AND transitioned_at >= ${sqlString(startIso)} AND transitioned_at < ${sqlString(endIso)}
      GROUP BY GROUPING SETS (
        (${bucketStart}, status),
        (target_service_name, status)
      )
    `.trim(),
    'invocations-v2/completed-timeline-from-vqueues',
  )) as { rows: TimelineRow[] };
  const queryDurationMs = Date.now() - startedAt;

  const counts = new Map<string, TimelineBucket>();
  const services: TimelineService[] = [];
  for (const row of rows) {
    const outcome = toOutcome(row.status);
    const count = Number(row.count);
    if (!outcome || !Number.isFinite(count) || count <= 0) continue;
    const bucketStart = stringValue(row.bucket_start);
    if (!bucketStart) {
      const service = stringValue(row.service_name);
      if (service) {
        services.push({ service, outcome, count });
      }
      continue;
    }
    const bucketDate = new Date(bucketStart);
    if (!Number.isFinite(bucketDate.getTime())) continue;
    const start = bucketDate.toISOString();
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
  services.sort(
    (a, b) =>
      a.service.localeCompare(b.service) || a.outcome.localeCompare(b.outcome),
  );

  return Response.json({
    startTime: startIso,
    endTime: endIso,
    bucket,
    buckets,
    services,
    queryDurationMs,
  });
}
