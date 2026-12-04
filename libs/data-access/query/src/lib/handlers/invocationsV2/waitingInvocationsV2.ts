import type { components } from '@restate/data-access-admin-api-spec';
import { chunkIds, type QueryContext } from '../shared.js';
import { parseVqueueBlockedResource } from '../vqueueScheduler.js';
import { sqlString, sqlStringList } from './shared.js';

export type WaitingInvocationsV2Args =
  components['schemas']['WaitingInvocationsV2RequestBody'];
type WaitingService = components['schemas']['WaitingInvocationsServiceV2'];
type WaitingBlocked = components['schemas']['WaitingInvocationsBlockedV2'];

type DueRow = {
  service_name?: unknown;
  due?: unknown;
  oldest_due_at?: unknown;
};

type BlockedQueueRow = {
  id?: unknown;
  blocked_on?: unknown;
  num_inbox?: unknown;
  blocked_on_json?: unknown;
};

type QueueServiceRow = {
  id?: unknown;
  service_name?: unknown;
};

type BlockedGroup = {
  service: string;
  blockedOn: string;
  queues: number;
  invocations: number;
  example?: string;
};

const MAX_BLOCKED_QUEUES = 10_000;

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

async function queryBlockedByService(context: QueryContext) {
  const { rows: queues } = (await context.query(
    `
      SELECT id, blocked_on, num_inbox, blocked_on_json
      FROM sys_scheduler
      WHERE status = 'blocked'
      LIMIT ${MAX_BLOCKED_QUEUES}
    `.trim(),
    'invocations-v2/blocked-queues',
  )) as { rows: BlockedQueueRow[] };
  const ids = [
    ...new Set(
      queues
        .map((queue) => stringValue(queue.id))
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const serviceByQueue = new Map<string, string>();
  const lookups = await Promise.all(
    chunkIds(ids).map(
      (chunk) =>
        context.query(
          `SELECT id, service_name FROM sys_vqueue_meta WHERE id IN (${sqlStringList(chunk)})`,
          'invocations-v2/blocked-queue-services',
        ) as Promise<{ rows: QueueServiceRow[] }>,
    ),
  );
  for (const { rows } of lookups) {
    for (const row of rows) {
      const id = stringValue(row.id);
      const service = stringValue(row.service_name);
      if (id && service) serviceByQueue.set(id, service);
    }
  }
  return groupBlocked(queues, serviceByQueue);
}

function groupBlocked(
  queues: BlockedQueueRow[],
  serviceByQueue: Map<string, string>,
) {
  const groups = new Map<string, BlockedGroup>();
  for (const queue of queues) {
    const id = stringValue(queue.id);
    const service = id ? serviceByQueue.get(id) : undefined;
    const blockedOn = stringValue(queue.blocked_on);
    if (!service || !blockedOn) continue;
    const key = `${service}\x00${blockedOn}`;
    const group = groups.get(key) ?? {
      service,
      blockedOn,
      queues: 0,
      invocations: 0,
    };
    group.queues += 1;
    group.invocations += countValue(queue.num_inbox);
    const example = stringValue(queue.blocked_on_json);
    if (example && (group.example === undefined || example < group.example)) {
      group.example = example;
    }
    groups.set(key, group);
  }
  const byService = new Map<string, WaitingBlocked[]>();
  for (const group of groups.values()) {
    const example = parseVqueueBlockedResource(group.example);
    const blocked = byService.get(group.service) ?? [];
    blocked.push({
      blockedOn: group.blockedOn,
      queues: group.queues,
      invocations: group.invocations,
      ...(example && { example }),
    });
    byService.set(group.service, blocked);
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
  const [due, blockedByService] = await Promise.all([
    queryDueByService(this, asOf),
    queryBlockedByService(this).catch(() => undefined),
  ]);
  const queryDurationMs = Date.now() - startedAt;
  const services: WaitingService[] = due.rows
    .map((row) => {
      const service = stringValue(row.service_name);
      const oldest = dateValue(row.oldest_due_at);
      return service
        ? {
            service,
            due: countValue(row.due),
            ...(oldest && { oldestDueAt: oldest }),
            blocked: blockedByService?.get(service) ?? [],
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
    ...(blockedByService === undefined && { blockedIsUnavailable: true }),
  });
}
