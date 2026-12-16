import type { components } from '@restate/data-access-admin-api-spec';
import {
  hasSupportedOperation,
  KEY_FILTER_OPERATIONS,
  readStateFilters,
  scopeFilterSchema,
  setStateFilters,
  stateFilterParam,
  stateFilterSchema,
  toIdentityFilterItems,
  toStateFilterItems,
} from '@restate/features-state-object-route';
import {
  QueryClause,
  readFilterClauses,
  type QueryClauseSchema,
  type QueryClauseType,
  writeFilterClauses,
} from '@restate/ui-filter-builder';
import { STATUS_QUERY_PARAM } from './virtual-objects.search';

type VirtualObjectInstanceFilterItem =
  components['schemas']['VirtualObjectInstanceFilterItem'];
type VirtualObjectIdentity = components['schemas']['VirtualObjectIdentity'];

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

export function writeVirtualObjectFilters(
  searchParams: URLSearchParams,
  clauses: QueryClause<QueryClauseType>[],
) {
  const status = searchParams.get(STATUS_QUERY_PARAM);
  const next = writeFilterClauses(
    searchParams,
    clauses.filter(({ type }) => type !== 'KEY_VALUE'),
  );
  setStateFilters(next, clauses);
  if (status) next.set(STATUS_QUERY_PARAM, status);
  next.delete('q');
  return next;
}

export function toVirtualObjectFilters(
  clauses: QueryClause<QueryClauseType>[],
) {
  return {
    filters: toIdentityFilterItems<VirtualObjectInstanceFilterItem>(clauses),
    stateFilters: toStateFilterItems(clauses),
  };
}

function getFilterValue(
  filters: VirtualObjectInstanceFilterItem[],
  field: VirtualObjectInstanceFilterItem['field'],
  operations: VirtualObjectInstanceFilterItem['operation'][],
) {
  return filters.find(
    (filter) => filter.field === field && operations.includes(filter.operation),
  )?.value;
}

export function preferFilteredScope(
  objects: VirtualObjectIdentity[],
  filters: VirtualObjectInstanceFilterItem[],
) {
  const scope = getFilterValue(filters, 'scope', ['EQUALS']);
  const inScope = objects.filter((object) => object.scope === scope);
  return scope && inScope.length > 0 ? inScope : objects;
}

export function getFilteredObject(
  services: string[],
  filters: VirtualObjectInstanceFilterItem[],
): VirtualObjectIdentity | undefined {
  const [service, ...others] = services;
  const key = getFilterValue(filters, 'key', ['EQUALS', 'CONTAINS']);
  const scope = getFilterValue(filters, 'scope', ['EQUALS']);
  return service && others.length === 0 && key
    ? { service, key, ...(scope ? { scope } : {}) }
    : undefined;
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
  const supported = writeVirtualObjectFilters(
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
