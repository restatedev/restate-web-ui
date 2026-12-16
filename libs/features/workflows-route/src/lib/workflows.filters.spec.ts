import { createStateFilter } from '@restate/features-state-object-route';
import { QueryClause } from '@restate/ui-filter-builder';
import {
  createWorkflowIdFilter,
  readWorkflowFilters,
  toWorkflowFilters,
  WORKFLOW_FILTER_SCHEMA,
  writeWorkflowFilters,
} from './workflows.filters';

describe('Workflow filters', () => {
  it('creates a contains filter from direct Workflow ID input', () => {
    const clause = createWorkflowIdFilter('  order-1  ');

    expect(clause && toWorkflowFilters([clause]).filters).toEqual([
      {
        field: 'id',
        type: 'STRING',
        operation: 'CONTAINS',
        value: 'order-1',
      },
    ]);
  });

  it('maps a scope contains clause', () => {
    const scope = WORKFLOW_FILTER_SCHEMA.find(({ id }) => id === 'scope');
    if (!scope) throw new Error('Missing scope filter schema');

    expect(
      toWorkflowFilters([
        new QueryClause(scope, {
          operation: 'CONTAINS',
          value: 'tenant',
        }),
      ]).filters,
    ).toEqual([
      {
        field: 'scope',
        type: 'STRING',
        operation: 'CONTAINS',
        value: 'tenant',
      },
    ]);
  });

  it('surfaces and migrates a legacy search parameter', () => {
    const searchParams = new URLSearchParams({
      service: 'OrderWorkflow',
      q: 'order-1',
    });
    const clauses = readWorkflowFilters(searchParams);

    expect(toWorkflowFilters(clauses).filters).toEqual([
      {
        field: 'id',
        type: 'STRING',
        operation: 'CONTAINS',
        value: 'order-1',
      },
    ]);

    const migrated = writeWorkflowFilters(searchParams, clauses);
    expect(migrated.get('service')).toBe('OrderWorkflow');
    expect(migrated.has('q')).toBe(false);
    expect(migrated.has('filter_id')).toBe(true);
  });

  it('keeps a state filter apart from the Workflow ID and scope', () => {
    const written = writeWorkflowFilters(new URLSearchParams(), [
      createStateFilter('id', { operation: 'EQUALS', value: 'done' }),
    ]);

    expect(toWorkflowFilters(readWorkflowFilters(written))).toEqual({
      filters: [],
      stateFilters: [
        { field: 'id', type: 'STRING', operation: 'EQUALS', value: 'done' },
      ],
    });
  });
});
