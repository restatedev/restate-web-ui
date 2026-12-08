import type { components } from '@restate/data-access-admin-api-spec';
import type { QueryContext } from '../../shared.js';
import { sqlStringList } from '../shared.js';

type ListRow =
  components['schemas']['ListInvocationsV2Response']['rows'][number];
type InvocationRow = components['schemas']['InvocationV2'];

interface LastFailureRow {
  id?: unknown;
  error_code?: unknown;
  related_command_index?: unknown;
  related_command_name?: unknown;
  related_command_type?: unknown;
}

function stringValue(value: unknown): string | undefined {
  return value === null || value === undefined || value === ''
    ? undefined
    : String(value);
}

function numberValue(value: unknown): number | undefined {
  if (value === null || value === undefined) return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

export function lastFailureQuery(ids: string[]) {
  const last = (fn: string, field: string) =>
    `last_value(CASE WHEN event_type = 'Paused' THEN ${fn}(event_json, 'last_failure', '${field}') ELSE ${fn}(event_json, '${field}') END ORDER BY appended_at)`;
  return `SELECT
  id,
  ${last('json_get_str', 'restate_doc_error_code')} AS error_code,
  ${last('json_get_int', 'related_command_index')} AS related_command_index,
  ${last('json_get_str', 'related_command_name')} AS related_command_name,
  ${last('json_get_str', 'related_command_type')} AS related_command_type
FROM sys_journal_events
WHERE id IN (${sqlStringList(ids)}) AND event_type IN ('TransientError', 'Paused')
GROUP BY id`;
}

function isInvocationRow(row: ListRow): row is InvocationRow {
  return !('kind' in row);
}

function needsLastFailure(row: ListRow): row is InvocationRow {
  return (
    isInvocationRow(row) &&
    (row.status === 'backing-off' ||
      row.status === 'paused' ||
      Boolean(row.isRetrying)) &&
    !row.last_failure_error_code
  );
}

type LastFailure = Pick<
  InvocationRow,
  | 'last_failure_error_code'
  | 'last_failure_related_command_index'
  | 'last_failure_related_command_name'
  | 'last_failure_related_command_type'
>;

export async function loadInvocationLastFailures(
  context: QueryContext,
  rows: ListRow[],
): Promise<Map<string, LastFailure>> {
  const ids = rows.filter(needsLastFailure).map((row) => row.id);
  if (ids.length === 0) return new Map();

  const result = await context
    .query(lastFailureQuery(ids), 'invocations-v2/last-failure')
    .catch(() => ({ rows: [] }));
  return new Map(
    (result.rows as LastFailureRow[]).flatMap((row) => {
      const id = stringValue(row.id);
      const errorCode = stringValue(row.error_code);
      return id && errorCode
        ? [
            [
              id,
              {
                last_failure_error_code: errorCode,
                last_failure_related_command_index: numberValue(
                  row.related_command_index,
                ),
                last_failure_related_command_name: stringValue(
                  row.related_command_name,
                ),
                last_failure_related_command_type: stringValue(
                  row.related_command_type,
                ),
              },
            ] as const,
          ]
        : [];
    }),
  );
}

export function withLastFailures(
  rows: ListRow[],
  lastFailures: Map<string, LastFailure>,
): ListRow[] {
  if (lastFailures.size === 0) return rows;
  return rows.map((row) => {
    const lastFailure = needsLastFailure(row)
      ? lastFailures.get(row.id)
      : undefined;
    return lastFailure ? { ...row, ...lastFailure } : row;
  });
}
