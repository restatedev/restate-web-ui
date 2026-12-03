import type { components } from '@restate/data-access-admin-api-spec';
import type { QueryContext } from '../shared.js';
import { parseVqueueBlockedResource } from '../vqueueScheduler.js';
import { sqlString } from './shared.js';

export type WaitingInvocationsV2Args =
  components['schemas']['WaitingInvocationsV2RequestBody'];
type WaitingService = components['schemas']['WaitingInvocationsServiceV2'];
type WaitingBlocked = components['schemas']['WaitingInvocationsBlockedV2'];

type DueRow = {
  service_name?: unknown;
  due?: unknown;
  oldest_due_at?: unknown;
};

type BlockedRow = {
  service_name?: unknown;
  blocked_on?: unknown;
  queues?: unknown;
  invocations?: unknown;
  example?: unknown;
};

function stringValue(value: unknown): string | undefined {
  return value === null || value === undefined || value === ''
    ? undefined
    : String(value);
}

function countValue(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function dateValue(value: unknown): string | undefined {
  const text = stringValue(value);
  if (!text) return undefined;
  const date = new Date(text);
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
}

function queryDueByService(context: QueryContext, asOf: string) {
  return context.query(
    `
      SELECT
        target_service_name AS service_name,
        COUNT(1) AS due,
        MIN(CASE WHEN next_at > transitioned_at THEN next_at ELSE transitioned_at END) AS oldest_due_at
      FROM sys_vqueue_entry_status
      WHERE stage = 'inbox'
        AND next_at <= ${sqlString(asOf)}
      GROUP BY target_service_name
    `.trim(),
    'invocations-v2/waiting-by-service',
  ) as Promise<{ rows: DueRow[] }>;
}

function queryBlockedByService(context: QueryContext) {
  return context.query(
    `
      SELECT
        m.service_name,
        s.blocked_on,
        COUNT(1) AS queues,
        SUM(s.num_inbox) AS invocations,
        MIN(s.blocked_on_json) AS example
      FROM sys_scheduler s
      JOIN sys_vqueue_meta m ON m.id = s.id
      WHERE s.status = 'blocked'
      GROUP BY m.service_name, s.blocked_on
    `.trim(),
    'invocations-v2/blocked-queues-by-service',
  ) as Promise<{ rows: BlockedRow[] }>;
}

function groupBlocked(rows: BlockedRow[]) {
  const byService = new Map<string, WaitingBlocked[]>();
  for (const row of rows) {
    const service = stringValue(row.service_name);
    const blockedOn = stringValue(row.blocked_on);
    if (!service || !blockedOn) continue;
    const example = parseVqueueBlockedResource(row.example);
    const blocked = byService.get(service) ?? [];
    blocked.push({
      blockedOn,
      queues: countValue(row.queues),
      invocations: countValue(row.invocations),
      ...(example && { example }),
    });
    byService.set(service, blocked);
  }
  for (const blocked of byService.values()) {
    blocked.sort((a, b) => b.invocations - a.invocations);
  }
  return byService;
}

export async function waitingInvocationsV2(
  this: QueryContext,
): Promise<Response> {
  const asOf = new Date().toISOString();
  const startedAt = Date.now();
  const [due, blocked] = await Promise.all([
    queryDueByService(this, asOf),
    queryBlockedByService(this).then(
      ({ rows }) => rows,
      () => undefined,
    ),
  ]);
  const queryDurationMs = Date.now() - startedAt;
  const blockedByService = groupBlocked(blocked ?? []);
  const services: WaitingService[] = due.rows
    .map((row) => {
      const service = stringValue(row.service_name);
      const oldest = dateValue(row.oldest_due_at);
      return service
        ? {
            service,
            due: countValue(row.due),
            ...(oldest && { oldestDueAt: oldest }),
            blocked: blockedByService.get(service) ?? [],
          }
        : undefined;
    })
    .filter((service): service is WaitingService =>
      Boolean(service && service.due > 0),
    )
    .sort((a, b) => b.due - a.due || a.service.localeCompare(b.service));

  return Response.json({
    asOf,
    services,
    queryDurationMs,
    ...(blocked === undefined && { blockedIsUnavailable: true }),
  });
}
