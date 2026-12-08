import {
  TERMINAL_INVOCATION_STATUSES,
  type components,
  type FilterItem,
} from '@restate/data-access-admin-api-spec';
import { isInvocationId, type QueryContext } from './shared.js';
import { selectInvocationCandidatesV2 } from './invocationsV2/index.js';
import { normalizeInvocationStatusFilters } from './invocationsV2/shared.js';
import { resolveLastErrorFilters } from './invocationsV2/list/lastErrorFilter.js';
import { loadVqueueInvocationsByIds } from './invocationsV2/list/loadVqueueInvocationsByIds.js';
import { sortRowsBySortValue } from './invocationsV2/list/invocationListCursor.js';

const DEFAULT_PAGE_SIZE = 1000;

type GetInvocationIdsOptions = {
  filters: FilterItem[];
  pageSize?: number;
  createdAfter?: string;
};

function toInvocationV2Filter(filter: FilterItem): FilterItem {
  if (filter.field !== 'status') return filter;
  const values =
    filter.type === 'STRING_LIST'
      ? filter.value
      : filter.type === 'STRING' && filter.value !== undefined
        ? [filter.value]
        : [];
  if (!values.includes('completed')) return filter;
  const operation =
    filter.operation === 'EQUALS' || filter.operation === 'IN'
      ? 'IN'
      : filter.operation === 'NOT_EQUALS' || filter.operation === 'NOT_IN'
        ? 'NOT_IN'
        : undefined;
  if (!operation) return filter;
  return {
    ...filter,
    type: 'STRING_LIST',
    operation,
    value: values.flatMap((value) =>
      value === 'completed' ? TERMINAL_INVOCATION_STATUSES : value,
    ),
  };
}

export async function getInvocationIds(
  this: QueryContext,
  {
    filters,
    pageSize = DEFAULT_PAGE_SIZE,
    createdAfter,
  }: GetInvocationIdsOptions,
) {
  const createdAfterFilter: FilterItem[] = createdAfter
    ? [
        {
          field: 'created_at',
          type: 'DATE',
          operation: 'AFTER',
          value: createdAfter,
        },
      ]
    : [];

  if (pageSize <= 0) {
    return { invocationIds: [], hasMore: false, lastCreatedAt: undefined };
  }
  const requestedFilters = [
    ...normalizeInvocationStatusFilters(filters).map(toInvocationV2Filter),
    ...createdAfterFilter,
  ] as components['schemas']['InvocationV2FilterItem'][];
  const lastError = await resolveLastErrorFilters(this, requestedFilters, {
    ordered: true,
  });
  if ('error' in lastError) {
    throw new Error(lastError.error);
  }
  const allFilters = lastError.filters;

  const sort = { field: 'created_at', order: 'ASC' } as const;
  const data = await selectInvocationCandidatesV2(this, {
    filters: allFilters,
    sort,
    mode: { type: 'exact' },
    includeInvocationDetails: true,
    limit: pageSize,
  });
  if ('error' in data) {
    throw new Error(data.error);
  }
  if (requestedFilters.some(({ field }) => field === 'last_error')) {
    const loaded = await loadVqueueInvocationsByIds(
      this,
      data.rows,
      allFilters,
      data.statusSelection,
      sort,
      new Date().toISOString(),
    );
    const changed = new Set(loaded.statusChangedInvocationIds);
    const matching = sortRowsBySortValue(
      loaded.rows,
      loaded.sortValues,
      'ASC',
    ).flatMap((row) =>
      isInvocationId(row.id) && !changed.has(row.id) && 'created_at' in row
        ? [{ id: row.id, created_at: row.created_at }]
        : [],
    );
    return {
      invocationIds: matching.map(({ id }) => id),
      hasMore: lastError.isPartial,
      lastCreatedAt: lastError.lastCreatedAt ?? matching.at(-1)?.created_at,
    };
  }
  const rows = data.rows.slice(0, Math.min(pageSize, data.limit));
  if (data.partial && rows.length === 0) {
    throw new Error('Unable to continue partial batch invocation selection');
  }

  const invocationIds = rows.map(({ id }) => id).filter(isInvocationId);
  const lastCreatedAt = rows.at(-1)?.created_at;

  return {
    invocationIds,
    hasMore:
      data.rows.length > rows.length ||
      data.rows.length >= data.limit ||
      data.partial !== undefined,
    lastCreatedAt,
  };
}
