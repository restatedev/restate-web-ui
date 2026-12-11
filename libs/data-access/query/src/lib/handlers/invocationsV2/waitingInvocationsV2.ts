import type { components } from '@restate/data-access-admin-api-spec';
import { chunkIds, type QueryContext } from '../shared.js';
import { parseVqueueBlockedResource } from '../vqueueScheduler.js';
import { sqlString, sqlStringList } from './shared.js';

export type WaitingInvocationsV2Args =
  components['schemas']['WaitingInvocationsV2RequestBody'];
type WaitingService = components['schemas']['WaitingInvocationsServiceV2'];
type WaitingBlocked = components['schemas']['WaitingInvocationsBlockedV2'];
type WaitingHolder = components['schemas']['WaitingInvocationsHolderV2'];

type DueRow = {
  service_name?: unknown;
  due?: unknown;
  recently_due?: unknown;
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

type LockRow = {
  scope?: unknown;
  lock_name?: unknown;
  acquired_at?: unknown;
  acquired_by?: unknown;
};

type HolderRow = {
  entry_id?: unknown;
  target_service_name?: unknown;
  target_handler_name?: unknown;
  status?: unknown;
};

type LockWait = {
  service: string;
  scope?: string;
  lockName: string;
  invocations: number;
};

type BlockedGroup = {
  service: string;
  blockedOn: string;
  queues: number;
  invocations: number;
  example?: string;
};

const MAX_BLOCKED_QUEUES = 10_000;
const HOUR_MS = 60 * 60_000;
const LONG_HELD_MS = 5 * 60_000;
const DUE_AT =
  'CASE WHEN next_at > transitioned_at THEN next_at ELSE transitioned_at END';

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
  const since = new Date(Date.parse(asOf) - HOUR_MS).toISOString();
  return context.query(
    `
      SELECT
        target_service_name AS service_name,
        COUNT(1) AS due,
        SUM(CASE WHEN (${DUE_AT}) >= ${sqlString(since)} THEN 1 ELSE 0 END) AS recently_due,
        MIN(${DUE_AT}) AS oldest_due_at
      FROM sys_vqueue_entry_status
      WHERE stage = 'inbox'
        AND next_at <= ${sqlString(asOf)}
      GROUP BY target_service_name
    `.trim(),
    'invocations-v2/waiting-by-service',
  ) as Promise<{ rows: DueRow[] }>;
}

async function queryBlockedByService(context: QueryContext, asOf: string) {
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
  const holders = await queryLockHolders(
    context,
    getLockWaits(queues, serviceByQueue),
    asOf,
  ).catch(() => undefined);
  return { byService: groupBlocked(queues, serviceByQueue), holders };
}

function lockKey(scope: string | undefined, lockName: string) {
  return `${scope ?? ''}\x00${lockName}`;
}

function getLockWaits(
  queues: BlockedQueueRow[],
  serviceByQueue: Map<string, string>,
) {
  const waits = new Map<string, LockWait>();
  for (const queue of queues) {
    const id = stringValue(queue.id);
    const service = id ? serviceByQueue.get(id) : undefined;
    if (!service || stringValue(queue.blocked_on) !== 'lock') continue;
    const resource = parseVqueueBlockedResource(queue.blocked_on_json);
    if (resource?.resource !== 'lock' || !resource.lockName) continue;
    const key = lockKey(resource.scope, resource.lockName);
    const wait = waits.get(key) ?? {
      service,
      ...(resource.scope && { scope: resource.scope }),
      lockName: resource.lockName,
      invocations: 0,
    };
    wait.invocations += countValue(queue.num_inbox);
    waits.set(key, wait);
  }
  return waits;
}

async function queryLockHolders(
  context: QueryContext,
  waits: Map<string, LockWait>,
  asOf: string,
) {
  const holdersByService = new Map<string, WaitingHolder[]>();
  if (waits.size === 0) return holdersByService;
  const heldSince = new Date(Date.parse(asOf) - LONG_HELD_MS).toISOString();
  const lockNames = [...new Set([...waits.values()].map((w) => w.lockName))];
  const lockLookups = await Promise.all(
    chunkIds(lockNames).map(
      (chunk) =>
        context.query(
          `SELECT scope, lock_name, acquired_at, acquired_by FROM sys_locks WHERE lock_name IN (${sqlStringList(chunk)})`,
          'invocations-v2/lock-holders',
        ) as Promise<{ rows: LockRow[] }>,
    ),
  );
  const locks = new Map<string, { holder: string; acquiredAt?: string }>();
  for (const { rows } of lockLookups) {
    for (const row of rows) {
      const lockName = stringValue(row.lock_name);
      const holder = stringValue(row.acquired_by);
      if (!lockName || !holder) continue;
      const key = lockKey(stringValue(row.scope), lockName);
      if (!waits.has(key)) continue;
      const acquiredAt = dateValue(row.acquired_at);
      if (acquiredAt && acquiredAt > heldSince) continue;
      locks.set(key, { holder, ...(acquiredAt && { acquiredAt }) });
    }
  }
  const holderIds = [...new Set([...locks.values()].map((l) => l.holder))];
  const entryLookups = await Promise.all(
    chunkIds(holderIds).map(
      (chunk) =>
        context.query(
          `SELECT entry_id, target_service_name, target_handler_name, status FROM sys_vqueue_entry_status WHERE entry_id IN (${sqlStringList(chunk)})`,
          'invocations-v2/lock-holder-entries',
        ) as Promise<{ rows: HolderRow[] }>,
    ),
  );
  const entries = new Map<string, HolderRow>();
  for (const { rows } of entryLookups) {
    for (const row of rows) {
      const id = stringValue(row.entry_id);
      if (id) entries.set(id, row);
    }
  }
  const groups = new Map<string, WaitingHolder & { waiting: string }>();
  for (const [key, wait] of waits) {
    const lock = locks.get(key);
    if (!lock) continue;
    const entry = entries.get(lock.holder);
    const service = stringValue(entry?.target_service_name) ?? wait.service;
    const handler = stringValue(entry?.target_handler_name);
    const status = stringValue(entry?.status) ?? 'unknown';
    const groupKey = [wait.service, service, handler ?? '', status].join(
      '\x00',
    );
    const group = groups.get(groupKey) ?? {
      waiting: wait.service,
      service,
      ...(handler && { handler }),
      status,
      keys: 0,
      invocations: 0,
    };
    group.keys += 1;
    group.invocations += wait.invocations;
    if (
      lock.acquiredAt &&
      (!group.oldestAcquiredAt || lock.acquiredAt < group.oldestAcquiredAt)
    ) {
      group.oldestAcquiredAt = lock.acquiredAt;
    }
    groups.set(groupKey, group);
  }
  for (const { waiting, ...holder } of groups.values()) {
    const holders = holdersByService.get(waiting) ?? [];
    holders.push(holder);
    holdersByService.set(waiting, holders);
  }
  for (const holders of holdersByService.values()) {
    holders.sort((a, b) => b.invocations - a.invocations || b.keys - a.keys);
  }
  return holdersByService;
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
  const [due, blocked] = await Promise.all([
    queryDueByService(this, asOf),
    queryBlockedByService(this, asOf).catch(() => undefined),
  ]);
  const queryDurationMs = Date.now() - startedAt;
  const services = due.rows
    .flatMap((row): WaitingService[] => {
      const service = stringValue(row.service_name);
      const count = countValue(row.due);
      if (!service || count <= 0) return [];
      const oldest = dateValue(row.oldest_due_at);
      const holders = blocked?.holders?.get(service);
      return [
        {
          service,
          due: count,
          recentlyDue: countValue(row.recently_due),
          ...(oldest && { oldestDueAt: oldest }),
          blocked: blocked?.byService.get(service) ?? [],
          ...(holders && holders.length > 0 && { holders }),
        },
      ];
    })
    .sort((a, b) => b.due - a.due || a.service.localeCompare(b.service));

  return Response.json({
    asOf,
    services,
    queryDurationMs,
    ...(blocked === undefined && { blockedIsUnavailable: true }),
    ...(blocked && !blocked.holders && { holdersIsUnavailable: true }),
  });
}
