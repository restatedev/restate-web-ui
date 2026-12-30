import {
  createStateFilter,
  getFilteredObject,
  getScopeFilters,
  clearObjectFilters,
  STATUS_QUERY_PARAM,
  writeObjectFilters,
} from '@restate/features-state-object-route';
import { QueryClause } from '@restate/ui-filter-builder';
import {
  createVirtualObjectKeyFilter,
  fromStateSectionSearch,
  readVirtualObjectFilters,
  toVirtualObjectFilters,
  VIRTUAL_OBJECT_FILTER_SCHEMA,
} from './virtual-objects.filters';

function scopeFilter(value: string) {
  const schema = VIRTUAL_OBJECT_FILTER_SCHEMA.find(({ id }) => id === 'scope');
  if (!schema) throw new Error('Missing scope filter schema');
  return new QueryClause(schema, { operation: 'EQUALS', value });
}

describe('Virtual Object filters', () => {
  it('creates a contains filter from direct key input', () => {
    const clause = createVirtualObjectKeyFilter('  customer-1  ');

    expect(clause && toVirtualObjectFilters([clause])).toEqual({
      filters: [
        {
          field: 'key',
          type: 'STRING',
          operation: 'CONTAINS',
          value: 'customer-1',
        },
      ],
      stateFilters: [],
    });
  });

  it('names the object to open when a service has no match for the key', () => {
    const key = createVirtualObjectKeyFilter('cart.1');
    const clauses = key ? [key] : [];
    const { filters } = toVirtualObjectFilters(clauses);
    const scoped = toVirtualObjectFilters([...clauses, scopeFilter('eu')]);

    expect(getFilteredObject(['acme.Cart'], filters)).toEqual({
      service: 'acme.Cart',
      key: 'cart.1',
    });
    expect(getFilteredObject(['acme.Cart'], scoped.filters)).toEqual({
      service: 'acme.Cart',
      key: 'cart.1',
      scope: 'eu',
    });
    expect(
      getFilteredObject(['acme.Cart', 'acme.Chat'], filters),
    ).toBeUndefined();
    expect(getFilteredObject(['acme.Cart'], [])).toBeUndefined();
  });

  it('looks a key up only in the filtered scope', () => {
    const key = createVirtualObjectKeyFilter('sam');
    const { filters } = toVirtualObjectFilters([
      ...(key ? [key] : []),
      scopeFilter('eu'),
    ]);

    expect(getScopeFilters(filters)).toEqual([
      { field: 'scope', type: 'STRING', operation: 'EQUALS', value: 'eu' },
    ]);
  });

  it.each(['key', 'id'] as const)(
    'only offers to open a %s in an unambiguous scope',
    (field) => {
      const open = (operation: string, value?: string) =>
        getFilteredObject(
          ['acme.Cart'],
          [
            { field, operation: 'EQUALS', value: 'cart.1' },
            { field: 'scope', operation, value },
          ],
          field,
        );

      expect(open('IS NOT NULL')).toBeUndefined();
      expect(open('CONTAINS', 'eu')).toBeUndefined();
      expect(open('NOT_EQUALS', 'us')).toBeUndefined();
      expect(open('IS NULL')).toEqual({ service: 'acme.Cart', key: 'cart.1' });
      expect(open('EQUALS', 'eu.1')).toEqual({
        service: 'acme.Cart',
        key: 'cart.1',
        scope: 'eu.1',
      });
    },
  );

  it('maps a scope equality clause', () => {
    expect(toVirtualObjectFilters([scopeFilter('tenant-a')]).filters).toEqual([
      {
        field: 'scope',
        type: 'STRING',
        operation: 'EQUALS',
        value: 'tenant-a',
      },
    ]);
  });

  it('surfaces and migrates a legacy search parameter', () => {
    const searchParams = new URLSearchParams({
      service: 'acme.Cart',
      q: 'customer',
    });
    const clauses = readVirtualObjectFilters(searchParams);

    expect(toVirtualObjectFilters(clauses).filters).toEqual([
      {
        field: 'key',
        type: 'STRING',
        operation: 'CONTAINS',
        value: 'customer',
      },
    ]);

    const migrated = writeObjectFilters(searchParams, clauses);
    expect(migrated.get('service')).toBe('acme.Cart');
    expect(migrated.has('q')).toBe(false);
    expect(migrated.has('filter_key')).toBe(true);
  });

  it('keeps several state filters apart, whatever their state keys are called', () => {
    const clauses = [
      createStateFilter('status', { operation: 'EQUALS', value: 'abandoned' }),
      createStateFilter('cart.total', { operation: 'CONTAINS', value: '9' }),
      createStateFilter('key', { operation: 'NOT_EQUALS', value: 'a' }),
      scopeFilter('tenant-a'),
    ];
    const written = writeObjectFilters(new URLSearchParams(), clauses);
    const read = readVirtualObjectFilters(written);

    expect(new Set(read.map(({ id }) => id)).size).toBe(4);
    expect(toVirtualObjectFilters(read)).toEqual({
      filters: [
        {
          field: 'scope',
          type: 'STRING',
          operation: 'EQUALS',
          value: 'tenant-a',
        },
      ],
      stateFilters: [
        {
          field: 'status',
          type: 'STRING',
          operation: 'EQUALS',
          value: 'abandoned',
        },
        {
          field: 'cart.total',
          type: 'STRING',
          operation: 'CONTAINS',
          value: '9',
        },
        {
          field: 'key',
          type: 'STRING',
          operation: 'NOT_EQUALS',
          value: 'a',
        },
      ],
    });
  });

  it('keeps the status when filters change and drops it when they are cleared', () => {
    const searchParams = new URLSearchParams({
      service: 'acme.Cart',
      [STATUS_QUERY_PARAM]: 'paused',
      sort_field: 'inbox',
      'filter_state.status': '{"operation":"EQUALS","value":"open"}',
    });

    expect(Object.fromEntries(writeObjectFilters(searchParams, []))).toEqual({
      service: 'acme.Cart',
      [STATUS_QUERY_PARAM]: 'paused',
      sort_field: 'inbox',
    });
    expect(Object.fromEntries(clearObjectFilters(searchParams))).toEqual({
      service: 'acme.Cart',
      sort_field: 'inbox',
    });
  });

  it('ignores a state filter with an unknown operation', () => {
    const searchParams = new URLSearchParams({
      'filter_state.status': '{"operation":"IN","value":["a"]}',
      'filter_state.total': 'not json',
    });

    expect(
      toVirtualObjectFilters(readVirtualObjectFilters(searchParams)),
    ).toEqual({ filters: [], stateFilters: [] });
  });

  it('translates the filters of a State page link', () => {
    const search = fromStateSectionSearch(
      new URLSearchParams({
        sysFilter_service_key: '{"operation":"EQUALS","value":"cart-1"}',
        sysFilter_scope: '{"operation":"EQUALS","value":"tenant-a"}',
        filter_status:
          '{"operation":"EQUALS","value":"abandoned","fieldValue":"status"}',
        column: 'status',
      }),
    );

    expect(toVirtualObjectFilters(readVirtualObjectFilters(search))).toEqual({
      filters: [
        { field: 'key', type: 'STRING', operation: 'EQUALS', value: 'cart-1' },
        {
          field: 'scope',
          type: 'STRING',
          operation: 'EQUALS',
          value: 'tenant-a',
        },
      ],
      stateFilters: [
        {
          field: 'status',
          type: 'STRING',
          operation: 'EQUALS',
          value: 'abandoned',
        },
      ],
    });
    expect(search.has(STATUS_QUERY_PARAM)).toBe(false);
    expect(search.has('column')).toBe(false);
  });

  it('keeps the filters of a State page link that exclude a key or look for a missing scope', () => {
    const search = fromStateSectionSearch(
      new URLSearchParams({
        sysFilter_service_key: '{"operation":"NOT_CONTAINS","value":"test"}',
        sysFilter_scope: '{"operation":"IS NULL"}',
      }),
    );

    expect(
      toVirtualObjectFilters(readVirtualObjectFilters(search)).filters,
    ).toEqual([
      {
        field: 'key',
        type: 'STRING',
        operation: 'NOT_CONTAINS',
        value: 'test',
      },
      { field: 'scope', type: 'STRING', operation: 'IS NULL' },
    ]);
  });

  it('tells a state key apart from the status of the object', () => {
    expect(
      createStateFilter('status', { operation: 'EQUALS', value: 'open' }).label,
    ).toBe('state.status');
  });

  it('moves the key filter of a State page link to the Workflow ID', () => {
    const filter = '{"operation":"EQUALS","value":"order-1"}';

    expect(
      Object.fromEntries(
        fromStateSectionSearch(
          new URLSearchParams({ sysFilter_service_key: filter }),
          'filter_id',
        ),
      ),
    ).toEqual({ filter_id: filter });
  });
});
