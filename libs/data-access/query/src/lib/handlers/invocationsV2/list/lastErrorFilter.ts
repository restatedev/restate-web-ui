import {
  getLastErrorKind,
  isLastErrorKind,
  type LastErrorKind,
} from '@restate/data-access-admin-api-spec';
import type { QueryContext } from '../../shared.js';
import { vqueueEntriesTable } from '../../vqueue.js';
import { INVOCATIONS_V2_LIMIT, type InvocationFilterV2 } from '../shared.js';
import { lastFailureQuery } from './enrichInvocationLastFailure.js';
import { vqueueFilterClauses } from './vqueueFilters.js';

export const HELD_UP_LAST_ERROR_LIMIT = 2_000;
const RESOLVED_LAST_ERROR_TTL_MS = 5_000;

export function heldUpEntriesQuery(
  features: ReadonlySet<string>,
  filters: InvocationFilterV2[] = [],
) {
  const { table } = vqueueEntriesTable(features);
  const clauses = vqueueFilterClauses(filters, table, 'v', features);
  return `SELECT v.entry_id FROM ${table} v WHERE v.stage IN ('inbox', 'paused') AND (v.stage = 'paused' OR v.status = 'backing-off')${clauses.map((clause) => ` AND ${clause}`).join('')} LIMIT ${HELD_UP_LAST_ERROR_LIMIT}`;
}

export type ResolvedLastErrorFilters<Filter extends InvocationFilterV2> =
  | {
      filters: Filter[];
      isPartial: boolean;
    }
  | { error: string };

type HeldUpKinds = {
  idsByKind: Map<LastErrorKind, string[]>;
  isCapped: boolean;
};

const resolved = new Map<
  string,
  { promise: Promise<HeldUpKinds>; expiresAt: number }
>();

export function clearResolvedLastErrors() {
  resolved.clear();
}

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

async function queryHeldUpKinds(
  context: QueryContext,
  populationQuery: string,
): Promise<HeldUpKinds> {
  const population = await context.query(
    populationQuery,
    'invocations-v2/last-error-held-up',
  );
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
  const idsByKind = new Map<LastErrorKind, string[]>();
  for (const row of failures.rows as {
    id?: unknown;
    error_code?: unknown;
    related_command_type?: unknown;
  }[]) {
    const kind = getLastErrorKind({
      errorCode: row.error_code ? String(row.error_code) : undefined,
      relatedCommandType: row.related_command_type
        ? String(row.related_command_type)
        : undefined,
    });
    if (!kind || !row.id) continue;
    idsByKind.set(kind, [...(idsByKind.get(kind) ?? []), String(row.id)]);
  }
  return {
    idsByKind,
    isCapped: ids.length >= HELD_UP_LAST_ERROR_LIMIT,
  };
}

function heldUpKinds(context: QueryContext, populationQuery: string) {
  const now = Date.now();
  for (const [key, entry] of resolved) {
    if (entry.expiresAt <= now) resolved.delete(key);
  }
  const key = `${context.baseUrl}\n${populationQuery}`;
  const cached = resolved.get(key);
  if (cached) {
    return cached.promise.catch((error: unknown) => {
      if ((error as { name?: unknown } | null)?.name === 'AbortError') {
        return queryHeldUpKinds(context, populationQuery);
      }
      throw error;
    });
  }
  const promise = queryHeldUpKinds(context, populationQuery);
  resolved.set(key, {
    promise,
    expiresAt: now + RESOLVED_LAST_ERROR_TTL_MS,
  });
  promise.catch(() => resolved.delete(key));
  return promise;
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
  const { idsByKind, isCapped } =
    kinds.length > 0
      ? await heldUpKinds(
          context,
          heldUpEntriesQuery(context.features, otherFilters),
        )
      : { idsByKind: new Map<LastErrorKind, string[]>(), isCapped: false };
  const matchingIds = kinds.flatMap((kind) => idsByKind.get(kind) ?? []);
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
    isPartial: isCapped || matchingIds.length > shownIds.length,
  };
}
