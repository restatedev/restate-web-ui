import type { components } from '@restate/data-access-admin-api-spec';
import {
  KEY_FILTER_OPERATIONS,
  readStateFilters,
  scopeFilterSchema,
  stateFilterSchema,
  toIdentityFilterItems,
  toStateFilterItems,
} from '@restate/features-state-object-route';
import {
  QueryClause,
  readFilterClauses,
  type QueryClauseSchema,
  type QueryClauseType,
} from '@restate/ui-filter-builder';

type WorkflowRunFilterItem = components['schemas']['WorkflowRunFilterItem'];

const workflowIdFilterSchema = {
  id: 'id',
  label: 'Workflow ID',
  operations: KEY_FILTER_OPERATIONS,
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

export function toWorkflowFilters(clauses: QueryClause<QueryClauseType>[]) {
  return {
    filters: toIdentityFilterItems<WorkflowRunFilterItem>(clauses),
    stateFilters: toStateFilterItems(clauses),
  };
}
