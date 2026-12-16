import type { components } from '@restate/data-access-admin-api-spec';
import { isInvocationId, type QueryContext } from '../shared.js';
import { parseVqueueBlockedResource } from '../vqueueScheduler.js';
import { badRequest, sqlString, sqlStringList } from './shared.js';

export type WaitingInvocationsV2Args =
  components['schemas']['WaitingInvocationsV2RequestBody'];
type WaitingService = components['schemas']['WaitingInvocationsServiceV2'];
type WaitingBlocked = components['schemas']['WaitingInvocationsBlockedV2'];
type Holder = components['schemas']['WaitingInvocationsHolderV2'];
type Queue = { id: string; blocked_on?: string; blocked_on_json?: string };
type Due = {
  service_name: string;
  queue_id?: string;
  queue_scope?: string;
  due: number;
  recently_due: number;
  oldest_due_at: string;
};
type Lock = {
  scope?: string;
  lock_name: string;
  acquired_at?: string;
  acquired_by?: string;
};
type Entry = {
  entry_id: string;
  target_service_name: string;
  target_handler_name?: string;
  status: string;
};
const MAX_QUEUES = 10_000;
const DUE_AT =
  'CASE WHEN next_at > transitioned_at THEN next_at ELSE transitioned_at END';

async function queryBlockedQueues(context: QueryContext) {
  const { rows } = (await context.query(
    `SELECT id, blocked_on, blocked_on_json FROM sys_scheduler WHERE status = 'blocked' LIMIT ${MAX_QUEUES + 1}`,
    'invocations-v2/blocked-queues',
  )) as { rows: Queue[] };
  return {
    queues: new Map(rows.slice(0, MAX_QUEUES).map((q) => [q.id, q])),
    partial: rows.length > MAX_QUEUES,
  };
}

async function queryDue(
  context: QueryContext,
  asOf: string,
  queues: Map<string, Queue>,
) {
  const since = new Date(Date.parse(asOf) - 60 * 60_000).toISOString();
  const queue = queues.size
    ? `CASE WHEN vqueue_id IN (${sqlStringList([...queues.keys()])}) THEN vqueue_id END`
    : 'CAST(NULL AS VARCHAR)';
  const { rows } = (await context.query(
    `SELECT target_service_name AS service_name,
      ${queue} AS queue_id,
      MIN(scope) AS queue_scope,
      COUNT(1) AS due,
      SUM(CASE WHEN (${DUE_AT}) >= ${sqlString(since)} AND (${DUE_AT}) < ${sqlString(asOf)} THEN 1 ELSE 0 END) AS recently_due,
      MIN(${DUE_AT}) AS oldest_due_at
    FROM sys_vqueue_entry_status
    WHERE stage = 'inbox' AND entry_kind = 'invocation' AND next_at <= ${sqlString(asOf)}
    GROUP BY target_service_name, queue_id`,
    'invocations-v2/waiting-by-service',
  )) as { rows: Due[] };
  return rows;
}

function lockKey(scope: string | undefined, lockName: string) {
  return JSON.stringify([scope ?? null, lockName]);
}

async function queryHolders(context: QueryContext, waits: WaitingBlocked[]) {
  const names = new Set<string>();
  const resources = new Set<string>();
  for (const { example, scope } of waits) {
    if (example?.resource !== 'lock' || !example.lockName) continue;
    names.add(example.lockName);
    resources.add(lockKey(example.scope ?? scope, example.lockName));
  }
  if (!names.size) return;
  const { rows } = (await context.query(
    `SELECT scope, lock_name, acquired_at, acquired_by FROM sys_locks WHERE lock_name IN (${sqlStringList([...names])}) LIMIT ${MAX_QUEUES + 1}`,
    'invocations-v2/lock-holders',
  )) as { rows: Lock[] };
  const locks = new Map<string, Lock>();
  const ids = new Set<string>();
  for (const lock of rows) {
    const key = lockKey(lock.scope, lock.lock_name);
    if (
      !resources.has(key) ||
      !lock.acquired_by ||
      !isInvocationId(lock.acquired_by)
    )
      continue;
    locks.set(key, lock);
    ids.add(lock.acquired_by);
  }
  if (!ids.size) return;
  const { rows: entries } = (await context.query(
    `SELECT entry_id, target_service_name, target_handler_name, status FROM sys_vqueue_entry_status WHERE entry_id IN (${sqlStringList([...ids])}) AND has_lock = TRUE AND entry_kind = 'invocation'`,
    'invocations-v2/lock-holder-entries',
  )) as { rows: Entry[] };
  const holders = new Map<string, Holder>(
    entries.map((e) => [
      e.entry_id,
      {
        id: e.entry_id,
        service: e.target_service_name,
        handler: e.target_handler_name,
        status: e.status,
      },
    ]),
  );
  for (const wait of waits) {
    const resource = wait.example;
    if (resource?.resource !== 'lock' || !resource.lockName) continue;
    const lock = locks.get(
      lockKey(resource.scope ?? wait.scope, resource.lockName),
    );
    const holder = lock?.acquired_by && holders.get(lock.acquired_by);
    if (holder) wait.holder = { ...holder, acquiredAt: lock.acquired_at };
  }
}

export async function waitingInvocationsV2(
  this: QueryContext,
  { asOf }: WaitingInvocationsV2Args,
): Promise<Response> {
  const startedAt = Date.now();
  if (!Number.isFinite(Date.parse(asOf)))
    return badRequest('asOf must be a date-time');
  const blocked = await queryBlockedQueues(this).catch(() => undefined);
  const queues = blocked?.queues ?? new Map<string, Queue>();
  const rows = await queryDue(this, asOf, queues);
  const services = new Map<string, WaitingService>();
  const waits: WaitingBlocked[] = [];
  for (const row of rows) {
    if (!row.service_name || !Number(row.due)) continue;
    const service: WaitingService = services.get(row.service_name) ?? {
      service: row.service_name,
      due: 0,
      blocked: [],
    };
    const queue = row.queue_id ? queues.get(row.queue_id) : undefined;
    const oldestDueAt = new Date(row.oldest_due_at).toISOString();
    const item: WaitingBlocked = {
      blockedOn: queue?.blocked_on ?? 'unknown',
      queueId: queue?.id,
      scope: queue ? (row.queue_scope ?? undefined) : undefined,
      example: parseVqueueBlockedResource(queue?.blocked_on_json),
      invocations: Number(row.due),
      recentlyDue: Number(row.recently_due),
      oldestDueAt,
    };
    service.due += item.invocations;
    service.recentlyDue = (service.recentlyDue ?? 0) + (item.recentlyDue ?? 0);
    if (!service.oldestDueAt || oldestDueAt < service.oldestDueAt)
      service.oldestDueAt = oldestDueAt;
    service.blocked.push(item);
    waits.push(item);
    services.set(row.service_name, service);
  }
  await queryHolders(this, waits).catch(() => undefined);
  return Response.json({
    asOf,
    services: [...services.values()].sort(
      (a, b) => b.due - a.due || a.service.localeCompare(b.service),
    ),
    queryDurationMs: Date.now() - startedAt,
    ...(!blocked && { blockedIsUnavailable: true }),
    ...(blocked?.partial && { blockedIsPartial: true }),
    ...(waits.some((w) => w.blockedOn === 'lock' && !w.holder) && {
      holdersIsUnavailable: true,
    }),
  });
}
