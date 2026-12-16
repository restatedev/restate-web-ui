import { badRequest } from './shared.js';
import type { components } from '@restate/data-access-admin-api-spec';
import { quoteSqlString, type QueryContext } from '../shared.js';

type AttentionGroup = components['schemas']['AttentionInvocationsGroupV2'];
type AttentionError = components['schemas']['AttentionInvocationsErrorV2'];
type AttentionCheck = NonNullable<
  components['schemas']['AttentionInvocationsV2Response']['unavailable']
>[number];

type Row = Record<string, unknown>;

type FailureJson = {
  error_code?: unknown;
  error_message?: unknown;
};

type EventJson = FailureJson & {
  last_failure?: FailureJson;
};

export type AttentionInvocationsV2Args =
  components['schemas']['AttentionInvocationsV2RequestBody'];
type Group = AttentionGroup & { sampleId?: string };

const HOUR_MS = 60 * 60_000;
const ERROR_SAMPLES = 10;
const PROBLEM_STATUSES = "status IN ('paused', 'backing-off')";
const LIVE_STAGES = "stage IN ('inbox', 'running', 'suspended', 'paused')";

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

function handlerKey(service: string, handler?: string) {
  return [service, handler ?? ''].join('\x00');
}

function target(row: Row) {
  const service = stringValue(row.service_name);
  const handler = stringValue(row.handler);
  return service ? { service, ...(handler && { handler }) } : undefined;
}

async function queryProblems(
  context: QueryContext,
  asOf?: string,
): Promise<Group[]> {
  const since = asOf && new Date(Date.parse(asOf) - HOUR_MS).toISOString();
  const { rows } = (await (asOf && since
    ? context.query(
        `SELECT
        target_service_name AS service_name,
        target_handler_name AS handler,
        status,
        COUNT(1) AS count,
        MIN(transitioned_at) AS oldest_at,
        first_value(entry_id ORDER BY transitioned_at DESC, entry_id) AS sample_id,
        SUM(CASE WHEN transitioned_at >= ${quoteSqlString(since)} AND transitioned_at < ${quoteSqlString(asOf)} THEN 1 ELSE 0 END) AS recent
      FROM sys_vqueue_entry_status
      WHERE ${PROBLEM_STATUSES} AND entry_kind = 'invocation'
      GROUP BY target_service_name, target_handler_name, status`,
        'invocations-v2/attention-problems',
      )
    : context.query(
        `SELECT service_name, handler, status, SUM(num_entries) AS count
      FROM sys_service_stats
      WHERE ${PROBLEM_STATUSES} AND kind = 'invocation'
      GROUP BY service_name, handler, status`,
        'invocations-v2/attention-gauges',
      ))) as { rows: Row[] };
  return rows.flatMap((row): Group[] => {
    const group = target(row);
    const count = countValue(row.count);
    if (!group || !count) return [];
    return [
      {
        ...group,
        kind: row.status === 'paused' ? 'paused' : 'retrying',
        count,
        ...(row.recent != null && { recent: countValue(row.recent) }),
        oldestAt: dateValue(row.oldest_at),
        sampleId: stringValue(row.sample_id),
      },
    ];
  });
}

async function queryRunning(
  context: QueryContext,
  now: number,
): Promise<Group[]> {
  const longSince = quoteSqlString(new Date(now - 15 * 60_000).toISOString());
  const { rows } = (await context.query(
    `SELECT target_service_name AS service_name, target_handler_name AS handler,
        SUM(CASE WHEN num_errors > 0 THEN 1 ELSE 0 END) AS retried,
        MIN(CASE WHEN num_errors > 0 THEN transitioned_at END) AS retried_since,
        SUM(CASE WHEN transitioned_at <= ${longSince} THEN 1 ELSE 0 END) AS running_long,
        MIN(transitioned_at) AS running_since
      FROM sys_vqueue_entry_status
      WHERE stage = 'running' AND entry_kind = 'invocation'
      GROUP BY target_service_name, target_handler_name`,
    'invocations-v2/attention-running',
  )) as { rows: Row[] };
  return rows.flatMap((row): Group[] => {
    const group = target(row);
    if (!group) return [];
    const groups: Group[] = [];
    const retried = countValue(row.retried);
    const long = countValue(row.running_long);
    if (retried)
      groups.push({
        ...group,
        kind: 'retrying-running',
        count: retried,
        oldestAt: dateValue(row.retried_since),
      });
    if (long)
      groups.push({
        ...group,
        kind: 'running-long',
        count: long,
        oldestAt: dateValue(row.running_since),
      });
    return groups;
  });
}

async function queryFailures(
  context: QueryContext,
  now: number,
): Promise<Group[]> {
  const since = quoteSqlString(new Date(now - HOUR_MS).toISOString());
  const previous = quoteSqlString(new Date(now - 2 * HOUR_MS).toISOString());
  const end = quoteSqlString(new Date(now).toISOString());
  const { rows } = (await context.query(
    `SELECT target_service_name AS service_name, target_handler_name AS handler, status,
        COUNT(1) AS count,
        SUM(CASE WHEN transitioned_at >= ${since} THEN 1 ELSE 0 END) AS recent,
        MAX(transitioned_at) AS last_at,
        first_value(entry_id ORDER BY transitioned_at DESC, entry_id) AS sample_id
      FROM sys_vqueue_entry_status
      WHERE stage = 'finished' AND entry_kind = 'invocation'
        AND transitioned_at >= ${previous} AND transitioned_at < ${end}
      GROUP BY target_service_name, target_handler_name, status`,
    'invocations-v2/attention-recent-completions',
  )) as { rows: Row[] };
  const totals = new Map<string, Group>();
  for (const row of rows) {
    const group = target(row);
    if (!group) continue;
    const key = handlerKey(group.service, group.handler);
    const current: Group = totals.get(key) ?? {
      ...group,
      kind: 'failed',
      count: 0,
      previousFailed: 0,
    };
    const recent = countValue(row.recent);
    const before = countValue(row.count) - recent;
    current.completed = (current.completed ?? 0) + recent;
    current.previousCompleted = (current.previousCompleted ?? 0) + before;
    if (row.status === 'failed') {
      current.count = recent;
      current.previousFailed = before;
      current.sampleId = stringValue(row.sample_id);
      current.lastFailedAt = dateValue(row.last_at);
    }
    totals.set(key, current);
  }
  return [...totals.values()].flatMap((g) =>
    g.count && g.completed
      ? [{ ...g, failureRate: g.count / g.completed }]
      : [],
  );
}

async function queryRemovedDeployments(
  context: QueryContext,
): Promise<Group[]> {
  const [{ rows }, registered] = await Promise.all([
    context.query(
      `SELECT deployment_id, service_name, status, SUM(num_entries) AS count
        FROM sys_deployment_stats
        WHERE ${LIVE_STAGES}
        GROUP BY deployment_id, service_name, status`,
      'invocations-v2/attention-pinned-deployments',
    ) as Promise<{ rows: Row[] }>,
    context.adminApi<{ deployments: { id: string }[] }>('/deployments'),
  ]);
  const ids = new Set(registered.deployments.map(({ id }) => id));
  const result = new Map<string, Group>();
  for (const row of rows) {
    const deployment = stringValue(row.deployment_id);
    const service = stringValue(row.service_name);
    const status = stringValue(row.status);
    const count = countValue(row.count);
    if (!deployment || !service || !status || !count || ids.has(deployment))
      continue;
    const key = JSON.stringify([deployment, service]);
    const g: Group = result.get(key) ?? {
      kind: 'removed-deployment',
      service,
      deployment,
      count: 0,
    };
    g.count += count;
    g.byStatus = { ...g.byStatus, [status]: count };
    result.set(key, g);
  }
  return [...result.values()];
}

function parseError(row: Row): AttentionError | undefined {
  const invocationId = stringValue(row.id);
  let event: EventJson;
  try {
    event = JSON.parse(String(row.event_json ?? '')) as EventJson;
  } catch {
    return undefined;
  }
  const failure = event.last_failure ?? event;
  const message = stringValue(failure.error_message);
  if (!invocationId || !message) return undefined;
  const code = Number(failure.error_code);
  const at = dateValue(row.appended_at);
  return {
    message,
    invocationId,
    ...(Number.isFinite(code) && { code }),
    ...(at && { at }),
  };
}

async function queryLatestErrors(context: QueryContext, ids: string[]) {
  const errors = new Map<string, AttentionError>();
  if (ids.length === 0) return errors;
  const idList = ids.map(quoteSqlString).join(', ');
  const { rows: latest } = (await context.query(
    `
      SELECT id, MAX(appended_at) AS appended_at
      FROM sys_journal_events
      WHERE id IN (${idList})
        AND event_type IN ('Paused', 'TransientError')
      GROUP BY id
    `.trim(),
    'invocations-v2/attention-error-times',
  )) as { rows: Row[] };
  const times = [
    ...new Set(
      latest.flatMap(({ appended_at }) => stringValue(appended_at) ?? []),
    ),
  ];
  if (times.length === 0) return errors;
  const { rows } = (await context.query(
    `
      SELECT id, event_type, appended_at, event_json
      FROM sys_journal_events
      WHERE id IN (${idList})
        AND event_type IN ('Paused', 'TransientError')
        AND appended_at IN (${times.map(quoteSqlString).join(', ')})
    `.trim(),
    'invocations-v2/attention-errors',
  )) as { rows: Row[] };
  const expected = new Map(
    latest.map((row) => [row.id, dateValue(row.appended_at)]),
  );
  for (const row of rows) {
    if (dateValue(row.appended_at) !== expected.get(row.id)) continue;
    const error = parseError(row);
    if (!error) continue;
    const current = errors.get(error.invocationId);
    if (!current || (error.at ?? '') > (current.at ?? '')) {
      errors.set(error.invocationId, error);
    }
  }
  return errors;
}

async function queryCompletionFailures(context: QueryContext, ids: string[]) {
  const errors = new Map<string, AttentionError>();
  if (ids.length === 0) return errors;
  const { rows } = (await context.query(
    `
      SELECT id, completion_failure, completion_failure_code, completed_at
      FROM sys_invocation_status
      WHERE id IN (${ids.map(quoteSqlString).join(', ')})
    `.trim(),
    'invocations-v2/attention-failures',
  )) as { rows: Row[] };
  for (const row of rows) {
    const invocationId = stringValue(row.id);
    const failure = stringValue(row.completion_failure);
    if (!invocationId || !failure) continue;
    const code =
      row.completion_failure_code === null ||
      row.completion_failure_code === undefined
        ? NaN
        : Number(row.completion_failure_code);
    const at = dateValue(row.completed_at);
    errors.set(invocationId, {
      message: failure.replace(/^\[\d+\]\s*/, '') || failure,
      invocationId,
      ...(Number.isFinite(code) && { code }),
      ...(at && { at }),
    });
  }
  return errors;
}

async function attachErrors(context: QueryContext, groups: Group[]) {
  const sampled = groups
    .filter((g) => g.sampleId)
    .toSorted(
      (a, b) =>
        b.count - a.count ||
        a.service.localeCompare(b.service) ||
        (a.handler ?? '').localeCompare(b.handler ?? ''),
    )
    .slice(0, ERROR_SAMPLES);
  const ids = (failed: boolean) => [
    ...new Set(
      sampled.flatMap((group) =>
        (group.kind === 'failed') === failed && group.sampleId
          ? [group.sampleId]
          : [],
      ),
    ),
  ];
  const [journalErrors, failures] = await Promise.allSettled([
    queryLatestErrors(context, ids(false)),
    queryCompletionFailures(context, ids(true)),
  ]);
  for (const group of sampled) {
    if (!group.sampleId) continue;
    const result = group.kind === 'failed' ? failures : journalErrors;
    if (result.status !== 'fulfilled') continue;
    const error = result.value.get(group.sampleId);
    if (error) group.error = error;
  }
  return (
    journalErrors.status === 'fulfilled' && failures.status === 'fulfilled'
  );
}

export async function attentionInvocationsV2(
  this: QueryContext,
  { asOf: requested }: AttentionInvocationsV2Args = {},
): Promise<Response> {
  const startedAt = Date.now();
  const now = requested === undefined ? startedAt : Date.parse(requested);
  if (!Number.isFinite(now)) return badRequest('asOf must be a date-time');
  const asOf = new Date(now).toISOString();
  const unavailable: AttentionCheck[] = [];
  async function check(name: AttentionCheck, run: () => Promise<Group[]>) {
    try {
      return await run();
    } catch {
      unavailable.push(name);
      return [];
    }
  }
  const [problems, deleted] = await Promise.all([
    check('problems', () => queryProblems(this, requested ? asOf : undefined)),
    check('deployments', () => queryRemovedDeployments(this)),
  ]);
  const groups = [...problems, ...deleted];
  if (requested) {
    groups.push(...(await check('running', () => queryRunning(this, now))));
    groups.push(...(await check('failures', () => queryFailures(this, now))));
    if (!(await attachErrors(this, groups))) unavailable.push('examples');
  }
  return Response.json({
    asOf,
    groups: groups.map(({ sampleId: _sampleId, ...group }) => group),
    ...(unavailable.length > 0 && { unavailable }),
    queryDurationMs: Date.now() - startedAt,
  });
}
