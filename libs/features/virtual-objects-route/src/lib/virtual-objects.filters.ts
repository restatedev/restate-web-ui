import type { components } from '@restate/data-access-admin-api-spec';
import {
  readStateFilters,
  setStateFilters,
  stateFilterParam,
  stateFilterSchema,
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

const STATE_SECTION_PARAMS: Record<string, string> = {
  sysFilter_service_key: 'filter_key',
  sysFilter_scope: 'filter_scope',
};

const keyFilterSchema = {
  id: 'key',
  label: 'Key',
  operations: [
    { value: 'EQUALS', label: 'is' },
    { value: 'CONTAINS', label: 'contains' },
  ],
  type: 'STRING',
} satisfies QueryClauseSchema<'STRING'>;

const scopeFilterSchema = {
  id: 'scope',
  label: 'Scope',
  operations: [
    { value: 'EQUALS', label: 'is' },
    { value: 'CONTAINS', label: 'contains' },
  ],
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

function hasSupportedOperation(clause: QueryClause<QueryClauseType>) {
  return clause.operations.some(
    ({ value }) => value === clause.value.operation,
  );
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
    filters: clauses.flatMap((clause) => {
      const { operation, value } = clause.value;
      return clause.type !== 'KEY_VALUE' &&
        clause.isValid &&
        hasSupportedOperation(clause) &&
        typeof value === 'string'
        ? [
            {
              field: clause.id,
              type: 'STRING',
              operation,
              value,
            } as VirtualObjectInstanceFilterItem,
          ]
        : [];
    }),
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
