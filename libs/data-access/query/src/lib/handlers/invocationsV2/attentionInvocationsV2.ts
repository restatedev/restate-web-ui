import type { components } from '@restate/data-access-admin-api-spec';
import { quoteSqlString, type QueryContext } from '../shared.js';
import { columnAs, vqueueEntriesTable } from '../vqueue.js';
import { usesVqueueTargetColumns } from '../../uiFeatures.js';

type AttentionGroup = components['schemas']['AttentionInvocationsGroupV2'];
type AttentionError = components['schemas']['AttentionInvocationsErrorV2'];

type GroupRow = {
  service_name?: unknown;
  handler_name?: unknown;
  stage?: unknown;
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

const ERROR_SAMPLES = 10;

const PROBLEM_ENTRIES =
  "stage IN ('inbox', 'paused') AND (stage = 'paused' OR status = 'backing-off')";

function stringValue(value: unknown): string | undefined {
  return value === null || value === undefined || value === ''
    ? undefined
    : String(value);
}

function countValue(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function queryGroups(context: QueryContext) {
  const entries = vqueueEntriesTable(context.features);
  if (usesVqueueTargetColumns(context)) {
    return context.query(
      `
      SELECT
        target_service_name AS service_name,
        target_handler_name AS handler_name,
        stage,
        COUNT(1) AS count,
        MIN(entry_id) AS sample_id
      FROM ${entries.table}
      WHERE ${PROBLEM_ENTRIES}
      GROUP BY target_service_name, target_handler_name, stage
    `.trim(),
      'invocations-v2/attention-by-handler',
    ) as Promise<{ rows: GroupRow[] }>;
  }
  return context.query(
    `
      SELECT
        m.service_name,
        p.stage,
        SUM(p.count) AS count,
        MIN(p.sample_id) AS sample_id
      FROM (
        SELECT
          ${columnAs(entries.queueId, 'id')},
          stage,
          COUNT(1) AS count,
          MIN(entry_id) AS sample_id
        FROM ${entries.table}
        WHERE ${PROBLEM_ENTRIES}
        GROUP BY ${entries.queueId}, stage
      ) p
      JOIN sys_vqueue_meta m ON m.id = p.id
      GROUP BY m.service_name, p.stage
    `.trim(),
    'invocations-v2/attention-by-queue',
  ) as Promise<{ rows: GroupRow[] }>;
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

export async function attentionInvocationsV2(
  this: QueryContext,
): Promise<Response> {
  const startedAt = Date.now();
  const { rows } = await queryGroups(this);
  const groups = new Map<string, AttentionGroup & { sampleId?: string }>();
  for (const row of rows) {
    const service = stringValue(row.service_name);
    const count = countValue(row.count);
    if (!service || count <= 0) continue;
    const kind = row.stage === 'paused' ? 'paused' : 'retrying';
    const handler = stringValue(row.handler_name);
    const key = [kind, service, handler ?? ''].join('\x00');
    const sampleId = stringValue(row.sample_id);
    const existing = groups.get(key);
    if (existing) {
      existing.count += count;
      continue;
    }
    groups.set(key, {
      kind,
      service,
      ...(handler && { handler }),
      count,
      ...(sampleId && { sampleId }),
    });
  }
  const sorted = [...groups.values()].sort(
    (a, b) =>
      b.count - a.count ||
      a.service.localeCompare(b.service) ||
      (a.handler ?? '').localeCompare(b.handler ?? ''),
  );
  const sampleIds = sorted
    .slice(0, ERROR_SAMPLES)
    .flatMap(({ sampleId }) => (sampleId ? [sampleId] : []));
  const errors = await queryLatestErrors(this, sampleIds).catch(
    () => new Map<string, AttentionError>(),
  );
  const queryDurationMs = Date.now() - startedAt;

  return Response.json({
    groups: sorted.map(({ sampleId, ...group }) => {
      const error = sampleId ? errors.get(sampleId) : undefined;
      return error ? { ...group, error } : group;
    }),
    queryDurationMs,
  });
}
