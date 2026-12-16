import type { components } from '@restate/data-access-admin-api-spec';
import { readsInvocationEntryIndexes } from '../../uiFeatures.js';
import { quoteSqlString, type QueryContext } from '../shared.js';

type Schemas = components['schemas'];
export type TriageRequest = Schemas['TriageRequest'];
type Result = Schemas['TriageResponse'];
type Entry = Schemas['TriageEntry'];
type Queue = Schemas['TriageQueue'];
type InboxEntry = Entry & {
  vqueue_id: string;
  target_service_name: string;
  next_at: string;
};
type Resource = { scope?: string | null; lock_name: string };

const entryColumns =
  'entry_id, canonical_id, status, transitioned_at, scope, target_service_key, deployment';
const list = (values: string[]) => values.map(quoteSqlString).join(', ');

async function entriesById(
  context: QueryContext,
  ids: string[],
): Promise<(Entry & { has_lock: boolean; entry_kind: string })[]> {
  const { rows } = await context.query(
    `SELECT ${entryColumns}, has_lock, entry_kind FROM sys_vqueue_entry_status WHERE entry_id IN (${list(ids)})`,
    'triage/entries',
  );
  return rows;
}

async function resolveBlockers(context: QueryContext, queues: Queue[]) {
  if (!queues.length) return false;
  const { rows: blocked } = await context.query(
    `SELECT id, head_entry_id, blocked_on, blocked_on_json FROM sys_scheduler WHERE id IN (${list(queues.map((q) => q.id))}) AND status = 'blocked' LIMIT 50`,
    'triage/blocked',
  );
  const resources = new Map<Queue, Resource>();
  for (const q of queues) {
    const row = blocked.find((b) => b.id === q.id);
    if (!row || !q.due.some((e) => e.entry_id === row.head_entry_id)) continue;
    q.head = row.head_entry_id;
    q.blockedOn = row.blocked_on;
    if (row.blocked_on !== 'lock' || !row.blocked_on_json) continue;
    const resource = JSON.parse(row.blocked_on_json) as Resource;
    if (resource.lock_name) resources.set(q, resource);
  }
  if (!resources.size) return false;
  const names = [...new Set([...resources.values()].map((r) => r.lock_name))];
  const { rows: locks } = await context.query(
    `SELECT scope, lock_name, acquired_at, acquired_by FROM sys_locks WHERE lock_name IN (${list(names)}) LIMIT 101`,
    'triage/locks',
  );
  if (locks.length >= 101) return true;
  const owners = new Map<Queue, string>();
  for (const [q, resource] of resources) {
    const lock = locks.find(
      (l) =>
        l.lock_name === resource.lock_name &&
        (l.scope ?? null) === (resource.scope ?? null),
    );
    if (lock?.acquired_by) {
      q.acquiredAt = lock.acquired_at;
      owners.set(q, lock.acquired_by);
    }
  }
  if (!owners.size) return true;
  const holders = await entriesById(context, [...new Set(owners.values())]);
  for (const [q, id] of owners)
    q.holder = holders.find(
      (e) => e.entry_id === id && e.entry_kind === 'invocation' && e.has_lock,
    );
  return [...resources.keys()].some((q) => !q.holder);
}

async function inbox(
  context: QueryContext,
  blockers: boolean,
): Promise<Result> {
  const now = Date.now();
  const { rows } = await context.query(
    `SELECT ${entryColumns}, vqueue_id, target_service_name, next_at FROM sys_vqueue_entry_status WHERE stage = 'inbox' AND entry_kind = 'invocation' LIMIT 501`,
    'triage/inbox',
  );
  const groups = new Map<string, Queue>();
  let partial = rows.length > 500;
  for (const row of rows.slice(0, 500) as InboxEntry[]) {
    const dueAt = Math.max(
      Date.parse(row.next_at),
      Date.parse(row.transitioned_at),
    );
    if (!Number.isFinite(dueAt)) {
      partial = true;
      continue;
    }
    const group: Queue = groups.get(row.vqueue_id) ?? {
      id: row.vqueue_id,
      service: row.target_service_name,
      key: row.target_service_key,
      scope: row.scope,
      due: [],
      future: 0,
    };
    if (dueAt <= now)
      group.due.push({ ...row, dueAt: new Date(dueAt).toISOString() });
    else group.future++;
    groups.set(group.id, group);
  }
  const queues = [...groups.values()].filter((q) => q.due.length);
  for (const queue of queues)
    queue.due.sort((a, b) => (a.dueAt ?? '').localeCompare(b.dueAt ?? ''));
  const result: Result = { queues, partial, end: new Date(now).toISOString() };
  if (blockers && queues.length <= 50 && !partial) {
    try {
      if (await resolveBlockers(context, queues))
        result.blockersUnavailable = true;
    } catch {
      result.blockersUnavailable = true;
    }
  } else result.blockersUnavailable = true;
  return result;
}

async function runCheck(
  context: QueryContext,
  request: TriageRequest,
): Promise<Result> {
  switch (request.check) {
    case 'services':
    case 'deployments': {
      const { rows } =
        request.check === 'services'
          ? await context.query(
              "SELECT service_name, handler, stage, status, num_entries FROM sys_service_stats WHERE kind = 'invocation' LIMIT 20001",
              'triage/services',
            )
          : await context.query(
              "SELECT deployment_id, service_name, stage, status, num_entries FROM sys_deployment_stats WHERE stage IN ('inbox', 'running', 'suspended', 'paused') LIMIT 20001",
              'triage/deployments',
            );
      return { stats: rows.slice(0, 20000), partial: rows.length > 20000 };
    }
    case 'inbox':
      return inbox(context, request.blockers);
    case 'examples': {
      const { rows } = await context.query(
        `SELECT ${entryColumns} FROM sys_vqueue_entry_status WHERE status = ${quoteSqlString(request.status)} AND target_service_name = ${quoteSqlString(request.service)} AND target_handler_name = ${quoteSqlString(request.handler)} AND entry_kind = 'invocation' LIMIT 51`,
        'triage/examples',
      );
      const entries: Entry[] = rows.slice(0, 50);
      const result: Result = { entries, partial: rows.length > 50 };
      if (request.status === 'paused' && entries.length) {
        try {
          const ids = entries.slice(0, 5).map((e) => e.entry_id);
          const { rows: reasons } = await context.query(
            `SELECT id, appended_at, after_journal_entry_index, LEFT(json_get_str(event_json, 'last_failure', 'error_message'), 300) AS reason FROM sys_journal_events WHERE id IN (${list(ids)}) AND event_type = 'Paused' LIMIT 51`,
            'triage/reasons',
          );
          if (reasons.length > 50) result.reasonsUnavailable = true;
          else {
            reasons.sort(
              (a, b) =>
                Date.parse(b.appended_at) - Date.parse(a.appended_at) ||
                Number(b.after_journal_entry_index) -
                  Number(a.after_journal_entry_index),
            );
            for (const entry of entries)
              entry.reason = reasons
                .find((r) => r.id === entry.entry_id)
                ?.reason?.slice(0, 300);
          }
        } catch {
          result.reasonsUnavailable = true;
        }
      }
      return result;
    }
    case 'watch':
      return {
        entries: await entriesById(context, request.ids),
        partial: false,
      };
    case 'recent': {
      const end = Math.floor(Date.now() / 60000) * 60000;
      const endTime = new Date(end).toISOString();
      const start = new Date(end - 3600000).toISOString();
      const { rows } = await context.query(
        `SELECT entry_id, target_service_name, target_handler_name, status, transitioned_at, deployment FROM sys_vqueue_entry_status WHERE stage = 'finished' AND transitioned_at >= TIMESTAMP '${start}' AND transitioned_at < TIMESTAMP '${endTime}' AND entry_kind = 'invocation' ORDER BY transitioned_at DESC LIMIT 2001`,
        'triage/recent',
      );
      return {
        results: rows.slice(0, 2000),
        partial: rows.length > 2000,
        end: endTime,
      };
    }
  }
}

export async function triageInvocationsV2(
  this: QueryContext,
  request: TriageRequest,
) {
  if (!readsInvocationEntryIndexes(this))
    return Response.json(
      {
        message:
          'Overview diagnostics require indexed Query Engine V2 and stats tables.',
      },
      { status: 400 },
    );
  if (
    request.check === 'watch' &&
    (!request.ids.length || request.ids.length > 50)
  )
    return Response.json(
      { message: 'Select between 1 and 50 invocations.' },
      { status: 400 },
    );
  return Response.json(await runCheck(this, request));
}
