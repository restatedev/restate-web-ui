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

type Group = AttentionGroup & { status?: string; sampleId?: string };

type RemovedDeployments = Map<
  string,
  {
    service: string;
    deployment: string;
    count: number;
    byStatus: Map<string, number>;
  }
>;

const HOUR_MS = 60 * 60_000;
const RUNNING_LONG_MS = 15 * 60_000;
const ERROR_SAMPLES = 10;
const MIN_FAILURES = 5;
const MIN_USUAL_COMPLETIONS = 20;
const FAILURE_RATIO = 3;
const MIN_FAILURE_RATE_INCREASE = 0.02;
const MIN_NEW_FAILURE_RATE = 0.1;
const PROBLEM_STATUS_VALUES = ['paused', 'backing-off'];
const PROBLEM_STATUSES = `status IN (${PROBLEM_STATUS_VALUES.map(quoteSqlString).join(', ')})`;
const LIVE_STAGES = "stage IN ('inbox', 'running', 'suspended', 'paused')";
const RETRIED = 'num_errors > 0 AND num_suspensions = 0 AND num_pauses = 0';

const KIND_ORDER: Record<AttentionGroup['kind'], number> = {
  paused: 0,
  'removed-deployment': 1,
  failed: 2,
  'retrying-running': 3,
  retrying: 4,
  'running-long': 5,
};
const SAMPLED_KINDS = new Set<AttentionGroup['kind']>([
  'paused',
  'failed',
  'retrying-running',
  'retrying',
]);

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

function statusKey(status: string, service: string, handler?: string) {
  return [status, service, handler ?? ''].join('\x00');
}

function target(row: Row) {
  const service = stringValue(row.service_name);
  const handler = stringValue(row.handler);
  return service ? { service, ...(handler && { handler }) } : undefined;
}

function byKind(a: Group, b: Group) {
  return (
    KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
    b.count - a.count ||
    a.service.localeCompare(b.service) ||
    (a.handler ?? '').localeCompare(b.handler ?? '')
  );
}

function isNewGroup(group: Group) {
  return group.kind === 'failed' || (group.recent ?? 0) > 0;
}

async function queryProblems(context: QueryContext, since: string) {
  const { rows } = (await context.query(
    `
      SELECT
        target_service_name AS service_name,
        target_handler_name AS handler,
        status,
        COUNT(1) AS count,
        MIN(created_at) AS oldest_at,
        MIN(entry_id) AS sample_id,
        SUM(CASE WHEN created_at >= ${quoteSqlString(since)} THEN 1 ELSE 0 END) AS created_recently
      FROM sys_vqueue_entry_status
      WHERE ${PROBLEM_STATUSES}
      GROUP BY target_service_name, target_handler_name, status
    `.trim(),
    'invocations-v2/attention-problems',
  )) as { rows: Row[] };
  return rows;
}

async function queryPausedSince(context: QueryContext) {
  const { rows } = (await context.query(
    `
      SELECT
        target_service_name AS service_name,
        target_handler_name AS handler,
        MIN(transitioned_at) AS paused_at
      FROM sys_vqueue_entry_status
      WHERE status = 'paused'
      GROUP BY target_service_name, target_handler_name
    `.trim(),
    'invocations-v2/attention-paused-since',
  )) as { rows: Row[] };
  const pausedSince = new Map<string, string>();
  for (const row of rows) {
    const group = target(row);
    const pausedAt = dateValue(row.paused_at);
    if (!group || !pausedAt) continue;
    pausedSince.set(handlerKey(group.service, group.handler), pausedAt);
  }
  return pausedSince;
}

async function queryRecent(context: QueryContext, since: string) {
  const { rows } = (await context.query(
    `
      SELECT
        target_service_name AS service_name,
        target_handler_name AS handler,
        status,
        COUNT(1) AS count,
        first_value(entry_id ORDER BY transitioned_at DESC) AS sample_id
      FROM sys_vqueue_entry_status
      WHERE ${PROBLEM_STATUSES}
        AND transitioned_at >= ${quoteSqlString(since)}
      GROUP BY target_service_name, target_handler_name, status
    `.trim(),
    'invocations-v2/attention-recent-samples',
  )) as { rows: Row[] };
  const recent = new Map<string, { count: number; sampleId?: string }>();
  for (const row of rows) {
    const status = stringValue(row.status);
    const group = target(row);
    if (!status || !group) continue;
    const sampleId = stringValue(row.sample_id);
    recent.set(statusKey(status, group.service, group.handler), {
      count: countValue(row.count),
      ...(sampleId && { sampleId }),
    });
  }
  return recent;
}

function toProblemGroups(
  rows: Row[],
  recent: Map<string, { count: number; sampleId?: string }> | undefined,
  pausedSince: Map<string, string> | undefined,
) {
  return rows.flatMap((row): Group[] => {
    const group = target(row);
    const status = stringValue(row.status);
    const count = countValue(row.count);
    if (!group || !status || count <= 0) return [];
    const paused = status === 'paused';
    const latest = recent?.get(statusKey(status, group.service, group.handler));
    const joined = paused
      ? recent && (latest?.count ?? 0)
      : countValue(row.created_recently);
    const oldestAt =
      (paused && pausedSince?.get(handlerKey(group.service, group.handler))) ||
      dateValue(row.oldest_at);
    const sampleId = latest?.sampleId ?? stringValue(row.sample_id);
    return [
      {
        kind: paused ? 'paused' : 'retrying',
        ...group,
        count,
        ...(joined !== undefined && { recent: Math.min(count, joined) }),
        ...(oldestAt && { oldestAt }),
        status,
        ...(sampleId && { sampleId }),
      },
    ];
  });
}

async function queryRunning(context: QueryContext, now: number) {
  const since = quoteSqlString(new Date(now - HOUR_MS).toISOString());
  const longSince = quoteSqlString(
    new Date(now - RUNNING_LONG_MS).toISOString(),
  );
  const recentLongSince = quoteSqlString(
    new Date(now - HOUR_MS - RUNNING_LONG_MS).toISOString(),
  );
  const { rows } = (await context.query(
    `
      SELECT
        target_service_name AS service_name,
        target_handler_name AS handler,
        SUM(CASE WHEN ${RETRIED} THEN 1 ELSE 0 END) AS retrying,
        SUM(CASE WHEN ${RETRIED} AND created_at >= ${since} THEN 1 ELSE 0 END) AS retrying_recently,
        MIN(CASE WHEN ${RETRIED} THEN created_at END) AS retrying_oldest_at,
        MAX(CASE WHEN ${RETRIED} THEN entry_id END) AS retrying_sample_id,
        SUM(CASE WHEN NOT (${RETRIED}) AND transitioned_at <= ${longSince} THEN 1 ELSE 0 END) AS running_long,
        SUM(CASE WHEN NOT (${RETRIED}) AND transitioned_at <= ${longSince} AND transitioned_at >= ${recentLongSince} THEN 1 ELSE 0 END) AS running_long_recently,
        MIN(CASE WHEN NOT (${RETRIED}) THEN transitioned_at END) AS running_long_since
      FROM sys_vqueue_entry_status
      WHERE stage = 'running'
      GROUP BY target_service_name, target_handler_name
    `.trim(),
    'invocations-v2/attention-running',
  )) as { rows: Row[] };
  return rows.flatMap((row): Group[] => {
    const group = target(row);
    if (!group) return [];
    const groups: Group[] = [];
    const retrying = countValue(row.retrying);
    if (retrying > 0) {
      const oldestAt = dateValue(row.retrying_oldest_at);
      const sampleId = stringValue(row.retrying_sample_id);
      groups.push({
        kind: 'retrying-running',
        ...group,
        count: retrying,
        recent: countValue(row.retrying_recently),
        ...(oldestAt && { oldestAt }),
        ...(sampleId && { sampleId }),
      });
    }
    const runningLong = countValue(row.running_long);
    if (runningLong > 0) {
      const oldestAt = dateValue(row.running_long_since);
      groups.push({
        kind: 'running-long',
        ...group,
        count: runningLong,
        recent: countValue(row.running_long_recently),
        ...(oldestAt && { oldestAt }),
      });
    }
    return groups;
  });
}

function getUsualRate(failed: number, completed: number) {
  return completed >= MIN_USUAL_COMPLETIONS ? failed / completed : undefined;
}

function isFailingMoreThanUsual(
  failed: number,
  rate: number,
  usualRate: number | undefined,
) {
  if (failed < MIN_FAILURES) return false;
  if (usualRate === undefined) return rate >= MIN_NEW_FAILURE_RATE;
  return (
    rate >= usualRate * FAILURE_RATIO &&
    rate - usualRate >= MIN_FAILURE_RATE_INCREASE
  );
}

async function queryFailures(context: QueryContext, since: string) {
  const [{ rows: recentRows }, { rows: keptRows }] = (await Promise.all([
    context.query(
      `
        SELECT
          target_service_name AS service_name,
          target_handler_name AS handler,
          status,
          COUNT(1) AS count,
          first_value(entry_id ORDER BY transitioned_at DESC) AS sample_id
        FROM sys_vqueue_entry_status
        WHERE stage = 'finished'
          AND transitioned_at >= ${quoteSqlString(since)}
        GROUP BY target_service_name, target_handler_name, status
      `.trim(),
      'invocations-v2/attention-recent-completions',
    ),
    context.query(
      `
        SELECT service_name, handler, status, SUM(num_entries) AS count
        FROM sys_service_stats
        WHERE stage = 'finished'
        GROUP BY service_name, handler, status
      `.trim(),
      'invocations-v2/attention-kept-completions',
    ),
  ])) as [{ rows: Row[] }, { rows: Row[] }];
  type Totals = {
    service: string;
    handler?: string;
    failed: number;
    completed: number;
    sampleId?: string;
  };
  const tally = (rows: Row[]) => {
    const totals = new Map<string, Totals>();
    for (const row of rows) {
      const group = target(row);
      if (!group) continue;
      const key = handlerKey(group.service, group.handler);
      const current = totals.get(key) ?? { ...group, failed: 0, completed: 0 };
      const count = countValue(row.count);
      current.completed += count;
      if (stringValue(row.status) === 'failed') {
        current.failed += count;
        current.sampleId = stringValue(row.sample_id);
      }
      totals.set(key, current);
    }
    return totals;
  };
  const kept = tally(keptRows);
  return [...tally(recentRows).values()].flatMap((recent): Group[] => {
    if (recent.completed <= 0) return [];
    const before = kept.get(handlerKey(recent.service, recent.handler));
    const rate = recent.failed / recent.completed;
    const usualRate = getUsualRate(
      Math.max(0, (before?.failed ?? 0) - recent.failed),
      Math.max(0, (before?.completed ?? 0) - recent.completed),
    );
    if (!isFailingMoreThanUsual(recent.failed, rate, usualRate)) return [];
    return [
      {
        kind: 'failed',
        service: recent.service,
        ...(recent.handler && { handler: recent.handler }),
        count: recent.failed,
        failureRate: rate,
        ...(usualRate !== undefined && { usualFailureRate: usualRate }),
        ...(recent.sampleId && { sampleId: recent.sampleId }),
      },
    ];
  });
}

async function queryRemovedDeployments(
  context: QueryContext,
): Promise<RemovedDeployments> {
  const [{ rows }, registered] = await Promise.all([
    context.query(
      `
        SELECT deployment_id, service_name, status, SUM(num_entries) AS count
        FROM sys_deployment_stats
        WHERE ${LIVE_STAGES}
        GROUP BY deployment_id, service_name, status
      `.trim(),
      'invocations-v2/attention-pinned-deployments',
    ) as Promise<{ rows: Row[] }>,
    context.adminApi<{ deployments?: { id?: string }[] }>('/deployments'),
  ]);
  const ids = new Set(
    (registered.deployments ?? []).flatMap(({ id }) => id ?? []),
  );
  const removed: RemovedDeployments = new Map();
  for (const row of rows) {
    const deployment = stringValue(row.deployment_id);
    const service = stringValue(row.service_name);
    const status = stringValue(row.status);
    const count = countValue(row.count);
    if (!deployment || !service || !status || count <= 0) continue;
    if (ids.has(deployment)) continue;
    const key = [deployment, service].join('\x00');
    const current = removed.get(key) ?? {
      service,
      deployment,
      count: 0,
      byStatus: new Map<string, number>(),
    };
    current.count += count;
    current.byStatus.set(status, (current.byStatus.get(status) ?? 0) + count);
    removed.set(key, current);
  }
  return removed;
}

function toRemovedDeploymentGroups(removed: RemovedDeployments): Group[] {
  return [...removed.values()].map(({ service, deployment, count }) => ({
    kind: 'removed-deployment',
    service,
    count,
    deployment,
  }));
}

async function queryPinnedProblems(
  context: QueryContext,
  removed: RemovedDeployments,
) {
  const deployments = [
    ...new Set(
      [...removed.values()].flatMap(({ byStatus, deployment }) =>
        PROBLEM_STATUS_VALUES.some((status) => byStatus.has(status))
          ? [deployment]
          : [],
      ),
    ),
  ].sort();
  const pinned = new Map<string, number>();
  if (deployments.length === 0) return pinned;
  const { rows } = (await context.query(
    `
      SELECT
        target_service_name AS service_name,
        target_handler_name AS handler,
        status,
        COUNT(1) AS count
      FROM sys_vqueue_entry_status
      WHERE ${PROBLEM_STATUSES}
        AND deployment IN (${deployments.map(quoteSqlString).join(', ')})
      GROUP BY target_service_name, target_handler_name, status
    `.trim(),
    'invocations-v2/attention-pinned-problems',
  )) as { rows: Row[] };
  for (const row of rows) {
    const group = target(row);
    const status = stringValue(row.status);
    if (!group || !status) continue;
    pinned.set(
      statusKey(status, group.service, group.handler),
      countValue(row.count),
    );
  }
  return pinned;
}

async function queryDeletedDeployments(context: QueryContext) {
  const removed = await queryRemovedDeployments(context);
  return { removed, pinned: await queryPinnedProblems(context, removed) };
}

function withoutPinned(groups: Group[], pinned: Map<string, number>) {
  return groups.flatMap((group): Group[] => {
    const pinnedCount = group.status
      ? (pinned.get(statusKey(group.status, group.service, group.handler)) ?? 0)
      : 0;
    if (pinnedCount === 0) return [group];
    const count = group.count - pinnedCount;
    if (count <= 0) return [];
    return [
      {
        ...group,
        count,
        ...(group.recent !== undefined && {
          recent: Math.min(group.recent, count),
        }),
      },
    ];
  });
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
  for (const row of rows) {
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
    .filter((group) => SAMPLED_KINDS.has(group.kind))
    .toSorted(
      (a, b) => Number(isNewGroup(b)) - Number(isNewGroup(a)) || byKind(a, b),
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
  const [journalErrors, failures] = await Promise.all([
    queryLatestErrors(context, ids(false)),
    queryCompletionFailures(context, ids(true)),
  ]);
  for (const group of sampled) {
    if (!group.sampleId) continue;
    const error = (group.kind === 'failed' ? failures : journalErrors).get(
      group.sampleId,
    );
    if (error) group.error = error;
  }
}

async function check<T>(
  name: AttentionCheck,
  read: Promise<T>,
): Promise<{ name: AttentionCheck; value?: T }> {
  try {
    return { name, value: await read };
  } catch {
    return { name };
  }
}

export async function attentionInvocationsV2(
  this: QueryContext,
): Promise<Response> {
  const startedAt = Date.now();
  const asOf = new Date(startedAt).toISOString();
  const since = new Date(startedAt - HOUR_MS).toISOString();
  const [problems, recent, pausedSince, running, failures, deleted] =
    await Promise.all([
      queryProblems(this, since),
      queryRecent(this, since).catch(() => undefined),
      queryPausedSince(this).catch(() => undefined),
      check('running', queryRunning(this, startedAt)),
      check('failures', queryFailures(this, since)),
      check('deployments', queryDeletedDeployments(this)),
    ]);
  const { removed: removedDeployments, pinned } = deleted.value ?? {
    removed: new Map(),
    pinned: new Map<string, number>(),
  };
  const groups = [
    ...withoutPinned(toProblemGroups(problems, recent, pausedSince), pinned),
    ...toRemovedDeploymentGroups(removedDeployments),
    ...(running.value ?? []),
    ...(failures.value ?? []),
  ].toSorted(byKind);
  await attachErrors(this, groups).catch(() => undefined);
  const unavailable = [running, failures, deleted].flatMap(({ name, value }) =>
    value === undefined ? [name] : [],
  );
  const queryDurationMs = Date.now() - startedAt;

  return Response.json({
    asOf,
    groups: groups.map(
      ({ status: _status, sampleId: _sampleId, ...group }) => group,
    ),
    ...(unavailable.length > 0 && { unavailable }),
    queryDurationMs,
  });
}
