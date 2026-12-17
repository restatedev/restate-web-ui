import {
  TERMINAL_INVOCATION_STATUSES,
  type FilterItem,
} from '@restate/data-access-admin-api-spec';
import { isInvocationId, type QueryContext } from './shared.js';
import { selectInvocationCandidatesV2 } from './invocationsV2/selectInvocationCandidatesV2.js';
import { isInvocationListFieldAvailableOnTable } from './invocationsV2/invocationListFields.js';
import {
  rowsWithinCursor,
  sortRowsBySortValue,
} from './invocationsV2/list/invocationListCursor.js';
import { loadVqueueInvocationsByIds } from './invocationsV2/list/loadVqueueInvocationsByIds.js';
import {
  INVOCATIONS_V2_LIMIT,
  normalizeInvocationStatusFilters,
  type InvocationFilterV2,
  type InvocationListCursorV2,
} from './invocationsV2/shared.js';

const DEFAULT_PAGE_SIZE = 1000;

type GetInvocationIdsOptions = {
  filters: FilterItem[];
  pageSize?: number;
  after?: InvocationListCursorV2;
  order?: 'ASC' | 'DESC';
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

export function selectedIdBatches<T extends FilterItem>(filters: T[]) {
  const selected = filters.find(
    (filter) =>
      filter.field === 'id' &&
      'isActionImplicitFilter' in filter &&
      filter.isActionImplicitFilter,
  );
  if (selected?.type !== 'STRING_LIST') return undefined;
  if (selected.value.length <= INVOCATIONS_V2_LIMIT) return [filters];
  const ids = [...new Set(selected.value)];
  const groups: T[][] = [];
  for (let i = 0; i < ids.length; i += INVOCATIONS_V2_LIMIT) {
    const value = ids.slice(i, i + INVOCATIONS_V2_LIMIT);
    groups.push(
      filters.map((filter) =>
        filter === selected ? { ...selected, value } : filter,
      ),
    );
  }
  return groups;
}

export async function getInvocationIds(
  this: QueryContext,
  {
    filters,
    pageSize = DEFAULT_PAGE_SIZE,
    after,
    order = 'ASC',
  }: GetInvocationIdsOptions,
) {
  if (pageSize <= 0) {
    return { invocationIds: [], hasMore: false, next: undefined };
  }

  const v2Filters = normalizeInvocationStatusFilters(filters).map(
    toInvocationV2Filter,
  ) as InvocationFilterV2[];
  const sort = { field: 'created_at', order } as const;
  const data = await selectInvocationCandidatesV2(this, {
    filters: v2Filters,
    sort,
    mode: { type: 'exact' },
    after,
    includeInvocationDetails: true,
    limit: pageSize,
  });
  if ('error' in data) {
    throw new Error(data.error);
  }
  const hasIdFilter = v2Filters.some(({ field }) => field === 'id');
  let candidates = data.rows;
  if (hasIdFilter) {
    const requiresVqueueEntry = v2Filters.some(
      ({ field }) =>
        !isInvocationListFieldAvailableOnTable(field, 'sys_invocation'),
    );
    const loaded = await loadVqueueInvocationsByIds(
      this,
      candidates
        .filter(({ id }) => isInvocationId(id))
        .map(({ id }) => ({ id, requiresVqueueEntry })),
      v2Filters,
      data.statusSelection,
      sort,
      new Date().toISOString(),
    );
    const matches = after
      ? rowsWithinCursor(loaded.rows, loaded.sortValues, sort.order, after)
      : loaded.rows;
    candidates = sortRowsBySortValue(
      matches,
      loaded.sortValues,
      sort.order,
    ).map(({ id }) => ({ id, created_at: loaded.sortValues.get(id) }));
  }
  const rows = candidates.slice(0, Math.min(pageSize, data.limit));
  const isCut = candidates.length > rows.length;
  const nextValue =
    (isCut ? undefined : data.readUpTo) ?? rows.at(-1)?.created_at;
  const isAtNext = (value = '') =>
    Date.parse(value) === Date.parse(nextValue ?? '');
  if (
    data.partial &&
    rows.length === 0 &&
    (!nextValue || isAtNext(after?.value))
  ) {
    throw new Error('Unable to continue partial batch invocation selection');
  }

  const invocationIds = rows.map(({ id }) => id).filter(isInvocationId);
  const next = nextValue
    ? {
        value: nextValue,
        ids: [
          ...(isAtNext(after?.value) ? (after?.ids ?? []) : []),
          ...rows.filter((row) => isAtNext(row.created_at)).map(({ id }) => id),
        ],
      }
    : undefined;

  return {
    invocationIds,
    hasMore:
      isCut ||
      (!hasIdFilter && candidates.length >= data.limit) ||
      data.partial !== undefined,
    next,
  };
}
