import type { FilterItem } from '@restate/data-access-admin-api-spec';
import {
  QueryClause,
  type QueryClauseSchema,
  type QueryClauseType,
} from '@restate/ui-filter-builder';

const STATE_FILTER_PREFIX = 'filter_state.';

export const stateFilterSchema = {
  id: 'state-key',
  label: 'State key',
  operations: [
    { value: 'EQUALS', label: 'is' },
    { value: 'NOT_EQUALS', label: 'is not' },
    { value: 'CONTAINS', label: 'contains' },
    { value: 'NOT_CONTAINS', label: 'does not contain' },
  ],
  type: 'KEY_VALUE',
} satisfies QueryClauseSchema<'KEY_VALUE'>;

export function stateFilterParam(stateKey: string) {
  return `${STATE_FILTER_PREFIX}${stateKey}`;
}

export function createStateFilter(
  stateKey: string,
  value: QueryClause<QueryClauseType>['value'],
) {
  return new QueryClause<QueryClauseType>(
    { ...stateFilterSchema, id: `${stateFilterSchema.id}:${stateKey}` },
    { ...value, fieldValue: stateKey },
  );
}

export function withStateValueFilter(
  clauses: QueryClause<QueryClauseType>[],
  stateKey: string,
  value: string,
) {
  return [
    ...clauses.filter(
      ({ type, fieldValue }) => type !== 'KEY_VALUE' || fieldValue !== stateKey,
    ),
    createStateFilter(stateKey, { operation: 'EQUALS', value }),
  ];
}

export function readStateFilters(searchParams: URLSearchParams) {
  return Array.from(searchParams).flatMap(([param, value]) => {
    const stateKey = param.slice(STATE_FILTER_PREFIX.length);
    return param.startsWith(STATE_FILTER_PREFIX) && stateKey
      ? [
          createStateFilter(
            stateKey,
            QueryClause.fromJSON(stateFilterSchema, value).value,
          ),
        ]
      : [];
  });
}

export function setStateFilters(
  searchParams: URLSearchParams,
  clauses: QueryClause<QueryClauseType>[],
) {
  for (const clause of clauses) {
    if (clause.type === 'KEY_VALUE' && clause.isValid) {
      searchParams.set(stateFilterParam(clause.fieldValue), String(clause));
    }
  }
}

export function toStateFilterItems(clauses: QueryClause<QueryClauseType>[]) {
  return clauses.flatMap((clause) => {
    const { operation, value } = clause.value;
    return clause.type === 'KEY_VALUE' &&
      clause.isValid &&
      typeof value === 'string' &&
      stateFilterSchema.operations.some(
        (candidate) => candidate.value === operation,
      )
      ? [
          {
            field: clause.fieldValue,
            type: 'STRING',
            operation,
            value,
          } as FilterItem,
        ]
      : [];
  });
}
