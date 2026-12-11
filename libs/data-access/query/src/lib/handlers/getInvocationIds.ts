import {
  TERMINAL_INVOCATION_STATUSES,
  type components,
  type FilterItem,
} from '@restate/data-access-admin-api-spec';
import { isInvocationId, type QueryContext } from './shared.js';
import { selectInvocationCandidatesV2 } from './invocationsV2/index.js';
import {
  normalizeInvocationStatusFilters,
  type InvocationListCursorV2,
} from './invocationsV2/shared.js';

const DEFAULT_PAGE_SIZE = 1000;

type GetInvocationIdsOptions = {
  filters: FilterItem[];
  pageSize?: number;
  after?: InvocationListCursorV2;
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
  { filters, pageSize = DEFAULT_PAGE_SIZE, after }: GetInvocationIdsOptions,
) {
  if (pageSize <= 0) {
    return { invocationIds: [], hasMore: false, next: undefined };
  }

  const data = await selectInvocationCandidatesV2(this, {
    filters: normalizeInvocationStatusFilters(filters).map(
      toInvocationV2Filter,
    ) as components['schemas']['InvocationV2FilterItem'][],
    sort: { field: 'created_at', order: 'ASC' },
    mode: { type: 'exact' },
    after,
    includeInvocationDetails: true,
    limit: pageSize,
  });
  if ('error' in data) {
    throw new Error(data.error);
  }
  const rows = data.rows.slice(0, Math.min(pageSize, data.limit));
  const isCut = data.rows.length > rows.length;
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
      isCut || data.rows.length >= data.limit || data.partial !== undefined,
    next,
  };
}
