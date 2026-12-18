import type { components } from '@restate/data-access-admin-api-spec';
import {
  hasSupportedOperation,
  KEY_FILTER_OPERATIONS,
  readStateFilters,
  scopeFilterSchema,
  stateFilterParam,
  stateFilterSchema,
  toIdentityFilterItems,
  toStateFilterItems,
  writeObjectFilters,
} from '@restate/features-state-object-route';
import {
  QueryClause,
  readFilterClauses,
  type QueryClauseSchema,
  type QueryClauseType,
} from '@restate/ui-filter-builder';

type VirtualObjectInstanceFilterItem =
  components['schemas']['VirtualObjectInstanceFilterItem'];

const STATE_SECTION_PARAMS: Record<string, string> = {
  sysFilter_service_key: 'filter_key',
  sysFilter_scope: 'filter_scope',
};

const keyFilterSchema = {
  id: 'key',
  label: 'Key',
  operations: KEY_FILTER_OPERATIONS,
  type: 'STRING',
} satisfies QueryClauseSchema<'STRING'>;

const IDENTITY_FILTER_SCHEMA = [
  keyFilterSchema,
  scopeFilterSchema,
] satisfies QueryClauseSchema<QueryClauseType>[];

export const VIRTUAL_OBJECT_FILTER_SCHEMA = [
  ...IDENTITY_FILTER_SCHEMA,
  stateFilterSchema,
] satisfies QueryClauseSchema<QueryClauseType>[];

export function createVirtualObjectKeyFilter(input: string) {
  const value = input.trim();
  return value
    ? new QueryClause<QueryClauseType>(keyFilterSchema, {
        operation: 'CONTAINS',
        value,
      })
    : undefined;
}

export function readVirtualObjectFilters(searchParams: URLSearchParams) {
  const clauses: QueryClause<QueryClauseType>[] = [
    ...readFilterClauses(searchParams, IDENTITY_FILTER_SCHEMA),
    ...readStateFilters(searchParams),
  ];
  if (clauses.length > 0) return clauses;
  const legacyFilter = createVirtualObjectKeyFilter(
    searchParams.get('q') ?? '',
  );
  return legacyFilter ? [legacyFilter] : [];
}

export function toVirtualObjectFilters(
  clauses: QueryClause<QueryClauseType>[],
) {
  return {
    filters: toIdentityFilterItems<VirtualObjectInstanceFilterItem>(clauses),
    stateFilters: toStateFilterItems(clauses),
  };
}

export function fromStateSectionSearch(
  searchParams: URLSearchParams,
  keyParam: 'filter_key' | 'filter_id' = 'filter_key',
) {
  const params = new URLSearchParams();
  for (const [param, value] of searchParams) {
    const identityParam = STATE_SECTION_PARAMS[param];
    if (identityParam) {
      params.set(identityParam, value);
    } else if (param.startsWith('filter_')) {
      params.set(stateFilterParam(param.slice('filter_'.length)), value);
    }
  }
  const supported = writeObjectFilters(
    new URLSearchParams(),
    readVirtualObjectFilters(params).filter(hasSupportedOperation),
  );
  return new URLSearchParams(
    Array.from(supported, ([param, value]) => [
      param === 'filter_key' ? keyParam : param,
      value,
    ]),
  );
}
