import type { components } from '@restate/data-access-admin-api-spec';
import { quoteSqlString, type QueryContext } from '../shared.js';

type AttentionGroup = components['schemas']['AttentionInvocationsGroupV2'];
type AttentionError = components['schemas']['AttentionInvocationsErrorV2'];

type GroupRow = {
  service_name?: unknown;
  handler?: unknown;
  status?: unknown;
  count?: unknown;
  sample_id?: unknown;
};

type EventRow = {
  id?: unknown;
  event_type?: unknown;
  appended_at?: unknown;
  event_json?: unknown;
};

type FailureJson = {
  error_code?: unknown;
  error_message?: unknown;
};

type EventJson = FailureJson & {
  last_failure?: FailureJson;
};

type Group = AttentionGroup & { status: string };

const ERROR_SAMPLES = 10;
const RECENT_SAMPLE_MS = 60 * 60_000;
const PROBLEM_STATUSES = "status IN ('paused', 'backing-off')";

function stringValue(value: unknown): string | undefined {
  return value === null || value === undefined || value === ''
    ? undefined
    : String(value);
}

function countValue(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function groupKey(status: string, service: string, handler?: string) {
  return [status, service, handler ?? ''].join('\x00');
}

function queryCounts(context: QueryContext) {
  return context.query(
    `
      SELECT service_name, handler, status, SUM(num_entries) AS count
      FROM sys_service_stats
      WHERE ${PROBLEM_STATUSES}
      GROUP BY service_name, handler, status
    `.trim(),
    'invocations-v2/attention-counts-from-stats',
  ) as Promise<{ rows: GroupRow[] }>;
}

async function queryRecentSamples(context: QueryContext) {
  const since = new Date(Date.now() - RECENT_SAMPLE_MS).toISOString();
  const { rows } = (await context.query(
    `
      SELECT
        target_service_name AS service_name,
        target_handler_name AS handler,
        status,
        first_value(entry_id ORDER BY transitioned_at DESC) AS sample_id
      FROM sys_vqueue_entry_status
      WHERE ${PROBLEM_STATUSES}
        AND transitioned_at >= ${quoteSqlString(since)}
      GROUP BY target_service_name, target_handler_name, status
    `.trim(),
    'invocations-v2/attention-recent-samples',
  )) as { rows: GroupRow[] };
  const samples = new Map<string, string>();
  for (const row of rows) {
    const status = stringValue(row.status);
    const service = stringValue(row.service_name);
    const sampleId = stringValue(row.sample_id);
    if (status && service && sampleId) {
      samples.set(
        groupKey(status, service, stringValue(row.handler)),
        sampleId,
      );
    }
  }
  return samples;
}

async function queryAnySample(context: QueryContext, group: Group) {
  const conditions = [
    `status = ${quoteSqlString(group.status)}`,
    `target_service_name = ${quoteSqlString(group.service)}`,
    ...(group.handler
      ? [`target_handler_name = ${quoteSqlString(group.handler)}`]
      : []),
  ];
  const { rows } = (await context.query(
    `
      SELECT entry_id AS sample_id
      FROM sys_vqueue_entry_status
      WHERE ${conditions.join('\n        AND ')}
      LIMIT 1
    `.trim(),
    'invocations-v2/attention-sample',
  )) as { rows: GroupRow[] };
  return stringValue(rows[0]?.sample_id);
}

async function querySampleIds(context: QueryContext, groups: Group[]) {
  const recent = await queryRecentSamples(context);
  return Promise.all(
    groups.map(
      (group) =>
        recent.get(groupKey(group.status, group.service, group.handler)) ??
        queryAnySample(context, group),
    ),
  );
}

function parseError(row: EventRow): AttentionError | undefined {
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
  const at = new Date(String(row.appended_at ?? ''));
  return {
    message,
    invocationId,
    ...(Number.isFinite(code) && { code }),
    ...(Number.isFinite(at.getTime()) && { at: at.toISOString() }),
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
  )) as { rows: EventRow[] };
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
  )) as { rows: EventRow[] };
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

async function queryGroupErrors(context: QueryContext, groups: Group[]) {
  if (groups.length === 0) return [];
  const sampleIds = await querySampleIds(context, groups);
  const errors = await queryLatestErrors(
    context,
    sampleIds.flatMap((id) => id ?? []),
  );
  return sampleIds.map((id) => (id ? errors.get(id) : undefined));
}

export async function attentionInvocationsV2(
  this: QueryContext,
): Promise<Response> {
  const startedAt = Date.now();
  const { rows } = await queryCounts(this);
  const groups = rows
    .flatMap((row): Group[] => {
      const service = stringValue(row.service_name);
      const status = stringValue(row.status);
      const count = countValue(row.count);
      if (!service || !status || count <= 0) return [];
      const handler = stringValue(row.handler);
      return [
        {
          kind: status === 'paused' ? 'paused' : 'retrying',
          service,
          ...(handler && { handler }),
          count,
          status,
        },
      ];
    })
    .sort(
      (a, b) =>
        b.count - a.count ||
        a.service.localeCompare(b.service) ||
        (a.handler ?? '').localeCompare(b.handler ?? ''),
    );
  const errors = await queryGroupErrors(
    this,
    groups.slice(0, ERROR_SAMPLES),
  ).catch(() => []);
  const queryDurationMs = Date.now() - startedAt;

  return Response.json({
    groups: groups.map(({ status: _status, ...group }, index) => {
      const error = errors[index];
      return error ? { ...group, error } : group;
    }),
    queryDurationMs,
  });
}
