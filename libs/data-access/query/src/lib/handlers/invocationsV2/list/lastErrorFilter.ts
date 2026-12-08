import {
  getLastErrorKind,
  isLastErrorKind,
  type LastErrorKind,
} from '@restate/data-access-admin-api-spec';
import type { QueryContext } from '../../shared.js';
import { vqueueEntriesTable } from '../../vqueue.js';
import { INVOCATIONS_V2_LIMIT, type InvocationFilterV2 } from '../shared.js';
import { lastFailureQuery } from './enrichInvocationLastFailure.js';

export const HELD_UP_LAST_ERROR_LIMIT = 2_000;

export function heldUpEntriesQuery(features: ReadonlySet<string>) {
  return `SELECT entry_id FROM ${vqueueEntriesTable(features).table} WHERE stage IN ('inbox', 'paused') AND status IN ('backing-off', 'paused') LIMIT ${HELD_UP_LAST_ERROR_LIMIT}`;
}

export type ResolvedLastErrorFilters<Filter extends InvocationFilterV2> =
  | {
      filters: Filter[];
      isPartial: boolean;
    }
  | { error: string };

function lastErrorKinds(
  filters: InvocationFilterV2[],
): LastErrorKind[] | { error: string } {
  let kinds: LastErrorKind[] | undefined;
  for (const filter of filters) {
    if (filter.type !== 'STRING_LIST' || filter.operation !== 'IN') {
      return { error: 'last_error supports only STRING_LIST IN filters' };
    }
    const invalid = filter.value.find((value) => !isLastErrorKind(value));
    if (invalid !== undefined) {
      return { error: `Unknown last error kind: ${String(invalid)}` };
    }
    const values = filter.value as LastErrorKind[];
    kinds = kinds ? kinds.filter((kind) => values.includes(kind)) : values;
  }
  return kinds ?? [];
}

export async function resolveLastErrorFilters<
  Filter extends InvocationFilterV2,
>(
  context: QueryContext,
  filters: Filter[],
): Promise<ResolvedLastErrorFilters<Filter>> {
  const lastErrorFilters = filters.filter(
    (filter) => filter.field === 'last_error',
  );
  if (lastErrorFilters.length === 0) {
    return { filters, isPartial: false };
  }
  const kinds = lastErrorKinds(lastErrorFilters);
  if ('error' in kinds) return kinds;

  const otherFilters = filters.filter(
    (filter) => filter.field !== 'last_error',
  );
  const population =
    kinds.length > 0
      ? await context.query(
          heldUpEntriesQuery(context.features),
          'invocations-v2/last-error-held-up',
        )
      : { rows: [] };
  const ids = [
    ...new Set(
      (population.rows as { entry_id?: unknown }[]).flatMap((row) =>
        row.entry_id ? [String(row.entry_id)] : [],
      ),
    ),
  ];
  const failures =
    ids.length > 0
      ? await context.query(
          lastFailureQuery(ids),
          'invocations-v2/last-failure',
        )
      : { rows: [] };
  const matchingIds = (
    failures.rows as {
      id?: unknown;
      error_code?: unknown;
      related_command_type?: unknown;
    }[]
  ).flatMap((row) => {
    const kind = getLastErrorKind({
      errorCode: row.error_code ? String(row.error_code) : undefined,
      relatedCommandType: row.related_command_type
        ? String(row.related_command_type)
        : undefined,
    });
    return kind && kinds.includes(kind) && row.id ? [String(row.id)] : [];
  });
  const shownIds = matchingIds.slice(0, INVOCATIONS_V2_LIMIT);

  return {
    filters: [
      ...otherFilters,
      {
        field: 'id',
        type: 'STRING_LIST',
        operation: 'IN',
        value: shownIds,
      } as Filter,
    ],
    isPartial:
      ids.length >= HELD_UP_LAST_ERROR_LIMIT ||
      matchingIds.length > shownIds.length,
  };
}
