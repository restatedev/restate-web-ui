import type { components } from '@restate/data-access-admin-api-spec';
import { quoteSqlString, type QueryContext } from '../shared.js';
import {
  groupErrorCauses,
  summarizeErrorMessage,
  type SampledError,
} from './errorCauses.js';
import { sqlString, sqlStringList } from './shared.js';

type AttentionResponse =
  components['schemas']['AttentionInvocationsV2Response'];
type AttentionGroup = components['schemas']['AttentionInvocationsGroupV2'];
type AttentionHandler = components['schemas']['AttentionInvocationsHandlerV2'];
type AttentionDeployment =
  components['schemas']['AttentionInvocationsDeploymentV2'];
type AttentionCheck = NonNullable<AttentionResponse['unavailable']>[number];

type Row = Record<string, unknown>;
type Sampled<T> = T & { sampleIds: string[] };

type FailureJson = {
  error_code?: unknown;
  error_message?: unknown;
  restate_doc_error_code?: unknown;
};

type EventJson = FailureJson & {
  ty?: unknown;
  last_failure?: FailureJson | null;
};

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const SAMPLE_BUCKETS = 16;
const MAX_ERROR_SAMPLES = 400;
const FAST_RETRIES = 'retry_count >= 5 AND last_failure IS NOT NULL';
const MAX_FAST_RETRIES = 1_000;
const MAX_COMPLETIONS = 250_000;
const DAY_MS = 24 * HOUR_MS;
const SILENCE_MS = 5 * MINUTE_MS;
const LONG_RUNNING_MS = 15 * MINUTE_MS;
const RUNNING_AGES_MS = [
  SILENCE_MS,
  LONG_RUNNING_MS,
  30 * MINUTE_MS,
  HOUR_MS,
  3 * HOUR_MS,
  6 * HOUR_MS,
  12 * HOUR_MS,
  DAY_MS,
];
const MIN_COMPLETIONS = 20;
const MAX_USUAL_RUNS = 1_000;
const MAX_USUAL_RUN_HANDLERS = 10;
const COMPLETION_WINDOWS_MS = [
  HOUR_MS,
  30 * MINUTE_MS,
  15 * MINUTE_MS,
  5 * MINUTE_MS,
];
const SAMPLE_BUCKET = `ascii(right(entry_id, 1)) % ${SAMPLE_BUCKETS}`;
const LATEST_ENTRY =
  'first_value(entry_id ORDER BY transitioned_at DESC, entry_id)';
const DUE_STATUSES = new Set(['new', 'ready', 'yielded', 'backing-off']);

function stringValue(value: unknown): string | undefined {
  return value === null || value === undefined || value === ''
    ? undefined
    : String(value);
}

function countValue(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function codeValue(value: unknown): number | undefined {
  const text = stringValue(value);
  const code = Number(text);
  return text !== undefined && Number.isFinite(code) ? code : undefined;
}

function dateValue(value: unknown): string | undefined {
  const text = stringValue(value);
  if (!text) return undefined;
  const date = new Date(text);
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
}

function isoDate(time: number) {
  return quoteSqlString(new Date(time).toISOString());
}

function earliest(a: string | undefined, b: string | undefined) {
  if (!a || !b) return a ?? b;
  return a < b ? a : b;
}

function latest(a: string | undefined, b: string | undefined) {
  if (!a || !b) return a ?? b;
  return a > b ? a : b;
}

function target(row: Row) {
  const service = stringValue(row.service_name);
  const handler = stringValue(row.handler);
  return service ? { service, ...(handler && { handler }) } : undefined;
}

type Target = { service: string; handler?: string };

function targetKey({ service, handler }: Target) {
  return JSON.stringify([service, handler ?? null]);
}

async function queryProblems(
  context: QueryContext,
  now: number,
): Promise<Sampled<AttentionGroup>[]> {
  const { rows } = (await context.query(
    `SELECT target_service_name AS service_name, target_handler_name AS handler, status,
        ${SAMPLE_BUCKET} AS bucket,
        COUNT(1) AS count,
        SUM(CASE WHEN transitioned_at >= ${isoDate(now - HOUR_MS)} THEN 1 ELSE 0 END) AS recent,
        MIN(transitioned_at) AS oldest_at,
        ${LATEST_ENTRY} AS sample_id
      FROM sys_vqueue_entry_status
      WHERE status IN ('paused', 'backing-off') AND entry_kind = 'invocation'
      GROUP BY target_service_name, target_handler_name, status, bucket`,
    'invocations-v2/attention-problems',
  )) as { rows: Row[] };
  const groups = new Map<string, Sampled<AttentionGroup>>();
  for (const row of rows) {
    const handler = target(row);
    const count = countValue(row.count);
    if (!handler || !count) continue;
    const kind = row.status === 'paused' ? 'paused' : 'backing-off';
    const key = `${kind}${targetKey(handler)}`;
    const group = groups.get(key) ?? {
      ...handler,
      kind,
      count: 0,
      recent: 0,
      causes: [],
      sampleIds: [],
    };
    group.count += count;
    group.recent = (group.recent ?? 0) + countValue(row.recent);
    group.oldestAt = earliest(group.oldestAt, dateValue(row.oldest_at));
    const sampleId = stringValue(row.sample_id);
    if (sampleId) group.sampleIds.push(sampleId);
    groups.set(key, group);
  }
  return [...groups.values()];
}

async function countFastRetries(context: QueryContext) {
  const { rows } = (await context.query(
    `SELECT COUNT(1) AS count
      FROM sys_invocation_state
      WHERE ${FAST_RETRIES}`,
    'invocations-v2/attention-fast-retry-count',
  )) as { rows: Row[] };
  return countValue(rows[0]?.count);
}

async function queryFastRetries(
  context: QueryContext,
): Promise<{ groups: AttentionGroup[]; total: number }> {
  const { rows: attempts } = (await context.query(
    `SELECT id, last_failure_error_code, substr(last_failure, 1, 1000) AS last_failure
      FROM sys_invocation_state
      WHERE ${FAST_RETRIES}
      LIMIT ${MAX_FAST_RETRIES}`,
    'invocations-v2/attention-fast-retries',
  )) as { rows: Row[] };
  const failures = new Map(
    attempts.flatMap((row) => {
      const id = stringValue(row.id);
      return id ? [[id, row] as const] : [];
    }),
  );
  if (failures.size === 0) return { groups: [], total: 0 };
  const isPartial = attempts.length === MAX_FAST_RETRIES;
  const [{ rows }, total] = await Promise.all([
    context.query(
      `SELECT entry_id, target_service_name AS service_name, target_handler_name AS handler, transitioned_at
        FROM sys_vqueue_entry_status
        WHERE entry_id IN (${sqlStringList([...failures.keys()])}) AND stage = 'running'`,
      'invocations-v2/attention-fast-retry-entries',
    ) as Promise<{ rows: Row[] }>,
    isPartial ? countFastRetries(context) : undefined,
  ]);
  const groups = new Map<string, AttentionGroup & { errors: SampledError[] }>();
  for (const row of rows) {
    const handler = target(row);
    const invocationId = stringValue(row.entry_id);
    const failure = invocationId ? failures.get(invocationId) : undefined;
    if (!handler || !invocationId || !failure) continue;
    const key = targetKey(handler);
    const group = groups.get(key) ?? {
      ...handler,
      kind: 'retrying' as const,
      count: 0,
      causes: [],
      errors: [],
    };
    const startedAt = dateValue(row.transitioned_at);
    group.count += 1;
    group.oldestAt = earliest(group.oldestAt, startedAt);
    const text = stringValue(failure.last_failure) ?? '';
    const code = text.match(/^\[(\d+)[^\]]*\]\s*/);
    group.errors.push({
      message: summarizeErrorMessage(text.slice(code?.[0].length ?? 0)),
      code: codeValue(code?.[1]),
      restateCode: stringValue(failure.last_failure_error_code),
      invocationId,
      firstAt: startedAt,
    });
    groups.set(key, group);
  }
  return {
    groups: [...groups.values()].map(({ errors, ...group }) => ({
      ...group,
      causes: groupErrorCauses(errors),
      ...(isPartial && { countIsPartial: true }),
    })),
    total: total ?? rows.length,
  };
}

async function queryRunning(context: QueryContext, now: number) {
  const { rows } = (await context.query(
    `SELECT target_service_name AS service_name, target_handler_name AS handler,
        COUNT(1) AS running,
        ${RUNNING_AGES_MS.map(
          (age, index) =>
            `SUM(CASE WHEN transitioned_at <= ${isoDate(now - age)} THEN 1 ELSE 0 END) AS running_${index}`,
        ).join(', ')},
        MIN(transitioned_at) AS running_since
      FROM sys_vqueue_entry_status
      WHERE stage = 'running' AND entry_kind = 'invocation'
      GROUP BY target_service_name, target_handler_name`,
    'invocations-v2/attention-running',
  )) as { rows: Row[] };
  return rows;
}

async function queryHandlerStats(context: QueryContext) {
  const { rows } = (await context.query(
    `SELECT service_name, handler, status, SUM(num_entries) AS count
      FROM sys_service_stats
      WHERE kind = 'invocation'
      GROUP BY service_name, handler, status`,
    'invocations-v2/attention-handler-stats',
  )) as { rows: Row[] };
  return rows;
}

async function getCompletionWindow(
  context: QueryContext,
  now: number,
  retained: number | undefined,
) {
  const [longest = HOUR_MS] = COMPLETION_WINDOWS_MS;
  if (retained !== undefined && retained <= MAX_COMPLETIONS) return longest;
  const { rows } = (await context.query(
    `SELECT COUNT(1) AS count, MIN(transitioned_at) AS oldest_at
      FROM (
        SELECT transitioned_at FROM sys_vqueue_entry_status
        WHERE stage = 'finished' AND entry_kind = 'invocation'
          AND transitioned_at >= ${isoDate(now - longest)}
        ORDER BY transitioned_at DESC LIMIT ${MAX_COMPLETIONS + 1}
      )`,
    'invocations-v2/attention-completion-window',
  )) as { rows: Row[] };
  const oldestAt = dateValue(rows[0]?.oldest_at);
  if (!oldestAt || countValue(rows[0]?.count) <= MAX_COMPLETIONS)
    return longest;
  const covered = Math.max(1, now - Date.parse(oldestAt) - 1);
  return COMPLETION_WINDOWS_MS.find((window) => window <= covered) ?? covered;
}

async function queryCompletions(
  context: QueryContext,
  now: number,
  window: number,
) {
  const { rows } = (await context.query(
    `SELECT target_service_name AS service_name, target_handler_name AS handler, status,
        CASE WHEN status = 'failed' THEN ${SAMPLE_BUCKET} END AS bucket,
        COUNT(1) AS count,
        MIN(transitioned_at) AS first_at,
        MAX(transitioned_at) AS last_at,
        ${LATEST_ENTRY} AS sample_id
      FROM sys_vqueue_entry_status
      WHERE stage = 'finished' AND entry_kind = 'invocation'
        AND transitioned_at >= ${isoDate(now - window)}
        AND transitioned_at < ${isoDate(now)}
      GROUP BY target_service_name, target_handler_name, status, bucket`,
    'invocations-v2/attention-completions',
  )) as { rows: Row[] };
  return rows;
}

function runsLongerThan({ runningByAge }: AttentionHandler, age: number) {
  return runningByAge?.some(
    ({ olderThanMs, count }) => olderThanMs === age && count > 0,
  );
}

function isSilent(
  { completed, lastCompletedAt }: AttentionHandler,
  now: number,
) {
  return (
    completed < MIN_COMPLETIONS ||
    !lastCompletedAt ||
    now - Date.parse(lastCompletedAt) >= SILENCE_MS
  );
}

function needsUsualRun(handler: AttentionHandler, now: number) {
  return (
    Math.max(handler.completed, handler.retainedCompleted) >= MIN_COMPLETIONS &&
    (runsLongerThan(handler, LONG_RUNNING_MS) ||
      (isSilent(handler, now) && runsLongerThan(handler, SILENCE_MS)))
  );
}

type UsualRun = Required<Pick<AttentionHandler, 'usualRunMs' | 'longestRunMs'>>;

async function queryUsualRun(
  context: QueryContext,
  { service, handler }: AttentionHandler,
  before: string,
): Promise<UsualRun | undefined> {
  const { rows } = (await context.query(
    `SELECT COUNT(run_ms) AS count, approx_percentile_cont(run_ms, 0.99) AS usual_run_ms, MAX(run_ms) AS longest_run_ms
      FROM (
        SELECT CAST(transitioned_at AS BIGINT) - CAST(first_attempt_at AS BIGINT) AS run_ms
        FROM sys_vqueue_entry_status
        WHERE entry_id IN (
          SELECT entry_id
          FROM (
            SELECT entry_id, transitioned_at, status, target_service_name, target_handler_name
            FROM sys_vqueue_entry_status
            WHERE stage = 'finished' AND entry_kind = 'invocation'
              AND transitioned_at >= ${isoDate(Date.parse(before) - DAY_MS)}
              AND transitioned_at <= ${sqlString(before)}
            ORDER BY transitioned_at DESC LIMIT ${MAX_COMPLETIONS}
          )
          WHERE status IN ('succeeded', 'failed')
            AND target_service_name = ${sqlString(service)}
            AND target_handler_name ${handler === undefined ? 'IS NULL' : `= ${sqlString(handler)}`}
          ORDER BY transitioned_at DESC LIMIT ${MAX_USUAL_RUNS}
        )
      )`,
    'invocations-v2/attention-usual-run',
  )) as { rows: Row[] };
  const [row] = rows;
  return row && countValue(row.count) >= MIN_COMPLETIONS
    ? {
        usualRunMs: Math.max(0, Math.round(countValue(row.usual_run_ms))),
        longestRunMs: Math.max(0, countValue(row.longest_run_ms)),
      }
    : undefined;
}

async function queryUsualRuns(
  context: QueryContext,
  now: number,
  handlers: AttentionHandler[],
  read: (
    result: Promise<UsualRun | undefined>,
  ) => Promise<UsualRun | undefined>,
) {
  const usualRuns = new Map<string, UsualRun>();
  await Promise.all(
    handlers
      .filter((handler) => needsUsualRun(handler, now))
      .sort(
        (a, b) =>
          Number(isSilent(b, now)) - Number(isSilent(a, now)) ||
          b.retainedCompleted - a.retainedCompleted ||
          compareTargets(a, b),
      )
      .slice(0, MAX_USUAL_RUN_HANDLERS)
      .map(async (handler) => {
        const { completed, runningSince } = handler;
        if (!runningSince) return;
        const latest = new Date(now).toISOString();
        const [first, second] =
          completed >= MIN_COMPLETIONS
            ? [latest, runningSince]
            : [runningSince, latest];
        const usualRun = await read(
          queryUsualRun(context, handler, first).then(
            (result) => result ?? queryUsualRun(context, handler, second),
          ),
        );
        if (usualRun) usualRuns.set(targetKey(handler), usualRun);
      }),
  );
  return usualRuns;
}

function buildHandlers(stats: Row[], running: Row[], completions: Row[]) {
  const handlers = new Map<string, Sampled<AttentionHandler>>();
  const forRow = (row: Row) => {
    const handler = target(row);
    if (!handler) return undefined;
    const key = targetKey(handler);
    const current = handlers.get(key) ?? {
      ...handler,
      due: 0,
      running: 0,
      completed: 0,
      failed: 0,
      retainedCompleted: 0,
      retainedFailed: 0,
      causes: [],
      sampleIds: [],
    };
    handlers.set(key, current);
    return current;
  };
  for (const row of stats) {
    const handler = forRow(row);
    if (!handler) continue;
    const status = String(row.status);
    const count = countValue(row.count);
    if (DUE_STATUSES.has(status)) handler.due += count;
    if (status === 'succeeded' || status === 'failed')
      handler.retainedCompleted += count;
    if (status === 'failed') handler.retainedFailed += count;
  }
  for (const row of running) {
    const handler = forRow(row);
    if (!handler) continue;
    handler.running = countValue(row.running);
    handler.runningByAge = RUNNING_AGES_MS.map((olderThanMs, index) => ({
      olderThanMs,
      count: countValue(row[`running_${index}`]),
    }));
    handler.runningSince = dateValue(row.running_since);
  }
  for (const row of completions) {
    if (row.status !== 'succeeded' && row.status !== 'failed') continue;
    const handler = forRow(row);
    if (!handler) continue;
    const count = countValue(row.count);
    const lastAt = dateValue(row.last_at);
    handler.completed += count;
    handler.firstCompletedAt = earliest(
      handler.firstCompletedAt,
      dateValue(row.first_at),
    );
    handler.lastCompletedAt = latest(handler.lastCompletedAt, lastAt);
    if (row.status !== 'failed') continue;
    handler.failed += count;
    handler.lastFailedAt = latest(handler.lastFailedAt, lastAt);
    const sampleId = stringValue(row.sample_id);
    if (sampleId) handler.sampleIds.push(sampleId);
  }
  return [...handlers.values()].filter(
    ({ due, running, failed }) => due || running || failed,
  );
}

async function queryDeployments(
  context: QueryContext,
): Promise<AttentionDeployment[]> {
  const [{ rows }, registered] = await Promise.all([
    context.query(
      `SELECT deployment_id, service_name, status, SUM(num_entries) AS count
        FROM sys_deployment_stats
        GROUP BY deployment_id, service_name, status`,
      'invocations-v2/attention-deployment-stats',
    ) as Promise<{ rows: Row[] }>,
    context.adminApi<{ deployments: { id: string; created_at?: string }[] }>(
      '/deployments',
    ),
  ]);
  const createdAt = new Map(
    registered.deployments.map(({ id, created_at }) => [id, created_at]),
  );
  const deployments = new Map<string, AttentionDeployment>();
  for (const row of rows) {
    const id = stringValue(row.deployment_id);
    const service = stringValue(row.service_name);
    const status = stringValue(row.status);
    const count = countValue(row.count);
    if (!id || !service || !status || !count) continue;
    const key = JSON.stringify([id, service]);
    const deployment = deployments.get(key) ?? {
      id,
      service,
      isRegistered: createdAt.has(id),
      createdAt: dateValue(createdAt.get(id)),
      byStatus: {},
    };
    deployment.byStatus[status] = (deployment.byStatus[status] ?? 0) + count;
    deployments.set(key, deployment);
  }
  return [...deployments.values()];
}

function parseEvent(row: Row): SampledError | undefined {
  const invocationId = stringValue(row.id);
  let event: EventJson;
  try {
    event = JSON.parse(String(row.event_json ?? '')) as EventJson;
  } catch {
    return undefined;
  }
  if (!invocationId) return undefined;
  const failure = event.ty === 'Paused' ? event.last_failure : event;
  return {
    invocationId,
    message: summarizeErrorMessage(stringValue(failure?.error_message) ?? ''),
    code: codeValue(failure?.error_code),
    restateCode: stringValue(failure?.restate_doc_error_code),
  };
}

async function queryJournalErrors(context: QueryContext, ids: string[]) {
  const errors = new Map<string, SampledError>();
  if (ids.length === 0) return errors;
  const where = `id IN (${sqlStringList(ids)}) AND event_type IN ('Paused', 'TransientError')`;
  const { rows: times } = (await context.query(
    `SELECT id,
        COALESCE(event_json->>'related_command_index', event_json->'last_failure'->>'related_command_index', CONCAT('after ', after_journal_entry_index)) AS step,
        MIN(appended_at) AS first_at, MAX(appended_at) AS last_at
      FROM sys_journal_events
      WHERE ${where}
      GROUP BY id, step`,
    'invocations-v2/attention-error-times',
  )) as { rows: Row[] };
  const timesById = new Map<unknown, Row>();
  for (const row of times) {
    const lastAt = String(timesById.get(row.id)?.last_at ?? '');
    if (String(row.last_at ?? '') > lastAt) timesById.set(row.id, row);
  }
  const lastTimes = new Set(
    [...timesById.values()].map(({ last_at }) => String(last_at)),
  );
  if (lastTimes.size === 0) return errors;
  const { rows } = (await context.query(
    `SELECT id, appended_at, event_json
      FROM sys_journal_events
      WHERE ${where} AND appended_at IN (${sqlStringList([...lastTimes])})`,
    'invocations-v2/attention-errors',
  )) as { rows: Row[] };
  for (const row of rows) {
    const time = timesById.get(row.id);
    if (row.appended_at !== time?.last_at) continue;
    const error = parseEvent(row);
    if (error)
      errors.set(error.invocationId, {
        ...error,
        firstAt: dateValue(time?.first_at),
      });
  }
  return errors;
}

async function queryCompletionFailures(context: QueryContext, ids: string[]) {
  const errors = new Map<string, SampledError>();
  const deployments = new Map<string, string>();
  if (ids.length === 0) return { errors, deployments };
  const { rows } = (await context.query(
    `SELECT id, completion_failure, completion_failure_code, pinned_deployment_id
      FROM sys_invocation_status
      WHERE id IN (${sqlStringList(ids)})`,
    'invocations-v2/attention-failures',
  )) as { rows: Row[] };
  for (const row of rows) {
    const invocationId = stringValue(row.id);
    const failure = stringValue(row.completion_failure);
    if (!invocationId || !failure) continue;
    errors.set(invocationId, {
      invocationId,
      message: summarizeErrorMessage(
        failure.replace(/^\[\d+[^\]]*\]\s*/, '') || failure,
      ),
      code: codeValue(row.completion_failure_code),
    });
    const deployment = stringValue(row.pinned_deployment_id);
    if (deployment) deployments.set(invocationId, deployment);
  }
  return { errors, deployments };
}

function countDeployments(
  sampleIds: string[],
  deployments: Map<string, string> | undefined,
) {
  const counts = new Map<string, number>();
  for (const sampleId of sampleIds) {
    const id = deployments?.get(sampleId);
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return [...counts]
    .map(([id, count]) => ({ id, count }))
    .sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
}

function compareTargets(a: Target, b: Target) {
  return targetKey(a).localeCompare(targetKey(b));
}

function selectSampleIds(groups: Sampled<Target & { count: number }>[]) {
  const ordered = groups.toSorted(
    (a, b) => b.count - a.count || compareTargets(a, b),
  );
  const ids: string[] = [];
  for (let index = 0; index < SAMPLE_BUCKETS; index++) {
    for (const { sampleIds } of ordered) {
      const id = sampleIds.toSorted()[index];
      if (id && ids.length < MAX_ERROR_SAMPLES) ids.push(id);
    }
  }
  return ids;
}

function withCauses<T extends { causes: AttentionGroup['causes'] }>(
  { sampleIds, ...group }: Sampled<T>,
  errors: Map<string, SampledError> | undefined,
) {
  return {
    ...group,
    causes: groupErrorCauses(
      sampleIds.toSorted().flatMap((id) => errors?.get(id) ?? []),
    ),
  };
}

export async function attentionInvocationsV2(
  this: QueryContext,
): Promise<Response> {
  const now = Date.now();
  const unavailable: AttentionCheck[] = [];
  async function check<T>(name: AttentionCheck, result: Promise<T>) {
    try {
      return await result;
    } catch {
      unavailable.push(name);
      return undefined;
    }
  }
  const statsResult = check('stats', queryHandlerStats(this));
  const retainedResult = statsResult.then((stats) =>
    stats
      ?.filter(({ status }) =>
        ['succeeded', 'failed', 'cancelled', 'killed'].includes(String(status)),
      )
      .reduce((sum, { count }) => sum + countValue(count), 0),
  );
  const completionsResult = retainedResult.then((retained) =>
    check(
      'completions',
      getCompletionWindow(this, now, retained).then(async (window) => ({
        window,
        rows: await queryCompletions(this, now, window),
      })),
    ),
  );
  const [problems, fastRetries, running, stats, completions, deployments] =
    await Promise.all([
      check('problems', queryProblems(this, now)),
      check('retries', queryFastRetries(this)),
      check('running', queryRunning(this, now)),
      statsResult,
      completionsResult,
      check('deployments', queryDeployments(this)),
    ]);
  const handlers = buildHandlers(
    stats ?? [],
    running ?? [],
    completions?.rows ?? [],
  );
  const retainedCompletions = await retainedResult;
  const [usualRuns, journalErrors, completionFailures] = await Promise.all([
    queryUsualRuns(this, now, handlers, (result) => check('running', result)),
    check('errors', queryJournalErrors(this, selectSampleIds(problems ?? []))),
    check(
      'errors',
      queryCompletionFailures(
        this,
        selectSampleIds(
          handlers.map((handler) => ({ ...handler, count: handler.failed })),
        ),
      ),
    ),
  ]);
  const groups = [
    ...(problems ?? []).map((group) => withCauses(group, journalErrors)),
    ...(fastRetries?.groups ?? []),
  ].sort(compareTargets);
  const relevantServices = new Set([
    ...groups.map(({ service }) => service),
    ...handlers.flatMap(({ service, failed }) => (failed ? [service] : [])),
  ]);
  return Response.json({
    asOf: new Date(now).toISOString(),
    ...(completions && {
      completedSince: new Date(now - completions.window).toISOString(),
    }),
    groups,
    ...(retainedCompletions !== undefined && { retainedCompletions }),
    ...(fastRetries && { retryingWithoutBackoff: fastRetries.total }),
    handlers: handlers
      .map((handler) => {
        const failedDeployments = countDeployments(
          handler.sampleIds,
          completionFailures?.deployments,
        );
        return {
          ...withCauses(handler, completionFailures?.errors),
          ...(failedDeployments.length > 0 && { failedDeployments }),
          ...usualRuns.get(targetKey(handler)),
        };
      })
      .sort(compareTargets),
    deployments: (deployments ?? []).filter(
      ({ service, isRegistered }) =>
        !isRegistered || relevantServices.has(service),
    ),
    ...(unavailable.length > 0 && { unavailable: [...new Set(unavailable)] }),
    queryDurationMs: Date.now() - now,
  } satisfies AttentionResponse);
}
