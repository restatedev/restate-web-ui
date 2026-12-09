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
  ordered = false,
) {
  const { table } = vqueueEntriesTable(features);
  const clauses = vqueueFilterClauses(filters, table, 'v', features);
  return `SELECT v.entry_id, v.created_at FROM ${table} v WHERE v.stage IN ('inbox', 'paused') AND (v.stage = 'paused' OR v.status = 'backing-off')${clauses.map((clause) => ` AND ${clause}`).join('')}${ordered ? ' ORDER BY v.created_at' : ''} LIMIT ${HELD_UP_LAST_ERROR_LIMIT}`;
}

export type ResolvedLastErrorFilters<Filter extends InvocationFilterV2> =
  | {
      filters: Filter[];
      isPartial: boolean;
      lastCreatedAt?: string;
    }
  | { error: string };

type HeldUpEntry = { id: string; kind: LastErrorKind; createdAt?: string };

type HeldUpKinds = {
  entries: HeldUpEntry[];
  isCapped: boolean;
  lastCreatedAt?: string;
};

function createdAtTime(createdAt?: string) {
  const time = createdAt ? Date.parse(createdAt) : NaN;
  return Number.isNaN(time) ? Infinity : time;
}

function takeOldest(entries: HeldUpEntry[], limit: number) {
  if (entries.length <= limit) return entries;
  const boundary = createdAtTime(entries[limit]?.createdAt);
  let end = limit;
  while (end > 0 && createdAtTime(entries[end - 1]?.createdAt) === boundary) {
    end -= 1;
  }
  return entries.slice(0, end > 0 ? end : limit);
}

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
  const createdAtById = new Map<string, string | undefined>();
  for (const row of population.rows as {
    entry_id?: unknown;
    created_at?: unknown;
  }[]) {
    if (!row.entry_id) continue;
    createdAtById.set(
      String(row.entry_id),
      row.created_at ? String(row.created_at) : undefined,
    );
  }
  const ids = [...createdAtById.keys()];
  const failures =
    ids.length > 0
      ? await context.query(
          lastFailureQuery(ids),
          'invocations-v2/last-failure',
        )
      : { rows: [] };
  const entries: HeldUpEntry[] = [];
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
    const id = String(row.id);
    entries.push({ id, kind, createdAt: createdAtById.get(id) });
  }
  return {
    entries: entries.sort(
      (a, b) => createdAtTime(a.createdAt) - createdAtTime(b.createdAt),
    ),
    isCapped: ids.length >= HELD_UP_LAST_ERROR_LIMIT,
    lastCreatedAt: [...createdAtById.values()].at(-1),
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
  { ordered = false }: { ordered?: boolean } = {},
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
  const heldUp: HeldUpKinds =
    kinds.length > 0
      ? await heldUpKinds(
          context,
          heldUpEntriesQuery(context.features, otherFilters, ordered),
        )
      : { entries: [], isCapped: false };
  const matching = heldUp.entries.filter(({ kind }) => kinds.includes(kind));
  const shown = takeOldest(matching, INVOCATIONS_V2_LIMIT);
  const isPartial = heldUp.isCapped || matching.length > shown.length;

  return {
    filters: [
      ...otherFilters,
      {
        field: 'id',
        type: 'STRING_LIST',
        operation: 'IN',
        value: shown.map(({ id }) => id),
      } as Filter,
    ],
    isPartial,
    lastCreatedAt: !isPartial
      ? undefined
      : matching.length > shown.length
        ? shown.at(-1)?.createdAt
        : heldUp.lastCreatedAt,
  };
}
