import type { components } from '@restate/data-access-admin-api-spec';
import {
  readStateFilters,
  setStateFilters,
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

type WorkflowRunFilterItem = components['schemas']['WorkflowRunFilterItem'];

const workflowIdFilterSchema = {
  id: 'id',
  label: 'Workflow ID',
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
  workflowIdFilterSchema,
  scopeFilterSchema,
] satisfies QueryClauseSchema<QueryClauseType>[];

export const WORKFLOW_FILTER_SCHEMA = [
  ...IDENTITY_FILTER_SCHEMA,
  stateFilterSchema,
] satisfies QueryClauseSchema<QueryClauseType>[];

export function createWorkflowIdFilter(input: string) {
  const value = input.trim();
  return value
    ? new QueryClause<QueryClauseType>(workflowIdFilterSchema, {
        operation: 'CONTAINS',
        value,
      })
    : undefined;
}

export function readWorkflowFilters(searchParams: URLSearchParams) {
  const clauses: QueryClause<QueryClauseType>[] = [
    ...readFilterClauses(searchParams, IDENTITY_FILTER_SCHEMA),
    ...readStateFilters(searchParams),
  ];
  if (clauses.length > 0) return clauses;
  const legacyFilter = createWorkflowIdFilter(searchParams.get('q') ?? '');
  return legacyFilter ? [legacyFilter] : [];
}

export function writeWorkflowFilters(
  searchParams: URLSearchParams,
  clauses: QueryClause<QueryClauseType>[],
) {
  const next = writeFilterClauses(
    searchParams,
    clauses.filter(({ type }) => type !== 'KEY_VALUE'),
  );
  setStateFilters(next, clauses);
  next.delete('q');
  return next;
}

export function toWorkflowFilters(clauses: QueryClause<QueryClauseType>[]) {
  return {
    filters: clauses.flatMap((clause) => {
      const { operation, value } = clause.value;
      return clause.type !== 'KEY_VALUE' &&
        clause.isValid &&
        clause.operations.some((candidate) => candidate.value === operation) &&
        typeof value === 'string'
        ? [
            {
              field: clause.id,
              type: 'STRING',
              operation,
              value,
            } as WorkflowRunFilterItem,
          ]
        : [];
    }),
    stateFilters: toStateFilterItems(clauses),
  };
}
