import type { components } from '@restate/data-access-admin-api-spec';
import {
  type QueryClause,
  type QueryClauseType,
  writeFilterClauses,
} from '@restate/ui-filter-builder';
import { STATUS_QUERY_PARAM } from './objectListNav';
import { setStateFilters } from './stateFilters';

type ObjectIdentity = components['schemas']['VirtualObjectIdentity'];
interface IdentityFilter {
  field: string;
  operation: string;
  value?: string;
}

export function writeObjectFilters(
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

export function clearObjectFilters(searchParams: URLSearchParams) {
  const next = writeObjectFilters(searchParams, []);
  next.delete(STATUS_QUERY_PARAM);
  return next;
}

function getFilterValue(
  filters: IdentityFilter[],
  field: string,
  operations: string[],
) {
  return filters.find(
    (filter) => filter.field === field && operations.includes(filter.operation),
  )?.value;
}

export function getScopeFilters<Filter extends IdentityFilter>(
  filters: Filter[],
) {
  return filters.filter(({ field }) => field === 'scope');
}

export function getFilteredObject(
  services: string[],
  filters: IdentityFilter[],
  keyField: 'key' | 'id' = 'key',
): ObjectIdentity | undefined {
  const [service, ...others] = services;
  const key = getFilterValue(filters, keyField, ['EQUALS', 'CONTAINS']);
  const [scopeFilter, ...otherScopes] = getScopeFilters(filters);
  if (
    otherScopes.length > 0 ||
    (scopeFilter &&
      scopeFilter.operation !== 'EQUALS' &&
      scopeFilter.operation !== 'IS NULL')
  ) {
    return undefined;
  }
  const scope =
    scopeFilter?.operation === 'EQUALS' ? scopeFilter.value : undefined;
  return service && others.length === 0 && key
    ? { service, key, ...(scope ? { scope } : {}) }
    : undefined;
}
