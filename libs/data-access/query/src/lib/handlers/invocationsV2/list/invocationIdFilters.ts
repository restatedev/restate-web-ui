import type { QueryContext } from '../../shared.js';
import { isInvocationListFieldAvailableOnTable } from '../invocationListFields.js';
import type { InvocationFilterV2 } from '../shared.js';
import { queryVqueueEntryStatusRowsByIds } from './queryVqueueEntryStatusRowsByIds.js';

export function invocationIdsFromFilters(filters: InvocationFilterV2[]) {
  const idFilters = filters.filter((filter) => filter.field === 'id');
  if (idFilters.length === 0) return undefined;

  const values = idFilters.map((filter) =>
    filter.type === 'STRING_LIST'
      ? filter.value
      : filter.type === 'STRING' && typeof filter.value === 'string'
        ? [filter.value]
        : [],
  );
  const additionalFilters = values.slice(1).map((ids) => new Set(ids));
  return [...new Set(values[0] ?? [])].filter((id) =>
    additionalFilters.every((ids) => ids.has(id)),
  );
}

function isEntryOnlyFilter(
  { field }: InvocationFilterV2,
  features: ReadonlySet<string>,
) {
  return (
    field !== 'stage' &&
    !isInvocationListFieldAvailableOnTable(
      field,
      'sys_invocation_status',
      features,
    )
  );
}

export async function invocationIdsMatchingEntryFilters(
  context: QueryContext,
  filters: InvocationFilterV2[],
) {
  const ids = invocationIdsFromFilters(filters);
  const entryFilters = filters.filter((filter) =>
    isEntryOnlyFilter(filter, context.features),
  );
  if (!ids || ids.length === 0 || entryFilters.length === 0) return ids;
  const { rows } = await queryVqueueEntryStatusRowsByIds(
    context,
    ids,
    entryFilters,
  );
  const matchingIds = new Set(
    (rows as Array<{ entry_id?: string }>).map(({ entry_id }) => entry_id),
  );
  return ids.filter((id) => matchingIds.has(id));
}

export async function withIdsMatchingEntryFilters(
  context: QueryContext,
  filters: InvocationFilterV2[],
): Promise<InvocationFilterV2[]> {
  if (!filters.some((filter) => isEntryOnlyFilter(filter, context.features))) {
    return filters;
  }
  const ids = await invocationIdsMatchingEntryFilters(context, filters);
  if (!ids) return filters;
  return [
    { field: 'id', type: 'STRING_LIST', operation: 'IN', value: ids },
    ...filters.filter(
      (filter) =>
        filter.field !== 'id' && !isEntryOnlyFilter(filter, context.features),
    ),
  ];
}
