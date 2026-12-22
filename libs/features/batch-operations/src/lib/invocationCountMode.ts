import type { FilterItem } from '@restate/data-access-admin-api-spec';

const SAMPLE_SIZE = 1_000_000;

function isPinnedToOneValue(filters: FilterItem[], field: string) {
  return filters.some(
    (filter) =>
      filter.field === field &&
      ((filter.type === 'STRING' && filter.operation === 'EQUALS') ||
        (filter.type === 'STRING_LIST' &&
          filter.operation === 'IN' &&
          filter.value.length === 1)),
  );
}

export function invocationCountMode(filters: FilterItem[]) {
  const readsFewInvocations =
    filters.some(({ field }) => field === 'id') ||
    isPinnedToOneValue(filters, 'vqueue_id') ||
    (isPinnedToOneValue(filters, 'target_service_name') &&
      isPinnedToOneValue(filters, 'target_service_key'));
  return readsFewInvocations
    ? ({ type: 'exact' } as const)
    : ({ type: 'sampled', sampleSize: SAMPLE_SIZE } as const);
}
